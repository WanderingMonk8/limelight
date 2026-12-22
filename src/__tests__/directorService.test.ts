import { describe, expect, it } from 'vitest';
import {
  buildDirectorPrompt,
  directMessageToBeatSheet,
  extractJsonFromLlmResponse,
  runParallelDirectorAndVoice,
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
});
