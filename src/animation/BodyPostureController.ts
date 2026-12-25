import * as THREE from 'three';
import type { ActorRig } from '../types/actor';

export type BodyPostureId =
  | 'standing'
  | 'crouching'
  | 'kneeling'
  | 'sitting'
  | 'prone'
  | 'supine'
  | 'side_lying';

export const ALL_BODY_POSTURES: readonly BodyPostureId[] = [
  'standing',
  'crouching',
  'kneeling',
  'sitting',
  'prone',
  'supine',
  'side_lying',
] as const;

type PostureBoneName =
  | 'Hips'
  | 'Spine'
  | 'Chest'
  | 'Neck'
  | 'Head'
  | 'LeftUpLeg'
  | 'RightUpLeg'
  | 'LeftLeg'
  | 'RightLeg'
  | 'LeftFoot'
  | 'RightFoot'
  | 'LeftArm'
  | 'RightArm';

type EulerTuple = [x: number, y: number, z: number];

type PosturePoseSpec = Record<PostureBoneName, EulerTuple>;

/**
 * Anatomical ROM limits (radians, local XYZ Euler) enforced on every controlled bone.
 * Three-VRM normalized axes after rotateVRM0:
 *   thigh forward = -X
 *   knee bend backward = +X (never negative)
 *   Spine/Chest/Head forward = -X
 */
const BONE_ROM_LIMITS: Partial<Record<PostureBoneName, { x: [number, number]; y: [number, number]; z: [number, number] }>> = {
  Spine: { x: [-1.1, 0.65], y: [-0.7, 0.7], z: [-0.55, 0.55] },
  Chest: { x: [-0.85, 0.55], y: [-0.65, 0.65], z: [-0.5, 0.5] },
  Neck: { x: [-0.75, 0.65], y: [-0.85, 0.85], z: [-0.5, 0.5] },
  Head: { x: [-0.8, 0.7], y: [-1.15, 1.15], z: [-0.55, 0.55] },
  LeftUpLeg: { x: [-2.35, 0.7], y: [-0.8, 0.8], z: [-0.75, 0.9] },
  RightUpLeg: { x: [-2.35, 0.7], y: [-0.8, 0.8], z: [-0.9, 0.75] },
  // Knees only bend backward (+X), never hyper-extend forward (< 0)
  LeftLeg: { x: [0, 2.55], y: [-0.2, 0.2], z: [-0.12, 0.12] },
  RightLeg: { x: [0, 2.55], y: [-0.2, 0.2], z: [-0.12, 0.12] },
  LeftFoot: { x: [-0.75, 0.95], y: [-0.35, 0.35], z: [-0.35, 0.35] },
  RightFoot: { x: [-0.75, 0.95], y: [-0.35, 0.35], z: [-0.35, 0.35] },
  LeftArm: { x: [-2.4, 1.0], y: [-1.2, 1.2], z: [-0.8, 1.65] },
  RightArm: { x: [-2.4, 1.0], y: [-1.2, 1.2], z: [-1.65, 0.8] },
};

/**
 * Target local XYZ Euler rotations (radians) for all 7 canonical body postures.
 * Note: in Three-VRM normalized bone space after rotateVRM0, POSITIVE Z lowers LeftArm
 * and NEGATIVE Z lowers RightArm down from the T-pose rest orientation.
 */
