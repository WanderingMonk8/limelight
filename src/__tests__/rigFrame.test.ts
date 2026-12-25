import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { normalizeActorModel } from '../actors/ActorNormalizer';
import {
  calibrateRig,
  clampBoneAngularVelocity,
  computePalmWorldPos,
  dampAlpha,
  getMaxAngularVelocityDegPerFrame,
  getMaxAngularVelocityDegPerSec,
  groundLowestSupportToFloor,
  lockPlantedFootHorizontal,
  orientPalmToward,
  resolvePairwiseClearance,
  smoothstep,
} from '../animation/RigFrame';
import type { ActorRig } from '../types/actor';

function buildStandardRig(actorId: string, heightMeters = 1.7): ActorRig {
  const root = new THREE.Group();

  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.95, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.14, 0);

  const chest = new THREE.Bone();
  chest.name = 'Chest';
  chest.position.set(0, 0.2, 0);

  const neck = new THREE.Bone();
  neck.name = 'Neck';
  neck.position.set(0, 0.16, 0);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.12, 0);

  const leftArm = new THREE.Bone();
  leftArm.name = 'LeftArm';
  leftArm.position.set(0.18, 0.12, 0);
  const leftFore = new THREE.Bone();
  leftFore.name = 'LeftForeArm';
  leftFore.position.set(0.28, 0, 0);
  const leftHand = new THREE.Bone();
  leftHand.name = 'LeftHand';
  leftHand.position.set(0.24, 0, 0);

  const rightArm = new THREE.Bone();
  rightArm.name = 'RightArm';
  rightArm.position.set(-0.18, 0.12, 0);
  const rightFore = new THREE.Bone();
  rightFore.name = 'RightForeArm';
  rightFore.position.set(-0.28, 0, 0);
  const rightHand = new THREE.Bone();
  rightHand.name = 'RightHand';
  rightHand.position.set(-0.24, 0, 0);

  const leftUpLeg = new THREE.Bone();
  leftUpLeg.name = 'LeftUpLeg';
  leftUpLeg.position.set(0.1, -0.05, 0);
  const leftLeg = new THREE.Bone();
  leftLeg.name = 'LeftLeg';
  leftLeg.position.set(0, -0.42, 0);
  const leftFoot = new THREE.Bone();
  leftFoot.name = 'LeftFoot';
  leftFoot.position.set(0, -0.42, 0);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.name = 'RightUpLeg';
  rightUpLeg.position.set(-0.1, -0.05, 0);
  const rightLeg = new THREE.Bone();
  rightLeg.name = 'RightLeg';
  rightLeg.position.set(0, -0.42, 0);
  const rightFoot = new THREE.Bone();
  rightFoot.name = 'RightFoot';
  rightFoot.position.set(0, -0.42, 0);

  leftArm.add(leftFore);
  leftFore.add(leftHand);
  rightArm.add(rightFore);
  rightFore.add(rightHand);
  chest.add(leftArm, rightArm, neck);
  neck.add(head);
  spine.add(chest);

  leftUpLeg.add(leftLeg);
  leftLeg.add(leftFoot);
  rightUpLeg.add(rightLeg);
  rightLeg.add(rightFoot);

  hips.add(spine, leftUpLeg, rightUpLeg);
  root.add(hips);

  return normalizeActorModel(root, { actorId, heightMeters });
}

/**
 * Mirrors local arm Z and knee X rotation frames by rotating bone rest frames 180 deg
 * around Y while compensating child offsets so the visual rest skeleton stays identical
 * (simulating a sign-inverted custom GLB export).
 */
function buildSignInvertedRig(actorId: string, heightMeters = 1.7): ActorRig {
  const rig = buildStandardRig(actorId, heightMeters);

  // Flip LeftArm/RightArm local Z axis relative to world via 180-deg Y rotation.
  // Keep child positions mirrored in X so world-space rest T-pose is unchanged.
  const leftArm = rig.bones.LeftArm!;
  const leftFore = rig.bones.LeftForeArm!;
  leftArm.rotation.y = Math.PI;
  leftFore.position.x = -leftFore.position.x;

  const rightArm = rig.bones.RightArm!;
  const rightFore = rig.bones.RightForeArm!;
  rightArm.rotation.y = Math.PI;
  rightFore.position.x = -rightFore.position.x;

  // Flip LeftLeg/RightLeg local X axis relative to world via 180-deg Y rotation.
  // Child offset is along (0, -0.42, 0) so Y-rotation keeps it in the exact same world spot.
  rig.bones.LeftLeg!.rotation.y = Math.PI;
  rig.bones.RightLeg!.rotation.y = Math.PI;

  rig.root.updateMatrixWorld(true);
  return rig;
}

