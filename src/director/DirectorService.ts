import type { StageStateSnapshot } from '../continuity/StageStateStore';
import type { LocationIndexEntry } from '../spaces/LocationRegistry';
import { DirectorBeatSheetSchema, type DirectorBeatSheet } from './schemas';

export type DecisionLlmFn = (prompt: string) => Promise<string>;

export interface ShortFilmMessageInput {
  messageId: string;
  role: 'user' | 'assistant';
  speakerName?: string;
  text: string;
  swipeId?: string;
}

export function selectShortFilmMessages(
  messages: ShortFilmMessageInput[],
  lookbackMessages: number,
  includeUserMessages = true,
): ShortFilmMessageInput[] {
  const count = Math.max(1, Math.min(20, Math.round(lookbackMessages)));
  const filtered = includeUserMessages
    ? messages
    : messages.filter((m) => m.role === 'assistant');
  return filtered.slice(-count);
}

export function buildShortFilmTranscript(messages: ShortFilmMessageInput[]): string {
  return messages
    .map((m, idx) => {
      const label = m.speakerName?.trim() || (m.role === 'user' ? 'User' : 'Assistant');
      return `[Turn ${idx + 1} · ${label} (${m.role})]\n${m.text.trim()}`;
    })
    .join('\n\n');
}

export interface DirectShortFilmParams {
  messages: ShortFilmMessageInput[];
  lookbackMessages: number;
  includeUserMessages?: boolean;
  castNames: string[];
  locationIndex: LocationIndexEntry[];
  previousStageState: StageStateSnapshot | null;
  decisionLlm: DecisionLlmFn;
}

/**
 * Directs the last N user + assistant messages as one continuous multi-beat short film.
 */
export async function directShortFilmToBeatSheet(
  params: DirectShortFilmParams,
): Promise<DirectorBeatSheet> {
  const selected = selectShortFilmMessages(
    params.messages,
    params.lookbackMessages,
    params.includeUserMessages ?? true,
  );
  if (selected.length === 0) {
    throw new Error('No messages available for short-film direction.');
  }
  const latest = selected[selected.length - 1];
  const combinedId =
    selected.length === 1
      ? latest.messageId
      : `film_${selected[0].messageId}_${latest.messageId}`;
  return directMessageToBeatSheet({
    messageId: combinedId,
    swipeId: latest.swipeId ?? '0',
    messageText:
      selected.length === 1 ? latest.text : buildShortFilmTranscript(selected),
    castNames: params.castNames,
    locationIndex: params.locationIndex,
    previousStageState: params.previousStageState,
    decisionLlm: params.decisionLlm,
  });
}

export interface DirectMessageParams {
  messageId: string;
  swipeId?: string;
  messageText: string;
  castNames: string[];
  locationIndex: LocationIndexEntry[];
  previousStageState: StageStateSnapshot | null;
  decisionLlm: DecisionLlmFn;
}

/**
 * Builds the compact prompt sent to the Lumiverse Decision LLM.
 * Injects previous `StageState` and the compact `LocationRegistry` index
 * so the Director resolves `continue` / `revisit` / `new_location` without
 * inventing raw XYZ coordinates.
 */
export function buildDirectorPrompt(params: Omit<DirectMessageParams, 'decisionLlm'>): string {
  const prevSummary = params.previousStageState
    ? JSON.stringify({
        locationId: params.previousStageState.locationId,
        lighting: params.previousStageState.lighting,
        actors: Object.fromEntries(
          Object.entries(params.previousStageState.actors).map(([id, a]) => [
            id,
            {
              anchor: a.anchor,
              endPose: a.endPose,
              endExpression: a.endExpression,
              wetness: a.wetness,
              soapiness: a.soapiness,
            },
          ]),
        ),
      })
    : 'null';

  return [
    'You are Limelight Director. Convert the following roleplay message into a strict JSON beat sheet.',
    'Do NOT invent raw XYZ coordinates. Use named room templates (`apartment_living`, `bedroom_modern`, `cafe_corner`, `bathroom_tile`, `office_desk`, `bar_lounge`) and named anchors/slots.',
    'Narration drives blocking, camera cuts, micro-expressions, propsPatch, and undressing. Only quoted dialogue uses kind="dialogue".',
    'Never cap total scene duration artificially; include every meaningful beat.',
    '',
    `messageId: ${params.messageId}`,
    `swipeId: ${params.swipeId ?? '0'}`,
    `cast: ${JSON.stringify(params.castNames)}`,
    `knownLocations: ${JSON.stringify(params.locationIndex)}`,
    `previousStageState: ${prevSummary}`,
    '',
    'Return ONLY valid JSON matching: { messageId, swipeId, scenes: [{ sceneId, title, locationMode, locationId, templateId, lighting, beats: [...] }] }.',
    '',
    'MESSAGE:',
    params.messageText,
  ].join('\n');
}

/**
 * Strips optional markdown code fences and parses JSON from an LLM response string.
 */
export function extractJsonFromLlmResponse(raw: string): unknown {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(candidate);
}

/**
 * Runs the Decision LLM pass and validates the returned beat sheet with Zod.
 */
export async function directMessageToBeatSheet(
  params: DirectMessageParams,
): Promise<DirectorBeatSheet> {
  const prompt = buildDirectorPrompt(params);
  const raw = await params.decisionLlm(prompt);
  const parsedJson = extractJsonFromLlmResponse(raw);
  return DirectorBeatSheetSchema.parse(parsedJson);
}

/**
 * Executes the Director LLM pass and `custom_voice` attribution/plan request
 * in parallel to minimize turn-to-playback latency (PRD Section 3.6).
 */