const POSTURE_POSES: Record<BodyPostureId, PosturePoseSpec> = {
  standing: {
    Hips: [0, 0, 0],
    Spine: [0, 0, 0],
    Chest: [0, 0, 0],
    Neck: [0, 0, 0],
    Head: [0, 0, 0],
    LeftUpLeg: [0, 0, 0.02],
    RightUpLeg: [0, 0, -0.02],
    LeftLeg: [0.03, 0, 0],
    RightLeg: [0.03, 0, 0],
    LeftFoot: [-0.02, 0, 0],
    RightFoot: [-0.02, 0, 0],
    LeftArm: [0.06, 0, 1.25],
    RightArm: [0.06, 0, -1.25],
  },
  crouching: {
    Hips: [-0.18, 0, 0],
    Spine: [-0.28, 0, 0],
    Chest: [-0.2, 0, 0],
    Neck: [0.18, 0, 0],
    Head: [0.22, 0, 0],
    LeftUpLeg: [-1.18, 0.08, 0.12],
    RightUpLeg: [-1.18, -0.08, -0.12],
    LeftLeg: [1.85, 0, 0],
    RightLeg: [1.85, 0, 0],
    LeftFoot: [-0.52, 0, 0],
    RightFoot: [-0.52, 0, 0],
    LeftArm: [-0.35, 0, 0.95],
    RightArm: [-0.35, 0, -0.95],
  },
  kneeling: {
    Hips: [0, 0, 0],
    Spine: [-0.06, 0, 0],
    Chest: [-0.04, 0, 0],
    Neck: [0.04, 0, 0],
    Head: [0.04, 0, 0],
    LeftUpLeg: [-0.08, 0, 0.05],
    RightUpLeg: [-0.08, 0, -0.05],
    LeftLeg: [1.54, 0, 0],
    RightLeg: [1.54, 0, 0],
    LeftFoot: [0.35, 0, 0],
    RightFoot: [0.35, 0, 0],
    LeftArm: [-0.1, 0, 1.18],
    RightArm: [-0.1, 0, -1.18],
  },
  sitting: {
    Hips: [0, 0, 0],
    Spine: [-0.05, 0, 0],
    Chest: [-0.03, 0, 0],
    Neck: [0.02, 0, 0],
    Head: [0.03, 0, 0],
    LeftUpLeg: [-1.52, 0.05, 0.06],
    RightUpLeg: [-1.52, -0.05, -0.06],
    LeftLeg: [1.52, 0, 0],
    RightLeg: [1.52, 0, 0],
    LeftFoot: [0, 0, 0],
    RightFoot: [0, 0, 0],
    LeftArm: [-0.18, 0, 1.08],
    RightArm: [-0.18, 0, -1.08],
  },
  prone: {
    // Pitched horizontal face-down (+PI/2 around X)
    Hips: [Math.PI / 2, 0, 0],
    Spine: [-0.08, 0, 0],
    Chest: [-0.1, 0, 0],
    Neck: [-0.12, 0.2, 0],
    Head: [-0.15, 0.35, 0],
    LeftUpLeg: [0.04, 0, 0.06],
    RightUpLeg: [0.04, 0, -0.06],
    LeftLeg: [0.1, 0, 0],
    RightLeg: [0.1, 0, 0],
    LeftFoot: [0.4, 0, 0],
    RightFoot: [0.4, 0, 0],
    LeftArm: [-0.6, 0, 0.35],
    RightArm: [-0.6, 0, -0.35],
  },
  supine: {
    // Pitched horizontal face-up (-PI/2 around X)
    Hips: [-Math.PI / 2, 0, 0],
    Spine: [0.04, 0, 0],
    Chest: [0.03, 0, 0],
    Neck: [-0.04, 0, 0],
    Head: [-0.05, 0.08, 0],
    LeftUpLeg: [-0.06, 0, 0.07],
    RightUpLeg: [-0.06, 0, -0.07],
    LeftLeg: [0.12, 0, 0],
    RightLeg: [0.12, 0, 0],
    LeftFoot: [0.25, 0, 0],
    RightFoot: [0.25, 0, 0],
    LeftArm: [0.05, 0, 0.85],
    RightArm: [0.05, 0, -0.85],
  },
  side_lying: {
    // Rolled onto side (PI/2 around Z) with relaxed torso and legs
    Hips: [0, 0, Math.PI / 2],
    Spine: [-0.06, 0.04, -0.05],
    Chest: [-0.05, 0.04, -0.04],
    Neck: [-0.04, 0, -0.06],
    Head: [-0.05, 0.08, -0.08],
    LeftUpLeg: [-0.38, 0, 0.08],
    RightUpLeg: [-0.18, 0, -0.04],
    LeftLeg: [0.58, 0, 0],
    RightLeg: [0.32, 0, 0],
    LeftFoot: [0.15, 0, 0],
    RightFoot: [0.15, 0, 0],
    LeftArm: [-0.28, 0, 0.95],
    RightArm: [0.05, 0, -0.6],
  },
};

const CONTROLLED_BONES: readonly PostureBoneName[] = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftUpLeg',
  'RightUpLeg',
  'LeftLeg',
  'RightLeg',
  'LeftFoot',
  'RightFoot',
  'LeftArm',
  'RightArm',
] as const;

const BODY_THICKNESS_BASE = 0.11;