describe('RigFrame', () => {
  it('exposes energy class angular velocity helpers', () => {
    expect(getMaxAngularVelocityDegPerSec('intimate')).toBe(147);
    expect(getMaxAngularVelocityDegPerSec('conversational')).toBe(294);
    expect(getMaxAngularVelocityDegPerSec('athletic')).toBe(600);

    expect(getMaxAngularVelocityDegPerFrame('intimate', 30)).toBeCloseTo(4.9, 2);
    expect(getMaxAngularVelocityDegPerFrame('conversational', 30)).toBeCloseTo(9.8, 2);
    expect(getMaxAngularVelocityDegPerFrame('athletic', 30)).toBeCloseTo(20, 2);
  });

  it('calibrates standard and sign-inverted rigs automatically with opposite signs', () => {
    const stdRig = buildStandardRig('std_rig');
    const invRig = buildSignInvertedRig('inv_rig');

    const stdCal = calibrateRig(stdRig);
    const invCal = calibrateRig(invRig);

    // Cached in WeakMap
    expect(calibrateRig(stdRig)).toBe(stdCal);
    expect(calibrateRig(invRig)).toBe(invCal);

    // Standard rig signs: LeftArm +X down is -Z, RightArm -X down is +Z, knees back is +X
    expect(stdCal.signs.leftArmDownZ).toBe(-1);
    expect(stdCal.signs.rightArmDownZ).toBe(1);
    expect(stdCal.signs.leftKneeBackX).toBe(1);
    expect(stdCal.signs.rightKneeBackX).toBe(1);
    expect(stdCal.signs.leftThighFwdX).toBe(-1);
    expect(stdCal.signs.rightThighFwdX).toBe(-1);
    expect(stdCal.signs.spineFwdX).toBe(1);
    expect(stdCal.signs.chestFwdX).toBe(1);
    expect(stdCal.signs.neckFwdX).toBe(1);
    expect(stdCal.signs.headDownX).toBe(1);

    // Sign-inverted rig must automatically detect opposite arm Z and knee X signs
    expect(invCal.signs.leftArmDownZ).toBe(-stdCal.signs.leftArmDownZ);
    expect(invCal.signs.rightArmDownZ).toBe(-stdCal.signs.rightArmDownZ);
    expect(invCal.signs.leftKneeBackX).toBe(-stdCal.signs.leftKneeBackX);
    expect(invCal.signs.rightKneeBackX).toBe(-stdCal.signs.rightKneeBackX);

    // Probe must restore original rest quaternions identically
    expect(stdRig.bones.LeftArm!.quaternion.angleTo(stdCal.restQuats.get('LeftArm')!)).toBeLessThan(1e-6);
    expect(invRig.bones.LeftLeg!.quaternion.angleTo(invCal.restQuats.get('LeftLeg')!)).toBeLessThan(1e-6);

    // Lengths should be positive and plausible
    expect(stdCal.lengths.upperArm).toBeCloseTo(0.28, 2);
    expect(stdCal.lengths.foreArm).toBeCloseTo(0.24, 2);
    expect(stdCal.lengths.palmOffset).toBeGreaterThan(0.04);
    expect(stdCal.lengths.palmOffset).toBeLessThan(0.13);
    expect(stdCal.lengths.thigh).toBeCloseTo(0.42, 2);
    expect(stdCal.lengths.shin).toBeCloseTo(0.42, 2);
    expect(stdCal.lengths.shoulderWidth).toBeCloseTo(0.36, 2);

    stdRig.dispose();
    invRig.dispose();
  });

  it('computes palm world position beyond the wrist and handles absent hand bones safely', () => {
    const rig = buildStandardRig('palm_rig');
    const cal = calibrateRig(rig);

    const handPos = rig.bones.LeftHand!.getWorldPosition(new THREE.Vector3());
    const forePos = rig.bones.LeftForeArm!.getWorldPosition(new THREE.Vector3());
    const palmPos = computePalmWorldPos(rig, 'left');

    expect(palmPos.x).toBeGreaterThan(handPos.x);
    expect(palmPos.distanceTo(handPos)).toBeCloseTo(cal.lengths.palmOffset, 5);

    const foreToHand = handPos.clone().sub(forePos).normalize();
    const handToPalm = palmPos.clone().sub(handPos).normalize();
    expect(foreToHand.dot(handToPalm)).toBeCloseTo(1, 5);

    // Remove LeftHand bone to verify safe fallback
    const savedHand = rig.bones.LeftHand;
    delete rig.bones.LeftHand;
    const fallbackPalm = computePalmWorldPos(rig, 'left');
    expect(Number.isFinite(fallbackPalm.x)).toBe(true);
    expect(Number.isFinite(fallbackPalm.y)).toBe(true);
    expect(Number.isFinite(fallbackPalm.z)).toBe(true);
    expect(fallbackPalm.distanceTo(forePos)).toBeCloseTo(cal.lengths.palmOffset, 5);
    rig.bones.LeftHand = savedHand;

    rig.dispose();
  });

  it('clamps bone angular velocity without aliasing bone.quaternion', () => {
    const bone = new THREE.Bone();
    const prevQ = new THREE.Quaternion();
    // Request a 90-degree jump in a single frame
    const targetQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    bone.quaternion.copy(targetQ);

    const dt = 1 / 30;
    const maxDegPerSec = 150; // 5 deg per frame @ 30fps
    clampBoneAngularVelocity(bone, prevQ, maxDegPerSec, dt);

    const movedDeg = THREE.MathUtils.radToDeg(prevQ.angleTo(bone.quaternion));
    expect(movedDeg).toBeCloseTo(5, 3);
    // Ensure prevQ was not mutated
    expect(prevQ.w).toBeCloseTo(1, 6);
    expect(prevQ.y).toBeCloseTo(0, 6);

    // Small delta within budget should remain unchanged
    const smallQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(2));
    bone.quaternion.copy(smallQ);
    clampBoneAngularVelocity(bone, prevQ, maxDegPerSec, dt);
    expect(bone.quaternion.angleTo(smallQ)).toBeLessThan(1e-6);
  });

  it('grounds lowest support bones to floorY and locks planted foot horizontally', () => {
    const rig = buildStandardRig('ground_rig');
    rig.root.position.set(0.5, 0.4, -0.3);
    rig.root.updateMatrixWorld(true);

    // Ground smoothly over several frames
    let res = { lowestY: 0, deltaY: 0 };
    for (let i = 0; i < 40; i++) {
      res = groundLowestSupportToFloor(rig, 'feet', 1 / 30, 1, 0);
    }
    expect(res.lowestY).toBeCloseTo(0, 3);

    // Lock planted left foot horizontally
    const anchor = { x: 0.25, z: -0.15 };
    rig.root.position.x += 0.35;
    rig.root.position.z -= 0.2;
    const driftMm = lockPlantedFootHorizontal(rig, 'left', anchor);
    expect(driftMm).toBeLessThan(0.01);

    const footPos = rig.bones.LeftFoot!.getWorldPosition(new THREE.Vector3());
    expect(footPos.x).toBeCloseTo(anchor.x, 5);
    expect(footPos.z).toBeCloseTo(anchor.z, 5);

    rig.dispose();
  });

  it('orients palm smoothly within ROM, resolves pairwise clearance, and computes curve helpers', () => {
    const a = buildStandardRig('actor_a');
    const b = buildStandardRig('actor_b');

    const handBefore = a.bones.LeftHand!.quaternion.clone();
    orientPalmToward(a, 'left', new THREE.Vector3(0, 0, 1), 0.5);
    expect(a.bones.LeftHand!.quaternion.angleTo(handBefore)).toBeGreaterThan(0.05);

    a.root.position.set(0, 0, 0);
    b.root.position.set(0.2, 0, 0);
    resolvePairwiseClearance(a, b, 0.8);
    expect(Math.hypot(b.root.position.x - a.root.position.x, b.root.position.z - a.root.position.z)).toBeCloseTo(0.8, 5);

    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(2)).toBe(1);

    expect(dampAlpha(10, 0)).toBe(0);
    expect(dampAlpha(10, 0.1)).toBeCloseTo(1 - Math.exp(-1), 6);

    a.dispose();
    b.dispose();
  });
});
