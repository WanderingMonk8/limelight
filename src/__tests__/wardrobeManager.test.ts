import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import { WardrobeManager } from '../wardrobe/WardrobeManager';

describe('WardrobeManager', () => {
  it('enforces full_body layering rule and legwear opacity clamping', () => {
    const wm = new WardrobeManager();
    expect(wm.getConfig('top').visible).toBe(true);
    expect(wm.getConfig('bottom').visible).toBe(true);

    wm.setGarment('full_body', { visible: true });
    expect(wm.getConfig('top').visible).toBe(false);
    expect(wm.getConfig('bottom').visible).toBe(false);

    wm.setGarment('top', { visible: true });
    expect(wm.getConfig('full_body').visible).toBe(false);

    wm.setGarment('legwear', { opacity: 0.05 });
    expect(wm.getConfig('legwear').opacity).toBeCloseTo(0.2, 4);
  });

  it('computes heel grounding offset and dissolves garments at 0.70–0.80 occlusion peak', () => {
    const wm = new WardrobeManager();
    wm.setGarment('shoes', { heelHeightMeters: 0.08, footPitchDeg: 22 });

    const adj = wm.getHeelAdjustment();
    expect(adj.rootOffsetY).toBeCloseTo(0.08, 4);
    expect(adj.footPitchRad).toBeGreaterThan(0.35);

    const mid = wm.evaluateUndressProgress('aria', 'outerwear', 0.75);
    expect(mid.hiddenNow).toBe(false);
    expect(mid.dissolveAlpha).toBeCloseTo(0.5, 2);

    const done = wm.evaluateUndressProgress('aria', 'outerwear', 0.82, { dropProp: true });
    expect(done.hiddenNow).toBe(true);
    expect(wm.getConfig('outerwear').visible).toBe(false);
    expect(done.dropPropOp?.kind).toBe('clothes_pile');

    const actor = createPlaceholderActor({ actorId: 'aria' });
    wm.applyToActor(actor);
    expect(actor.model.position.y).toBeCloseTo(0.08, 4);
    actor.dispose();
  });
});
