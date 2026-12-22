import * as THREE from 'three';
import type { ActorRig } from '../types/actor';

export type ContactSocketName = 'mouth_contact' | 'chest_contact' | 'pelvis_contact';

export interface PostureAdaptationResult {
  heightDeltaMeters: number;
  tallerSpinePitchRad: number;
  shorterSpinePitchRad: number;
  tallerHipDropMeters: number;
  tallerKneeBendRad: number;
  shorterTiptoePitchRad: number;
}

export interface TwoBoneIKResult {
  upperAngleRad: number;
  lowerBendRad: number;
  clampedDistance: number;
}

const MAX_COMFORT_SPINE_PITCH_RAD = (28 * Math.PI) / 180; // ~28 degrees comfort limit

/**
 * Analytic 2-Bone IK solver using the Law of Cosines.
 * Returns upper-bone pitch adjustment and knee/elbow bend angle in radians.
 */
export function solveTwoBoneIK(
  upperLength: number,
  lowerLength: number,
  targetDistance: number,
): TwoBoneIKResult {
  const minDist = Math.max(0.02, Math.abs(upperLength - lowerLength) + 0.005);
  const maxDist = Math.max(minDist, upperLength + lowerLength - 0.002);
  const d = Math.max(minDist, Math.min(maxDist, targetDistance));

  const cosUpper =
    (upperLength * upperLength + d * d - lowerLength * lowerLength) / (2 * upperLength * d);
  const cosLower =
    (upperLength * upperLength + lowerLength * lowerLength - d * d) / (2 * upperLength * lowerLength);

  const clampedUpper = Math.max(-1, Math.min(1, cosUpper));
  const clampedLower = Math.max(-1, Math.min(1, cosLower));

  return {
    upperAngleRad: Math.acos(clampedUpper),
    lowerBendRad: Math.PI - Math.acos(clampedLower),
    clampedDistance: d,
  };
}

/**
 * Computes Procedural Posture Adaptation between two actors while preserving
 * their true `heightMeters` (no artificial scaling).
 */
export function computePostureAdaptation(
  actorAHeight: number,
  actorBHeight: number,
  socket: ContactSocketName = 'mouth_contact',
): PostureAdaptationResult {
  // Approximate socket height fraction along body
  const socketRatio = socket === 'mouth_contact' ? 0.9 : socket === 'chest_contact' ? 0.72 : 0.52;
  const deltaY = Math.abs(actorAHeight - actorBHeight) * socketRatio;

  // Distance between faces/chests during close standing contact (~0.32m)
  const reachDist = socket === 'mouth_contact' ? 0.28 : 0.34;
  const desiredPitch = Math.atan2(deltaY, reachDist);

  // Split pitch equally between taller (leaning down) and shorter (tilting up)
  const halfPitch = desiredPitch * 0.5;
  const tallerSpinePitchRad = Math.min(MAX_COMFORT_SPINE_PITCH_RAD, halfPitch);
  const shorterSpinePitchRad = -Math.min(MAX_COMFORT_SPINE_PITCH_RAD, halfPitch);

  // Overflow beyond comfortable spine pitch -> hip drop + 2-Bone Leg IK / tiptoes
  const coveredDelta = Math.tan(tallerSpinePitchRad) * reachDist * 2;
  const overflow = Math.max(0, deltaY - coveredDelta);

  const tallerHeight = Math.max(actorAHeight, actorBHeight);
  const legUpper = tallerHeight * 0.245;
  const legLower = tallerHeight * 0.245;
  const tallerHipDropMeters = Math.min(0.14, overflow * 0.6);

  let tallerKneeBendRad = 0;
  if (tallerHipDropMeters > 0.002) {
    const newLegDist = Math.max(0.1, legUpper + legLower - tallerHipDropMeters);
    tallerKneeBendRad = solveTwoBoneIK(legUpper, legLower, newLegDist).lowerBendRad;
  }

  const shorterTiptoePitchRad = Math.min((22 * Math.PI) / 180, overflow * 1.4);

  return {
    heightDeltaMeters: deltaY,
    tallerSpinePitchRad,
    shorterSpinePitchRad,
    tallerHipDropMeters,
    tallerKneeBendRad,
    shorterTiptoePitchRad,
  };
}

/**
 * Evaluates a normalized proximity-driven corrective blendshape weight in [0, 1].
 */
export function evaluateProximityMorph(
  distanceMeters: number,
  activationRadiusMeters: number,
  fullContactMeters = 0.02,
): number {
  if (distanceMeters >= activationRadiusMeters) return 0;
  if (distanceMeters <= fullContactMeters) return 1;
  return 1 - (distanceMeters - fullContactMeters) / Math.max(0.001, activationRadiusMeters - fullContactMeters);
}

/**
 * Manages synchronized paired interactions on a shared `PairAnchor` node with
 * locked timeline clock, `pace` (`timeScale`) control, Procedural Posture Adaptation,
 * and proximity-driven corrective morph updates.
 */
