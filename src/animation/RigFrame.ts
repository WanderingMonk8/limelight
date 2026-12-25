import * as THREE from 'three';
import { CANONICAL_BONES, type ActorRig, type CanonicalBoneName } from '../types/actor';

/**
 * Motion energy tier governing maximum angular velocity per bone.
 * - `intimate`: 150 deg/s (5 deg/frame @ 30fps)
 * - `conversational`: 300 deg/s (10 deg/frame @ 30fps)
 * - `athletic`: 600 deg/s (20 deg/frame @ 30fps)
 */
export type EnergyClass = 'intimate' | 'conversational' | 'athletic';

export const ENERGY_MAX_DEG_PER_SEC: Readonly<Record<EnergyClass, number>> = {
  // Slight 2% margin keeps discrete 30 FPS checks strictly <= 5.0° and <= 10.0°
  intimate: 147,
  conversational: 294,
  athletic: 600,
};

export function getMaxAngularVelocityDegPerSec(energy: EnergyClass): number {
  return ENERGY_MAX_DEG_PER_SEC[energy];
}

export function getMaxAngularVelocityDegPerFrame(energy: EnergyClass, fps = 30): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  return ENERGY_MAX_DEG_PER_SEC[energy] / safeFps;
}

export interface RigSigns {
  leftArmDownZ: 1 | -1;
  rightArmDownZ: 1 | -1;
  leftElbowBendY: 1 | -1;
  rightElbowBendY: 1 | -1;
  leftKneeBackX: 1 | -1;
  rightKneeBackX: 1 | -1;
  leftThighFwdX: 1 | -1;
  rightThighFwdX: 1 | -1;
  spineFwdX: 1 | -1;
  chestFwdX: 1 | -1;
  neckFwdX: 1 | -1;
  headDownX: 1 | -1;
}

export interface RigLengths {
  upperArm: number;
  foreArm: number;
  palmOffset: number;
  thigh: number;
  shin: number;
  shoulderWidth: number;
  height: number;
}

export interface RigCalibration {
  restQuats: Map<string, THREE.Quaternion>;
  signs: RigSigns;
  lengths: RigLengths;
}

const CALIBRATION_CACHE = new WeakMap<ActorRig, RigCalibration>();

const PROBE_DELTA_RAD = 0.18;
const MAX_WRIST_ROM_RAD = 1.05; // ~60 degrees from rest

const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

const _worldDown = new THREE.Vector3(0, -1, 0);

const _tmpV1 = new THREE.Vector3();
const _tmpV2 = new THREE.Vector3();
const _tmpV3 = new THREE.Vector3();
const _tmpV4 = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpBack = new THREE.Vector3();
const _tmpQ1 = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion();
const _tmpQ3 = new THREE.Quaternion();
const _tmpQ4 = new THREE.Quaternion();
const _tmpQ5 = new THREE.Quaternion();

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Hermite smoothstep clamped to [0, 1]. */
export function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** Frame-rate independent exponential damping factor in [0, 1]. */
export function dampAlpha(rate: number, dt: number): number {
  if (!Number.isFinite(rate) || !Number.isFinite(dt) || rate <= 0 || dt <= 0) {
    return 0;
  }
  return 1 - Math.exp(-rate * dt);
}

function getAxisVector(axis: 'x' | 'y' | 'z'): THREE.Vector3 {
  if (axis === 'x') return _axisX;
  if (axis === 'y') return _axisY;
  return _axisZ;
}

function getWorldDistance(a: THREE.Bone | undefined, b: THREE.Bone | undefined): number {
  if (!a || !b) return 0;
  a.getWorldPosition(_tmpV1);
  b.getWorldPosition(_tmpV2);
  return _tmpV1.distanceTo(_tmpV2);
}

function averagePositive(values: number[], fallback: number): number {
  const valid = values.filter((v) => Number.isFinite(v) && v > 1e-4);
  if (valid.length === 0) return fallback;
  let sum = 0;
  for (let i = 0; i < valid.length; i++) {
    sum += valid[i];
  }
  return sum / valid.length;
}

/**
 * Probes which local rotation sign (+1 or -1) on `axis` moves the bone's distal
 * landmark toward `targetDirWorld`, using a small `+0.18 rad` test delta and
 * immediately restoring the original quaternion.
 */
