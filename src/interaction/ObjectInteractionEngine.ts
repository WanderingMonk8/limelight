import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import { getDefaultLimbPoleWorld, solveLimbTwoBoneIK } from './TwoBoneIKSolver';
import {
  calibrateRig,
  clampBoneAngularVelocity,
  computePalmWorldPos,
  dampAlpha,
  getMaxAngularVelocityDegPerSec,
} from '../animation/RigFrame';

export type SceneObjectKind = 'cup' | 'ball' | 'book' | 'phone';

export interface SceneObject {
  id: string;
  kind: SceneObjectKind;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  radius: number;
  /** Optional vertical half-height in meters (e.g. cylinder cup height / 2). Falls back to `radius`. */
  halfHeight?: number;
  /** Optional world-space orientation (updated during vessel drink/pour tilt and upright return). */
  quaternion?: THREE.Quaternion;
  heldBy: string | null;
}

/**
 * Axis-aligned horizontal support surface (tabletop, desk, counter, box) that
 * unheld objects can rest upon instead of falling through or floating in mid-air.
 */
export interface SupportSurface {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export type ObjectActionId =
  | 'pick_up_cup'
  | 'drink_cup'
  | 'place_cup'
  | 'kick_ball'
  | 'reach_object';

export interface ObjectInteractionOptions {
  /** Optional target surface position for `place_cup`. */
  surfaceTarget?: THREE.Vector3;
  /** Optional list of horizontal support surfaces for grounding & auto-placement. */
  surfaces?: SupportSurface[];
  /** Grasp attach radius in meters (default: 0.09). */
  graspRadius?: number;
}

/**
 * Infers an object interaction action ID from freeform RP / director text.
 */
export function inferObjectActionFromText(text: string): ObjectActionId | null {
  const s = text.toLowerCase();

  if (
    /\b(drink|drinks|drinking|sip|sips|sipping|gulp|gulps|take a sip|takes a sip|swallow)\b/.test(
      s,
    ) &&
    /\b(cup|mug|glass|tea|coffee|drink|water|wine|bottle)\b/.test(s)
  ) {
    return 'drink_cup';
  }
  if (/\b(sip|sips|sipping|take a sip|takes a sip)\b/.test(s)) {
    return 'drink_cup';
  }

  if (
    /\b(place|places|placing|put down|puts down|set down|sets down|return|returns|rest|rests)\b/.test(
      s,
    ) &&
    /\b(cup|mug|glass|tea|coffee|drink|table|counter|desk|surface)\b/.test(s)
  ) {
    return 'place_cup';
  }

  if (
    /\b(pick up|picks up|picking up|grab|grabs|lift|lifts|take|takes|hold|holds)\b/.test(s) &&
    /\b(cup|mug|glass|tea|coffee|drink)\b/.test(s)
  ) {
    return 'pick_up_cup';
  }

  if (
    /\b(kick|kicks|kicking|punt|punts|boot|boots|strike|strikes|shoot|shoots)\b/.test(s) &&
    /\b(ball|soccer|football|sphere)\b/.test(s)
  ) {
    return 'kick_ball';
  }
  if (/\bkick\s+(the\s+)?ball\b/.test(s)) {
    return 'kick_ball';
  }

  if (
    /\b(reach|reaches|reaching|touch|touches|grab|grabs|pick up|picks up|take|takes)\b/.test(s) &&
    /\b(book|phone|object|item|cup|mug|ball|notebook|letter|key)\b/.test(s)
  ) {
    return 'reach_object';
  }

  return null;
}

const _tmpHand = new THREE.Vector3();
const _tmpFoot = new THREE.Vector3();
const _tmpHip = new THREE.Vector3();
const _tmpHead = new THREE.Vector3();
const _tmpGoal = new THREE.Vector3();
const _tmpPole = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _tmpLeftFootPlant = new THREE.Vector3();
const _tmpRightFootRest = new THREE.Vector3();
const _tmpCarryPos = new THREE.Vector3();
const _tmpPalm = new THREE.Vector3();
const _tmpFootSurface = new THREE.Vector3();
const _tmpGazeEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _tmpGazeQ = new THREE.Quaternion();

const GRAVITY = 9.81;
const DEFAULT_GRASP_RADIUS = 0.09;
const MAX_LEG_DEG_PER_SEC = 450;

const _savedArmQ = new THREE.Quaternion();
const _savedForeArmQ = new THREE.Quaternion();
const _savedNeckQ = new THREE.Quaternion();
const _savedHeadQ = new THREE.Quaternion();
const _savedLeftUpLegQ = new THREE.Quaternion();
const _savedLeftLegQ = new THREE.Quaternion();
const _savedRightUpLegQ = new THREE.Quaternion();
const _savedRightLegQ = new THREE.Quaternion();

function getActorBasis(actor: ActorRig) {
  const yaw = actor.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new THREE.Vector3(0, 1, 0);
  const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
  return { fwd, left, up, scale };
}

function getSafeHandPoleWorld(actor: ActorRig, mode: 'reach' | 'drink' | 'place'): THREE.Vector3 {
  const { fwd, left, up, scale } = getActorBasis(actor);
  const shoulder = actor.bones.RightArm;
  const base = new THREE.Vector3();
  if (shoulder) {
    shoulder.getWorldPosition(base);
  } else {
    base.copy(actor.root.position).addScaledVector(up, 1.35 * scale);
  }

  if (mode === 'drink') {
    // Keep right elbow anatomically down and slightly out to the side.
    return base
      .addScaledVector(left, -0.38 * scale)
      .addScaledVector(up, -0.44 * scale)
      .addScaledVector(fwd, -0.1 * scale);
  }
  if (mode === 'place') {
    return base
      .addScaledVector(left, -0.36 * scale)
      .addScaledVector(up, -0.36 * scale)
      .addScaledVector(fwd, -0.16 * scale);
  }
  return getDefaultLimbPoleWorld(actor, 'rightArm');
}

function applySoftRightFingerCurl(actor: ActorRig, curlAmount: number): void {
  const clamped = Math.max(0, Math.min(1, curlAmount));
  const bones = actor.bones as Record<string, THREE.Bone | undefined>;
  const fingerNames = [
    'RightIndexProximal',
    'RightIndexIntermediate',
    'RightMiddleProximal',
    'RightMiddleIntermediate',
    'RightRingProximal',
    'RightRingIntermediate',
    'RightLittleProximal',
    'RightLittleIntermediate',
  ];
  for (const name of fingerNames) {
    const bone = bones[name];
    if (bone) {
      bone.rotation.z = THREE.MathUtils.lerp(bone.rotation.z, clamped * 0.72, 0.25);
    }
  }
  const thumb = bones.RightThumbProximal;
  if (thumb) {
    thumb.rotation.y = THREE.MathUtils.lerp(thumb.rotation.y, clamped * 0.45, 0.25);
  }
}

/**
 * Returns the vertical half-extent of a scene object for resting-height math.
 */
function getObjectHalfHeight(object: SceneObject): number {
  return object.halfHeight ?? object.radius;
}

/**
 * Finds the highest horizontal support surface (or floor y = 0) whose XZ bounds
 * contain `(x, z)` (with an optional small margin so objects right on an edge stay supported).
 */
export function findSupportTopY(
  x: number,
  z: number,
  surfaces?: SupportSurface[],
  currentBottomY = Infinity,
): number {
  let bestY = 0;
  if (!surfaces || surfaces.length === 0) return bestY;
  for (const s of surfaces) {
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) {
      // Only treat surfaces at or below (with tiny tolerance) the object's bottom as supporting.
      if (s.topY >= bestY && s.topY <= currentBottomY + 0.08) {
        bestY = s.topY;
      }
    }
  }
  return bestY;
}

