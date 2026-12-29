import * as THREE from 'three';
import type { ActorRig, CanonicalBoneName } from '../types/actor';
import type { BodyMorphWeights } from './BodyMorphBaker';

const EMBEDDED_BODY_MORPH_KEYS = new Set<string>([
  'build_slim',
  'build_heavy',
  'muscle_tone',
  'shoulder_width',
  'chest_size',
  'breast_size',
  'breast_firmness',
  'breast_spacing',
  'breast_shape',
  'waist_width',
  'stomach_size',
  'stomach_firmness',
  'hip_width',
  'buttock_size',
  'buttock_firmness',
  'buttock_shape',
  'torso_ratio',
]);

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
  const m = (k: keyof BodyMorphWeights, maxAbs = 1) =>
    clamp(bodyMorphs[k] ?? 0, -1, maxAbs);

  // 1. Live glTF shape-key morph target driving (e.g. MPFB2 / Blender base models with embedded BodyMorphWeights)
  const drivenMorphKeys = new Set<keyof BodyMorphWeights>();
  actor.model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    for (const key of Object.keys(mesh.morphTargetDictionary)) {
      const lower = key.toLowerCase();
      if (EMBEDDED_BODY_MORPH_KEYS.has(lower)) {
        const k = lower as keyof BodyMorphWeights;
        const idx = mesh.morphTargetDictionary[key];
        const minVal =
          k === 'chest_size' || k === 'breast_size'
            ? 0.0
            : k === 'buttock_size'
              ? -0.5
              : -1.0;
        const maxVal =
          k === 'chest_size' || k === 'breast_size' || k === 'buttock_size'
            ? 2.0
            : k === 'stomach_size'
              ? 1.5
              : 1.0;
        mesh.morphTargetInfluences[idx] = clamp(m(k, maxVal), minVal, maxVal);
        drivenMorphKeys.add(k);
      }
    }
  });

  // Skip bone-level scaling for keys already deformed directly by real mesh morph targets
  const bm = (k: keyof BodyMorphWeights, maxAbs = 1) =>
    drivenMorphKeys.has(k) ? 0 : m(k, maxAbs);

  const chestSize = bm('chest_size', 2.0);
  const overall = clamp(
    1 + bm('build_heavy') * 0.16 - bm('build_slim') * 0.12 + bm('muscle_tone') * 0.06,
    0.76,
    1.32,
  );
  const hipX = clamp(overall * (1 + bm('hip_width') * 0.24), 0.72, 1.48);
  const hipZ = clamp(overall * (1 + bm('hip_width') * 0.16), 0.74, 1.42);
  const waistX = clamp(overall * (1 + bm('waist_width') * 0.22), 0.68, 1.4);
  const waistZ = clamp(overall * (1 + bm('waist_width') * 0.16), 0.7, 1.35);

  // Detect dedicated VRoid/Blender bust secondary bones (e.g. J_Sec_L_Bust1, J_Sec_R_Bust1)
  const bustBones = actor.secondaryBones.filter((b) =>
    /bust|breast|boob|chest_sub|j_sec_[lr]_bust/i.test(b.name),
  );
  const hasBustBones = bustBones.length > 0;

  // When dedicated bust bones exist, keep the ribcage natural & drive bust bones directly
  const chestX = clamp(
    overall * (1 + bm('shoulder_width') * 0.18 + (hasBustBones ? 0 : chestSize * 0.1)),
    0.75,
    1.48,
  );
  const chestZ = clamp(
    overall * (1 + (hasBustBones ? chestSize * 0.06 : chestSize * 0.34)),
    0.75,
    1.85,
  );
  const torsoY = clamp(1 + bm('torso_ratio') * 0.12, 0.85, 1.15);
  const legY = clamp(1 - bm('torso_ratio') * 0.08, 0.88, 1.14);
  const legThick = clamp(overall * (1 + bm('hip_width') * 0.1), 0.75, 1.38);

  const bones = actor.bones;

  // Apply non-uniform proportions down the canonical body chain
  setScaled(bones.Hips, hipX, 1, hipZ);
  setScaled(bones.Spine, waistX / hipX, torsoY, waistZ / hipZ);
  setScaled(bones.Chest, chestX / waistX, 1, chestZ / waistZ);

  // Scale dedicated bust/breast secondary bones directly (natural volume without widening back)
  if (hasBustBones) {
    const bustScaleXY = clamp(1 + chestSize * 0.42, 0.55, 2.05);
    const bustScaleZ = clamp(1 + chestSize * 0.58, 0.55, 2.35);
    for (const bustBone of bustBones) {
      setScaled(bustBone, bustScaleXY, bustScaleXY, bustScaleZ);
    }
  }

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
  for (const bone of actor.secondaryBones) {
    if (bone.userData.__limelightRestScale) {
      bone.scale.copy(bone.userData.__limelightRestScale as THREE.Vector3);
    }
  }
  // Also reset any embedded BodyMorphWeights shape-key influences back to 0
  actor.model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    for (const key of Object.keys(mesh.morphTargetDictionary)) {
      const lower = key.toLowerCase();
      if (EMBEDDED_BODY_MORPH_KEYS.has(lower)) {
        mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]] = 0;
      }
    }
  });
  actor.root.scale.setScalar(1);
  actor.root.updateMatrixWorld(true);
}

export type { CanonicalBoneName };
