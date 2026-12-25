import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import {
  calibrateRig,
  clampBoneAngularVelocity,
  dampAlpha,
  getMaxAngularVelocityDegPerSec,
  type RigSigns,
} from './RigFrame';

export type BodyPostureId =
  | 'standing'
  | 'crouching'
  | 'kneeling'
  | 'sitting'
  | 'prone'
  | 'supine'
  | 'side_lying';

export type PostureTransitionPhase =
  | 'idle'
  | 'half_kneel_descent'
  | 'weight_shift'
  | 'double_kneel_settle'
  | 'plant_lead_foot'
  | 'drive_up'
  | 'nose_over_toes';

export interface CoMOverSupportResult {
  comXZ: { x: number; z: number };
  supportCenterXZ: { x: number; z: number };
  offsetMm: number;
  inPolygon: boolean;
}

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

type TransitionSequenceKind =
  | 'stand_to_kneel'
  | 'kneel_to_stand'
  | 'sit_to_stand'
  | 'stand_to_sit';

/**
 * Anatomical ROM limits (radians, local XYZ Euler relative to rest pose) enforced on every controlled bone.
 * Three-VRM normalized axes after rotateVRM0:
 *   thigh forward = -X
 *   knee bend backward = +X (never negative)
 *   Spine/Chest/Head forward = -X in canonical spec (mapped via RigSigns)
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
  // Allow natural plantarflexion up to ~89 deg so kneeling insteps rest flat behind shins
  LeftFoot: { x: [-0.8, 1.55], y: [-0.35, 0.35], z: [-0.35, 0.35] },
  RightFoot: { x: [-0.8, 1.55], y: [-0.35, 0.35], z: [-0.35, 0.35] },
  LeftArm: { x: [-2.4, 1.0], y: [-1.2, 1.2], z: [-0.8, 1.65] },
  RightArm: { x: [-2.4, 1.0], y: [-1.2, 1.2], z: [-1.65, 0.8] },
};

/**
 * Target local XYZ Euler rotations (radians, relative to bind/rest pose) for all 7 canonical body postures.
 * Subtle bilateral asymmetry is baked into standing and kneeling so rigs never look robotically mirrored.
 */