export async function runParallelDirectorAndVoice<TVoiceResult>(
  directorTask: Promise<DirectorBeatSheet>,
  voiceTask: Promise<TVoiceResult>,
): Promise<{ beatSheet: DirectorBeatSheet; voice: TVoiceResult }> {
  const [beatSheet, voice] = await Promise.all([directorTask, voiceTask]);
  return { beatSheet, voice };
}

/**
 * Deterministic fallback beat sheet builder used when no Decision LLM is configured
 * or when LLM output fails JSON validation. Splits raw RP text into narration and
 * quoted dialogue beats without capping total duration.
 */
export function buildFallbackBeatSheet(params: {
  messageId: string;
  swipeId?: string;
  messageText: string;
  previousLocationId?: string | null;
  primaryActorId?: string;
  castActors?: Array<{ actorId: string; displayName: string }>;
}): DirectorBeatSheet {
  const primary = params.primaryActorId ?? 'primary';
  const cast = params.castActors && params.castActors.length > 0 ? params.castActors : [];
  const locId = params.previousLocationId ?? 'loc_apartment';
  const text = params.messageText.trim();
  const quoteRegex = /["“]([^"”]+)["”]/g;

  const resolveSpeaker = (precedingText: string, prevSpeaker: string | null): string => {
    if (cast.length === 0) return primary;
    if (cast.length === 1) return cast[0].actorId;

    // Look for the most recently mentioned character name in the preceding narration/action
    const lower = precedingText.toLowerCase();
    let bestActorId: string | null = null;
    let bestPos = -1;
    for (const actor of cast) {
      const firstToken = actor.displayName.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      const candidates = [actor.displayName.toLowerCase(), firstToken, actor.actorId.toLowerCase()].filter(
        (c) => c.length >= 2,
      );
      for (const name of candidates) {
        const idx = lower.lastIndexOf(name);
        if (idx > bestPos) {
          bestPos = idx;
          bestActorId = actor.actorId;
        }
      }
    }
    if (bestActorId) return bestActorId;

    // Otherwise alternate speakers cleanly in multi-character conversations
    if (prevSpeaker) {
      const currentIdx = cast.findIndex((c) => c.actorId === prevSpeaker);
      if (currentIdx >= 0) {
        return cast[(currentIdx + 1) % cast.length].actorId;
      }
    }
    return cast[0].actorId;
  };

  const getSecondaryFor = (actorId: string): string | undefined => {
    const other = cast.find((c) => c.actorId !== actorId);
    return other?.actorId;
  };

  const beats: DirectorBeatSheet['scenes'][number]['beats'] = [];
  let cursor = 0;
  let beatNum = 1;
  let segIdx = 0;
  let lastSpeaker: string | null = null;
  let match: RegExpExecArray | null;

  while ((match = quoteRegex.exec(text)) !== null) {
    const narration = text.slice(cursor, match.index).trim();
    const speaker = resolveSpeaker(narration, lastSpeaker);
    const secondary = getSecondaryFor(speaker);

    if (narration) {
      beats.push({
        beatId: `b${beatNum++}`,
        kind: 'narration',
        text: narration,
        durationMs: Math.max(900, Math.min(3200, narration.length * 30)),
        camera: {
          framing: 'wide',
          motion: 'slow_dolly_in',
          targetActorId: speaker,
          ...(secondary ? { secondaryActorId: secondary } : {}),
        },
        actors: [{ actorId: speaker }],
        micros: [],
        propsPatch: [],
        undress: [],
      });
    }
    const dialogue = match[1].trim();
    if (dialogue) {
      lastSpeaker = speaker;
      beats.push({
        beatId: `b${beatNum++}`,
        kind: 'dialogue',
        segmentIndex: segIdx++,
        speaker,
        text: dialogue,
        durationMs: Math.max(1100, dialogue.length * 55),
        camera: {
          framing: segIdx % 2 === 1 ? 'medium_two_shot' : 'closeup',
          motion: 'slow_orbit',
          targetActorId: speaker,
          ...(secondary ? { secondaryActorId: secondary } : {}),
        },
        actors: [{ actorId: speaker, emotion: 'warm_smile' }],
        micros: [],
        propsPatch: [],
        undress: [],
      });
    }
    cursor = match.index + match[0].length;
  }

  const tail = text.slice(cursor).trim();
  if (tail || beats.length === 0) {
    const tailSpeaker = resolveSpeaker(tail || text, lastSpeaker);
    const tailSecondary = getSecondaryFor(tailSpeaker);
    beats.push({
      beatId: `b${beatNum++}`,
      kind: 'narration',
      text: tail || text || 'The scene settles quietly.',
      durationMs: Math.max(1200, Math.min(3500, (tail || text).length * 30)),
      camera: {
        framing: 'medium_two_shot',
        motion: 'none',
        targetActorId: tailSpeaker,
        ...(tailSecondary ? { secondaryActorId: tailSecondary } : {}),
      },
      actors: [{ actorId: tailSpeaker }],
      micros: [],
      propsPatch: [],
      undress: [],
    });
  }

  return DirectorBeatSheetSchema.parse({
    messageId: params.messageId,
    swipeId: params.swipeId ?? '0',
    scenes: [
      {
        sceneId: `scene_${params.messageId}`,
        title: 'Scene',
        locationMode: params.previousLocationId ? 'continue' : 'revisit',
        locationId: locId,
        templateId: 'apartment_living',
        lighting: 'warm_lamp',
        beats,
      },
    ],
  });
}