const POSTURE_PATTERNS: ReadonlyArray<{ posture: BodyPostureId; patterns: RegExp[] }> = [
  {
    posture: 'side_lying',
    patterns: [
      /\bside[- ]lying\b/i,
      /\b(?:on|onto) (?:his|her|their|its|my|your|the) side\b/i,
      /\bcurls? up\b/i,
      /\bcurled up\b/i,
      /\brolls? onto (?:his|her|their|my|your) side\b/i,
      /\brolled onto (?:his|her|their|my|your) side\b/i,
      /\blying on (?:his|her|their|my|your) side\b/i,
    ],
  },
  {
    posture: 'prone',
    patterns: [
      /\bprone\b/i,
      /\bface[- ]down\b/i,
      /\bon (?:his|her|their|its|my|your) (?:stomach|belly|front)\b/i,
      /\bbelly[- ]down\b/i,
      /\bcrawling\b/i,
      /\bcrawls\b/i,
    ],
  },
  {
    posture: 'supine',
    patterns: [
      /\bsupine\b/i,
      /\bface[- ]up\b/i,
      /\bon (?:his|her|their|its|my|your) back\b/i,
      /\blying (?:down|flat|back)\b/i,
      /\blies (?:down|flat|back)\b/i,
      /\blay(?:s|ing)? (?:down|flat|back)\b/i,
      /\bsprawled\b/i,
    ],
  },
  {
    posture: 'kneeling',
    patterns: [
      /\bkneel(?:s|ed|ing)?\b/i,
      /\bknelt\b/i,
      /\bon (?:his|her|their|its|my|your) knees\b/i,
      /\bdown on one knee\b/i,
      /\bdrops? to (?:his|her|their|my|your) knees\b/i,
    ],
  },
  {
    posture: 'crouching',
    patterns: [
      /\bcrouch(?:es|ed|ing)?\b/i,
      /\bsquat(?:s|ted|ting)?\b/i,
      /\bhunker(?:s|ed|ing)? down\b/i,
      /\bduck(?:s|ed|ing)? low\b/i,
    ],
  },
  {
    posture: 'sitting',
    patterns: [
      /\bsit(?:s|ting)?\b/i,
      /\bsat\b/i,
      /\bseated\b/i,
      /\btakes? a seat\b/i,
      /\bcross[- ]legged\b/i,
      /\bperched\b/i,
    ],
  },
  {
    posture: 'standing',
    patterns: [
      /\bstand(?:s|ing)?\b/i,
      /\bstood\b/i,
      /\bgets? up\b/i,
      /\brises? to (?:his|her|their|my|your) feet\b/i,
      /\bon (?:his|her|their|my|your) feet\b/i,
      /\bupright\b/i,
    ],
  },
];

/**
 * Infers a canonical body posture from natural-language stage direction or narration.
 * Returns null if no explicit body posture is mentioned.
 */
export function inferBodyPostureFromText(text: string): BodyPostureId | null {
  if (!text) return null;
  for (const entry of POSTURE_PATTERNS) {
    for (const pattern of entry.patterns) {
      if (pattern.test(text)) {
        return entry.posture;
      }
    }
  }
  return null;
}

const armSignCache = new WeakMap<ActorRig, { left: 1 | -1; right: 1 | -1 }>();
const legSignCache = new WeakMap<
  ActorRig,
  { leftKnee: 1 | -1; rightKnee: 1 | -1; leftThighFwd: 1 | -1; rightThighFwd: 1 | -1 }
>();
const _probeOrigQ = new THREE.Quaternion();
const _probeDeltaQ = new THREE.Quaternion();
const _probeBefore = new THREE.Vector3();
const _probeAfter = new THREE.Vector3();

/**
 * Generalized, rig-agnostic probe that determines once per actor whether `+X` or `-X`
 * bends each knee BACKWARD (child foot moves behind actor facing) and swings each thigh
 * FORWARD (child knee moves ahead of actor facing). Eliminates digitigrade knees on any VRM.
 */