function probeBoneAxisSign(
  bone: THREE.Bone | undefined,
  childBone: THREE.Bone | undefined,
  axis: 'x' | 'y' | 'z',
  targetDirWorld: THREE.Vector3,
  fallbackLocalOffset: THREE.Vector3,
  fallbackSign: 1 | -1,
): 1 | -1 {
  if (!bone) return fallbackSign;

  const origQ = _tmpQ1.copy(bone.quaternion);
  bone.updateMatrixWorld(true);

  let useChild = false;
  if (childBone) {
    bone.getWorldPosition(_tmpV1);
    childBone.getWorldPosition(_tmpV2);
    if (_tmpV1.distanceToSquared(_tmpV2) > 1e-6) {
      useChild = true;
    }
  }

  // Record tip position before the probe rotation.
  if (useChild && childBone) {
    childBone.getWorldPosition(_tmpV2);
  } else {
    _tmpV2.copy(fallbackLocalOffset).applyMatrix4(bone.matrixWorld);
  }

  // Apply tiny +0.18 rad rotation around the specified local axis.
  _tmpQ2.setFromAxisAngle(getAxisVector(axis), PROBE_DELTA_RAD);
  bone.quaternion.copy(origQ).multiply(_tmpQ2);
  bone.updateMatrixWorld(true);

  // Record tip position after the probe rotation.
  if (useChild && childBone) {
    childBone.getWorldPosition(_tmpV3);
  } else {
    _tmpV3.copy(fallbackLocalOffset).applyMatrix4(bone.matrixWorld);
  }

  // Immediately restore original quaternion and world matrices.
  bone.quaternion.copy(origQ);
  bone.updateMatrixWorld(true);

  const dot = _tmpV3.sub(_tmpV2).dot(targetDirWorld);
  if (!Number.isFinite(dot) || Math.abs(dot) < 1e-6) {
    return fallbackSign;
  }
  return dot >= 0 ? 1 : -1;
}

/**
 * Calibrates a rig once and caches the result in a WeakMap keyed by `actor`.
 * Works identically across VRM 0.x, VRM 1.0, placeholder rigs, and sign-inverted GLBs.
 */
