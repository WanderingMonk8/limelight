import { describe, expect, it } from 'vitest';
import {
  evaluateMicroEnvelope,
  ExpressionMixer,
} from '../animation/ExpressionMixer';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';

describe('ExpressionMixer', () => {
  it('evaluates asymmetric attack/hold/decay micro-expression envelope', () => {
    expect(evaluateMicroEnvelope(-10, 100, 200, 400)).toBe(0);
    expect(evaluateMicroEnvelope(50, 100, 200, 400)).toBeCloseTo(0.5);
    expect(evaluateMicroEnvelope(150, 100, 200, 400)).toBe(1);
    expect(evaluateMicroEnvelope(500, 100, 200, 400)).toBeCloseTo(0.5);
    expect(evaluateMicroEnvelope(750, 100, 200, 400)).toBe(0);
  });

  it('blends base emotions, layers micro-expressions, and clamps to 0.7 in portraitMode', () => {
    const mixer = new ExpressionMixer();
    mixer.setPortraitMode(true);
    mixer.setBaseEmotion('happy');
    mixer.triggerMicro('flash_surprise', { intensity: 1.0, attackMs: 100, holdMs: 200, decayMs: 300 });

    const actor = createPlaceholderActor({ actorId: 'test' });
    const weights = mixer.update(0.12, actor);

    // flash_surprise pushes browInnerUp to 0.85+, portrait mode must clamp to <= 0.7
    expect(weights.get('browInnerUp') ?? 0).toBeLessThanOrEqual(0.7);
    expect(weights.get('mouthSmileLeft') ?? 0).toBeGreaterThan(0);

    actor.dispose();
  });
});
