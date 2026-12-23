import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyBodyProportionsToActor, resetBodyProportions } from '../actors/BodyProportions';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';

describe('BodyProportions (live bone-level figure reshaping)', () => {
  it('reshapes torso/hips/shoulders while compensating child Head/Hand/Foot scales', () => {
    const actor = createPlaceholderActor({ actorId: 'fig_test', heightMeters: 1.7 });

    applyBodyProportionsToActor(
      actor,
      { hip_width: 0.8, waist_width: -0.5, chest_size: 0.7, shoulder_width: 0.3 },
      1.65,
    );

    // Hips widen, height scales cleanly
    expect(actor.bones.Hips!.scale.x).toBeGreaterThan(1.1);
    expect(actor.root.scale.y).toBeCloseTo(1.65 / 1.7, 3);

    // World scale of Head should stay balanced (~1.0 multiplied by root height scale)
    const headWorldScale = new THREE.Vector3();
    actor.bones.Head!.getWorldScale(headWorldScale);
    const rootScale = 1.65 / 1.7;
    expect(headWorldScale.x / rootScale).toBeCloseTo(1.0, 2);

    // Reset restores original bone scales
    resetBodyProportions(actor);
    expect(actor.bones.Hips!.scale.x).toBeCloseTo(1.0, 4);
    expect(actor.root.scale.y).toBeCloseTo(1.0, 4);

    actor.dispose();
  });
});
