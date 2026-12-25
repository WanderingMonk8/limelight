import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import { solveLimbTwoBoneIK } from './TwoBoneIKSolver';
import {
  calibrateRig,
  clampBoneAngularVelocity,
  dampAlpha,
  getMaxAngularVelocityDegPerSec,
} from '../animation/RigFrame';

export type SpatialActionId =
  | 'wave_at'
  | 'look_at'
  | 'turn_away'
  | 'walk_toward'
  | 'walk_away';

export interface SpatialUpdateOptions {
  /** Leave arm bones untouched when another engine (e.g. ObjectInteractionEngine) owns them. */
  skipArms?: boolean;
}

export interface SpatialChoreographyOptions {
  /** Stop distance for `walk_toward` in meters (default: 0.75). */
  stopDist?: number;
  /** Target distance for `walk_away` in meters (default: 2.2). */
  targetDist?: number;
  /** Walking speed in meters/second (default: 1.35). */
  walkSpeed?: number;
  /** Full stride cycles per second (default: 0.95). */
  cadenceHz?: number;
}

const DEG = Math.PI / 180;
const MAX_NECK_HEAD_YAW = 55 * DEG;
const MAX_NECK_HEAD_PITCH = 20 * DEG;
const COMFORT_NECK_YAW = 42 * DEG;

/**
 * 8-phase biomechanical sagittal-plane walk-cycle keyframes (phase in [0, 1]).
 * - hip: +flexion (thigh swings forward), -extension (thigh swings backward)
 * - knee: +flexion (shin bends backward, NEVER negative)
 * - ankle: +dorsiflexion (toes up), -plantarflexion (push-off down)
 */
const GAIT_HIP_KEYS: Array<[number, number]> = [
  [0.0, 26],
  [0.125, 20],
  [0.25, 4],
  [0.375, -10],
  [0.5, -16],
  [0.625, -4],
  [0.75, 16],
  [0.875, 28],
  [1.0, 26],
];

const GAIT_KNEE_KEYS: Array<[number, number]> = [
  [0.0, 4],
  [0.125, 18],
  [0.25, 8],
  [0.375, 6],
  [0.5, 16],
  [0.625, 42],
  [0.75, 60],
  [0.875, 26],
  [1.0, 4],
];

const GAIT_ANKLE_KEYS: Array<[number, number]> = [
  [0.0, 0],
  [0.125, -8],
  [0.25, 4],
  [0.375, 8],
  [0.5, -14],
  [0.625, -20],
  [0.75, -2],
  [0.875, 2],
  [1.0, 0],
];

function sampleCyclicCurve(keys: Array<[number, number]>, phase01: number): number {
  const t = ((phase01 % 1) + 1) % 1;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / Math.max(1e-5, t1 - t0);
      const s = u * u * (3 - 2 * u);
      return (v0 + (v1 - v0) * s) * DEG;
    }
  }
  return keys[0][1] * DEG;
}

export function normalizeAngleRad(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * dampAlpha(rate, dt);
}

const MAX_TURN_SPEED_RAD = 3.2; // ~183°/s (~6.1°/frame at 30 FPS)

function smoothAngleToward(
  current: number,
  target: number,
  rate: number,
  dt: number,
  maxSpeedRad = MAX_TURN_SPEED_RAD,
): number {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const diff = normalizeAngleRad(target - current);
  const dampedDelta = diff * dampAlpha(rate, safeDt);
  const maxStep = maxSpeedRad * safeDt;
  const clampedDelta = Math.max(-maxStep, Math.min(maxStep, dampedDelta));
  return normalizeAngleRad(current + clampedDelta);
}

