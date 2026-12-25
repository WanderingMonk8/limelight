import * as THREE from 'three';
import type { ActorRig } from '../types/actor';

export type LimbId = 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface TwoBoneLimbResult {
  clampedDistance: number;
  maxReach: number;
  wasClamped: boolean;
  midJointTarget: THREE.Vector3;
}

const _upperPos = new THREE.Vector3();
const _midPos = new THREE.Vector3();
const _endPos = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _toPole = new THREE.Vector3();
const _bendAxis = new THREE.Vector3();
const _perpDir = new THREE.Vector3();
const _desiredMidPos = new THREE.Vector3();
const _curDir = new THREE.Vector3();
const _wantDir = new THREE.Vector3();
const _deltaQ = new THREE.Quaternion();
const _parentWorldQ = new THREE.Quaternion();
const _boneWorldQ = new THREE.Quaternion();

/**
 * Computes the analytical mid-joint (elbow or knee) world position using the
 * law of cosines inside the plane defined by `(upperPos, targetPos, poleHint)`.
 *
 * Guarantee: the mid-joint ALWAYS bends toward `poleHint`, making backward
 * elbows or reverse knees mathematically impossible.
 */
export function computeAnalyticalMidJoint(
  upperPos: THREE.Vector3,
  targetPos: THREE.Vector3,
  poleHint: THREE.Vector3,
  lenUpper: number,
  lenLower: number,
): TwoBoneLimbResult {
  const maxReach = Math.max(0.01, (lenUpper + lenLower) * 0.97);
  const minReach = Math.max(0.02, Math.abs(lenUpper - lenLower) + 0.02);

  _toTarget.subVectors(targetPos, upperPos);
  const rawDist = _toTarget.length();
  const clampedDistance = Math.max(minReach, Math.min(maxReach, rawDist));
  const wasClamped = rawDist > maxReach || rawDist < minReach;

  const dir = rawDist > 1e-5 ? _toTarget.divideScalar(rawDist) : new THREE.Vector3(0, -1, 0);

  // Law of cosines for distance along shoulder->target axis to elbow/knee projection
  const cosAngle =
    (lenUpper * lenUpper + clampedDistance * clampedDistance - lenLower * lenLower) /
    (2 * Math.max(1e-5, lenUpper) * clampedDistance);
  const clampedCos = Math.max(-1, Math.min(1, cosAngle));
  const projDist = lenUpper * clampedCos;
  const height = lenUpper * Math.sqrt(Math.max(0, 1 - clampedCos * clampedCos));

  // Project poleHint onto plane perpendicular to `dir`
  _toPole.subVectors(poleHint, upperPos);
  const poleDot = _toPole.dot(dir);
  _perpDir.copy(_toPole).addScaledVector(dir, -poleDot);
  if (_perpDir.lengthSq() < 1e-6) {
    // Fallback axis if poleHint is collinear with target axis
    _bendAxis.set(0, 1, 0).cross(dir);
    if (_bendAxis.lengthSq() < 1e-6) _bendAxis.set(1, 0, 0).cross(dir);
    _perpDir.copy(_bendAxis);
  }
  _perpDir.normalize();

  const midJointTarget = new THREE.Vector3()
    .copy(upperPos)
    .addScaledVector(dir, projDist)
    .addScaledVector(_perpDir, height);

  return {
    clampedDistance,
    maxReach,
    wasClamped,
    midJointTarget,
  };
}

function aimBoneSegmentWorld(
  joint: THREE.Bone,
  child: THREE.Bone,
  desiredChildWorldPos: THREE.Vector3,
  blend: number,
): void {
  if (!joint.parent) return;
  joint.getWorldPosition(_upperPos);
  child.getWorldPosition(_endPos);
  _curDir.subVectors(_endPos, _upperPos);
  _wantDir.subVectors(desiredChildWorldPos, _upperPos);
  if (_curDir.lengthSq() < 1e-6 || _wantDir.lengthSq() < 1e-6) return;
  _curDir.normalize();
  _wantDir.normalize();

  _deltaQ.setFromUnitVectors(_curDir, _wantDir);
  if (blend < 0.999) {
    _deltaQ.slerp(new THREE.Quaternion(), 1 - blend);
  }
  joint.parent.getWorldQuaternion(_parentWorldQ);
  joint.getWorldQuaternion(_boneWorldQ);
  joint.quaternion.copy(_parentWorldQ.invert().multiply(_deltaQ.multiply(_boneWorldQ)));
  joint.updateMatrixWorld(true);
}

