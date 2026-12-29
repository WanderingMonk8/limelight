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

  it('targets dedicated VRoid bust secondary bones when present and supports chest_size up to 2.0', () => {
    const actor = createPlaceholderActor({ actorId: 'bust_test', heightMeters: 1.65 });
    const leftBust = new THREE.Bone();
    leftBust.name = 'J_Sec_L_Bust1';
    const rightBust = new THREE.Bone();
    rightBust.name = 'J_Sec_R_Bust1';
    actor.bones.Chest!.add(leftBust, rightBust);
    actor.secondaryBones.push(leftBust, rightBust);

    applyBodyProportionsToActor(actor, { chest_size: 1.8 });

    // Dedicated bust bones scale strongly while ribcage stays near natural width
    expect(leftBust.scale.z).toBeGreaterThan(1.9);
    expect(rightBust.scale.x).toBeGreaterThan(1.6);
    expect(actor.bones.Chest!.scale.x).toBeCloseTo(1.0, 2);

    // Reset restores secondary bust bones too
    resetBodyProportions(actor);
    expect(leftBust.scale.z).toBeCloseTo(1.0, 4);
    expect(rightBust.scale.x).toBeCloseTo(1.0, 4);

    actor.dispose();
  });

  it('drives embedded glTF BodyMorphWeights shape keys directly without double-scaling bones', () => {
    const actor = createPlaceholderActor({ actorId: 'morph_body_test', heightMeters: 1.65 });
    const morphed = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.4, 0.2));
    morphed.name = 'fem_base_body';
    morphed.morphTargetDictionary = { hip_width: 0, chest_size: 1 };
    morphed.morphTargetInfluences = [0, 0];
    actor.model.add(morphed);

    applyBodyProportionsToActor(actor, { hip_width: 0.75, chest_size: 1.4 });
    expect(morphed.morphTargetInfluences[0]).toBeCloseTo(0.75, 4);
    expect(morphed.morphTargetInfluences[1]).toBeCloseTo(1.4, 4);
    // Hips bone stays at rest scale (1.0) because real mesh morph drove hip_width
    expect(actor.bones.Hips!.scale.x).toBeCloseTo(1.0, 4);

    resetBodyProportions(actor);
    expect(morphed.morphTargetInfluences[0]).toBeCloseTo(0, 4);
    expect(morphed.morphTargetInfluences[1]).toBeCloseTo(0, 4);

    actor.dispose();
  });
});