/**
 * Projects a candidate placement point onto the nearest reachable `SupportSurface`,
 * clamped cleanly inside the surface's XZ bounds by the object's radius so placed
 * props never float off a table edge or sink into the tabletop.
 */
function resolveNearestSurfacePlacement(
  origin: THREE.Vector3,
  desired: THREE.Vector3,
  object: SceneObject,
  surfaces?: SupportSurface[],
): THREE.Vector3 | null {
  if (!surfaces || surfaces.length === 0) return null;
  let bestPoint: THREE.Vector3 | null = null;
  let bestDistSq = Infinity;
  const halfH = getObjectHalfHeight(object);
  const margin = Math.min(object.radius, 0.06);

  for (const s of surfaces) {
    const cx = THREE.MathUtils.clamp(desired.x, s.minX + margin, s.maxX - margin);
    const cz = THREE.MathUtils.clamp(desired.z, s.minZ + margin, s.maxZ - margin);
    const cy = s.topY + halfH;
    const reachSq =
      (cx - origin.x) * (cx - origin.x) + (cz - origin.z) * (cz - origin.z);
    if (reachSq > 1.25 * 1.25) continue;
    const dSq = (cx - desired.x) * (cx - desired.x) + (cz - desired.z) * (cz - desired.z);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestPoint = new THREE.Vector3(cx, cy, cz);
    }
  }
  return bestPoint;
}

const PALM_HALF_THICKNESS_M = 0.011;

/**
 * Computes the world-space outward offset vector from the inner palm plane to the
 * center of a held prop so the prop's OUTER SURFACE rests flush against the palm
 * instead of clipping inside the hand mesh.
 *
 * Uses `object.radius + PALM_HALF_THICKNESS_M` along the actor's facing/lateral grip
 * normal — never a fraction smaller than `object.radius`.
 */
export function computeHeldPropOffset(
  actor: ActorRig,
  object: SceneObject,
  out: THREE.Vector3,
): THREE.Vector3 {
  const { fwd, left } = getActorBasis(actor);
  if (object.kind !== 'cup' && object.kind !== 'book' && object.kind !== 'phone') {
    return out.set(0, 0, 0);
  }
  const surfaceDist = object.radius + PALM_HALF_THICKNESS_M;
  // Blend forward + slightly lateral toward the actor's right side so the right palm
  // wraps around the back-right exterior wall of the cup/mug/book.
  return out
    .copy(fwd)
    .multiplyScalar(0.88)
    .addScaledVector(left, 0.47)
    .normalize()
    .multiplyScalar(surfaceDist);
}