const POSTURE_POSES: Record<BodyPostureId, PosturePoseSpec> = {
  standing: {
    Hips: [0, 0.015, 0],
    Spine: [0, -0.01, 0.01],
    Chest: [0, -0.01, -0.008],
    Neck: [0.008, 0.015, 0],
    Head: [0.006, 0.01, -0.012],
    LeftUpLeg: [-0.012, 0.025, 0.028],
    RightUpLeg: [0.008, -0.018, -0.02],
    LeftLeg: [0.042, 0, 0],
    RightLeg: [0.024, 0, 0],
    LeftFoot: [-0.03, 0, 0],
    RightFoot: [-0.032, 0, 0],
    LeftArm: [0.045, 0.02, 1.24],
    RightArm: [0.075, -0.02, -1.27],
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
    // Shins reach slightly past 90 deg relative to world vertical (totalShin >= pi/2)
    // so foot/ankle bones rest at or above knee height, never hanging below knees.
    // Insteps are plantarflexed flat back behind the shins (~80-83 deg).
    Hips: [0, 0.018, 0],
    Spine: [-0.06, -0.015, 0.012],
    Chest: [-0.04, -0.012, -0.008],
    Neck: [-0.05, 0.02, 0],
    Head: [-0.04, 0.015, -0.015],
    LeftUpLeg: [-0.07, 0.02, 0.055],
    RightUpLeg: [-0.09, -0.015, -0.045],
    LeftLeg: [1.66, 0, 0],
    RightLeg: [1.69, 0, 0],
    LeftFoot: [1.38, 0, 0],
    RightFoot: [1.44, 0, 0],
    LeftArm: [-0.12, 0.025, 1.16],
    RightArm: [-0.08, -0.02, -1.21],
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

/**
 * Intermediate biomechanical transition keyframes for staged multi-phase posture changes.
 * In Three.js right-handed space (+X = left, +Y = up, +Z = forward):
 *   - Positive Hips.x pitches pelvis forward (anterior tilt toward +Z).
 *   - Negative Spine.x / Chest.x in spec maps via -signs.spineFwdX to forward lean (+Z).
 *   - Negative Neck.x / Head.x pitches head upward to counter-balance forward torso lean.
 *   - Positive Hips.z / Spine.z leans right (-X); negative leans left (+X).
 */
const TRANSITION_POSES = {
  // standing -> kneeling (Phase 1): lead (Left) foot & trailing (Right) knee reach y=0 together
  stand_to_kneel_half_kneel: {
    Hips: [0.06, -0.02, 0.02],
    Spine: [-0.14, 0.02, -0.02],
    Chest: [-0.08, 0.01, -0.01],
    Neck: [-0.1, 0, 0],
    Head: [-0.1, 0, 0],
    LeftUpLeg: [-1.49, 0.04, 0.06],
    RightUpLeg: [0.18, -0.02, -0.05],
    LeftLeg: [1.98, 0, 0],
    RightLeg: [1.42, 0, 0],
    LeftFoot: [-0.55, 0, 0],
    RightFoot: [1.36, 0, 0],
    LeftArm: [-0.22, 0.02, 1.04],
    RightArm: [0.04, -0.02, -1.14],
  } as PosturePoseSpec,

  // standing -> kneeling (Phase 2): pelvis/CoM shifts horizontally toward grounded trailing (Right) knee
  stand_to_kneel_weight_shift: {
    Hips: [0.04, -0.01, 0.045],
    Spine: [-0.16, 0.02, 0.07],
    Chest: [-0.1, 0.01, 0.04],
    Neck: [-0.12, 0, -0.04],
    Head: [-0.11, 0, -0.03],
    LeftUpLeg: [-1.18, 0.03, 0.06],
    RightUpLeg: [0.08, -0.02, -0.05],
    LeftLeg: [1.96, 0, 0],
    RightLeg: [1.56, 0, 0],
    LeftFoot: [-0.1, 0, 0],
    RightFoot: [1.38, 0, 0],
    LeftArm: [-0.24, 0.02, 1.02],
    RightArm: [0.0, -0.02, -1.18],
  } as PosturePoseSpec,

  // kneeling -> standing (Phase 1): plant lead (Left) foot while trailing (Right) knee supports
  kneel_to_stand_plant_lead: {
    Hips: [0.05, 0.02, -0.02],
    Spine: [-0.12, -0.02, -0.03],
    Chest: [-0.07, -0.01, -0.02],
    Neck: [-0.09, 0, 0.02],
    Head: [-0.08, 0, 0.02],
    LeftUpLeg: [-1.5, 0.04, 0.06],
    RightUpLeg: [0.16, -0.02, -0.05],
    LeftLeg: [1.5, 0, 0],
    RightLeg: [1.6, 0, 0],
    LeftFoot: [-0.05, 0, 0],
    RightFoot: [1.38, 0, 0],
    LeftArm: [-0.18, 0.02, 1.08],
    RightArm: [-0.04, -0.02, -1.16],
  } as PosturePoseSpec,

  // kneeling -> standing (Phase 2): shift nose/CoM forward & laterally over planted lead (Left) foot
  kneel_to_stand_nose_over_toes: {
    Hips: [0.12, 0.02, -0.04],
    Spine: [-0.32, -0.02, -0.06],
    Chest: [-0.2, -0.01, -0.035],
    Neck: [-0.24, 0, 0.035],
    Head: [-0.24, 0, 0.03],
    LeftUpLeg: [-1.32, 0.03, 0.05],
    RightUpLeg: [0.06, -0.02, -0.04],
    LeftLeg: [1.46, 0, 0],
    RightLeg: [1.5, 0, 0],
    LeftFoot: [-0.26, 0, 0],
    RightFoot: [0.55, 0, 0],
    LeftArm: [-0.34, 0.02, 0.96],
    RightArm: [-0.3, -0.02, -0.98],
  } as PosturePoseSpec,

  // sitting -> standing (Phase 1): forward torso hinge ("nose over toes") before hips lift off seat
  sit_to_stand_nose_over_toes: {
    Hips: [0.14, 0, 0],
    Spine: [-0.42, 0, 0],
    Chest: [-0.26, 0, 0],
    Neck: [-0.34, 0, 0],
    Head: [-0.32, 0, 0],
    LeftUpLeg: [-1.42, 0.04, 0.06],
    RightUpLeg: [-1.4, -0.04, -0.06],
    LeftLeg: [1.66, 0, 0],
    RightLeg: [1.64, 0, 0],
    LeftFoot: [-0.38, 0, 0],
    RightFoot: [-0.38, 0, 0],
    LeftArm: [-0.42, 0, 0.94],
    RightArm: [-0.42, 0, -0.94],
  } as PosturePoseSpec,

  // standing -> sitting (Phase 1): controlled posterior hip shift lowering CoM toward seat
  stand_to_sit_weight_shift: {
    Hips: [0.1, 0, 0],
    Spine: [-0.32, 0, 0],
    Chest: [-0.2, 0, 0],
    Neck: [-0.24, 0, 0],
    Head: [-0.24, 0, 0],
    LeftUpLeg: [-0.82, 0.04, 0.06],
    RightUpLeg: [-0.84, -0.04, -0.06],
    LeftLeg: [0.96, 0, 0],
    RightLeg: [0.98, 0, 0],
    LeftFoot: [-0.24, 0, 0],
    RightFoot: [-0.24, 0, 0],
    LeftArm: [-0.28, 0, 1.0],
    RightArm: [-0.28, 0, -1.0],
  } as PosturePoseSpec,
} as const;

const TRANSITION_TIMINGS = {
  standToKneel: {
    halfKneelEnd: 0.55,
    weightShiftEnd: 0.9,
    settleEnd: 1.7,
  },
  kneelToStand: {
    plantLeadEnd: 0.5,
    noseOverToesEnd: 0.85,
    driveUpEnd: 1.65,
  },
  sitToStand: {
    noseOverToesEnd: 0.48,
    driveUpEnd: 1.3,
  },
  standToSit: {
    weightShiftEnd: 0.5,
  },
} as const;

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
const MAX_ROOT_SPEED_Y_M_PER_S = 0.62;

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

function clampEulerToRom(
  boneName: PostureBoneName,
  euler: THREE.Euler,
  signs?: RigSigns,
): THREE.Euler {
  if (boneName === 'LeftLeg' && signs) {
    euler.set(
      signs.leftKneeBackX === 1
        ? THREE.MathUtils.clamp(euler.x, 0, 2.55)
        : THREE.MathUtils.clamp(euler.x, -2.55, 0),
      THREE.MathUtils.clamp(euler.y, -0.2, 0.2),
      THREE.MathUtils.clamp(euler.z, -0.12, 0.12),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightLeg' && signs) {
    euler.set(
      signs.rightKneeBackX === 1
        ? THREE.MathUtils.clamp(euler.x, 0, 2.55)
        : THREE.MathUtils.clamp(euler.x, -2.55, 0),
      THREE.MathUtils.clamp(euler.y, -0.2, 0.2),
      THREE.MathUtils.clamp(euler.z, -0.12, 0.12),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'LeftFoot' && signs) {
    euler.set(
      signs.leftKneeBackX === 1
        ? THREE.MathUtils.clamp(euler.x, -0.8, 1.55)
        : THREE.MathUtils.clamp(euler.x, -1.55, 0.8),
      THREE.MathUtils.clamp(euler.y, -0.35, 0.35),
      THREE.MathUtils.clamp(euler.z, -0.35, 0.35),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightFoot' && signs) {
    euler.set(
      signs.rightKneeBackX === 1
        ? THREE.MathUtils.clamp(euler.x, -0.8, 1.55)
        : THREE.MathUtils.clamp(euler.x, -1.55, 0.8),
      THREE.MathUtils.clamp(euler.y, -0.35, 0.35),
      THREE.MathUtils.clamp(euler.z, -0.35, 0.35),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'LeftUpLeg' && signs) {
    euler.set(
      signs.leftThighFwdX === -1
        ? THREE.MathUtils.clamp(euler.x, -2.35, 0.7)
        : THREE.MathUtils.clamp(euler.x, -0.7, 2.35),
      THREE.MathUtils.clamp(euler.y, -0.8, 0.8),
      THREE.MathUtils.clamp(euler.z, -0.75, 0.9),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightUpLeg' && signs) {
    euler.set(
      signs.rightThighFwdX === -1
        ? THREE.MathUtils.clamp(euler.x, -2.35, 0.7)
        : THREE.MathUtils.clamp(euler.x, -0.7, 2.35),
      THREE.MathUtils.clamp(euler.y, -0.8, 0.8),
      THREE.MathUtils.clamp(euler.z, -0.9, 0.75),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'LeftArm' && signs) {
    euler.set(
      THREE.MathUtils.clamp(euler.x, -2.4, 1.0),
      THREE.MathUtils.clamp(euler.y, -1.2, 1.2),
      signs.leftArmDownZ === 1
        ? THREE.MathUtils.clamp(euler.z, -0.8, 1.65)
        : THREE.MathUtils.clamp(euler.z, -1.65, 0.8),
      'XYZ',
    );
    return euler;
  }
  if (boneName === 'RightArm' && signs) {
    euler.set(
      THREE.MathUtils.clamp(euler.x, -2.4, 1.0),
      THREE.MathUtils.clamp(euler.y, -1.2, 1.2),
      signs.rightArmDownZ === -1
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
  /** Frame-rate-independent rotation blend speed (default: 4.2 -> <10 deg/frame peak at 30 FPS). */
  transitionSpeed?: number;
  /** Frame-rate-independent vertical floor-grounding blend speed (default: 12). */
  groundingSpeed?: number;
}

export interface BodyPostureUpdateOptions {
  /** Leave arm bones untouched so a contact/object/wave engine owns them without fighting. */
  skipArms?: boolean;
  /** Leave Spine/Chest/Neck/Head untouched so a contact/object engine owns gaze & lean. */
  skipTorsoHead?: boolean;
}

const ARM_BONES = new Set<PostureBoneName>(['LeftArm', 'RightArm']);
const TORSO_HEAD_BONES = new Set<PostureBoneName>(['Spine', 'Chest', 'Neck', 'Head']);

function mapPostureBoneEulerX(boneName: PostureBoneName, rx: number, signs: RigSigns): number {
  if (boneName === 'LeftLeg') return Math.abs(rx) * signs.leftKneeBackX;
  if (boneName === 'RightLeg') return Math.abs(rx) * signs.rightKneeBackX;
  if (boneName === 'LeftFoot') return rx * signs.leftKneeBackX;
  if (boneName === 'RightFoot') return rx * signs.rightKneeBackX;
  if (boneName === 'LeftUpLeg') return rx * -signs.leftThighFwdX;
  if (boneName === 'RightUpLeg') return rx * -signs.rightThighFwdX;
  if (boneName === 'Spine') return rx * -signs.spineFwdX;
  if (boneName === 'Chest') return rx * -signs.chestFwdX;
  return rx;
}

/**
 * Computes the world-space Y coordinate of the lowest anatomical support point
 * for the given posture:
 *   - standing / crouching / sitting: LeftFoot / RightFoot
 *   - kneeling: convex hull of knees + feet (keeps feet & knees above floor during transitions)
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
    // True convex-hull grounding: while legs are still bending from standing, feet remain
    // lower than knees and hold the character on y = 0 (zero sinking through the floor!).
    for (const bone of [
      rig.bones.LeftLeg,
      rig.bones.RightLeg,
      rig.bones.LeftFoot,
      rig.bones.RightFoot,
    ]) {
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
    for (const bone of [rig.bones.LeftFoot, rig.bones.RightFoot]) {
      if (!bone) continue;
      bone.getWorldPosition(pos);
      lowest = Math.min(lowest, pos.y);
    }
  }

  return Number.isFinite(lowest) ? lowest : 0;
}

interface Pt2 {
  x: number;
  z: number;
}

function cross2D(o: Pt2, a: Pt2, b: Pt2): number {
  return (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
}

/** Andrew's monotone chain 2D convex hull in XZ (returns CCW hull without duplicate closing vertex). */
function computeConvexHullXZ(points: Pt2[]): Pt2[] {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.z - b.z));
  const lower: Pt2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Pt2[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function isPointInConvexPolygonXZ(pt: Pt2, hull: Pt2[], eps = 1e-4): boolean {
  if (hull.length === 0) return false;
  if (hull.length === 1) {
    return Math.hypot(pt.x - hull[0].x, pt.z - hull[0].z) <= 0.08;
  }
  if (hull.length === 2) {
    const [a, b] = hull;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-8) return Math.hypot(pt.x - a.x, pt.z - a.z) <= 0.08;
    const t = THREE.MathUtils.clamp(((pt.x - a.x) * dx + (pt.z - a.z) * dz) / lenSq, 0, 1);
    return Math.hypot(pt.x - (a.x + t * dx), pt.z - (a.z + t * dz)) <= 0.08;
  }
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if (cross2D(a, b, pt) < -eps) {
      return false;
    }
  }
  return true;
}

function distanceToSegmentSqXZ(pt: Pt2, a: Pt2, b: Pt2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    const ex = pt.x - a.x;
    const ez = pt.z - a.z;
    return ex * ex + ez * ez;
  }
  const t = THREE.MathUtils.clamp(((pt.x - a.x) * dx + (pt.z - a.z) * dz) / lenSq, 0, 1);
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  const ex = pt.x - px;
  const ez = pt.z - pz;
  return ex * ex + ez * ez;
}

function distanceOutsideConvexPolygonXZ(pt: Pt2, hull: Pt2[]): number {
  if (hull.length === 0) return 0;
  if (hull.length === 1) return Math.hypot(pt.x - hull[0].x, pt.z - hull[0].z);
  if (isPointInConvexPolygonXZ(pt, hull)) return 0;
  let minDistSq = Infinity;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const dSq = distanceToSegmentSqXZ(pt, a, b);
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return Number.isFinite(minDistSq) ? Math.sqrt(minDistSq) : 0;
}

function computePolygonCentroidXZ(hull: Pt2[]): Pt2 {
  if (hull.length === 0) return { x: 0, z: 0 };
  if (hull.length === 1) return { x: hull[0].x, z: hull[0].z };
  if (hull.length === 2) {
    return { x: (hull[0].x + hull[1].x) * 0.5, z: (hull[0].z + hull[1].z) * 0.5 };
  }
  let signedArea2 = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const cross = a.x * b.z - b.x * a.z;
    signedArea2 += cross;
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  if (Math.abs(signedArea2) < 1e-6) {
    let sx = 0;
    let sz = 0;
    for (const p of hull) {
      sx += p.x;
      sz += p.z;
    }
    return { x: sx / hull.length, z: sz / hull.length };
  }
  const inv = 1 / (3 * signedArea2);
  return { x: cx * inv, z: cz * inv };
}

/**
 * Estimates whole-body Center of Mass (CoM) in world XZ using Dempster/Winter
 * anatomical segment mass fractions, compares it against the active grounded
 * support polygon (convex hull of grounded feet/knees/pelvis contact pads),
 * and returns horizontal offset and containment status.
 */
export function computeCoMOverSupport(
  rig: ActorRig,
  posture: BodyPostureId,
): CoMOverSupportResult {
  rig.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  let sumX = 0;
  let sumZ = 0;
  let totalW = 0;

  const addBoneMass = (bone: THREE.Bone | undefined, weight: number): void => {
    if (!bone) return;
    bone.getWorldPosition(pA);
    sumX += pA.x * weight;
    sumZ += pA.z * weight;
    totalW += weight;
  };

  const addSegmentMass = (
    startBone: THREE.Bone | undefined,
    endBone: THREE.Bone | undefined,
    weight: number,
  ): void => {
    if (!startBone && !endBone) return;
    if (startBone && endBone) {
      startBone.getWorldPosition(pA);
      endBone.getWorldPosition(pB);
      sumX += (pA.x + pB.x) * 0.5 * weight;
      sumZ += (pA.z + pB.z) * 0.5 * weight;
      totalW += weight;
    } else {
      addBoneMass(startBone ?? endBone, weight);
    }
  };

  const b = rig.bones;
  addBoneMass(b.Hips, 0.14);
  addBoneMass(b.Spine, 0.16);
  addBoneMass(b.Chest, 0.2);
  addSegmentMass(b.Neck ?? b.Head, b.Head ?? b.Neck, 0.08);
  addSegmentMass(b.LeftArm, b.LeftForeArm, 0.03);
  addSegmentMass(b.RightArm, b.RightForeArm, 0.03);
  addSegmentMass(b.LeftForeArm, b.LeftHand, 0.02);
  addSegmentMass(b.RightForeArm, b.RightHand, 0.02);
  addSegmentMass(b.LeftUpLeg, b.LeftLeg, 0.1);
  addSegmentMass(b.RightUpLeg, b.RightLeg, 0.1);
  addSegmentMass(b.LeftLeg, b.LeftFoot, 0.06);
  addSegmentMass(b.RightLeg, b.RightFoot, 0.06);

  const rootPos = new THREE.Vector3();
  rig.root.getWorldPosition(rootPos);
  const comXZ: Pt2 =
    totalW > 1e-6 ? { x: sumX / totalW, z: sumZ / totalW } : { x: rootPos.x, z: rootPos.z };

  // Build local horizontal basis from actor root orientation for realistic contact pads.
  const rootQ = new THREE.Quaternion();
  rig.root.getWorldQuaternion(rootQ);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQ);
  fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
  else fwd.normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x); // actor local -X/left cross-normal

  const addPad = (out: Pt2[], cx: number, cz: number, back: number, front: number, halfW: number): void => {
    out.push(
      { x: cx + fwd.x * front + right.x * halfW, z: cz + fwd.z * front + right.z * halfW },
      { x: cx + fwd.x * front - right.x * halfW, z: cz + fwd.z * front - right.z * halfW },
      { x: cx - fwd.x * back + right.x * halfW, z: cz - fwd.z * back + right.z * halfW },
      { x: cx - fwd.x * back - right.x * halfW, z: cz - fwd.z * back - right.z * halfW },
    );
  };

  interface SupportCandidate {
    bone: THREE.Bone;
    kind: 'foot' | 'knee' | 'hips' | 'body';
    pos: THREE.Vector3;
  }
  const candidates: SupportCandidate[] = [];
  const pushCandidate = (bone: THREE.Bone | undefined, kind: SupportCandidate['kind']): void => {
    if (!bone) return;
    const pos = new THREE.Vector3();
    bone.getWorldPosition(pos);
    candidates.push({ bone, kind, pos });
  };

  if (posture === 'standing' || posture === 'crouching') {
    pushCandidate(b.LeftFoot, 'foot');
    pushCandidate(b.RightFoot, 'foot');
  } else if (posture === 'sitting') {
    pushCandidate(b.LeftFoot, 'foot');
    pushCandidate(b.RightFoot, 'foot');
    pushCandidate(b.Hips, 'hips');
  } else if (posture === 'kneeling') {
    pushCandidate(b.LeftLeg, 'knee');
    pushCandidate(b.RightLeg, 'knee');
    pushCandidate(b.LeftFoot, 'foot');
    pushCandidate(b.RightFoot, 'foot');
  } else {
    pushCandidate(b.Hips, 'body');
    pushCandidate(b.Spine, 'body');
    pushCandidate(b.Chest, 'body');
    pushCandidate(b.Head, 'body');
    pushCandidate(b.LeftLeg, 'body');
    pushCandidate(b.RightLeg, 'body');
    pushCandidate(b.LeftFoot, 'body');
    pushCandidate(b.RightFoot, 'body');
  }

  if (candidates.length === 0) {
    return {
      comXZ,
      supportCenterXZ: { x: comXZ.x, z: comXZ.z },
      offsetMm: 0,
      inPolygon: true,
    };
  }

  let lowestY = Infinity;
  for (const c of candidates) {
    if (c.pos.y < lowestY) lowestY = c.pos.y;
  }
  // In kneeling/half-kneel, grounded knees & planted feet sit near y = lowestY while lifted knee is ~0.4m high.
  const groundTol = posture === 'sitting' ? Infinity : 0.14 * scale;
  const grounded = candidates.filter((c) => c.pos.y <= lowestY + groundTol);
  const active = grounded.length > 0 ? grounded : candidates;

  const padPoints: Pt2[] = [];
  for (const c of active) {
    if (c.kind === 'foot') {
      addPad(padPoints, c.pos.x, c.pos.z, 0.06 * scale, 0.16 * scale, 0.055 * scale);
    } else if (c.kind === 'knee') {
      addPad(padPoints, c.pos.x, c.pos.z, 0.07 * scale, 0.07 * scale, 0.06 * scale);
    } else if (c.kind === 'hips') {
      addPad(padPoints, c.pos.x, c.pos.z, 0.12 * scale, 0.12 * scale, 0.13 * scale);
    } else {
      addPad(padPoints, c.pos.x, c.pos.z, 0.09 * scale, 0.09 * scale, 0.11 * scale);
    }
  }

  const hull = computeConvexHullXZ(padPoints);
  const supportCenterXZ = computePolygonCentroidXZ(hull);
  const inPolygon = isPointInConvexPolygonXZ(comXZ, hull);
  // Horizontal distance outside the active support polygon (0 mm when strictly inside).
  const offsetMm = distanceOutsideConvexPolygonXZ(comXZ, hull) * 1000;

  return {
    comXZ,
    supportCenterXZ,
    offsetMm: Number(offsetMm.toFixed(1)),
    inPolygon,
  };
}

function resolveTransitionSequence(
  from: BodyPostureId,
  to: BodyPostureId,
): TransitionSequenceKind | null {
  if (from === 'standing' && to === 'kneeling') return 'stand_to_kneel';
  if (from === 'kneeling' && to === 'standing') return 'kneel_to_stand';
  if (from === 'sitting' && to === 'standing') return 'sit_to_stand';
  if (from === 'standing' && to === 'sitting') return 'stand_to_sit';
  return null;
}

/**
 * Smoothly transitions an ActorRig between canonical body postures with:
 *   - 3-phase staggered biomechanical transitions for standing <-> kneeling
 *   - nose-over-toes forward hinge for sitting -> standing & posterior shift for standing -> sitting
 *   - frame-rate-independent slerp/lerp (`1 - Math.exp(-speed * dt)`)
 *   - rest-pose-relative anatomical ROM clamping (cross-VRM sign-safe)
 *   - dynamic floor grounding so the lowest support rests on `y = 0`
 */
export class BodyPostureController {
  private targetPosture: BodyPostureId;
  private transitionSequence: TransitionSequenceKind | null = null;
  private transitionPhase: PostureTransitionPhase = 'idle';
  private transitionElapsed = 0;

  private readonly transitionSpeed: number;
  private readonly groundingSpeed: number;
  private readonly targetEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  private readonly targetQuat = new THREE.Quaternion();
  private readonly deltaQuat = new THREE.Quaternion();
  private readonly invRestQuat = new THREE.Quaternion();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly tempEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  constructor(options: BodyPostureControllerOptions = {}) {
    this.targetPosture = options.initialPosture ?? 'standing';
    this.transitionSpeed = options.transitionSpeed ?? 4.2;
    this.groundingSpeed = options.groundingSpeed ?? 12;
  }

  getPosture(): BodyPostureId {
    return this.targetPosture;
  }

  getTransitionPhase(): PostureTransitionPhase {
    return this.transitionPhase;
  }

  setPosture(posture: BodyPostureId): void {
    if (posture === this.targetPosture) return;
    const sequence = resolveTransitionSequence(this.targetPosture, posture);
    this.targetPosture = posture;
    this.transitionSequence = sequence;
    this.transitionElapsed = 0;

    if (sequence === 'stand_to_kneel') {
      this.transitionPhase = 'half_kneel_descent';
    } else if (sequence === 'kneel_to_stand') {
      this.transitionPhase = 'plant_lead_foot';
    } else if (sequence === 'sit_to_stand') {
      this.transitionPhase = 'nose_over_toes';
    } else if (sequence === 'stand_to_sit') {
      this.transitionPhase = 'weight_shift';
    } else {
      this.transitionPhase = 'idle';
    }
  }

  private resolveActivePoseAndSupport(): {
    pose: PosturePoseSpec;
    supportPosture: BodyPostureId;
  } {
    const t = this.transitionElapsed;
    switch (this.transitionSequence) {
      case 'stand_to_kneel': {
        if (t < TRANSITION_TIMINGS.standToKneel.halfKneelEnd) {
          this.transitionPhase = 'half_kneel_descent';
          return {
            pose: TRANSITION_POSES.stand_to_kneel_half_kneel,
            supportPosture: 'kneeling',
          };
        }
        if (t < TRANSITION_TIMINGS.standToKneel.weightShiftEnd) {
          this.transitionPhase = 'weight_shift';
          return {
            pose: TRANSITION_POSES.stand_to_kneel_weight_shift,
            supportPosture: 'kneeling',
          };
        }
        if (t < TRANSITION_TIMINGS.standToKneel.settleEnd) {
          this.transitionPhase = 'double_kneel_settle';
          return {
            pose: POSTURE_POSES.kneeling,
            supportPosture: 'kneeling',
          };
        }
        this.transitionSequence = null;
        this.transitionPhase = 'idle';
        return { pose: POSTURE_POSES.kneeling, supportPosture: 'kneeling' };
      }

      case 'kneel_to_stand': {
        if (t < TRANSITION_TIMINGS.kneelToStand.plantLeadEnd) {
          this.transitionPhase = 'plant_lead_foot';
          return {
            pose: TRANSITION_POSES.kneel_to_stand_plant_lead,
            supportPosture: 'kneeling',
          };
        }
        if (t < TRANSITION_TIMINGS.kneelToStand.noseOverToesEnd) {
          this.transitionPhase = 'nose_over_toes';
          return {
            pose: TRANSITION_POSES.kneel_to_stand_nose_over_toes,
            supportPosture: 'kneeling',
          };
        }
        if (t < TRANSITION_TIMINGS.kneelToStand.driveUpEnd) {
          this.transitionPhase = 'drive_up';
          return {
            pose: POSTURE_POSES.standing,
            supportPosture: 'standing',
          };
        }
        this.transitionSequence = null;
        this.transitionPhase = 'idle';
        return { pose: POSTURE_POSES.standing, supportPosture: 'standing' };
      }

      case 'sit_to_stand': {
        if (t < TRANSITION_TIMINGS.sitToStand.noseOverToesEnd) {
          this.transitionPhase = 'nose_over_toes';
          return {
            pose: TRANSITION_POSES.sit_to_stand_nose_over_toes,
            supportPosture: 'sitting',
          };
        }
        if (t < TRANSITION_TIMINGS.sitToStand.driveUpEnd) {
          this.transitionPhase = 'drive_up';
          return {
            pose: POSTURE_POSES.standing,
            supportPosture: 'standing',
          };
        }
        this.transitionSequence = null;
        this.transitionPhase = 'idle';
        return { pose: POSTURE_POSES.standing, supportPosture: 'standing' };
      }

      case 'stand_to_sit': {
        if (t < TRANSITION_TIMINGS.standToSit.weightShiftEnd) {
          this.transitionPhase = 'weight_shift';
          return {
            pose: TRANSITION_POSES.stand_to_sit_weight_shift,
            supportPosture: 'sitting',
          };
        }
        this.transitionSequence = null;
        this.transitionPhase = 'idle';
        return { pose: POSTURE_POSES.sitting, supportPosture: 'sitting' };
      }

      default:
        this.transitionPhase = 'idle';
        return {
          pose: POSTURE_POSES[this.targetPosture],
          supportPosture: this.targetPosture,
        };
    }
  }

  /**
   * Immediately snaps the rig to the given posture and grounds it on `y = 0`.
   * Useful for initializing a rig at the start of a scene or transition test.
   */
  snapToPosture(rig: ActorRig, posture: BodyPostureId): void {
    this.targetPosture = posture;
    this.transitionSequence = null;
    this.transitionPhase = 'idle';
    this.transitionElapsed = 0;

    const pose = POSTURE_POSES[posture];
    const { restQuats, signs } = calibrateRig(rig);
    for (const boneName of CONTROLLED_BONES) {
      const bone = rig.bones[boneName];
      if (!bone) continue;
      const [rx, ry, rz] = pose[boneName];
      const mappedRx = mapPostureBoneEulerX(boneName, rx, signs);
      const mappedRz =
        boneName === 'LeftArm'
          ? Math.abs(rz) * signs.leftArmDownZ
          : boneName === 'RightArm'
            ? Math.abs(rz) * signs.rightArmDownZ
            : rz;
      this.targetEuler.set(mappedRx, ry, mappedRz, 'XYZ');
      clampEulerToRom(boneName, this.targetEuler, signs);
      const restQ = restQuats.get(boneName);
      this.deltaQuat.setFromEuler(this.targetEuler);
      if (restQ) {
        bone.quaternion.copy(restQ).multiply(this.deltaQuat).normalize();
      } else {
        bone.quaternion.copy(this.deltaQuat);
      }
    }
    const lowestY = computeLowestSupportY(rig, posture);
    rig.root.position.y -= lowestY;
    rig.root.updateMatrixWorld(true);
  }

  /**
   * Advances the rig toward the active target posture by `dt` seconds.
   * Applies staged biomechanical transitions, rest-pose-relative ROM clamping,
   * conversational angular velocity capping, and velocity-capped vertical floor
   * grounding so the lowest anatomical support transitions smoothly onto `y = 0`.
   */
  update(rig: ActorRig, dt: number, options: BodyPostureUpdateOptions = {}): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    if (safeDt === 0) return;

    if (this.transitionSequence !== null) {
      this.transitionElapsed += safeDt;
    }

    const { pose, supportPosture } = this.resolveActivePoseAndSupport();
    const rotAlpha = dampAlpha(this.transitionSpeed, safeDt);
    const groundAlpha = dampAlpha(this.groundingSpeed, safeDt);
    const maxAngularDegPerSec = getMaxAngularVelocityDegPerSec('conversational');
    const { restQuats, signs } = calibrateRig(rig);

    for (const boneName of CONTROLLED_BONES) {
      if (options.skipArms && ARM_BONES.has(boneName)) continue;
      if (options.skipTorsoHead && TORSO_HEAD_BONES.has(boneName)) continue;
      const bone = rig.bones[boneName];
      if (!bone) continue;
      const [rx, ry, rz] = pose[boneName];
      const mappedRx = mapPostureBoneEulerX(boneName, rx, signs);
      const mappedRz =
        boneName === 'LeftArm'
          ? Math.abs(rz) * signs.leftArmDownZ
          : boneName === 'RightArm'
            ? Math.abs(rz) * signs.rightArmDownZ
            : rz;
      this.targetEuler.set(mappedRx, ry, mappedRz, 'XYZ');
      clampEulerToRom(boneName, this.targetEuler, signs);
      this.deltaQuat.setFromEuler(this.targetEuler);

      const restQ = restQuats.get(boneName);
      if (restQ) {
        this.targetQuat.copy(restQ).multiply(this.deltaQuat).normalize();
      } else {
        this.targetQuat.copy(this.deltaQuat);
      }

      this.prevQuat.copy(bone.quaternion);
      bone.quaternion.slerp(this.targetQuat, rotAlpha);
      clampBoneAngularVelocity(bone, this.prevQuat, maxAngularDegPerSec, safeDt);

      // Re-clamp post-slerp relative to rest pose to guarantee anatomical invariants
      // (e.g. knees always bend backward, ankles stay within natural ROM across all VRM rigs).
      if (restQ) {
        this.invRestQuat.copy(restQ).invert();
        this.deltaQuat.copy(this.invRestQuat).multiply(bone.quaternion);
        this.tempEuler.setFromQuaternion(this.deltaQuat, 'XYZ');
      } else {
        this.tempEuler.setFromQuaternion(bone.quaternion, 'XYZ');
      }
      const prevX = this.tempEuler.x;
      const prevY = this.tempEuler.y;
      const prevZ = this.tempEuler.z;
      clampEulerToRom(boneName, this.tempEuler, signs);
      if (
        this.tempEuler.x !== prevX ||
        this.tempEuler.y !== prevY ||
        this.tempEuler.z !== prevZ
      ) {
        this.deltaQuat.setFromEuler(this.tempEuler);
        if (restQ) {
          bone.quaternion.copy(restQ).multiply(this.deltaQuat).normalize();
        } else {
          bone.quaternion.copy(this.deltaQuat);
        }
      }
    }

    const lowestY = computeLowestSupportY(rig, supportPosture);
    const targetRootY = rig.root.position.y - lowestY;
    const desiredDeltaY = (targetRootY - rig.root.position.y) * groundAlpha;
    const maxStepY = MAX_ROOT_SPEED_Y_M_PER_S * safeDt;
    rig.root.position.y += THREE.MathUtils.clamp(desiredDeltaY, -maxStepY, maxStepY);
    rig.root.updateMatrixWorld(true);
  }
}