const _tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpQuat = new THREE.Quaternion();
const _curDir = new THREE.Vector3();
const _wantDir = new THREE.Vector3();
const _bonePos = new THREE.Vector3();
const _childPos = new THREE.Vector3();
const _partnerHeadPos = new THREE.Vector3();
const _actorHeadPos = new THREE.Vector3();
const _parentWorldQ = new THREE.Quaternion();
const _boneWorldQ = new THREE.Quaternion();
const _deltaQ = new THREE.Quaternion();
const _localTarget = new THREE.Vector3();
const _worldTarget = new THREE.Vector3();
const _localPole = new THREE.Vector3();
const _worldPole = new THREE.Vector3();
const _savedUpperQ = new THREE.Quaternion();
const _savedForeQ = new THREE.Quaternion();
const _savedNeckQ = new THREE.Quaternion();
const _savedHeadQ = new THREE.Quaternion();
const _savedLeftUpLegQ = new THREE.Quaternion();
const _savedLeftLegQ = new THREE.Quaternion();
const _savedRightUpLegQ = new THREE.Quaternion();
const _savedRightLegQ = new THREE.Quaternion();

function slerpBoneEuler(
  bone: THREE.Bone | undefined,
  x: number,
  y: number,
  z: number,
  alpha: number,
): void {
  if (!bone) return;
  _tmpEuler.set(x, y, z, 'XYZ');
  _tmpQuat.setFromEuler(_tmpEuler);
  bone.quaternion.slerp(_tmpQuat, Math.max(0, Math.min(1, alpha)));
}

function aimBoneTowardWorldDir(
  bone: THREE.Bone | undefined,
  childBone: THREE.Bone | undefined,
  desiredWorldDir: THREE.Vector3,
  alpha: number,
): void {
  if (!bone || !childBone || !bone.parent) return;
  bone.getWorldPosition(_bonePos);
  childBone.getWorldPosition(_childPos);
  _curDir.subVectors(_childPos, _bonePos);
  if (_curDir.lengthSq() < 1e-6) return;
  _curDir.normalize();
  _wantDir.copy(desiredWorldDir).normalize();
  _deltaQ.setFromUnitVectors(_curDir, _wantDir);
  if (alpha < 0.999) {
    _deltaQ.slerp(_tmpQuat.identity(), 1 - Math.max(0, Math.min(1, alpha)));
  }
  bone.parent.getWorldQuaternion(_parentWorldQ);
  bone.getWorldQuaternion(_boneWorldQ);
  _boneWorldQ.premultiply(_deltaQ);
  bone.quaternion.copy(_parentWorldQ.invert().multiply(_boneWorldQ));
}

/**
 * Infers a spatial multi-character choreography action from natural RP or stage text.
 */
export function inferSpatialActionFromText(text: string): SpatialActionId | null {
  const s = text.toLowerCase();

  // Check walk_away before walk_toward and turn_away ("turns and walks away" -> walk_away)
  if (
    /\b(walks?\s+away|backs?\s+away|steps?\s+away|heads?\s+away|storms?\s+off|marches?\s+away|retreats?\s+from|leaves?\s+(?:her|him|them)|walks?\s+off)\b/.test(
      s,
    )
  ) {
    return 'walk_away';
  }

  if (
    /\b(walks?\s+(?:toward|towards|over|up\s+to|closer)|approaches?|comes?\s+closer|steps?\s+(?:toward|towards|closer)|heads?\s+(?:toward|towards)|strides?\s+(?:over|toward|towards))\b/.test(
      s,
    )
  ) {
    return 'walk_toward';
  }

  if (
    /\b(turns?\s+away|faces?\s+away|turns?\s+(?:her|his|their)\s+back|pivots?\s+away)\b/.test(s)
  ) {
    return 'turn_away';
  }

  if (/\b(waves?\s+(?:at|to|hello|hi|goodbye|bye|over)|waving\s+(?:at|to)?|\bwaves?\b)\b/.test(s)) {
    return 'wave_at';
  }

  if (
    /\b(looks?\s+(?:at|over\s+at|back\s+at|toward|towards)|gazes?\s+at|glances?\s+(?:at|over\s+at|back\s+at)|stares?\s+at|turns?\s+(?:her|his|their)\s+head\s+(?:toward|towards|to))\b/.test(
      s,
    )
  ) {
    return 'look_at';
  }

  return null;
}