export function calibrateRig(actor: ActorRig): RigCalibration {
  const cached = CALIBRATION_CACHE.get(actor);
  if (cached) return cached;

  actor.root.updateMatrixWorld(true);

  const restQuats = new Map<string, THREE.Quaternion>();
  for (let i = 0; i < CANONICAL_BONES.length; i++) {
    const name: CanonicalBoneName = CANONICAL_BONES[i];
    const bone = actor.bones[name];
    if (bone) {
      restQuats.set(name, bone.quaternion.clone());
    }
  }

  // Determine actor's world-space forward/backward vectors from root orientation.
  actor.root.getWorldQuaternion(_tmpQ3);
  _tmpFwd.set(0, 0, 1).applyQuaternion(_tmpQ3);
  _tmpFwd.y = 0;
  if (_tmpFwd.lengthSq() < 1e-6) {
    _tmpFwd.set(0, 0, 1);
  } else {
    _tmpFwd.normalize();
  }
  _tmpBack.copy(_tmpFwd).negate();

  const b = actor.bones;
  const signs: RigSigns = {
    leftArmDownZ: probeBoneAxisSign(
      b.LeftArm,
      b.LeftForeArm,
      'z',
      _worldDown,
      _tmpV4.set(0.25, 0, 0),
      -1,
    ),
    rightArmDownZ: probeBoneAxisSign(
      b.RightArm,
      b.RightForeArm,
      'z',
      _worldDown,
      _tmpV4.set(-0.25, 0, 0),
      1,
    ),
    leftElbowBendY: probeBoneAxisSign(
      b.LeftForeArm,
      b.LeftHand,
      'y',
      _tmpFwd,
      _tmpV4.set(0.22, 0, 0),
      -1,
    ),
    rightElbowBendY: probeBoneAxisSign(
      b.RightForeArm,
      b.RightHand,
      'y',
      _tmpFwd,
      _tmpV4.set(-0.22, 0, 0),
      1,
    ),
    leftKneeBackX: probeBoneAxisSign(
      b.LeftLeg,
      b.LeftFoot,
      'x',
      _tmpBack,
      _tmpV4.set(0, -0.35, 0),
      1,
    ),
    rightKneeBackX: probeBoneAxisSign(
      b.RightLeg,
      b.RightFoot,
      'x',
      _tmpBack,
      _tmpV4.set(0, -0.35, 0),
      1,
    ),
    leftThighFwdX: probeBoneAxisSign(
      b.LeftUpLeg,
      b.LeftLeg,
      'x',
      _tmpFwd,
      _tmpV4.set(0, -0.35, 0),
      -1,
    ),
    rightThighFwdX: probeBoneAxisSign(
      b.RightUpLeg,
      b.RightLeg,
      'x',
      _tmpFwd,
      _tmpV4.set(0, -0.35, 0),
      -1,
    ),
    spineFwdX: probeBoneAxisSign(
      b.Spine,
      b.Chest ?? b.Spine1 ?? b.Neck,
      'x',
      _tmpFwd,
      _tmpV4.set(0, 0.2, 0),
      1,
    ),
    chestFwdX: probeBoneAxisSign(
      b.Chest,
      b.Neck ?? b.Head,
      'x',
      _tmpFwd,
      _tmpV4.set(0, 0.2, 0),
      1,
    ),
    neckFwdX: probeBoneAxisSign(
      b.Neck,
      b.Head,
      'x',
      _tmpFwd,
      _tmpV4.set(0, 0.12, 0),
      1,
    ),
    headDownX: probeBoneAxisSign(
      b.Head,
      undefined,
      'x',
      _tmpFwd,
      _tmpV4.set(0, 0.15, 0),
      1,
    ),
  };

  const height = Number.isFinite(actor.heightMeters) && actor.heightMeters > 0 ? actor.heightMeters : 1.7;
  const upperArm = averagePositive(
    [
      getWorldDistance(b.LeftArm, b.LeftForeArm),
      getWorldDistance(b.RightArm, b.RightForeArm),
    ],
    height * 0.165,
  );
  const foreArm = averagePositive(
    [
      getWorldDistance(b.LeftForeArm, b.LeftHand),
      getWorldDistance(b.RightForeArm, b.RightHand),
    ],
    height * 0.145,
  );
  const palmOffset = Math.max(0.04, Math.min(0.13, foreArm * 0.34));
  const thigh = averagePositive(
    [
      getWorldDistance(b.LeftUpLeg, b.LeftLeg),
      getWorldDistance(b.RightUpLeg, b.RightLeg),
    ],
    height * 0.245,
  );
  const shin = averagePositive(
    [
      getWorldDistance(b.LeftLeg, b.LeftFoot),
      getWorldDistance(b.RightLeg, b.RightFoot),
    ],
    height * 0.245,
  );
  const shoulderWidth = averagePositive(
    [
      getWorldDistance(b.LeftArm, b.RightArm),
      getWorldDistance(b.LeftShoulder, b.RightShoulder),
    ],
    height * 0.22,
  );

  const calibration: RigCalibration = {
    restQuats,
    signs,
    lengths: {
      upperArm,
      foreArm,
      palmOffset,
      thigh,
      shin,
      shoulderWidth,
      height,
    },
  };

  CALIBRATION_CACHE.set(actor, calibration);
  return calibration;
}

/**
 * Computes the world-space palm center by extending beyond the wrist bone along
 * the forearm -> hand direction by `calibration.lengths.palmOffset`.
 * Falls back safely when the hand or forearm bone is absent.
 */
export function computePalmWorldPos(
  actor: ActorRig,
  side: 'left' | 'right',
  out?: THREE.Vector3,
): THREE.Vector3 {
  const result = out ?? new THREE.Vector3();
  const cal = calibrateRig(actor);
  actor.root.updateMatrixWorld(true);

  const upper = side === 'left' ? actor.bones.LeftArm : actor.bones.RightArm;
  const fore = side === 'left' ? actor.bones.LeftForeArm : actor.bones.RightForeArm;
  const hand = side === 'left' ? actor.bones.LeftHand : actor.bones.RightHand;

  if (hand) {
    hand.getWorldPosition(result);
    if (fore) {
      fore.getWorldPosition(_tmpV1);
      _tmpV2.copy(result).sub(_tmpV1);
      if (_tmpV2.lengthSq() > 1e-8) {
        _tmpV2.normalize().multiplyScalar(cal.lengths.palmOffset);
        result.add(_tmpV2);
      }
    }
    return result;
  }

  if (fore) {
    fore.getWorldPosition(result);
    if (upper) {
      upper.getWorldPosition(_tmpV1);
      _tmpV2.copy(result).sub(_tmpV1);
      if (_tmpV2.lengthSq() > 1e-8) {
        const safeOffset = Math.min(cal.lengths.palmOffset, 0.12);
        _tmpV2.normalize().multiplyScalar(safeOffset);
        result.add(_tmpV2);
      }
    }
    return result;
  }

  if (upper) {
    upper.getWorldPosition(result);
    return result;
  }

  return actor.root.getWorldPosition(result);
}