/**
 * Computes a safe default anatomical pole vector in world space for any limb:
 * - **Arms (`leftArm` / `rightArm`):** elbow points downward & slightly outward/backward.
 * - **Legs (`leftLeg` / `rightLeg`):** knee points straight forward in character facing direction.
 */
export function getDefaultLimbPoleWorld(actor: ActorRig, limb: LimbId): THREE.Vector3 {
  actor.root.updateMatrixWorld(true);
  const yaw = actor.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new THREE.Vector3(0, 1, 0);
  const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));

  const joint =
    limb === 'leftArm'
      ? actor.bones.LeftArm
      : limb === 'rightArm'
        ? actor.bones.RightArm
        : limb === 'leftLeg'
          ? actor.bones.LeftUpLeg
          : actor.bones.RightUpLeg;

  const base = new THREE.Vector3();
  if (joint) {
    joint.getWorldPosition(base);
  } else {
    base.copy(actor.root.position).addScaledVector(up, actor.heightMeters * 0.6);
  }

  if (limb === 'leftArm') {
    // Left elbow bends outward (+left), down, and slightly back
    return base
      .addScaledVector(left, 0.35 * scale)
      .addScaledVector(up, -0.35 * scale)
      .addScaledVector(fwd, -0.18 * scale);
  }
  if (limb === 'rightArm') {
    // Right elbow bends outward (-left), down, and slightly back
    return base
      .addScaledVector(left, -0.35 * scale)
      .addScaledVector(up, -0.35 * scale)
      .addScaledVector(fwd, -0.18 * scale);
  }
  // Legs: knee pole ALWAYS points forward along character facing (+fwd)
  const sideSign = limb === 'leftLeg' ? 0.06 : -0.06;
  return base
    .addScaledVector(fwd, 0.55 * scale)
    .addScaledVector(left, sideSign * scale)
    .addScaledVector(up, -0.1 * scale);
}

/**
 * Solves analytical 2-bone IK for either an arm (`upperArm -> foreArm -> hand`)
 * or a leg (`upLeg -> leg -> foot`) using an explicit pole vector (elbow or knee hint).
 */
export function solveLimbTwoBoneIK(
  actor: ActorRig,
  limb: LimbId,
  targetWorldPos: THREE.Vector3,
  options: { poleWorldPos?: THREE.Vector3; blend?: number } = {},
): TwoBoneLimbResult | null {
  const upper =
    limb === 'leftArm'
      ? actor.bones.LeftArm
      : limb === 'rightArm'
        ? actor.bones.RightArm
        : limb === 'leftLeg'
          ? actor.bones.LeftUpLeg
          : actor.bones.RightUpLeg;
  const mid =
    limb === 'leftArm'
      ? actor.bones.LeftForeArm
      : limb === 'rightArm'
        ? actor.bones.RightForeArm
        : limb === 'leftLeg'
          ? actor.bones.LeftLeg
          : actor.bones.RightLeg;
  const end =
    limb === 'leftArm'
      ? actor.bones.LeftHand
      : limb === 'rightArm'
        ? actor.bones.RightHand
        : limb === 'leftLeg'
          ? actor.bones.LeftFoot
          : actor.bones.RightFoot;

  if (!upper || !mid || !end) return null;

  const blend = Math.max(0, Math.min(1, options.blend ?? 0.85));
  if (blend < 0.01) return null;

  actor.root.updateMatrixWorld(true);
  upper.getWorldPosition(_upperPos);
  mid.getWorldPosition(_midPos);
  end.getWorldPosition(_endPos);

  const lenUpper = _upperPos.distanceTo(_midPos);
  const lenLower = _midPos.distanceTo(_endPos);
  if (lenUpper < 1e-4 || lenLower < 1e-4) return null;

  const pole = options.poleWorldPos ?? getDefaultLimbPoleWorld(actor, limb);
  const result = computeAnalyticalMidJoint(_upperPos, targetWorldPos, pole, lenUpper, lenLower);
  _desiredMidPos.copy(result.midJointTarget);

  // 1) Aim upper bone (shoulder->elbow or hip->knee) toward analytical mid-joint
  aimBoneSegmentWorld(upper, mid, _desiredMidPos, blend);
  // 2) Aim lower bone (elbow->wrist or knee->ankle) toward target
  aimBoneSegmentWorld(mid, end, targetWorldPos, blend);

  return result;
}