export class PairedInteractionController {
  private readonly pairAnchor = new THREE.Group();
  private active = false;
  private pace = 1.0;
  private clockSec = 0;
  private actorA: ActorRig | null = null;
  private actorB: ActorRig | null = null;
  private socket: ContactSocketName = 'mouth_contact';

  constructor() {
    this.pairAnchor.name = 'limelight_pair_anchor';
  }

  getAnchor(): THREE.Group {
    return this.pairAnchor;
  }

  isActive(): boolean {
    return this.active;
  }

  getPace(): number {
    return this.pace;
  }

  setPace(pace: number): void {
    this.pace = Math.max(0.2, Math.min(3.0, pace));
  }

  getClockSec(): number {
    return this.clockSec;
  }

  start(params: {
    actorA: ActorRig;
    actorB: ActorRig;
    anchorPosition: THREE.Vector3;
    anchorRotationY?: number;
    socket?: ContactSocketName;
    pace?: number;
  }): PostureAdaptationResult {
    this.actorA = params.actorA;
    this.actorB = params.actorB;
    this.socket = params.socket ?? 'mouth_contact';
    this.pace = Math.max(0.2, Math.min(3.0, params.pace ?? 1.0));
    this.clockSec = 0;
    this.active = true;

    this.pairAnchor.position.copy(params.anchorPosition);
    this.pairAnchor.rotation.y = params.anchorRotationY ?? 0;

    // Position actors facing each other across the shared PairAnchor
    params.actorA.root.position.set(params.anchorPosition.x, params.anchorPosition.y, params.anchorPosition.z + 0.18);
    params.actorA.root.rotation.y = Math.PI;
    params.actorB.root.position.set(params.anchorPosition.x, params.anchorPosition.y, params.anchorPosition.z - 0.18);
    params.actorB.root.rotation.y = 0;

    return this.applyPostureAdaptation();
  }

  applyPostureAdaptation(): PostureAdaptationResult {
    if (!this.actorA || !this.actorB) {
      return {
        heightDeltaMeters: 0,
        tallerSpinePitchRad: 0,
        shorterSpinePitchRad: 0,
        tallerHipDropMeters: 0,
        tallerKneeBendRad: 0,
        shorterTiptoePitchRad: 0,
      };
    }

    const res = computePostureAdaptation(
      this.actorA.heightMeters,
      this.actorB.heightMeters,
      this.socket,
    );

    const taller = this.actorA.heightMeters >= this.actorB.heightMeters ? this.actorA : this.actorB;
    const shorter = taller === this.actorA ? this.actorB : this.actorA;

    // Distribute spine/neck/head pitch across canonical chain
    const distributePitch = (rig: ActorRig, totalRad: number) => {
      if (rig.bones.Spine) rig.bones.Spine.rotation.x = totalRad * 0.25;
      if (rig.bones.Chest) rig.bones.Chest.rotation.x = totalRad * 0.3;
      if (rig.bones.Neck) rig.bones.Neck.rotation.x = totalRad * 0.25;
      if (rig.bones.Head) rig.bones.Head.rotation.x = totalRad * 0.2;
    };

    distributePitch(taller, res.tallerSpinePitchRad);
    distributePitch(shorter, res.shorterSpinePitchRad);

    // Overflow knee bend (2-Bone Leg IK) on taller actor
    if (res.tallerKneeBendRad > 0) {
      if (taller.bones.LeftUpLeg) taller.bones.LeftUpLeg.rotation.x = -res.tallerKneeBendRad * 0.5;
      if (taller.bones.RightUpLeg) taller.bones.RightUpLeg.rotation.x = -res.tallerKneeBendRad * 0.5;
      if (taller.bones.LeftLeg) taller.bones.LeftLeg.rotation.x = res.tallerKneeBendRad;
      if (taller.bones.RightLeg) taller.bones.RightLeg.rotation.x = res.tallerKneeBendRad;
    }

    // Overflow tiptoe ankle pitch on shorter actor
    if (res.shorterTiptoePitchRad > 0) {
      if (shorter.bones.LeftFoot) shorter.bones.LeftFoot.rotation.x = res.shorterTiptoePitchRad;
      if (shorter.bones.RightFoot) shorter.bones.RightFoot.rotation.x = res.shorterTiptoePitchRad;
    }

    return res;
  }

  update(deltaSec: number): void {
    if (!this.active || !this.actorA || !this.actorB) return;
    this.clockSec += deltaSec * this.pace;

    // Drive proximity-driven corrective morphs when partner bones are close
    const headA = this.actorA.bones.Head;
    const headB = this.actorB.bones.Head;
    if (headA && headB) {
      const posA = headA.getWorldPosition(new THREE.Vector3());
      const posB = headB.getWorldPosition(new THREE.Vector3());
      const dist = posA.distanceTo(posB);
      const weight = evaluateProximityMorph(dist, 0.45, 0.14);
      this.actorA.setBlendshape('cheekPuff', weight * 0.35);
      this.actorB.setBlendshape('cheekPuff', weight * 0.35);
    }
  }

  stop(): void {
    this.active = false;
    this.actorA = null;
    this.actorB = null;
    this.clockSec = 0;
  }
}