/**
 * Computes the world-space kicking surface point (instep / forefoot pad) on the
 * given foot — using `ToeBase` when available, otherwise offsetting forward along
 * the actor's facing direction by `0.08 * scale` from the ankle joint.
 */
export function computeFootContactWorldPos(
  actor: ActorRig,
  side: 'left' | 'right' = 'right',
  out: THREE.Vector3 = new THREE.Vector3(),
): THREE.Vector3 {
  actor.root.updateMatrixWorld(true);
  const { fwd, scale } = getActorBasis(actor);
  const foot = side === 'left' ? actor.bones.LeftFoot : actor.bones.RightFoot;
  const toe = side === 'left' ? actor.bones.LeftToeBase : actor.bones.RightToeBase;
  if (foot && toe) {
    foot.getWorldPosition(out);
    const tPos = _tmpDir;
    toe.getWorldPosition(tPos);
    return out.lerp(tPos, 0.65);
  }
  if (foot) {
    foot.getWorldPosition(out);
    return out.addScaledVector(fwd, 0.08 * scale);
  }
  return out.copy(actor.root.position).addScaledVector(fwd, 0.08 * scale);
}

/**
 * Signed outer-surface clearance (in millimeters) between the actor's kicking
 * foot surface (`computeFootContactWorldPos`) and the prop's outer boundary (`object.radius`).
 * - `[0 mm, +25 mm]`: flush foot-to-ball surface contact (zero hover, zero clipping)
 * - `< 0 mm`: clipping inside the solid prop mesh
 */
export function footToSurfaceSignedGapMm(
  actor: ActorRig,
  object: SceneObject,
  side: 'left' | 'right' = 'right',
): number {
  const footSurface = computeFootContactWorldPos(actor, side, _tmpFootSurface);
  return (footSurface.distanceTo(object.position) - object.radius) * 1000;
}

/**
 * Signed outer-surface clearance (in millimeters) between the actor's palm center
 * (`computePalmWorldPos`) and the solid prop's outer boundary (`object.radius`).
 * - `[0 mm, +25 mm]`: flush outer-surface contact (zero hover, zero clipping)
 * - `< 0 mm`: clipping inside the solid prop mesh
 */
export function palmToSurfaceSignedGapMm(
  actor: ActorRig,
  object: SceneObject,
  side: 'left' | 'right' = 'right',
): number {
  const palm = computePalmWorldPos(actor, side, _tmpPalm);
  return (palm.distanceTo(object.position) - object.radius) * 1000;
}

/**
 * Positions a held prop so its outer surface sits flush against the actor's inner
 * cupped palm (`palmPos + computeHeldPropOffset`).
 */
function computeHeldPropPosition(
  actor: ActorRig,
  object: SceneObject,
  palmPos: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  const offset = computeHeldPropOffset(actor, object, _tmpDir);
  return out.copy(palmPos).add(offset);
}

/**
 * Integrates free-moving scene object physics (gravity, support-surface settling,
 * bounce, and horizontal drag).
 * - When `surfaces` are provided, unheld props positioned above a table/floor settle
 *   smoothly onto `supportTopY + halfHeight` instead of hovering in mid-air.
 * - When `surfaces` are omitted, stationary non-ball props rest on their implicit
 *   initial surface until picked up or imparted a non-zero velocity.
 */
function stepObjectPhysics(
  object: SceneObject,
  dt: number,
  surfaces?: SupportSurface[],
): void {
  if (object.heldBy !== null) return;

  const hasExplicitSurfaces = Boolean(surfaces && surfaces.length > 0);
  if (!hasExplicitSurfaces && object.kind !== 'ball' && object.velocity.lengthSq() < 1e-6) {
    return;
  }

  const halfH = getObjectHalfHeight(object);
  const currentBottomY = object.position.y - halfH;
  const supportTopY = hasExplicitSurfaces
    ? findSupportTopY(object.position.x, object.position.z, surfaces, currentBottomY)
    : 0;
  const restY = supportTopY + halfH;
  const isAirborne = object.position.y > restY + 0.002;

  if (
    object.kind !== 'ball' &&
    !isAirborne &&
    object.velocity.lengthSq() < 1e-6
  ) {
    // Keep resting props snapped cleanly flush on their supporting surface.
    object.position.y = restY;
    return;
  }

  object.position.addScaledVector(object.velocity, dt);

  if (object.position.y > restY) {
    object.velocity.y -= GRAVITY * dt;
  }

  if (object.position.y <= restY) {
    object.position.y = restY;
    if (object.kind === 'ball' && object.velocity.y < -0.15) {
      object.velocity.y *= -0.35;
    } else {
      object.velocity.y = 0;
    }
    const drag = Math.exp((object.kind === 'ball' ? -2.2 : -8.0) * dt);
    object.velocity.x *= drag;
    object.velocity.z *= drag;
    if (Math.hypot(object.velocity.x, object.velocity.z) < 0.01) {
      object.velocity.x = 0;
      object.velocity.z = 0;
    }
  }
}

/**
 * Single-actor object manipulation engine built on `solveLimbTwoBoneIK`.
 * Enforces frame-rate-independent smoothing, anatomical pole vectors, soft finger
 * curl, grasp/release state transitions, and simple ball kick impulse physics.
 */