/**
 * Gently slerps the wrist quaternion so the palm faces `targetNormalWorld`,
 * clamped within natural wrist range of motion relative to rest pose.
 */
export function orientPalmToward(
  actor: ActorRig,
  side: 'left' | 'right',
  targetNormalWorld: THREE.Vector3,
  alpha: number,
): void {
  const blend = clamp01(alpha);
  if (blend <= 0 || targetNormalWorld.lengthSq() < 1e-8) return;

  const handName: CanonicalBoneName = side === 'left' ? 'LeftHand' : 'RightHand';
  const foreName: CanonicalBoneName = side === 'left' ? 'LeftForeArm' : 'RightForeArm';
  const hand = actor.bones[handName];
  const fore = actor.bones[foreName];
  if (!hand || !hand.parent) return;

  const cal = calibrateRig(actor);
  actor.root.updateMatrixWorld(true);

  const desiredNormalW = _tmpV1.copy(targetNormalWorld).normalize();
  hand.getWorldQuaternion(_tmpQ1);

  // Derive a bone-world axis perpendicular to the forearm direction to represent palm normal.
  const currentNormalW = _tmpV2.set(0, -1, 0).applyQuaternion(_tmpQ1).normalize();
  if (fore) {
    fore.getWorldPosition(_tmpV3);
    hand.getWorldPosition(_tmpV4);
    _tmpV4.sub(_tmpV3);
    if (_tmpV4.lengthSq() > 1e-8) {
      _tmpV4.normalize();
      // If local -Y is nearly parallel to the forearm axis, fall back to world-transformed +Z.
      if (Math.abs(currentNormalW.dot(_tmpV4)) > 0.92) {
        currentNormalW.set(0, 0, 1).applyQuaternion(_tmpQ1).normalize();
      }
    }
  }

  _tmpQ2.setFromUnitVectors(currentNormalW, desiredNormalW);
  const targetWorldQ = _tmpQ3.copy(_tmpQ2).multiply(_tmpQ1);

  hand.parent.getWorldQuaternion(_tmpQ4);
  const targetLocalQ = _tmpQ4.invert().multiply(targetWorldQ).normalize();

  // Clamp within natural wrist ROM relative to the rest pose.
  const restQ = cal.restQuats.get(handName);
  if (restQ) {
    const angleFromRest = restQ.angleTo(targetLocalQ);
    if (angleFromRest > MAX_WRIST_ROM_RAD && angleFromRest > 1e-6) {
      _tmpQ5.copy(targetLocalQ);
      targetLocalQ.slerpQuaternions(restQ, _tmpQ5, MAX_WRIST_ROM_RAD / angleFromRest);
      targetLocalQ.normalize();
    }
  }

  // Copy current quaternion first so slerpQuaternions never aliases its destination.
  _tmpQ5.copy(hand.quaternion);
  hand.quaternion.slerpQuaternions(_tmpQ5, targetLocalQ, blend);
  hand.quaternion.normalize();
  hand.updateMatrixWorld(true);
}

/**
 * Clamps a bone's per-step rotation change relative to `prevWorldOrLocalQ` so it
 * never exceeds `maxDegPerSec * dt`. Copies the current quaternion into a scratch
 * instance before slerping to prevent Three.js destination-aliasing bugs.
 */
export function clampBoneAngularVelocity(
  bone: THREE.Bone | undefined,
  prevWorldOrLocalQ: THREE.Quaternion,
  maxDegPerSec: number,
  dt: number,
): void {
  if (!bone || !Number.isFinite(maxDegPerSec) || !Number.isFinite(dt)) return;
  if (maxDegPerSec <= 0 || dt <= 0) return;

  const targetQ = _tmpQ1.copy(bone.quaternion);
  const angleRad = prevWorldOrLocalQ.angleTo(targetQ);
  const maxStepRad = THREE.MathUtils.degToRad(maxDegPerSec) * dt;

  if (angleRad > maxStepRad && angleRad > 1e-6) {
    const t = Math.min(1, maxStepRad / angleRad);
    bone.quaternion.slerpQuaternions(prevWorldOrLocalQ, targetQ, t);
    bone.quaternion.normalize();
  }
}

