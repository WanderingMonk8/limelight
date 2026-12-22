import { describe, expect, it } from 'vitest';
import { DirectorBeatSheetSchema } from '../director/schemas';

describe('DirectorBeatSheetSchema', () => {
  it('parses a valid multi-scene beat sheet with micros, propsPatch, and undress cues', () => {
    const parsed = DirectorBeatSheetSchema.parse({
      messageId: 'msg-100',
      swipeId: '1',
      scenes: [
        {
          sceneId: 's1',
          title: 'Café',
          locationMode: 'new_location',
          locationId: 'loc_cafe',
          templateId: 'cafe_corner',
          lighting: 'sunset',
          beats: [
            {
              beatId: 'b1',
              kind: 'dialogue',
              segmentIndex: 0,
              speaker: 'aria',
              text: 'Sit down.',
              durationMs: 1400,
              camera: { framing: 'over_shoulder', motion: 'slow_dolly_in', targetActorId: 'aria' },
              micros: [{ actorId: 'aria', type: 'jaw_clench', delayMs: 200, intensity: 0.7 }],
              propsPatch: [{ op: 'add', propId: 'cup_1', slot: 'table_center', kind: 'cup' }],
              undress: [{ actorId: 'aria', slot: 'outerwear', dropProp: true }],
            },
          ],
        },
      ],
    });

    expect(parsed.scenes).toHaveLength(1);
    expect(parsed.scenes[0].beats[0].micros[0].type).toBe('jaw_clench');
    expect(parsed.scenes[0].beats[0].undress[0].slot).toBe('outerwear');
  });

  it('rejects empty scenes array', () => {
    const result = DirectorBeatSheetSchema.safeParse({
      messageId: 'bad-msg',
      scenes: [],
    });
    expect(result.success).toBe(false);
  });
});