function getLegBendSigns(actor: ActorRig): {
  leftKnee: 1 | -1;
  rightKnee: 1 | -1;
  leftThighFwd: 1 | -1;
  rightThighFwd: 1 | -1;
} {
  const cached = legSignCache.get(actor);
  if (cached) return cached;

  const yaw = actor.root.rotation.y;
  const fwdX = Math.sin(yaw);
  const fwdZ = Math.cos(yaw);

  const probeDir = (
    upper: THREE.Bone | undefined,
    child: THREE.Bone | undefined,
    wantForward: boolean,
    fallback: 1 | -1,
  ): 1 | -1 => {
    if (!upper || !child) return fallback;
    actor.root.updateMatrixWorld(true);
    _probeOrigQ.copy(upper.quaternion);
    child.getWorldPosition(_probeBefore);
    _probeDeltaQ.setFromEuler(new THREE.Euler(0.2, 0, 0));
    upper.quaternion.multiply(_probeDeltaQ);
    actor.root.updateMatrixWorld(true);
    child.getWorldPosition(_probeAfter);
    upper.quaternion.copy(_probeOrigQ);
    actor.root.updateMatrixWorld(true);
    const dot = (_probeAfter.x - _probeBefore.x) * fwdX + (_probeAfter.z - _probeBefore.z) * fwdZ;
    if (Math.abs(dot) < 1e-4) return fallback;
    return wantForward ? (dot > 0 ? 1 : -1) : dot < 0 ? 1 : -1;
  };

  const signs = {
    leftKnee: probeDir(actor.bones.LeftLeg, actor.bones.LeftFoot, false, 1),
    rightKnee: probeDir(actor.bones.RightLeg, actor.bones.RightFoot, false, 1),
    leftThighFwd: probeDir(actor.bones.LeftUpLeg, actor.bones.LeftLeg, true, -1),
    rightThighFwd: probeDir(actor.bones.RightUpLeg, actor.bones.RightLeg, true, -1),
  };
  legSignCache.set(actor, signs);
  return signs;
}

/**
 * Generalized, rig-agnostic probe that determines once per actor whether `+Z` or `-Z`
 * lowers `LeftArm` and `RightArm` in world space. Works identically across VRM 0.x,
 * VRM 1.0, and custom GLBs without hardcoding version-specific sign assumptions.
 */
function getArmDownSigns(actor: ActorRig): { left: 1 | -1; right: 1 | -1 } {
  const cached = armSignCache.get(actor);
  if (cached) return cached;

  const probeSide = (upper?: THREE.Bone, child?: THREE.Bone, fallback: 1 | -1 = 1): 1 | -1 => {
    if (!upper || !child) return fallback;
    actor.root.updateMatrixWorld(true);
    _probeOrigQ.copy(upper.quaternion);
    child.getWorldPosition(_probeBefore);
    _probeDeltaQ.setFromEuler(new THREE.Euler(0, 0, 0.2));
    upper.quaternion.multiply(_probeDeltaQ);
    actor.root.updateMatrixWorld(true);
    child.getWorldPosition(_probeAfter);
    upper.quaternion.copy(_probeOrigQ);
    actor.root.updateMatrixWorld(true);
    const dy = _probeAfter.y - _probeBefore.y;
    if (Math.abs(dy) < 1e-4) return fallback;
    return dy < 0 ? 1 : -1;
  };

  const signs = {
    left: probeSide(actor.bones.LeftArm, actor.bones.LeftForeArm, 1),
    right: probeSide(actor.bones.RightArm, actor.bones.RightForeArm, -1),
  };
  armSignCache.set(actor, signs);
  return signs;
}