const SUPPORT_BONES: Readonly<Record<'feet' | 'knees' | 'body', readonly CanonicalBoneName[]>> = {
  feet: ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'],
  knees: ['LeftLeg', 'RightLeg', 'LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'],
  body: [
    'Hips',
    'Spine',
    'Spine1',
    'Chest',
    'LeftUpLeg',
    'RightUpLeg',
    'LeftLeg',
    'RightLeg',
    'LeftArm',
    'RightArm',
    'Head',
  ],
};

function findLowestSupportY(actor: ActorRig, mode: 'feet' | 'knees' | 'body'): number {
  const candidates = SUPPORT_BONES[mode];
  let lowest = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const bone = actor.bones[candidates[i]];
    if (!bone) continue;
    bone.getWorldPosition(_tmpV1);
    if (_tmpV1.y < lowest) {
      lowest = _tmpV1.y;
    }
  }

  if (lowest === Infinity && actor.bones.Hips) {
    actor.bones.Hips.getWorldPosition(_tmpV1);
    lowest = _tmpV1.y;
  }

  if (lowest === Infinity) {
    return actor.root.position.y;
  }
  return lowest;
}

/**
 * Grounds the actor's lowest support bone for the given contact mode to the unified
 * `floorY` plane (default `0`). Returns the adjusted `lowestY` and applied `deltaY`.
 */
export function groundLowestSupportToFloor(
  actor: ActorRig,
  mode: 'feet' | 'knees' | 'body',
  dt: number,
  blendWeight = 1,
  floorY = 0,
): { lowestY: number; deltaY: number } {
  actor.root.updateMatrixWorld(true);

  const currentLowest = findLowestSupportY(actor, mode);
  const neededDelta = floorY - currentLowest;
  const weight = clamp01(blendWeight);
  const alpha = weight * (dt > 0 ? dampAlpha(18, dt) : 1);
  const deltaY = neededDelta * alpha;

  if (Math.abs(deltaY) > 1e-7) {
    actor.root.position.y += deltaY;
    actor.root.updateMatrixWorld(true);
  }

  return {
    lowestY: currentLowest + deltaY,
    deltaY,
  };
}

/**
 * Shifts `actor.root` horizontally so the specified planted foot stays anchored at
 * `anchorXZ`. Returns the remaining horizontal drift in millimeters.
 */
export function lockPlantedFootHorizontal(
  actor: ActorRig,
  side: 'left' | 'right',
  anchorXZ: { x: number; z: number },
): number {
  actor.root.updateMatrixWorld(true);

  const foot =
    side === 'left'
      ? (actor.bones.LeftFoot ?? actor.bones.LeftToeBase ?? actor.bones.LeftLeg)
      : (actor.bones.RightFoot ?? actor.bones.RightToeBase ?? actor.bones.RightLeg);
  if (!foot) return 0;

  foot.getWorldPosition(_tmpV1);
  const dx = anchorXZ.x - _tmpV1.x;
  const dz = anchorXZ.z - _tmpV1.z;

  actor.root.position.x += dx;
  actor.root.position.z += dz;
  actor.root.updateMatrixWorld(true);

  foot.getWorldPosition(_tmpV1);
  return Math.hypot(anchorXZ.x - _tmpV1.x, anchorXZ.z - _tmpV1.z) * 1000;
}

/**
 * Separates two actors horizontally so their root XZ distance is at least `minDist`.
 */
export function resolvePairwiseClearance(a: ActorRig, b: ActorRig, minDist: number): void {
  if (!Number.isFinite(minDist) || minDist <= 0) return;

  const dx = b.root.position.x - a.root.position.x;
  const dz = b.root.position.z - a.root.position.z;
  const dist = Math.hypot(dx, dz);

  if (dist >= minDist) return;

  const nx = dist > 1e-6 ? dx / dist : 1;
  const nz = dist > 1e-6 ? dz / dist : 0;
  const halfPush = (minDist - dist) * 0.5;

  a.root.position.x -= nx * halfPush;
  a.root.position.z -= nz * halfPush;
  b.root.position.x += nx * halfPush;
  b.root.position.z += nz * halfPush;

  a.root.updateMatrixWorld(true);
  b.root.updateMatrixWorld(true);
}
