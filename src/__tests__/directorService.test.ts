import { describe, expect, it } from 'vitest';
import {
  buildDirectorPrompt,
  buildShortFilmTranscript,
  directMessageToBeatSheet,
  directShortFilmToBeatSheet,
  extractJsonFromLlmResponse,
  runParallelDirectorAndVoice,
  selectShortFilmMessages,
} from '../director/DirectorService';

describe('DirectorService', () => {
  it('builds a prompt containing known locations and previous stage state', () => {
    const prompt = buildDirectorPrompt({
      messageId: 'm-1',
      swipeId: '0',
      messageText: '"Wait for me," she whispered.',
      castNames: ['Aria'],
      locationIndex: [
        { locationId: 'loc_cafe', name: 'Café', aliases: ['coffee shop'], summary: 'Warm corner café' },
      ],
      previousStageState: {
        messageId: 'm-0',
        swipeId: '0',
        locationId: 'loc_cafe',
        lighting: 'sunset',
        propsState: {},
        propsPatch: [],
        actors: {},
        updatedAt: 0,
      },
    });

    expect(prompt).toContain('loc_cafe');
    expect(prompt).toContain('sunset');
    expect(prompt).toContain('Do NOT invent raw XYZ coordinates');
    expect(prompt).toContain('Aria');
  });

  it('extracts JSON from markdown fences and validates beat sheets', async () => {
    const fenced = [
      'Sure, here is the beat sheet:',
      '```json',
      JSON.stringify({
        messageId: 'm-2',
        swipeId: '0',
        scenes: [
          {
            sceneId: 's1',
            title: 'Café',
            locationMode: 'continue',
            locationId: 'loc_cafe',
            lighting: 'warm_lamp',
            beats: [
              {
                beatId: 'b1',
                kind: 'dialogue',
                segmentIndex: 0,
                speaker: 'aria',
                text: 'Wait for me.',
                durationMs: 1200,
              },
            ],
          },
        ],
      }),
      '```',
    ].join('\n');

    expect(extractJsonFromLlmResponse(fenced)).toBeTruthy();

    const sheet = await directMessageToBeatSheet({
      messageId: 'm-2',
      messageText: '"Wait for me."',
      castNames: ['aria'],
      locationIndex: [],
      previousStageState: null,
      decisionLlm: async () => fenced,
    });

    expect(sheet.scenes[0].beats[0].text).toBe('Wait for me.');

    const parallel = await runParallelDirectorAndVoice(
      Promise.resolve(sheet),
      Promise.resolve({ segmentCount: 1 }),
    );
    expect(parallel.beatSheet.messageId).toBe('m-2');
    expect(parallel.voice.segmentCount).toBe(1);
  });

  it('selects and directs a multi-message short-film lookback window', async () => {
    const messages = [
      { messageId: 'm1', role: 'user' as const, speakerName: 'Ken', text: 'I walk into the café.' },
      { messageId: 'm2', role: 'assistant' as const, speakerName: 'Aria', text: 'She looks up. "Hey."' },
      { messageId: 'm3', role: 'user' as const, speakerName: 'Ken', text: 'I sit down across from her.' },
    ];

    expect(selectShortFilmMessages(messages, 2, true).map((m) => m.messageId)).toEqual(['m2', 'm3']);
    expect(selectShortFilmMessages(messages, 5, false).map((m) => m.messageId)).toEqual(['m2']);

    const transcript = buildShortFilmTranscript(messages.slice(1));
    expect(transcript).toContain('[Turn 1 · Aria (assistant)]');
    expect(transcript).toContain('[Turn 2 · Ken (user)]');

    let capturedPrompt = '';
    const sheet = await directShortFilmToBeatSheet({
      messages,
      lookbackMessages: 2,
      includeUserMessages: true,
      castNames: ['Ken', 'Aria'],
      locationIndex: [],
      previousStageState: null,
      decisionLlm: async (prompt) => {
        capturedPrompt = prompt;
        return JSON.stringify({
          messageId: 'film_m2_m3',
          swipeId: '0',
          scenes: [
            {
              sceneId: 's1',
              title: 'Café Reunion',
              locationMode: 'continue',
              locationId: 'loc_cafe',
              lighting: 'warm_lamp',
              beats: [
                { beatId: 'b1', kind: 'dialogue', text: 'Hey.', durationMs: 900, speaker: 'aria' },
              ],
            },
          ],
        });
      },
    });

    expect(capturedPrompt).toContain('film_m2_m3');
    expect(capturedPrompt).toContain('[Turn 1 · Aria (assistant)]');
    expect(sheet.messageId).toBe('film_m2_m3');
  });
});