/**
 * Frame-rate-independent spatial choreography controller for multi-character actions:
 * `wave_at`, `look_at`, `turn_away`, `walk_toward`, and `walk_away`.
 */
export class SpatialChoreographyEngine {
  private action: SpatialActionId | null = null;
  private stopDist = 0.75;
  private targetDist = 2.2;
  private walkSpeed = 1.35;
  private cadenceHz = 0.95;

  private isWalking = false;
  private gaitPhase = 0;
  private walkBlend = 0;
  private waveBlend = 0;
  private baseHipY: number | null = null;

  setAction(action: SpatialActionId | null, options: SpatialChoreographyOptions = {}): void {
    if (this.action !== action) {
      this.action = action;
      if (action !== 'walk_toward' && action !== 'walk_away') {
        this.isWalking = false;
      }
      if (action !== 'wave_at') {
        // waveBlend will damp smoothly back down
      }
    }
    this.stopDist = options.stopDist ?? 0.75;
    this.targetDist = options.targetDist ?? 2.2;
    this.walkSpeed = options.walkSpeed ?? 1.35;
    this.cadenceHz = options.cadenceHz ?? 0.95;
  }

  getAction(): SpatialActionId | null {
    return this.action;
  }

  getIsWalking(): boolean {
    return this.isWalking;
  }

  getWalkBlend(): number {
    return this.walkBlend;
  }

