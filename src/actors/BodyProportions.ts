import * as THREE from 'three';
import type { ActorRig, CanonicalBoneName } from '../types/actor';
import type { BodyMorphWeights } from './BodyMorphBaker';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getRestScale(bone: THREE.Bone): THREE.Vector3 {
  if (!bone.userData.__limelightRestScale) {
    bone.userData.__limelightRestScale = bone.scale.clone();
  }
  return bone.userData.__limelightRestScale as THREE.Vector3;
}

function setScaled(bone: THREE.Bone | undefined, sx: number, sy: number, sz: number): void {
  if (!bone) return;
  const rest = getRestScale(bone);
  bone.scale.set(rest.x * sx, rest.y * sy, rest.z * sz);
}

/**
 * Applies live bone-level body proportion scaling to *any* loaded `.vrm` or `.glb` actor
 * (even raw VRoid Studio exports without embedded `bodyMorphs` blendshapes).
 *
 * Compensates child bones (`Head`, `Hands`, `Feet`) inversely so faces, hands, and feet
 * never stretch or squash unnaturally.
 */
export function applyBodyProportionsToActor(
  actor: ActorRig,
  bodyMorphs: BodyMorphWeights,
  heightMeters?: number,
): void {
  const m = (k: keyof BodyMorphWeights) => clamp(bodyMorphs[k] ?? 0, -1, 1);

  const overall = clamp(
    1 + m('build_heavy') * 0.16 - m('build_slim') * 0.12 + m('muscle_tone') * 0.06,
    0.76,
    1.32,
  );
  const hipX = clamp(overall * (1 + m('hip_width') * 0.22), 0.72, 1.42);
  const hipZ = clamp(overall * (1 + m('hip_width') * 0.14), 0.74, 1.36);
  const waistX = clamp(overall * (1 + m('waist_width') * 0.2), 0.7, 1.38);
  const waistZ = clamp(overall * (1 + m('waist_width') * 0.14), 0.72, 1.32);
  const chestX = clamp(
    overall * (1 + m('shoulder_width') * 0.16 + m('chest_size') * 0.08),
    0.75,
    1.42,
  );
  const chestZ = clamp(overall * (1 + m('chest_size') * 0.22), 0.75, 1.45);
  const torsoY = clamp(1 + m('torso_ratio') * 0.12, 0.85, 1.15);
  const legY = clamp(1 - m('torso_ratio') * 0.08, 0.88, 1.14);
  const legThick = clamp(overall * (1 + m('hip_width') * 0.1), 0.75, 1.35);

  const bones = actor.bones;

  // Apply non-uniform proportions down the canonical body chain
  setScaled(bones.Hips, hipX, 1, hipZ);
  setScaled(bones.Spine, waistX / hipX, torsoY, waistZ / hipZ);
  setScaled(bones.Chest, chestX / waistX, 1, chestZ / waistZ);

  // Compensate Neck/Head inversely so the face retains its true aspect ratio
  setScaled(bones.Neck, 1 / chestX, 1 / torsoY, 1 / chestZ);
  setScaled(bones.Head, 1, 1, 1);

  // Arms thicken subtly with muscle/build; hands stay natural size
  const armThick = clamp(overall * (1 + m('muscle_tone') * 0.12), 0.78, 1.35);
  const compensateHand = (hand: THREE.Bone | undefined) => {
    setScaled(hand, 1 / armThick, 1, 1 / armThick);
  };
  setScaled(bones.LeftArm, armThick / chestX, 1, armThick / chestZ);
  setScaled(bones.RightArm, armThick / chestX, 1, armThick / chestZ);
  compensateHand(bones.LeftHand);
  compensateHand(bones.RightHand);

  // Legs adjust length & fullness; feet compensate inversely
  setScaled(bones.LeftUpLeg, legThick / hipX, legY, legThick / hipZ);
  setScaled(bones.RightUpLeg, legThick / hipX, legY, legThick / hipZ);
  setScaled(bones.LeftFoot, 1 / legThick, 1 / legY, 1 / legThick);
  setScaled(bones.RightFoot, 1 / legThick, 1 / legY, 1 / legThick);

  // Uniform overall height scaling
  if (typeof heightMeters === 'number' && Number.isFinite(heightMeters) && actor.heightMeters > 0.1) {
    const hScale = clamp(heightMeters / actor.heightMeters, 0.65, 1.45);
    actor.root.scale.setScalar(hScale);
  }

  actor.root.updateMatrixWorld(true);
}

/**
 * Resets all canonical bone scales back to their original rest values.
 */
export function resetBodyProportions(actor: ActorRig): void {
  for (const bone of Object.values(actor.bones) as Array<THREE.Bone | undefined>) {
    if (bone?.userData.__limelightRestScale) {
      bone.scale.copy(bone.userData.__limelightRestScale as THREE.Vector3);
    }
  }
  actor.root.scale.setScalar(1);
  actor.root.updateMatrixWorld(true);
}

export type { CanonicalBoneName };
