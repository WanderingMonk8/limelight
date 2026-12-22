import type { StageStateSnapshot } from '../continuity/StageStateStore';
import type { LocationIndexEntry } from '../spaces/LocationRegistry';
import { DirectorBeatSheetSchema, type DirectorBeatSheet } from './schemas';

export type DecisionLlmFn = (prompt: string) => Promise<string>;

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