  /**
   * Advances spatial choreography by `dt` seconds.
   * Ensures smooth frame-rate-independent damping and mathematically non-negative knee flexion.
   */
  update(
    actor: ActorRig,
    partner: ActorRig,
    elapsedSec: number,
    dt: number,
    options: SpatialUpdateOptions = {},
  ): void {
    if (!this.action) return;

    const safeDt = Math.max(0.001, Math.min(0.1, dt));
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));

    if (this.baseHipY === null && actor.bones.Hips) {
      this.baseHipY = actor.bones.Hips.position.y;
    }

    actor.root.updateMatrixWorld(true);
    partner.root.updateMatrixWorld(true);

    const dx = partner.root.position.x - actor.root.position.x;
    const dz = partner.root.position.z - actor.root.position.z;
    const dist = Math.hypot(dx, dz);
    const bearing = dist > 1e-4 ? Math.atan2(dx, dz) : actor.root.rotation.y;
    const awayYaw = normalizeAngleRad(bearing + Math.PI);

    // Compute vertical pitch toward partner's head
    const targetPitch = this.computeHeadPitch(actor, partner);

    const bodyRate = 4.2;
    const headRate = 6.5;
    const relaxAlpha = dampAlpha(6.0, safeDt);

    switch (this.action) {
      case 'wave_at': {
        this.isWalking = false;
        this.walkBlend = damp(this.walkBlend, 0, 8.0, safeDt);
        this.waveBlend = damp(this.waveBlend, 1, 6.0, safeDt);

        actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, bearing, 4.8, safeDt);
        const relYaw = normalizeAngleRad(bearing - actor.root.rotation.y);
        this.applyClampedNeckHead(actor, relYaw, targetPitch, headRate, safeDt);

        slerpBoneEuler(actor.bones.Spine, 0, 0, 0, relaxAlpha);
        slerpBoneEuler(actor.bones.Chest, 0, 0, 0, relaxAlpha);
        this.applyNeutralLegs(actor, relaxAlpha, safeDt);
        this.applyWaveRightArm(actor, scale, elapsedSec, safeDt);
        // Relax left arm downward cleanly
        this.relaxArmDown(actor, 'left', dampAlpha(7.0, safeDt), 0, safeDt);
        break;
      }

      case 'look_at': {
        this.isWalking = false;
        this.walkBlend = damp(this.walkBlend, 0, 8.0, safeDt);
        this.waveBlend = damp(this.waveBlend, 0, 8.0, safeDt);

        const relYawRaw = normalizeAngleRad(bearing - actor.root.rotation.y);
        if (Math.abs(relYawRaw) > MAX_NECK_HEAD_YAW) {
          // Gently rotate root/hips so neck+head stay comfortably within ±55°
          const desiredRootYaw = normalizeAngleRad(
            bearing - Math.sign(relYawRaw) * COMFORT_NECK_YAW,
          );
          actor.root.rotation.y = smoothAngleToward(
            actor.root.rotation.y,
            desiredRootYaw,
            3.6,
            safeDt,
          );
        }

        const relYaw = normalizeAngleRad(bearing - actor.root.rotation.y);
        this.applyClampedNeckHead(actor, relYaw, targetPitch, headRate, safeDt);

        // Keep spine upright without unnatural full-spine twisting
        slerpBoneEuler(actor.bones.Spine, 0, 0, 0, relaxAlpha);
        slerpBoneEuler(actor.bones.Chest, 0, 0, 0, relaxAlpha);
        this.applyNeutralLegs(actor, relaxAlpha, safeDt);
        if (!options.skipArms) {
          this.relaxArmDown(actor, 'left', relaxAlpha, 0, safeDt);
          this.relaxArmDown(actor, 'right', relaxAlpha, 0, safeDt);
        }
        break;
      }

      case 'turn_away': {
        this.isWalking = false;
        this.walkBlend = damp(this.walkBlend, 0, 8.0, safeDt);
        this.waveBlend = damp(this.waveBlend, 0, 8.0, safeDt);

        actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, awayYaw, bodyRate, safeDt);
        // Keep torso upright and head facing forward away from partner
        slerpBoneEuler(actor.bones.Spine, 0, 0, 0, relaxAlpha);
        slerpBoneEuler(actor.bones.Chest, 0, 0, 0, relaxAlpha);
        this.applyClampedNeckHead(actor, 0, 0, headRate, safeDt);
        this.applyNeutralLegs(actor, relaxAlpha, safeDt);
        this.relaxArmDown(actor, 'left', relaxAlpha, 0, safeDt);
        this.relaxArmDown(actor, 'right', relaxAlpha, 0, safeDt);
        break;
      }

      case 'walk_toward': {
        this.waveBlend = damp(this.waveBlend, 0, 8.0, safeDt);

        if (dist <= this.stopDist + 1e-4) {
          // Already within stopDist — stop walking immediately (zero stepping in place)
          this.isWalking = false;
          this.walkBlend = damp(this.walkBlend, 0, 14.0, safeDt);
          actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, bearing, 4.5, safeDt);
          const relYaw = normalizeAngleRad(bearing - actor.root.rotation.y);
          this.applyClampedNeckHead(actor, relYaw, targetPitch, headRate, safeDt);
          slerpBoneEuler(actor.bones.Spine, 0, 0, 0, dampAlpha(10.0, safeDt));
          slerpBoneEuler(actor.bones.Chest, 0, 0, 0, dampAlpha(10.0, safeDt));
          this.applyNeutralLegs(actor, dampAlpha(14.0, safeDt), safeDt);
          this.relaxArmDown(actor, 'left', dampAlpha(10.0, safeDt), 0, safeDt);
          this.relaxArmDown(actor, 'right', dampAlpha(10.0, safeDt), 0, safeDt);
        } else {
          this.isWalking = true;
          this.walkBlend = damp(this.walkBlend, 1, 9.0, safeDt);

          actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, bearing, 5.2, safeDt);
          const nx = dx / Math.max(1e-4, dist);
          const nz = dz / Math.max(1e-4, dist);
          const remaining = dist - this.stopDist;
          const step = Math.min(remaining, this.walkSpeed * safeDt);
          actor.root.position.x += nx * step;
          actor.root.position.z += nz * step;

          if (dist - step <= this.stopDist + 1e-4) {
            this.isWalking = false;
          }

          const relYaw = normalizeAngleRad(bearing - actor.root.rotation.y);
          this.applyClampedNeckHead(actor, relYaw, targetPitch * 0.5, headRate, safeDt);
          this.applyGaitCycle(actor, scale, safeDt);
        }
        break;
      }

      case 'walk_away': {
        this.waveBlend = damp(this.waveBlend, 0, 8.0, safeDt);

        if (dist >= this.targetDist - 1e-4) {
          this.isWalking = false;
          this.walkBlend = damp(this.walkBlend, 0, 14.0, safeDt);
          actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, awayYaw, 4.5, safeDt);
          this.applyClampedNeckHead(actor, 0, 0, headRate, safeDt);
          slerpBoneEuler(actor.bones.Spine, 0, 0, 0, dampAlpha(10.0, safeDt));
          slerpBoneEuler(actor.bones.Chest, 0, 0, 0, dampAlpha(10.0, safeDt));
          this.applyNeutralLegs(actor, dampAlpha(14.0, safeDt), safeDt);
          this.relaxArmDown(actor, 'left', dampAlpha(10.0, safeDt), 0, safeDt);
          this.relaxArmDown(actor, 'right', dampAlpha(10.0, safeDt), 0, safeDt);
        } else {
          this.isWalking = true;
          this.walkBlend = damp(this.walkBlend, 1, 9.0, safeDt);

          actor.root.rotation.y = smoothAngleToward(actor.root.rotation.y, awayYaw, 5.2, safeDt);
          const nx = dist > 1e-4 ? -dx / dist : -Math.sin(actor.root.rotation.y);
          const nz = dist > 1e-4 ? -dz / dist : -Math.cos(actor.root.rotation.y);
          const remaining = this.targetDist - dist;
          const step = Math.min(remaining, this.walkSpeed * safeDt);
          actor.root.position.x += nx * step;
          actor.root.position.z += nz * step;

          if (dist + step >= this.targetDist - 1e-4) {
            this.isWalking = false;
          }

          this.applyClampedNeckHead(actor, 0, 0, headRate, safeDt);
          this.applyGaitCycle(actor, scale, safeDt);
        }
        break;
      }
    }

    actor.root.updateMatrixWorld(true);
  }

  private computeHeadPitch(actor: ActorRig, partner: ActorRig): number {
    const aHead = actor.bones.Head ?? actor.bones.Neck ?? actor.bones.Chest;
    const pHead = partner.bones.Head ?? partner.bones.Neck ?? partner.bones.Chest;
    if (!aHead || !pHead) return 0;
    aHead.getWorldPosition(_actorHeadPos);
    pHead.getWorldPosition(_partnerHeadPos);
    const dy = _partnerHeadPos.y - _actorHeadPos.y;
    const horiz = Math.max(
      0.05,
      Math.hypot(_partnerHeadPos.x - _actorHeadPos.x, _partnerHeadPos.z - _actorHeadPos.z),
    );
    // Three-VRM normalized bone space after rotateVRM0: NEGATIVE X looks DOWN, POSITIVE X looks UP
    return THREE.MathUtils.clamp(Math.atan2(dy, horiz), -MAX_NECK_HEAD_PITCH, MAX_NECK_HEAD_PITCH);
  }

  private applyClampedNeckHead(
    actor: ActorRig,
    targetTotalYaw: number,
    targetTotalPitch: number,
    rate: number,
    dt: number,
  ): void {
    const clampedYaw = THREE.MathUtils.clamp(targetTotalYaw, -MAX_NECK_HEAD_YAW, MAX_NECK_HEAD_YAW);
    const clampedPitch = THREE.MathUtils.clamp(
      targetTotalPitch,
      -MAX_NECK_HEAD_PITCH,
      MAX_NECK_HEAD_PITCH,
    );
    const alpha = dampAlpha(rate, dt);
    const cal = calibrateRig(actor);
    const maxDegPerSec = getMaxAngularVelocityDegPerSec(
      this.action === 'look_at' ? 'intimate' : 'conversational',
    );
    const pitchDown = -clampedPitch;
    if (actor.bones.Neck) {
      _savedNeckQ.copy(actor.bones.Neck.quaternion);
      slerpBoneEuler(
        actor.bones.Neck,
        pitchDown * 0.35 * cal.signs.neckFwdX,
        clampedYaw * 0.45,
        0,
        alpha,
      );
      clampBoneAngularVelocity(actor.bones.Neck, _savedNeckQ, maxDegPerSec, dt);
    }
    if (actor.bones.Head) {
      _savedHeadQ.copy(actor.bones.Head.quaternion);
      slerpBoneEuler(
        actor.bones.Head,
        pitchDown * 0.65 * cal.signs.headDownX,
        clampedYaw * 0.55,
        0,
        alpha,
      );
      clampBoneAngularVelocity(actor.bones.Head, _savedHeadQ, maxDegPerSec, dt);
    }
  }

  private applyNeutralLegs(actor: ActorRig, alpha: number, dt?: number): void {
    const cal = calibrateRig(actor);
    const maxConvDegPerSec = getMaxAngularVelocityDegPerSec('conversational');
    if (actor.bones.LeftUpLeg) _savedLeftUpLegQ.copy(actor.bones.LeftUpLeg.quaternion);
    if (actor.bones.RightUpLeg) _savedRightUpLegQ.copy(actor.bones.RightUpLeg.quaternion);
    if (actor.bones.LeftLeg) _savedLeftLegQ.copy(actor.bones.LeftLeg.quaternion);
    if (actor.bones.RightLeg) _savedRightLegQ.copy(actor.bones.RightLeg.quaternion);

    slerpBoneEuler(actor.bones.LeftUpLeg, 0, 0, 0, alpha);
    slerpBoneEuler(actor.bones.RightUpLeg, 0, 0, 0, alpha);
    slerpBoneEuler(actor.bones.LeftLeg, 0, 0, 0, alpha);
    slerpBoneEuler(actor.bones.RightLeg, 0, 0, 0, alpha);
    slerpBoneEuler(actor.bones.LeftFoot, 0, 0, 0, alpha);
    slerpBoneEuler(actor.bones.RightFoot, 0, 0, 0, alpha);

    // Guarantee non-negative knee flexion along the calibrated backward-bend axis.
    if (actor.bones.LeftLeg) {
      _tmpEuler.setFromQuaternion(actor.bones.LeftLeg.quaternion, 'XYZ');
      if (_tmpEuler.x * cal.signs.leftKneeBackX < 0) {
        _tmpEuler.x = 0;
        actor.bones.LeftLeg.quaternion.setFromEuler(_tmpEuler);
      }
    }
    if (actor.bones.RightLeg) {
      _tmpEuler.setFromQuaternion(actor.bones.RightLeg.quaternion, 'XYZ');
      if (_tmpEuler.x * cal.signs.rightKneeBackX < 0) {
        _tmpEuler.x = 0;
        actor.bones.RightLeg.quaternion.setFromEuler(_tmpEuler);
      }
    }

    if (dt !== undefined && dt > 0) {
      if (actor.bones.LeftUpLeg) {
        clampBoneAngularVelocity(actor.bones.LeftUpLeg, _savedLeftUpLegQ, maxConvDegPerSec, dt);
      }
      if (actor.bones.LeftLeg) {
        clampBoneAngularVelocity(actor.bones.LeftLeg, _savedLeftLegQ, maxConvDegPerSec, dt);
      }
      if (actor.bones.RightUpLeg) {
        clampBoneAngularVelocity(actor.bones.RightUpLeg, _savedRightUpLegQ, maxConvDegPerSec, dt);
      }
      if (actor.bones.RightLeg) {
        clampBoneAngularVelocity(actor.bones.RightLeg, _savedRightLegQ, maxConvDegPerSec, dt);
      }
    }

    if (actor.bones.Hips && this.baseHipY !== null) {
      actor.bones.Hips.position.y =
        actor.bones.Hips.position.y + (this.baseHipY - actor.bones.Hips.position.y) * alpha;
    }
  }

  private applyGaitCycle(actor: ActorRig, scale: number, dt: number): void {
    this.gaitPhase = (this.gaitPhase + this.cadenceHz * dt) % 1;
    const w = this.walkBlend;
    const cal = calibrateRig(actor);
    const phaseL = this.gaitPhase;
    const phaseR = (this.gaitPhase + 0.5) % 1;

    const hipL = sampleCyclicCurve(GAIT_HIP_KEYS, phaseL) * w;
    const kneeL = Math.max(0, sampleCyclicCurve(GAIT_KNEE_KEYS, phaseL) * w);
    const ankleL = sampleCyclicCurve(GAIT_ANKLE_KEYS, phaseL) * w;

    const hipR = sampleCyclicCurve(GAIT_HIP_KEYS, phaseR) * w;
    const kneeR = Math.max(0, sampleCyclicCurve(GAIT_KNEE_KEYS, phaseR) * w);
    const ankleR = sampleCyclicCurve(GAIT_ANKLE_KEYS, phaseR) * w;

    const alpha = dampAlpha(16.0, dt);
    const maxConvDegPerSec = getMaxAngularVelocityDegPerSec('conversational');

    if (actor.bones.LeftUpLeg) _savedLeftUpLegQ.copy(actor.bones.LeftUpLeg.quaternion);
    if (actor.bones.LeftLeg) _savedLeftLegQ.copy(actor.bones.LeftLeg.quaternion);
    if (actor.bones.RightUpLeg) _savedRightUpLegQ.copy(actor.bones.RightUpLeg.quaternion);
    if (actor.bones.RightLeg) _savedRightLegQ.copy(actor.bones.RightLeg.quaternion);

    // Calibrated thigh-forward & knee-back signs work identically on sign-inverted rigs.
    slerpBoneEuler(actor.bones.LeftUpLeg, hipL * cal.signs.leftThighFwdX, 0, 0, alpha);
    slerpBoneEuler(actor.bones.LeftLeg, kneeL * cal.signs.leftKneeBackX, 0, 0, alpha);
    slerpBoneEuler(actor.bones.LeftFoot, ankleL * cal.signs.leftThighFwdX, 0, 0, alpha);

    slerpBoneEuler(actor.bones.RightUpLeg, hipR * cal.signs.rightThighFwdX, 0, 0, alpha);
    slerpBoneEuler(actor.bones.RightLeg, kneeR * cal.signs.rightKneeBackX, 0, 0, alpha);
    slerpBoneEuler(actor.bones.RightFoot, ankleR * cal.signs.rightThighFwdX, 0, 0, alpha);

    if (actor.bones.LeftUpLeg) {
      clampBoneAngularVelocity(actor.bones.LeftUpLeg, _savedLeftUpLegQ, maxConvDegPerSec, dt);
    }
    if (actor.bones.LeftLeg) {
      clampBoneAngularVelocity(actor.bones.LeftLeg, _savedLeftLegQ, maxConvDegPerSec, dt);
    }
    if (actor.bones.RightUpLeg) {
      clampBoneAngularVelocity(actor.bones.RightUpLeg, _savedRightUpLegQ, maxConvDegPerSec, dt);
    }
    if (actor.bones.RightLeg) {
      clampBoneAngularVelocity(actor.bones.RightLeg, _savedRightLegQ, maxConvDegPerSec, dt);
    }

    // Subtle double-frequency pelvis bob
    if (actor.bones.Hips && this.baseHipY !== null) {
      const bob = Math.sin(this.gaitPhase * Math.PI * 4) * 0.02 * scale * w;
      actor.bones.Hips.position.y = this.baseHipY + bob;
    }

    // Gentle forward lean during walk
    slerpBoneEuler(actor.bones.Spine, 0.04 * w * cal.signs.spineFwdX, 0, 0, alpha);
    slerpBoneEuler(actor.bones.Chest, 0.02 * w * cal.signs.chestFwdX, 0, 0, alpha);

    // Counter-swing arms with natural relaxed elbows
    this.relaxArmDown(actor, 'left', alpha, -hipL * 0.45, dt);
    this.relaxArmDown(actor, 'right', alpha, -hipR * 0.45, dt);
  }

  private relaxArmDown(
    actor: ActorRig,
    side: 'left' | 'right',
    alpha: number,
    swingAngle = 0,
    dt?: number,
  ): void {
    const upper = side === 'left' ? actor.bones.LeftArm : actor.bones.RightArm;
    const fore = side === 'left' ? actor.bones.LeftForeArm : actor.bones.RightForeArm;
    const hand = side === 'left' ? actor.bones.LeftHand : actor.bones.RightHand;
    if (!upper || !fore) return;

    const maxDegPerSec = getMaxAngularVelocityDegPerSec(
      this.action === 'look_at' ? 'intimate' : 'conversational',
    );
    _savedUpperQ.copy(upper.quaternion);
    _savedForeQ.copy(fore.quaternion);

    const sideSign = side === 'left' ? 1 : -1;
    // Slight outward hang + optional forward/backward swing in actor local frame
    _wantDir.set(sideSign * 0.14, -1.0, Math.sin(swingAngle) * 0.45).normalize();
    _wantDir.applyQuaternion(actor.root.quaternion);
    aimBoneTowardWorldDir(upper, fore, _wantDir, alpha);

    if (hand) {
      _wantDir.set(sideSign * 0.08, -1.0, Math.max(0.12, 0.18 + Math.sin(swingAngle) * 0.35)).normalize();
      _wantDir.applyQuaternion(actor.root.quaternion);
      aimBoneTowardWorldDir(fore, hand, _wantDir, alpha);
    }

    if (dt !== undefined && dt > 0) {
      clampBoneAngularVelocity(upper, _savedUpperQ, maxDegPerSec, dt);
      clampBoneAngularVelocity(fore, _savedForeQ, maxDegPerSec, dt);
    }
  }

  private applyWaveRightArm(
    actor: ActorRig,
    scale: number,
    elapsedSec: number,
    dt: number,
  ): void {
    const rightArm = actor.bones.RightArm;
    const rightFore = actor.bones.RightForeArm;
    const rightHand = actor.bones.RightHand;
    if (!rightArm || !rightFore || !rightHand) return;

    // Gentle side-to-side waving arc above shoulder height in front of the actor
    const wavePhase = elapsedSec * 5.2;
    const waveX = Math.sin(wavePhase) * 0.09 * scale;
    const waveY = Math.cos(wavePhase) * 0.025 * scale;

    actor.root.updateMatrixWorld(true);
    _localTarget.set(-0.30 * scale + waveX, 1.62 * scale + waveY, 0.22 * scale);
    _worldTarget.copy(_localTarget).applyMatrix4(actor.root.matrixWorld);

    // Pole hint keeps elbow out, down, and slightly forward (never T-pose or backward twist)
    _localPole.set(-0.44 * scale, 1.24 * scale, 0.10 * scale);
    _worldPole.copy(_localPole).applyMatrix4(actor.root.matrixWorld);

    _savedUpperQ.copy(rightArm.quaternion);
    _savedForeQ.copy(rightFore.quaternion);
    const blend = Math.max(0.15, Math.min(1, dampAlpha(10.0, dt) * (0.4 + 0.6 * this.waveBlend)));
    solveLimbTwoBoneIK(actor, 'rightArm', _worldTarget, { poleWorldPos: _worldPole, blend });
    const maxConvDegPerSec = getMaxAngularVelocityDegPerSec('conversational');
    clampBoneAngularVelocity(rightArm, _savedUpperQ, maxConvDegPerSec, dt);
    clampBoneAngularVelocity(rightFore, _savedForeQ, maxConvDegPerSec, dt);
  }
}