function clampEulerToRom(
  boneName: PostureBoneName,
  euler: THREE.Euler,
  armSigns?: { left: 1 | -1; right: 1 | -1 },
  legSigns?: { leftKnee: 1 | -1; rightKnee: 1 | -1; leftThighFwd: 1 | -1; rightThighFwd: 1 | -1 },
): THREE.Euler {
  if (boneName === 'LeftLeg' && legSigns) {
    euler.set(
      legSigns.leftKnee === 1
        ? THREE.MathUtils.clamp(euler.x, 0, 2.55)
        : THREE.MathUtils.clamp(euler.x, -2.55, 0),
      THREE.MathUtils.clamp(euler.y, -0.2, 0.2),
      THREE.MathUtils.clamp(euler.z, -0.12, 0.12),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightLeg' && legSigns) {
    euler.set(
      legSigns.rightKnee === 1
        ? THREE.MathUtils.clamp(euler.x, 0, 2.55)
        : THREE.MathUtils.clamp(euler.x, -2.55, 0),
      THREE.MathUtils.clamp(euler.y, -0.2, 0.2),
      THREE.MathUtils.clamp(euler.z, -0.12, 0.12),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'LeftUpLeg' && legSigns) {
    euler.set(
      legSigns.leftThighFwd === -1
        ? THREE.MathUtils.clamp(euler.x, -2.35, 0.7)
        : THREE.MathUtils.clamp(euler.x, -0.7, 2.35),
      THREE.MathUtils.clamp(euler.y, -0.8, 0.8),
      THREE.MathUtils.clamp(euler.z, -0.75, 0.9),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightUpLeg' && legSigns) {
    euler.set(
      legSigns.rightThighFwd === -1
        ? THREE.MathUtils.clamp(euler.x, -2.35, 0.7)
        : THREE.MathUtils.clamp(euler.x, -0.7, 2.35),
      THREE.MathUtils.clamp(euler.y, -0.8, 0.8),
      THREE.MathUtils.clamp(euler.z, -0.9, 0.75),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'LeftArm' && armSigns) {
    euler.set(
      THREE.MathUtils.clamp(euler.x, -2.4, 1.0),
      THREE.MathUtils.clamp(euler.y, -1.2, 1.2),
      armSigns.left === 1
        ? THREE.MathUtils.clamp(euler.z, -0.8, 1.65)
        : THREE.MathUtils.clamp(euler.z, -1.65, 0.8),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightArm' && armSigns) {
    euler.set(
      THREE.MathUtils.clamp(euler.x, -2.4, 1.0),
      THREE.MathUtils.clamp(euler.y, -1.2, 1.2),
      armSigns.right === -1
        ? THREE.MathUtils.clamp(euler.z, -1.65, 0.8)
        : THREE.MathUtils.clamp(euler.z, -0.8, 1.65),
      'XYZ',
    );
    return euler;
  }
  const limits = BONE_ROM_LIMITS[boneName];
  if (!limits) return euler;
  euler.set(
    THREE.MathUtils.clamp(euler.x, limits.x[0], limits.x[1]),
    THREE.MathUtils.clamp(euler.y, limits.y[0], limits.y[1]),
    THREE.MathUtils.clamp(euler.z, limits.z[0], limits.z[1]),
    'XYZ',
  );
  return euler;
}

export interface BodyPostureControllerOptions {
  /** Initial posture (default: 'standing'). */
  initialPosture?: BodyPostureId;
  /** Frame-rate-independent rotation blend speed (default: 4.2 -> <12 deg/frame peak at 30 FPS). */
  transitionSpeed?: number;
  /** Frame-rate-independent vertical floor-grounding blend speed (default: 12). */
  groundingSpeed?: number;
}

/**
 * Computes the world-space Y coordinate of the lowest anatomical support point
 * for the given posture:
 *   - standing / crouching / sitting: LeftFoot / RightFoot
 *   - kneeling: LeftLeg / RightLeg (knees)
 *   - prone / supine / side_lying: min(Hips, Chest, Head) - bodyThickness (~0.11m * scale)
 */
export function computeLowestSupportY(rig: ActorRig, posture: BodyPostureId): number {
  rig.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));
  const pos = new THREE.Vector3();
  let lowest = Infinity;

  if (posture === 'standing' || posture === 'crouching' || posture === 'sitting') {
    for (const bone of [rig.bones.LeftFoot, rig.bones.RightFoot]) {
      if (!bone) continue;
      bone.getWorldPosition(pos);
      lowest = Math.min(lowest, pos.y);
    }
  } else if (posture === 'kneeling') {
    for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
      if (!bone) continue;
      bone.getWorldPosition(pos);
      lowest = Math.min(lowest, pos.y);
    }
  } else {
    const bodyThickness = BODY_THICKNESS_BASE * scale;
    for (const bone of [rig.bones.Hips, rig.bones.Chest, rig.bones.Head]) {
      if (!bone) continue;
      bone.getWorldPosition(pos);
      lowest = Math.min(lowest, pos.y - bodyThickness);
    }
  }

  return Number.isFinite(lowest) ? lowest : 0;
}

/**
 * Smoothly transitions an ActorRig between canonical body postures with:
 *   - frame-rate-independent slerp/lerp (`1 - Math.exp(-speed * dt)`)
 *   - anatomical ROM clamping (no backward knees, no inverted spines)
 *   - dynamic floor grounding so the lowest support rests on `y = 0`
 */
export class BodyPostureController {
  private targetPosture: BodyPostureId;
  private readonly transitionSpeed: number;
  private readonly groundingSpeed: number;
  private readonly targetEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  private readonly targetQuat = new THREE.Quaternion();
  private readonly tempEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  constructor(options: BodyPostureControllerOptions = {}) {
    this.targetPosture = options.initialPosture ?? 'standing';
    this.transitionSpeed = options.transitionSpeed ?? 4.2;
    this.groundingSpeed = options.groundingSpeed ?? 12;
  }

  getPosture(): BodyPostureId {
    return this.targetPosture;
  }

  setPosture(posture: BodyPostureId): void {
    this.targetPosture = posture;
  }

  /**
   * Immediately snaps the rig to the given posture and grounds it on `y = 0`.
   * Useful for initializing a rig at the start of a scene or transition test.
   */
  snapToPosture(rig: ActorRig, posture: BodyPostureId): void {
    this.targetPosture = posture;
    const pose = POSTURE_POSES[posture];
    const armSigns = getArmDownSigns(rig);
    const legSigns = getLegBendSigns(rig);
    for (const boneName of CONTROLLED_BONES) {
      const bone = rig.bones[boneName];
      if (!bone) continue;
      const [rx, ry, rz] = pose[boneName];
      const mappedRx =
        boneName === 'LeftLeg'
          ? Math.abs(rx) * legSigns.leftKnee
          : boneName === 'RightLeg'
            ? Math.abs(rx) * legSigns.rightKnee
            : boneName === 'LeftUpLeg'
              ? rx * -legSigns.leftThighFwd
              : boneName === 'RightUpLeg'
                ? rx * -legSigns.rightThighFwd
                : rx;
      const mappedRz =
        boneName === 'LeftArm'
          ? Math.abs(rz) * armSigns.left
          : boneName === 'RightArm'
            ? Math.abs(rz) * armSigns.right
            : rz;
      this.targetEuler.set(mappedRx, ry, mappedRz, 'XYZ');
      clampEulerToRom(boneName, this.targetEuler, armSigns, legSigns);
      bone.quaternion.setFromEuler(this.targetEuler);
    }
    const lowestY = computeLowestSupportY(rig, posture);
    rig.root.position.y -= lowestY;
    rig.root.updateMatrixWorld(true);
  }

  /**
   * Advances the rig toward the active target posture by `dt` seconds.
   * Applies ROM clamping and adjusts `rig.root.position.y` smoothly to keep
   * the lowest anatomical support resting on `y = 0`.
   */
  update(rig: ActorRig, dt: number): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (safeDt === 0) return;

    const rotAlpha = 1 - Math.exp(-this.transitionSpeed * safeDt);
    const groundAlpha = 1 - Math.exp(-this.groundingSpeed * safeDt);
    const pose = POSTURE_POSES[this.targetPosture];
    const armSigns = getArmDownSigns(rig);
    const legSigns = getLegBendSigns(rig);

    for (const boneName of CONTROLLED_BONES) {
      const bone = rig.bones[boneName];
      if (!bone) continue;
      const [rx, ry, rz] = pose[boneName];
      const mappedRx =
        boneName === 'LeftLeg'
          ? Math.abs(rx) * legSigns.leftKnee
          : boneName === 'RightLeg'
            ? Math.abs(rx) * legSigns.rightKnee
            : boneName === 'LeftUpLeg'
              ? rx * -legSigns.leftThighFwd
              : boneName === 'RightUpLeg'
                ? rx * -legSigns.rightThighFwd
                : rx;
      const mappedRz =
        boneName === 'LeftArm'
          ? Math.abs(rz) * armSigns.left
          : boneName === 'RightArm'
            ? Math.abs(rz) * armSigns.right
            : rz;
      this.targetEuler.set(mappedRx, ry, mappedRz, 'XYZ');
      clampEulerToRom(boneName, this.targetEuler, armSigns, legSigns);
      this.targetQuat.setFromEuler(this.targetEuler);
      bone.quaternion.slerp(this.targetQuat, rotAlpha);

      // Re-clamp post-slerp to guarantee anatomical invariants (e.g. knees always bend backward)
      this.tempEuler.setFromQuaternion(bone.quaternion, 'XYZ');
      const prevX = this.tempEuler.x;
      const prevY = this.tempEuler.y;
      const prevZ = this.tempEuler.z;
      clampEulerToRom(boneName, this.tempEuler, armSigns, legSigns);
      if (
        this.tempEuler.x !== prevX ||
        this.tempEuler.y !== prevY ||
        this.tempEuler.z !== prevZ
      ) {
        bone.quaternion.setFromEuler(this.tempEuler);
      }
    }

    const lowestY = computeLowestSupportY(rig, this.targetPosture);
    const targetRootY = rig.root.position.y - lowestY;
    rig.root.position.y = THREE.MathUtils.lerp(rig.root.position.y, targetRootY, groundAlpha);
    rig.root.updateMatrixWorld(true);
  }
}