export class ObjectInteractionEngine {
  private action: ObjectActionId | null = null;
  private targetObjectId: string | null = null;
  private elapsedInAction = 0;
  private blend = 0;
  private fingerCurl = 0;
  private kicked = false;
  private placed = false;
  private initializedTargets = false;
  private currentHandTarget = new THREE.Vector3();
  private currentRightFootTarget = new THREE.Vector3();
  private currentLeftFootTarget = new THREE.Vector3();
  private surfaceTarget: THREE.Vector3 | null = null;
  private minStrikeGap = Infinity;
  private strikeSignedGapMm = Infinity;
  private vesselTiltRad = 0;

  public setAction(
    action: ObjectActionId | null,
    targetObjectId: string | null = null,
    options: ObjectInteractionOptions = {},
  ): void {
    this.action = action;
    this.targetObjectId = targetObjectId;
    this.elapsedInAction = 0;
    this.kicked = false;
    this.placed = false;
    this.initializedTargets = false;
    this.minStrikeGap = Infinity;
    this.strikeSignedGapMm = Infinity;
    this.surfaceTarget = options.surfaceTarget ? options.surfaceTarget.clone() : null;
  }

  public getActiveAction(): ObjectActionId | null {
    return this.action;
  }

  public getTargetObjectId(): string | null {
    return this.targetObjectId;
  }

  public getFingerCurl(): number {
    return this.fingerCurl;
  }

  public hasKicked(): boolean {
    return this.kicked;
  }

  public getMinStrikeGapMeters(): number {
    return Number.isFinite(this.minStrikeGap) ? this.minStrikeGap : 0;
  }

  /** Signed outer-surface clearance (mm) recorded at ball impact (or closest approach). */
  public getSignedStrikeGapMm(): number {
    return Number.isFinite(this.strikeSignedGapMm) ? this.strikeSignedGapMm : 0;
  }

  /** Current drinking/pouring vessel tilt angle in radians (0 = upright). */
  public getVesselTiltRad(): number {
    return this.vesselTiltRad;
  }

  /** Current drinking/pouring vessel tilt angle in degrees (0 = upright). */
  public getVesselTiltDeg(): number {
    return THREE.MathUtils.radToDeg(this.vesselTiltRad);
  }

  public footToSurfaceSignedGapMm(
    actor: ActorRig,
    object: SceneObject,
    side: 'left' | 'right' = 'right',
  ): number {
    return footToSurfaceSignedGapMm(actor, object, side);
  }

  public palmToSurfaceSignedGapMm(
    actor: ActorRig,
    object: SceneObject,
    side: 'left' | 'right' = 'right',
  ): number {
    return palmToSurfaceSignedGapMm(actor, object, side);
  }

  public update(
    actor: ActorRig,
    object: SceneObject,
    dt: number,
    options: ObjectInteractionOptions = {},
  ): void {
    const safeDt = Math.max(0.001, Math.min(0.05, dt));
    const graspRadius = options.graspRadius ?? DEFAULT_GRASP_RADIUS;
    const cal = calibrateRig(actor);
    const maxConvDegPerSec = getMaxAngularVelocityDegPerSec('conversational');
    actor.root.updateMatrixWorld(true);

    const { fwd, left, up, scale } = getActorBasis(actor);

    // Seed smooth IK targets from current limb positions on first frame of an action
    // so there is never an initial teleport or snap.
    if (!this.initializedTargets) {
      if (actor.bones.RightHand) {
        actor.bones.RightHand.getWorldPosition(this.currentHandTarget);
      } else {
        this.currentHandTarget.copy(object.position);
      }
      if (actor.bones.RightFoot) {
        actor.bones.RightFoot.getWorldPosition(this.currentRightFootTarget);
      }
      if (actor.bones.LeftFoot) {
        actor.bones.LeftFoot.getWorldPosition(this.currentLeftFootTarget);
      }
      if (this.action === 'place_cup' && !this.surfaceTarget) {
        if (options.surfaceTarget) {
          this.surfaceTarget = options.surfaceTarget.clone();
        } else {
          // Default surface placement slightly in front and to actor's right at table height,
          // automatically snapped onto the nearest reachable SupportSurface if provided.
          const candidate = actor.root.position
            .clone()
            .addScaledVector(fwd, 0.36 * scale)
            .addScaledVector(left, -0.14 * scale)
            .addScaledVector(up, 0.78 * scale);
          const snapped = resolveNearestSurfacePlacement(
            actor.root.position,
            candidate,
            object,
            options.surfaces,
          );
          this.surfaceTarget = snapped ?? candidate;
        }
      }
      this.initializedTargets = true;
    }

    if (!this.action || (this.targetObjectId && this.targetObjectId !== object.id)) {
      this.blend = Math.max(0, this.blend - safeDt * 3.0);
      this.fingerCurl = Math.max(0, this.fingerCurl - safeDt * 3.5);
      this.vesselTiltRad = THREE.MathUtils.lerp(this.vesselTiltRad, 0, dampAlpha(7.0, safeDt));
      if (Math.abs(this.vesselTiltRad) < 0.002) this.vesselTiltRad = 0;
      if (object.quaternion) {
        if (this.vesselTiltRad === 0) object.quaternion.identity();
        else object.quaternion.setFromAxisAngle(left, -this.vesselTiltRad);
      }
      applySoftRightFingerCurl(actor, this.fingerCurl);
      stepObjectPhysics(object, safeDt, options.surfaces);
      return;
    }

    this.elapsedInAction += safeDt;
    const blendRate = this.action === 'kick_ball' ? 3.8 : 2.2;
    this.blend = Math.min(1, this.blend + safeDt * blendRate);
    // Smoothstep ease-in avoids high joint acceleration on the opening frames.
    const smoothBlend = this.blend * this.blend * (3 - 2 * this.blend);

    if (this.action === 'pick_up_cup' || this.action === 'reach_object') {
      const rightHand = actor.bones.RightHand;
      if (rightHand) {
        rightHand.getWorldPosition(_tmpHand);

        if (object.heldBy === actor.actorId && this.action === 'pick_up_cup') {
          // Smoothly lift cup to a comfortable chest/carrying position in front of actor.
          _tmpCarryPos
            .copy(actor.root.position)
            .addScaledVector(fwd, 0.3 * scale)
            .addScaledVector(left, -0.14 * scale)
            .addScaledVector(up, 1.18 * scale);
          _tmpGoal.copy(_tmpCarryPos);
        } else {
          // Aim at the prop's outer-surface contact point rather than its center to avoid clipping during approach.
          const offset = computeHeldPropOffset(actor, object, _tmpDir);
          _tmpGoal.copy(object.position).sub(offset);

          // For low/floor-level props (e.g. picking up a phone while crouching), gently
          // hinge Spine/Chest forward so the shoulder lowers enough to reach cleanly.
          if (object.heldBy === null && object.position.y < actor.heightMeters * 0.38) {
            const shoulder = actor.bones.RightArm;
            if (shoulder) {
              const sPos = new THREE.Vector3();
              shoulder.getWorldPosition(sPos);
              const verticalDeficit = Math.max(0, sPos.y - object.position.y - 0.32 * scale);
              if (verticalDeficit > 0.01) {
                const leanMag = Math.min(0.45, verticalDeficit * 0.95);
                const leanAlpha = dampAlpha(6.0, safeDt) * smoothBlend;
                if (actor.bones.Spine) {
                  actor.bones.Spine.quaternion.slerp(
                    new THREE.Quaternion().setFromEuler(
                      new THREE.Euler(cal.signs.spineFwdX * leanMag * 0.62, 0, 0),
                    ),
                    leanAlpha,
                  );
                }
                if (actor.bones.Chest) {
                  actor.bones.Chest.quaternion.slerp(
                    new THREE.Quaternion().setFromEuler(
                      new THREE.Euler(cal.signs.chestFwdX * leanMag * 0.45, 0, 0),
                    ),
                    leanAlpha,
                  );
                }
                actor.root.updateMatrixWorld(true);
              }
            }
          }
        }

        const smooth = dampAlpha(5.0, safeDt);
        this.currentHandTarget.lerp(_tmpGoal, smooth);

        _savedArmQ.copy(actor.bones.RightArm!.quaternion);
        if (actor.bones.RightForeArm) _savedForeArmQ.copy(actor.bones.RightForeArm.quaternion);
        _tmpPole.copy(getSafeHandPoleWorld(actor, 'reach'));
        solveLimbTwoBoneIK(actor, 'rightArm', this.currentHandTarget, {
          poleWorldPos: _tmpPole,
          blend: smoothBlend * 0.92,
        });
        clampBoneAngularVelocity(actor.bones.RightArm, _savedArmQ, maxConvDegPerSec, safeDt);
        clampBoneAngularVelocity(actor.bones.RightForeArm, _savedForeArmQ, maxConvDegPerSec, safeDt);

        computePalmWorldPos(actor, 'right', _tmpPalm);
        const distToObj = _tmpPalm.distanceTo(object.position);
        const effectiveGraspRadius = Math.max(
          graspRadius,
          object.radius + PALM_HALF_THICKNESS_M + 0.025,
        );
        if (object.heldBy === null && distToObj <= effectiveGraspRadius) {
          object.heldBy = actor.actorId;
          object.velocity.set(0, 0, 0);
        }

        const targetCurl =
          object.heldBy === actor.actorId
            ? this.action === 'pick_up_cup'
              ? 0.78
              : 0.65
            : distToObj < graspRadius * 2.2
              ? 0.32
              : 0.08;
        this.fingerCurl = THREE.MathUtils.lerp(
          this.fingerCurl,
          targetCurl,
          dampAlpha(6.0, safeDt),
        );
        applySoftRightFingerCurl(actor, this.fingerCurl);

        if (object.heldBy === actor.actorId) {
          computeHeldPropPosition(actor, object, _tmpPalm, object.position);
          object.velocity.set(0, 0, 0);
          // Smoothly return vessel upright (0°) when carrying or holding outside a sip.
          this.vesselTiltRad = THREE.MathUtils.lerp(this.vesselTiltRad, 0, dampAlpha(6.5, safeDt));
          if (Math.abs(this.vesselTiltRad) < 0.002) this.vesselTiltRad = 0;
          if (object.quaternion) {
            object.quaternion.setFromAxisAngle(left, -this.vesselTiltRad);
          }
        }
      }
    } else if (this.action === 'drink_cup') {
      const rightHand = actor.bones.RightHand;
      const head = actor.bones.Head;
      if (rightHand && head) {
        rightHand.getWorldPosition(_tmpHand);
        head.getWorldPosition(_tmpHead);

        // If cup isn't held yet, reach for it first; otherwise raise to mouth.
        if (object.heldBy === actor.actorId) {
          _tmpGoal
            .copy(_tmpHead)
            .addScaledVector(fwd, 0.09 * scale)
            .addScaledVector(up, -0.05 * scale)
            .addScaledVector(left, -0.015 * scale);
        } else {
          const offset = computeHeldPropOffset(actor, object, _tmpDir);
          _tmpGoal.copy(object.position).sub(offset);
        }

        const smooth = dampAlpha(3.2, safeDt);
        this.currentHandTarget.lerp(_tmpGoal, smooth);

        _savedArmQ.copy(actor.bones.RightArm!.quaternion);
        if (actor.bones.RightForeArm) _savedForeArmQ.copy(actor.bones.RightForeArm.quaternion);
        _tmpPole.copy(getSafeHandPoleWorld(actor, 'drink'));
        solveLimbTwoBoneIK(actor, 'rightArm', this.currentHandTarget, {
          poleWorldPos: _tmpPole,
          blend: smoothBlend * 0.92,
        });
        clampBoneAngularVelocity(actor.bones.RightArm, _savedArmQ, maxConvDegPerSec, safeDt);
        clampBoneAngularVelocity(actor.bones.RightForeArm, _savedForeArmQ, maxConvDegPerSec, safeDt);

        computePalmWorldPos(actor, 'right', _tmpPalm);
        const effectiveGraspRadius = Math.max(
          graspRadius,
          object.radius + PALM_HALF_THICKNESS_M + 0.025,
        );
        if (object.heldBy === null && _tmpPalm.distanceTo(object.position) <= effectiveGraspRadius) {
          object.heldBy = actor.actorId;
          object.velocity.set(0, 0, 0);
        }

        const targetCurl = object.heldBy === actor.actorId ? 0.82 : 0.25;
        this.fingerCurl = THREE.MathUtils.lerp(
          this.fingerCurl,
          targetCurl,
          dampAlpha(6.0, safeDt),
        );
        applySoftRightFingerCurl(actor, this.fingerCurl);

        if (object.heldBy === actor.actorId) {
          computeHeldPropPosition(actor, object, _tmpPalm, object.position);
          object.velocity.set(0, 0, 0);

          // Generalized vessel tilt: tilt rim progressively toward the actor's mouth
          // only once raised into drinking position, capping at ~50° (0.87 rad).
          const mouthGoal = _tmpHead
            .clone()
            .addScaledVector(fwd, 0.09 * scale)
            .addScaledVector(up, -0.05 * scale)
            .addScaledVector(left, -0.015 * scale);
          const distToMouth = object.position.distanceTo(mouthGoal);
          const rawRaise = THREE.MathUtils.clamp(
            1 - (distToMouth - 0.05 * scale) / (0.16 * scale),
            0,
            1,
          );
          const raiseSmooth = rawRaise * rawRaise * (3 - 2 * rawRaise);
          const targetTiltRad = raiseSmooth * THREE.MathUtils.degToRad(50);
          this.vesselTiltRad = THREE.MathUtils.lerp(
            this.vesselTiltRad,
            targetTiltRad,
            dampAlpha(5.2, safeDt),
          );
          if (object.quaternion) {
            // Right-hand rule around +left: negative angle tilts +up backward (-fwd) toward the mouth.
            object.quaternion.setFromAxisAngle(left, -this.vesselTiltRad);
          }
        } else {
          this.vesselTiltRad = THREE.MathUtils.lerp(this.vesselTiltRad, 0, dampAlpha(7.0, safeDt));
          if (Math.abs(this.vesselTiltRad) < 0.002) this.vesselTiltRad = 0;
          if (object.quaternion) {
            object.quaternion.setFromAxisAngle(left, -this.vesselTiltRad);
          }
        }
      }
    } else if (this.action === 'place_cup') {
      const rightHand = actor.bones.RightHand;
      const surface =
        this.surfaceTarget ??
        actor.root.position
          .clone()
          .addScaledVector(fwd, 0.36 * scale)
          .addScaledVector(left, -0.14 * scale)
          .addScaledVector(up, 0.78 * scale);

      if (rightHand) {
        rightHand.getWorldPosition(_tmpHand);
        computePalmWorldPos(actor, 'right', _tmpPalm);

        if (!this.placed) {
          // Aim the palm behind the surface target by the prop's exact outer-surface offset
          // (`object.radius + PALM_HALF_THICKNESS_M`) so the cup itself lands on `surface`.
          const offset = computeHeldPropOffset(actor, object, _tmpDir);
          _tmpGoal.copy(surface).sub(offset);
        } else {
          // Keep the palm hovering cleanly outside/above the released prop instead of clipping into it.
          const halfH = getObjectHalfHeight(object);
          _tmpGoal
            .copy(surface)
            .addScaledVector(up, halfH + 0.015 * scale)
            .sub(_tmpPalm)
            .add(_tmpHand);
        }

        const smooth = dampAlpha(4.0, safeDt);
        this.currentHandTarget.lerp(_tmpGoal, smooth);

        _savedArmQ.copy(actor.bones.RightArm!.quaternion);
        if (actor.bones.RightForeArm) _savedForeArmQ.copy(actor.bones.RightForeArm.quaternion);
        _tmpPole.copy(getSafeHandPoleWorld(actor, 'place'));
        solveLimbTwoBoneIK(actor, 'rightArm', this.currentHandTarget, {
          poleWorldPos: _tmpPole,
          blend: smoothBlend * 0.9,
        });
        clampBoneAngularVelocity(actor.bones.RightArm, _savedArmQ, maxConvDegPerSec, safeDt);
        clampBoneAngularVelocity(actor.bones.RightForeArm, _savedForeArmQ, maxConvDegPerSec, safeDt);

        computePalmWorldPos(actor, 'right', _tmpPalm);
        // Smoothly tilt vessel back upright (0°) before setting it onto the support surface.
        this.vesselTiltRad = THREE.MathUtils.lerp(this.vesselTiltRad, 0, dampAlpha(8.5, safeDt));
        if (Math.abs(this.vesselTiltRad) < 0.003) this.vesselTiltRad = 0;
        if (object.quaternion) {
          object.quaternion.setFromAxisAngle(left, -this.vesselTiltRad);
        }
        if (object.heldBy === actor.actorId) {
          computeHeldPropPosition(actor, object, _tmpPalm, object.position);
          object.velocity.set(0, 0, 0);

          const distToSurface = object.position.distanceTo(surface);
          if (distToSurface <= 0.045 || (this.elapsedInAction >= 0.95 && distToSurface <= 0.095)) {
            object.heldBy = null;
            object.position.copy(surface);
            object.velocity.set(0, 0, 0);
            this.vesselTiltRad = 0;
            if (object.quaternion) object.quaternion.identity();
            this.placed = true;
          }
        }

        const targetCurl = object.heldBy === actor.actorId ? 0.75 : 0.05;
        this.fingerCurl = THREE.MathUtils.lerp(
          this.fingerCurl,
          targetCurl,
          dampAlpha(6.0, safeDt),
        );
        applySoftRightFingerCurl(actor, this.fingerCurl);
      }
    } else if (this.action === 'kick_ball') {
      const groundFootY = 0.05 * scale;
      // 1) Plant left foot firmly on the floor.
      _tmpLeftFootPlant
        .copy(actor.root.position)
        .addScaledVector(left, 0.09 * scale)
        .addScaledVector(fwd, 0.03 * scale);
      _tmpLeftFootPlant.y = groundFootY;

      this.currentLeftFootTarget.lerp(_tmpLeftFootPlant, dampAlpha(8.0, safeDt));
      if (actor.bones.LeftUpLeg) _savedLeftUpLegQ.copy(actor.bones.LeftUpLeg.quaternion);
      if (actor.bones.LeftLeg) _savedLeftLegQ.copy(actor.bones.LeftLeg.quaternion);
      solveLimbTwoBoneIK(actor, 'leftLeg', this.currentLeftFootTarget, {
        poleWorldPos: getDefaultLimbPoleWorld(actor, 'leftLeg'),
        blend: smoothBlend * 0.95,
      });
      clampBoneAngularVelocity(actor.bones.LeftUpLeg, _savedLeftUpLegQ, MAX_LEG_DEG_PER_SEC, safeDt);
      clampBoneAngularVelocity(actor.bones.LeftLeg, _savedLeftLegQ, MAX_LEG_DEG_PER_SEC, safeDt);

      // 2) Swing right foot through smooth wind-up -> strike -> follow-through -> return.
      _tmpRightFootRest
        .copy(actor.root.position)
        .addScaledVector(left, -0.09 * scale);
      _tmpRightFootRest.y = groundFootY;

      const t = this.elapsedInAction;
      if (t < 0.42) {
        // Wind-up: swing right foot back and slightly up.
        _tmpGoal
          .copy(actor.root.position)
          .addScaledVector(left, -0.09 * scale)
          .addScaledVector(fwd, -0.22 * scale);
        _tmpGoal.y = 0.22 * scale;
      } else if (t < 0.78) {
        // Strike: aim the ankle so the actual foot contact surface meets the OUTER
        // rear surface of the ball (never driving the ankle into the ball center).
        if (actor.bones.RightUpLeg) {
          actor.bones.RightUpLeg.getWorldPosition(_tmpHip);
          _tmpDir.subVectors(object.position, _tmpHip);
          _tmpDir.y = 0;
        } else {
          _tmpDir.copy(fwd);
        }
        if (_tmpDir.lengthSq() < 1e-4) _tmpDir.copy(fwd);
        _tmpDir.normalize();
        const footPadOffset = 0.08 * scale;
        _tmpGoal
          .copy(object.position)
          .addScaledVector(_tmpDir, -(object.radius + footPadOffset));
        _tmpGoal.y = Math.max(groundFootY + 0.04 * scale, object.position.y);
      } else if (t < 1.05) {
        // Follow-through: swing slightly past impact.
        _tmpGoal
          .copy(actor.root.position)
          .addScaledVector(left, -0.09 * scale)
          .addScaledVector(fwd, 0.44 * scale);
        _tmpGoal.y = 0.28 * scale;
      } else {
        // Return gently to grounded stance.
        _tmpGoal.copy(_tmpRightFootRest);
      }

      const legRate = t >= 0.42 && t < 0.78 ? 10.5 : 5.0;
      this.currentRightFootTarget.lerp(_tmpGoal, dampAlpha(legRate, safeDt));
      if (actor.bones.RightUpLeg) _savedRightUpLegQ.copy(actor.bones.RightUpLeg.quaternion);
      if (actor.bones.RightLeg) _savedRightLegQ.copy(actor.bones.RightLeg.quaternion);
      solveLimbTwoBoneIK(actor, 'rightLeg', this.currentRightFootTarget, {
        poleWorldPos: getDefaultLimbPoleWorld(actor, 'rightLeg'),
        blend: smoothBlend * 0.95,
      });
      clampBoneAngularVelocity(actor.bones.RightUpLeg, _savedRightUpLegQ, MAX_LEG_DEG_PER_SEC, safeDt);
      clampBoneAngularVelocity(actor.bones.RightLeg, _savedRightLegQ, MAX_LEG_DEG_PER_SEC, safeDt);

      if (actor.bones.RightFoot) {
        computeFootContactWorldPos(actor, 'right', _tmpFoot);
        const signedGapM = _tmpFoot.distanceTo(object.position) - object.radius;
        const strikeGap = Math.max(0, signedGapM);
        this.minStrikeGap = Math.min(this.minStrikeGap, strikeGap);
        if (Math.abs(signedGapM * 1000) < Math.abs(this.strikeSignedGapMm)) {
          this.strikeSignedGapMm = signedGapM * 1000;
        }

        // Apply forward physics impulse only when the foot contact surface physically
        // meets the ball's outer surface (within 25mm — zero premature air-kick).
        if (
          !this.kicked &&
          t >= 0.4 &&
          object.heldBy === null &&
          signedGapM <= 0.025
        ) {
          this.strikeSignedGapMm = signedGapM * 1000;
          if (actor.bones.RightUpLeg) {
            actor.bones.RightUpLeg.getWorldPosition(_tmpHip);
            _tmpDir.subVectors(object.position, _tmpHip);
            _tmpDir.y = 0;
          } else {
            _tmpDir.copy(fwd);
          }
          if (_tmpDir.lengthSq() < 1e-4) _tmpDir.copy(fwd);
          _tmpDir.normalize();
          object.velocity.copy(_tmpDir).multiplyScalar(4.2);
          object.velocity.y = 1.25;
          this.kicked = true;
        }
      }
    }

    // Gaze-leads-action anticipation: smoothly orient Neck/Head toward the prop on frame 1
    // (clamped within human comfort limits: yaw ±55°, pitch ±25°).
    if (this.action && actor.bones.Head) {
      actor.bones.Head.getWorldPosition(_tmpHead);
      const dx = object.position.x - _tmpHead.x;
      const dy = object.position.y - _tmpHead.y;
      const dz = object.position.z - _tmpHead.z;
      const horiz = Math.max(0.05, Math.hypot(dx, dz));
      const worldYaw = Math.atan2(dx, dz);
      let relYaw = worldYaw - actor.root.rotation.y;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      relYaw = THREE.MathUtils.clamp(
        relYaw,
        -THREE.MathUtils.degToRad(55),
        THREE.MathUtils.degToRad(55),
      );
      // Calibrated pitch sign works identically across standard and sign-inverted rigs.
      const pitchUp = THREE.MathUtils.clamp(
        Math.atan2(dy, horiz),
        -THREE.MathUtils.degToRad(25),
        THREE.MathUtils.degToRad(25),
      );
      const pitchDown = -pitchUp;
      const gazeRate = this.elapsedInAction < 0.25 ? 12.0 : 6.0;
      const gazeAlpha = dampAlpha(gazeRate, safeDt);
      if (actor.bones.Neck) {
        _savedNeckQ.copy(actor.bones.Neck.quaternion);
        _tmpGazeEuler.set(pitchDown * 0.35 * cal.signs.neckFwdX, relYaw * 0.45, 0, 'XYZ');
        _tmpGazeQ.setFromEuler(_tmpGazeEuler);
        actor.bones.Neck.quaternion.slerp(_tmpGazeQ, gazeAlpha);
        clampBoneAngularVelocity(actor.bones.Neck, _savedNeckQ, maxConvDegPerSec, safeDt);
      }
      _savedHeadQ.copy(actor.bones.Head.quaternion);
      _tmpGazeEuler.set(pitchDown * 0.65 * cal.signs.headDownX, relYaw * 0.55, 0, 'XYZ');
      _tmpGazeQ.setFromEuler(_tmpGazeEuler);
      actor.bones.Head.quaternion.slerp(_tmpGazeQ, gazeAlpha);
      clampBoneAngularVelocity(actor.bones.Head, _savedHeadQ, maxConvDegPerSec, safeDt);
    }

    // Step object physics whenever the object is not held.
    stepObjectPhysics(object, safeDt, options.surfaces);
  }
}
