import * as THREE from 'three';
import { ProceduralPoseController } from '../animation/ProceduralPoseController';
import {
  calibrateRig,
  clampBoneAngularVelocity,
  computePalmWorldPos,
  dampAlpha,
  getMaxAngularVelocityDegPerSec,
  orientPalmToward,
  smoothstep,
  type EnergyClass,
} from '../animation/RigFrame';
import type { ActorRig, CanonicalBoneName } from '../types/actor';
import { solveLimbTwoBoneIK, type LimbId } from './TwoBoneIKSolver';

const TRACKED_CONTACT_BONES: readonly CanonicalBoneName[] = [
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftUpLeg',
  'LeftLeg',
  'RightUpLeg',
  'RightLeg',
];

const INTIMATE_INTERACTIONS = new Set<ContactInteractionId>([
  'caress_face',
  'kiss',
  'hug',
  'hand_holding',
  'chin_lift',
  'forehead_touch',
  'shoulder_drape',
  'whisper',
]);

const PALM_AIM_ANCHORS = new Set<SemanticAnchorName>([
  'cheek_left',
  'cheek_right',
  'ear_left',
  'ear_right',
  'shoulder_left',
  'shoulder_right',
  'top_of_head',
  'chin',
  'upper_back_left',
  'upper_back_right',
  'mid_back',
  'palm_left',
  'palm_right',
  'midpoint_chests',
  'midpoint_hands',
]);

const MAX_FINE_ROOT_SPEED_MPS = 0.28; // crisp natural step pace to close final contact gap before settle
const REST_SNAP_EPS_RAD = 0.004;

function classifyEnergyClass(ids: readonly ContactInteractionId[]): EnergyClass {
  return ids.some((id) => INTIMATE_INTERACTIONS.has(id)) ? 'intimate' : 'conversational';
}

export type SemanticAnchorName =
  | 'palm_left'
  | 'palm_right'
  | 'lips'
  | 'cheek_left'
  | 'cheek_right'
  | 'ear_left'
  | 'ear_right'
  | 'neck_left'
  | 'neck_right'
  | 'chin'
  | 'forehead'
  | 'top_of_head'
  | 'shoulder_left'
  | 'shoulder_right'
  | 'upper_back_left'
  | 'upper_back_right'
  | 'mid_back'
  | 'chest'
  | 'waist'
  | 'foot_left'
  | 'foot_right'
  | 'ground_left'
  | 'front_low'
  | 'front_mid'
  | 'midpoint_chests'
  | 'midpoint_hands';

export type ContactInteractionId =
  | 'handshake'
  | 'hand_holding'
  | 'caress_face'
  | 'pat_head'
  | 'hand_on_shoulder'
  | 'shoulder_drape'
  | 'chin_lift'
  | 'forehead_touch'
  | 'whisper'
  | 'hug'
  | 'kiss'
  | 'stretch_leg'
  | 'kick';

export interface LimbContactRule {
  actorRole: 'initiator' | 'partner';
  limb: LimbId;
  targetAnchor: SemanticAnchorName;
  targetRole: 'initiator' | 'partner' | 'pair';
  /** Optional oscillation/stroke offset in meters `[xSide, yUp, zForward]`. */
  oscillate?: { amp: [number, number, number]; freqHz: number };
  /** Optional world-relative elbow/knee pole offset `[xLeft, yUp, zForward]` in meters. */
  poleOffset?: [number, number, number];
  /** Optional vertical height tweak in meters (e.g. stagger hugging arms). */
  heightOffset?: number;
  /** Optional timing phase delay (seconds) for natural bilateral asymmetry. */
  phaseDelaySec?: number;
  blend?: number;
}

export interface ContactInteractionSpec {
  id: ContactInteractionId;
  /** Target spacing in meters between initiator & partner (ignored for solo leg actions). */
  distance?: number;
  facing: 'face_each_other' | 'side_by_side' | 'solo';
  requiresPartner: boolean;
  /**
   * `'linger'` keeps the contact pose held across subsequent beats until replaced
   * or contextually released (e.g. "steps apart", "lowers her hand").
   * `'transient'` ends naturally when the beat finishes (e.g. `kick`, `pat_head`).
   */
  persistence: 'linger' | 'transient';
  limbs: LimbContactRule[];
}

export const CONTACT_INTERACTION_SPECS: Record<ContactInteractionId, ContactInteractionSpec> = {
  handshake: {
    id: 'handshake',
    distance: 0.58,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'transient',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'midpoint_chests',
        targetRole: 'pair',
        oscillate: { amp: [0, 0.04, 0], freqHz: 1.15 },
        blend: 0.85,
      },
      {
        actorRole: 'partner',
        limb: 'rightArm',
        targetAnchor: 'midpoint_chests',
        targetRole: 'pair',
        oscillate: { amp: [0, 0.04, 0], freqHz: 1.15 },
        blend: 0.85,
      },
    ],
  },
  hand_holding: {
    id: 'hand_holding',
    distance: 0.34,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'midpoint_hands',
        targetRole: 'pair',
        oscillate: { amp: [0, 0.012, 0.015], freqHz: 0.5 },
        blend: 0.98,
      },
      {
        actorRole: 'partner',
        limb: 'leftArm',
        targetAnchor: 'midpoint_hands',
        targetRole: 'pair',
        oscillate: { amp: [0, 0.012, 0.015], freqHz: 0.5 },
        blend: 0.98,
      },
    ],
  },
  caress_face: {
    id: 'caress_face',
    distance: 0.52,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'cheek_left',
        targetRole: 'partner',
        poleOffset: [-0.46, -0.1, 0.15],
        oscillate: { amp: [0, 0.012, 0.006], freqHz: 0.45 },
        blend: 0.98,
      },
    ],
  },
  pat_head: {
    id: 'pat_head',
    distance: 0.44,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'transient',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'top_of_head',
        targetRole: 'partner',
        poleOffset: [-0.42, -0.28, 0.1],
        oscillate: { amp: [0.025, 0.02, 0], freqHz: 1.1 },
        blend: 0.96,
      },
    ],
  },
  hand_on_shoulder: {
    id: 'hand_on_shoulder',
    distance: 0.38,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'shoulder_left',
        targetRole: 'partner',
        blend: 0.96,
      },
    ],
  },
  shoulder_drape: {
    id: 'shoulder_drape',
    distance: 0.36,
    facing: 'side_by_side',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'leftArm',
        targetAnchor: 'shoulder_left',
        targetRole: 'partner',
        poleOffset: [0.42, -0.06, -0.24],
        blend: 0.96,
      },
    ],
  },
  chin_lift: {
    id: 'chin_lift',
    distance: 0.42,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'chin',
        targetRole: 'partner',
        blend: 0.95,
      },
    ],
  },
  forehead_touch: {
    id: 'forehead_touch',
    distance: 0.22,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [],
  },
  whisper: {
    id: 'whisper',
    distance: 0.24,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [],
  },
  hug: {
    id: 'hug',
    distance: 0.24,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'leftArm',
        targetAnchor: 'upper_back_right',
        targetRole: 'partner',
        poleOffset: [0.82, -0.1, 0.34],
        // Subtle bilateral asymmetry (~3.4cm vertical stagger + 80ms phase lag)
        heightOffset: 0.022,
        phaseDelaySec: 0,
        oscillate: { amp: [0, 0.004, 0], freqHz: 0.35 },
        blend: 0.98,
      },
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'partner',
        poleOffset: [-0.82, -0.1, 0.34],
        heightOffset: -0.012,
        phaseDelaySec: 0.08,
        oscillate: { amp: [0, -0.004, 0], freqHz: 0.35 },
        blend: 0.98,
      },
      {
        actorRole: 'partner',
        limb: 'leftArm',
        targetAnchor: 'upper_back_right',
        targetRole: 'initiator',
        poleOffset: [0.82, -0.2, 0.34],
        heightOffset: -0.018,
        phaseDelaySec: 0.06,
        oscillate: { amp: [0, 0.004, 0], freqHz: 0.35 },
        blend: 0.98,
      },
      {
        actorRole: 'partner',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'initiator',
        poleOffset: [-0.82, -0.2, 0.34],
        heightOffset: -0.052,
        phaseDelaySec: 0.14,
        oscillate: { amp: [0, -0.004, 0], freqHz: 0.35 },
        blend: 0.98,
      },
    ],
  },
  kiss: {
    id: 'kiss',
    distance: 0.18,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'cheek_left',
        targetRole: 'partner',
        poleOffset: [-0.46, -0.28, -0.08],
        blend: 0.96,
      },
    ],
  },
  stretch_leg: {
    id: 'stretch_leg',
    facing: 'solo',
    requiresPartner: false,
    persistence: 'transient',
    limbs: [
      // Plant standing leg firmly on the floor before extending the stretching leg
      {
        actorRole: 'initiator',
        limb: 'leftLeg',
        targetAnchor: 'ground_left',
        targetRole: 'initiator',
        blend: 0.98,
      },
      {
        actorRole: 'initiator',
        limb: 'rightLeg',
        targetAnchor: 'front_low',
        targetRole: 'initiator',
        oscillate: { amp: [0, 0.03, 0.05], freqHz: 0.4 },
        blend: 0.9,
      },
    ],
  },
  kick: {
    id: 'kick',
    facing: 'solo',
    requiresPartner: false,
    persistence: 'transient',
    limbs: [
      // Plant standing leg firmly on the floor as base for the kick
      {
        actorRole: 'initiator',
        limb: 'leftLeg',
        targetAnchor: 'ground_left',
        targetRole: 'initiator',
        blend: 0.98,
      },
      {
        actorRole: 'initiator',
        limb: 'rightLeg',
        targetAnchor: 'front_mid',
        targetRole: 'initiator',
        oscillate: { amp: [0, 0.08, 0.14], freqHz: 1.4 },
        blend: 0.92,
      },
    ],
  },
};

/**
 * Infers a declarative `ContactInteractionId` directly from natural RP text.
 */
/**
 * Infers ALL matching declarative `ContactInteractionId`s from natural RP text,
 * ordered by focal precision so multi-channel beats (e.g. hugging AND kissing,
 * or holding hands while leaning forehead-to-forehead) compose cleanly.
 */
export function inferContactInteractionsFromText(text: string): ContactInteractionId[] {
  const s = text.toLowerCase();
  const out: ContactInteractionId[] = [];
  if (/\b(kiss\w*|peck\w*|press\w*\s+(?:her|his|their)\s+lips?\s+(?:to|against))\b/.test(s)) {
    out.push('kiss');
  }
  if (
    /\b(forehead\w*\s+(?:against|to|touch\w*|together)|press\w*\s+(?:their|her|his)?\s*foreheads?)\b/.test(
      s,
    )
  ) {
    out.push('forehead_touch');
  }
  if (/\b(lift\w*\s+(?:her|his|their)?\s*chin|tilt\w*\s+(?:her|his|their)?\s*chin)\b/.test(s)) {
    out.push('chin_lift');
  }
  if (/\b(caress\w*|cup\w*\s+(?:her|his|their)?\s*(?:face|cheek)|stroke\w*\s+(?:her|his|their)?\s*cheek)\b/.test(s)) {
    out.push('caress_face');
  }
  if (/\b(pat\w*\s+(?:her|his|their)?\s*head|head[- ]?pat|ruffl\w*\s+(?:her|his|their)?\s*hair)\b/.test(s)) {
    out.push('pat_head');
  }
  if (/\b(whisper\w*\s+(?:in|into|near|by)\s+(?:her|his|their)\s+ear|leans?\s+.*(?:to|toward)\s+(?:her|his|their)\s+ear)\b/.test(s)) {
    out.push('whisper');
  }
  if (/\b(drap\w*\s+.*arm\s+around\s+.*shoulder|arm\s+around\s+(?:her|his|their)\s+shoulders?|side[- ]hug)\b/.test(s)) {
    out.push('shoulder_drape');
  } else if (/\b(hand\w*\s+on\s+(?:her|his|their)?\s*shoulder|squeez\w*\s+(?:her|his|their)?\s*shoulder)\b/.test(s)) {
    out.push('hand_on_shoulder');
  }
  if (/\b(handshake|shake\w*\s+hands|shares?\s+a\s+(?:warm\s+)?handshake|takes?\s+\w+'?s\s+hand)\b/.test(s)) {
    out.push('handshake');
  }
  if (/\b(hold\w*\s+(?:her|his|their|each\s+other'?s)?\s*hands?|hand[- ]holding|lace\w*\s+fingers)\b/.test(s)) {
    out.push('hand_holding');
  }
  if (/\b(hug\w*|embrac\w*|pull\w*\s+into\s+a\s+hug)\b/.test(s)) {
    out.push('hug');
  }
  if (/\b(kick\w*|high\s+kick|lunge\s+kick)\b/.test(s)) {
    out.push('kick');
  }
  if (/\b(stretch\w*\s+(?:her|his|their|one'?s)?\s*legs?|extends?\s+(?:her|his|their)?\s*leg)\b/.test(s)) {
    out.push('stretch_leg');
  }
  return out;
}

/**
 * Infers whether the beat text contextually releases/ends any lingering physical contact
 * (e.g. "steps apart", "lowers her hand", "pulls away", "breaks the kiss").
 */
export function inferContactReleaseFromText(text: string): boolean {
  const s = text.toLowerCase();
  return /\b(lets?\s+go|pulls?\s+(?:back|away)|steps?\s+(?:back|apart|away)|lowers?\s+(?:her|his|their)\s+hands?|drops?\s+(?:her|his|their)\s+hands?|releases?|breaks?\s+(?:the\s+)?(?:kiss|hug|embrace)|moves?\s+(?:her|his|their)\s+hands?\s+away)\b/.test(
    s,
  );
}

/**
 * Infers the primary declarative `ContactInteractionId` directly from natural RP text.
 */
export function inferContactInteractionFromText(text: string): ContactInteractionId | null {
  return inferContactInteractionsFromText(text)[0] ?? null;
}

/**
 * Infers the anatomical target anchor for a `kiss` interaction from natural RP text.
 * Defaults to `'lips'` (lips-to-lips) when no alternate body location is specified.
 */
export function inferKissTargetFromText(text: string): SemanticAnchorName {
  const s = text.toLowerCase();
  if (/\b(forehead|brow)\b/.test(s)) return 'forehead';
  if (/\b(cheek|temple)\b/.test(s)) return 'cheek_left';
  if (/\b(ear)\b/.test(s)) return 'ear_left';
  if (/\b(neck|throat|jaw)\b/.test(s)) return 'neck_left';
  if (/\b(hand|knuckle|wrist|fingers?|palm)\b/.test(s)) return 'palm_left';
  if (/\b(shoulder)\b/.test(s)) return 'shoulder_left';
  if (/\b(chest|collarbone|clavicle)\b/.test(s)) return 'chest';
  return 'lips';
}

/**
 * Outer-surface contact description computed from live skeletal geometry.
 */
export interface SurfaceContactPoint {
  /** World-space point resting directly on the body's outer surface boundary. */
  point: THREE.Vector3;
  /** Unit normal pointing outward from the body surface into free air. */
  normal: THREE.Vector3;
  /** Offset distance (meters) from bone centerline to outer skin surface. */
  shellDepthMeters: number;
}

export interface SurfaceContactOptions {
  /**
   * Optional normalized height ratio between `Spine` (0) and `Chest` (1) for back
   * surface contacts (e.g. `0.58` mid-back during hug+kiss vs. `0.85` upper-back).
   */
  backHeightRatio?: number;
}

interface LiveTorsoBasis {
  spinePos: THREE.Vector3;
  chestPos: THREE.Vector3;
  neckPos: THREE.Vector3;
  headPos: THREE.Vector3;
  up: THREE.Vector3;
  left: THREE.Vector3;
  fwd: THREE.Vector3;
  scale: number;
}

function getLiveTorsoBasis(actor: ActorRig): LiveTorsoBasis {
  actor.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
  const yaw = actor.root.rotation.y;
  const rootFwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const rootLeft = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const worldUp = new THREE.Vector3(0, 1, 0);

  const readBone = (name: keyof ActorRig['bones'], fallbackYRatio: number): THREE.Vector3 => {
    const out = new THREE.Vector3();
    const bone = actor.bones[name];
    if (bone) {
      bone.getWorldPosition(out);
    } else {
      out.copy(actor.root.position).addScaledVector(worldUp, actor.heightMeters * fallbackYRatio);
    }
    return out;
  };

  const spinePos = readBone('Spine', 0.61);
  const chestPos = readBone('Chest', 0.72);
  const neckPos = readBone('Neck', 0.82);
  const headPos = readBone('Head', 0.89);

  // Derive live spine up-axis from real bone positions so bowing/leaning tilts the surface accurately.
  const up = neckPos.clone().sub(spinePos);
  if (up.lengthSq() < 1e-5) {
    up.copy(chestPos).sub(spinePos);
  }
  if (up.lengthSq() < 1e-5) {
    up.copy(worldUp);
  } else {
    up.normalize();
  }

  // Derive live lateral left-axis from shoulders when available.
  const left = new THREE.Vector3();
  if (actor.bones.LeftArm && actor.bones.RightArm) {
    const lSh = new THREE.Vector3();
    const rSh = new THREE.Vector3();
    actor.bones.LeftArm.getWorldPosition(lSh);
    actor.bones.RightArm.getWorldPosition(rSh);
    left.subVectors(lSh, rSh);
  }
  if (left.lengthSq() < 1e-5) {
    left.copy(rootLeft);
  } else {
    // Orthogonalize against live up axis.
    left.addScaledVector(up, -left.dot(up));
    if (left.lengthSq() < 1e-5) left.copy(rootLeft);
    else left.normalize();
  }

  // Right-handed rule: left x up = forward (+X x +Y = +Z).
  const fwd = new THREE.Vector3().crossVectors(left, up);
  if (fwd.lengthSq() < 1e-5) {
    fwd.copy(rootFwd);
  } else {
    fwd.normalize();
  }

  return { spinePos, chestPos, neckPos, headPos, up, left, fwd, scale };
}

/**
 * Signed distance (in millimeters) from a probe point (e.g. palm center) to a
 * resolved body outer-surface boundary along its outward normal.
 * - `> 0 mm`: hovering outside the surface in free air
 * - `0 mm`: flush on the outer surface
 * - `< 0 mm`: pressed into the surface (soft skin compression acceptable down to `-15mm`)
 */
export function signedSurfaceClearanceMm(
  probePos: THREE.Vector3,
  surface: SurfaceContactPoint,
): number {
  return probePos.clone().sub(surface.point).dot(surface.normal) * 1000;
}

/**
 * Derives the live world-space outer-surface contact point and outward normal for
 * a body landmark from live bone geometry and `rig.heightMeters` scale.
 * Guarantees hugged palms press flush against the mid/upper back shell rather than
 * bone centers or floating behind the neck/ears when bowing or leaning.
 */
export function resolveSurfaceContactPoint(
  actor: ActorRig,
  anchor: SemanticAnchorName,
  options: SurfaceContactOptions = {},
): SurfaceContactPoint {
  const basis = getLiveTorsoBasis(actor);
  const { spinePos, chestPos, neckPos, headPos, up, left, fwd, scale } = basis;
  const worldUp = new THREE.Vector3(0, 1, 0);

  const clampBelowNeck = (p: THREE.Vector3, minClearBelowNeckM: number): THREE.Vector3 => {
    const alongUp = p.clone().sub(neckPos).dot(up);
    if (alongUp > -minClearBelowNeckM) {
      p.addScaledVector(up, -(alongUp + minClearBelowNeckM));
    }
    return p;
  };

  switch (anchor) {
    case 'upper_back_left':
    case 'upper_back_right':
    case 'mid_back': {
      const shellDepthMeters = 0.11 * scale;
      const defaultRatio = anchor === 'mid_back' ? 0.58 : 0.92;
      const ratio = THREE.MathUtils.clamp(options.backHeightRatio ?? defaultRatio, 0.35, 1.0);
      const latSign =
        anchor === 'upper_back_left' ? 1 : anchor === 'upper_back_right' ? -1 : 0;
      const latOffset = anchor === 'mid_back' ? 0 : 0.02 * scale * latSign;
      const base = spinePos.clone().lerp(chestPos, ratio);
      const point = base
        .addScaledVector(left, latOffset)
        .addScaledVector(fwd, -shellDepthMeters);
      // Never allow back-contact anchors to drift up near the neck or ears.
      clampBelowNeck(point, (anchor === 'mid_back' ? 0.16 : 0.11) * scale);
      return {
        point,
        normal: fwd.clone().negate(),
        shellDepthMeters,
      };
    }
    case 'chest': {
      const shellDepthMeters = 0.11 * scale;
      return {
        point: chestPos.clone().addScaledVector(fwd, shellDepthMeters),
        normal: fwd.clone(),
        shellDepthMeters,
      };
    }
    case 'waist': {
      const shellDepthMeters = 0.08 * scale;
      return {
        point: spinePos.clone().addScaledVector(fwd, shellDepthMeters),
        normal: fwd.clone(),
        shellDepthMeters,
      };
    }
    case 'shoulder_left':
    case 'shoulder_right': {
      const shellDepthMeters = 0.04 * scale;
      const bone = anchor === 'shoulder_left' ? actor.bones.LeftArm : actor.bones.RightArm;
      const base = bone
        ? bone.getWorldPosition(new THREE.Vector3())
        : chestPos
            .clone()
            .addScaledVector(left, (anchor === 'shoulder_left' ? 0.16 : -0.16) * scale)
            .addScaledVector(up, 0.12 * scale);
      return {
        point: base.addScaledVector(up, shellDepthMeters),
        normal: up.clone(),
        shellDepthMeters,
      };
    }
    case 'cheek_left':
    case 'cheek_right': {
      const side = anchor === 'cheek_left' ? 1 : -1;
      const shellDepthMeters = 0.068 * scale;
      const normal = left.clone().multiplyScalar(side * 0.78).addScaledVector(fwd, 0.62).normalize();
      return {
        point: headPos
          .clone()
          .addScaledVector(left, side * shellDepthMeters)
          .addScaledVector(fwd, 0.06 * scale),
        normal,
        shellDepthMeters,
      };
    }
    case 'ear_left':
    case 'ear_right': {
      const side = anchor === 'ear_left' ? 1 : -1;
      const shellDepthMeters = 0.082 * scale;
      const hb = getLiveHeadBasis(actor);
      const normal = hb.left.clone().multiplyScalar(side);
      return {
        point: hb.headPos
          .clone()
          .addScaledVector(hb.left, side * shellDepthMeters)
          .addScaledVector(hb.fwd, 0.01 * scale)
          .addScaledVector(hb.up, 0.01 * scale),
        normal,
        shellDepthMeters,
      };
    }
    case 'neck_left':
    case 'neck_right': {
      const side = anchor === 'neck_left' ? 1 : -1;
      const shellDepthMeters = 0.055 * scale;
      const normal = left.clone().multiplyScalar(side * 0.94).addScaledVector(fwd, 0.34).normalize();
      return {
        point: neckPos
          .clone()
          .addScaledVector(left, side * shellDepthMeters)
          .addScaledVector(fwd, 0.02 * scale)
          .addScaledVector(up, -0.01 * scale),
        normal,
        shellDepthMeters,
      };
    }
    case 'lips': {
      const shellDepthMeters = 0.095 * scale;
      const hb = getLiveHeadBasis(actor);
      return {
        point: hb.headPos
          .clone()
          .addScaledVector(hb.fwd, shellDepthMeters)
          .addScaledVector(worldUp, 0.03 * scale),
        normal: hb.fwd.clone(),
        shellDepthMeters,
      };
    }
    case 'chin': {
      const shellDepthMeters = 0.088 * scale;
      const normal = fwd.clone().multiplyScalar(0.85).addScaledVector(worldUp, -0.52).normalize();
      return {
        point: headPos
          .clone()
          .addScaledVector(fwd, shellDepthMeters)
          .addScaledVector(worldUp, -0.035 * scale),
        normal,
        shellDepthMeters,
      };
    }
    case 'forehead': {
      const shellDepthMeters = 0.095 * scale;
      return {
        point: headPos
          .clone()
          .addScaledVector(fwd, shellDepthMeters)
          .addScaledVector(worldUp, 0.1 * scale),
        normal: fwd.clone(),
        shellDepthMeters,
      };
    }
    case 'top_of_head': {
      const shellDepthMeters = 0.125 * scale;
      return {
        point: headPos.clone().addScaledVector(worldUp, shellDepthMeters),
        normal: worldUp.clone(),
        shellDepthMeters,
      };
    }
    default: {
      const point = resolveSemanticAnchor(actor, anchor, null);
      return {
        point,
        normal: fwd.clone(),
        shellDepthMeters: 0,
      };
    }
  }
}

function getLiveHeadBasis(actor: ActorRig): {
  headPos: THREE.Vector3;
  fwd: THREE.Vector3;
  left: THREE.Vector3;
  up: THREE.Vector3;
  scale: number;
} {
  actor.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
  const yaw = actor.root.rotation.y;
  const rootFwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const rootLeft = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const worldUp = new THREE.Vector3(0, 1, 0);
  const head = actor.bones.Head;
  if (!head) {
    return {
      headPos: actor.root.position.clone().addScaledVector(worldUp, actor.heightMeters * 0.89),
      fwd: rootFwd,
      left: rootLeft,
      up: worldUp,
      scale,
    };
  }
  const headPos = head.getWorldPosition(new THREE.Vector3());
  const rootWorldQ = actor.root.getWorldQuaternion(new THREE.Quaternion());
  const headWorldQ = head.getWorldQuaternion(new THREE.Quaternion());
  const relHeadQ = headWorldQ.multiply(rootWorldQ.invert());
  return {
    headPos,
    fwd: rootFwd.applyQuaternion(relHeadQ).normalize(),
    left: rootLeft.applyQuaternion(relHeadQ).normalize(),
    up: worldUp.applyQuaternion(relHeadQ).normalize(),
    scale,
  };
}

/**
 * Resolves a named semantic body anchor to a real world-space `THREE.Vector3`
 * on any VRM/canonical rig, adapting automatically to height & proportions.
 */
export function resolveSemanticAnchor(
  actor: ActorRig,
  anchor: SemanticAnchorName,
  partner?: ActorRig | null,
): THREE.Vector3 {
  actor.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
  const yaw = actor.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const up = new THREE.Vector3(0, 1, 0);

  const bonePos = (name: keyof ActorRig['bones'], fallbackYRatio: number): THREE.Vector3 => {
    const out = new THREE.Vector3();
    const bone = actor.bones[name];
    if (bone) {
      bone.getWorldPosition(out);
    } else {
      out.copy(actor.root.position).addScaledVector(up, actor.heightMeters * fallbackYRatio);
    }
    return out;
  };

  switch (anchor) {
    case 'palm_left':
      return bonePos('LeftHand', 0.5).addScaledVector(fwd, 0.05 * scale);
    case 'palm_right':
      return bonePos('RightHand', 0.5).addScaledVector(fwd, 0.05 * scale);
    case 'lips':
      return bonePos('Head', 0.89)
        .addScaledVector(fwd, 0.095 * scale)
        .addScaledVector(up, 0.03 * scale);
    case 'cheek_left':
      return bonePos('Head', 0.9)
        .addScaledVector(left, 0.068 * scale)
        .addScaledVector(fwd, 0.06 * scale);
    case 'cheek_right':
      return bonePos('Head', 0.9)
        .addScaledVector(left, -0.068 * scale)
        .addScaledVector(fwd, 0.06 * scale);
    case 'ear_left':
    case 'ear_right':
      return resolveSurfaceContactPoint(actor, anchor).point;
    case 'neck_left':
      return bonePos('Neck', 0.84)
        .addScaledVector(left, 0.055 * scale)
        .addScaledVector(fwd, 0.02 * scale)
        .addScaledVector(up, -0.01 * scale);
    case 'neck_right':
      return bonePos('Neck', 0.84)
        .addScaledVector(left, -0.055 * scale)
        .addScaledVector(fwd, 0.02 * scale)
        .addScaledVector(up, -0.01 * scale);
    case 'chin':
      return bonePos('Head', 0.88)
        .addScaledVector(fwd, 0.088 * scale)
        .addScaledVector(up, -0.035 * scale);
    case 'forehead': {
      const headPos = bonePos('Head', 0.93);
      return headPos.addScaledVector(fwd, 0.095 * scale).addScaledVector(up, 0.1 * scale);
    }
    case 'top_of_head':
      return bonePos('Head', 0.95).addScaledVector(up, 0.125 * scale);
    case 'shoulder_left':
    case 'shoulder_right':
    case 'upper_back_left':
    case 'upper_back_right':
    case 'mid_back':
    case 'chest':
    case 'waist':
      return resolveSurfaceContactPoint(actor, anchor).point;
    case 'foot_left':
      return bonePos('LeftFoot', 0.06);
    case 'foot_right':
      return bonePos('RightFoot', 0.06);
    case 'ground_left': {
      const hip = bonePos('LeftUpLeg', 0.5);
      return new THREE.Vector3(hip.x, 0.05 * scale, hip.z);
    }
    case 'front_low':
      return actor.root.position
        .clone()
        .addScaledVector(fwd, 0.52 * scale)
        .addScaledVector(left, -0.1 * scale)
        .addScaledVector(up, 0.34 * scale);
    case 'front_mid':
      return actor.root.position
        .clone()
        .addScaledVector(fwd, 0.62 * scale)
        .addScaledVector(left, -0.08 * scale)
        .addScaledVector(up, 0.78 * scale);
    case 'midpoint_chests': {
      const a = bonePos('Chest', 0.72);
      if (!partner) return a.addScaledVector(fwd, 0.35 * scale);
      partner.root.updateMatrixWorld(true);
      const b = new THREE.Vector3();
      const pChest = partner.bones.Chest ?? partner.bones.Spine;
      if (pChest) {
        pChest.getWorldPosition(b);
      } else {
        b.copy(partner.root.position).addScaledVector(up, partner.heightMeters * 0.72);
      }
      return a.add(b).multiplyScalar(0.5).addScaledVector(up, -0.16 * scale);
    }
    case 'midpoint_hands': {
      const a = bonePos('Hips', 0.56);
      if (!partner) return a.addScaledVector(fwd, 0.24 * scale).addScaledVector(up, -0.02 * scale);
      partner.root.updateMatrixWorld(true);
      const b = new THREE.Vector3();
      const pHips = partner.bones.Hips;
      if (pHips) {
        pHips.getWorldPosition(b);
      } else {
        b.copy(partner.root.position).addScaledVector(up, partner.heightMeters * 0.56);
      }
      return a.add(b).multiplyScalar(0.5).addScaledVector(up, -0.02 * scale);
    }
  }
}

/**
 * Generalized runtime engine that stages & solves any `ContactInteractionSpec`
 * across arms (elbow pole vector) and legs (knee pole vector).
 */
export class ContactInteractionEngine {
  private activeIds: ContactInteractionId[] = [];
  private kissTarget: SemanticAnchorName = 'lips';
  private drivenBones = new Map<ActorRig, Set<CanonicalBoneName>>();
  private stepPhases = new WeakMap<ActorRig, number>();
  private lastEnergyClass: EnergyClass = 'conversational';
  private actionElapsedSec = 0;
  private lastSeparationDist: number | null = null;
  private releaseRampSec = 0;
  private savedQuatsA = new Map<CanonicalBoneName, THREE.Quaternion>();
  private savedQuatsB = new Map<CanonicalBoneName, THREE.Quaternion>();

  setInteraction(id: ContactInteractionId | null, text = ''): void {
    this.setInteractions(id ? [id] : [], text);
  }

  /**
   * Clears all active interactions and cached per-actor bone ownership (e.g. when
   * resetting or switching scenes) so stale bones never pull a kneeling/seated actor
   * back toward standing rest pose.
   */
  reset(): void {
    this.activeIds = [];
    this.kissTarget = 'lips';
    this.actionElapsedSec = 0;
    this.lastSeparationDist = null;
    this.releaseRampSec = 0;
    this.drivenBones.clear();
    this.stepPhases = new WeakMap<ActorRig, number>();
  }

  /**
   * Activates one or more contact interactions simultaneously, composing across body
   * channels (e.g. `['kiss', 'hug']` aligns heads/lips AND wraps all four arms).
   */
  setInteractions(ids: ContactInteractionId[], text = ''): void {
    const next = Array.from(new Set(ids));
    const changed =
      next.length !== this.activeIds.length || next.some((id, i) => id !== this.activeIds[i]);
    const prevActive = this.activeIds.length > 0;
    this.activeIds = next;
    if (changed) {
      this.actionElapsedSec = 0;
    }
    if (prevActive && next.length === 0) {
      // Smoothly ramp separation back toward conversational spacing (0.56m) so
      // releasing an intimate contact never snaps both actors apart in 1 frame.
      this.releaseRampSec = 0.001;
    } else if (next.length > 0) {
      this.releaseRampSec = 0;
    }
    this.kissTarget = this.activeIds.includes('kiss') ? inferKissTargetFromText(text) : 'lips';
  }

  getActiveInteraction(): ContactInteractionId | null {
    return this.activeIds[0] ?? null;
  }

  getActiveInteractions(): ContactInteractionId[] {
    return [...this.activeIds];
  }

  /**
   * Advances to the next beat when no new contact interaction is specified:
   * keeps `'linger'` interactions (e.g. `caress_face`, `hug`, `hand_holding`, `kiss`)
   * held until replaced or contextually released, while clearing `'transient'` ones
   * (e.g. `handshake`, `pat_head`, `stretch_leg`, `kick`).
   */
  retainLingeringOnly(): void {
    this.activeIds = this.activeIds.filter(
      (id) => CONTACT_INTERACTION_SPECS[id]?.persistence === 'linger',
    );
    if (!this.activeIds.includes('kiss')) {
      this.kissTarget = 'lips';
    }
  }

  getKissTarget(): SemanticAnchorName {
    return this.kissTarget;
  }

  /**
   * Returns the tightest interpersonal separation distance across all active contact
   * interactions (e.g. `0.20m` for `kiss` + `hug`), or `null` when none require spacing.
   */
  getMinSeparationDistance(): number | null {
    if (this.activeIds.length === 0) {
      if (this.lastSeparationDist !== null && this.releaseRampSec > 0 && this.releaseRampSec < 0.55) {
        const t = Math.min(1, this.releaseRampSec / 0.55);
        const eased = t * t * (3 - 2 * t);
        return this.lastSeparationDist + (0.56 - this.lastSeparationDist) * eased;
      }
      return null;
    }
    let min: number | null = null;
    for (const id of this.activeIds) {
      let dist: number | undefined;
      if (id === 'kiss') {
        dist =
          this.kissTarget === 'palm_left'
            ? 0.34
            : this.kissTarget === 'neck_left' || this.kissTarget === 'neck_right'
              ? 0.25
              : this.kissTarget === 'shoulder_left'
                ? 0.22
                : 0.18;
      } else {
        dist = CONTACT_INTERACTION_SPECS[id]?.distance;
      }
      if (dist !== undefined && (min === null || dist < min)) {
        min = dist;
      }
    }
    if (min !== null) {
      this.lastSeparationDist = min;
    }
    return min;
  }

  isSoloLegAction(): boolean {
    return this.activeIds.some((id) => id === 'stretch_leg' || id === 'kick');
  }

  /**
   * Returns true when the engine owns the Head/Neck channel (`kiss`, `forehead_touch`,
   * or `whisper`), so `updateAllActorsBlinkingAndLookAt` does not fight it at 10 Hz.
   */
  isControllingHead(): boolean {
    return this.activeIds.some(
      (id) => id === 'kiss' || id === 'forehead_touch' || id === 'whisper',
    );
  }

  update(
    initiator: ActorRig,
    partner: ActorRig | null,
    elapsedSec: number,
    deltaSec: number,
  ): boolean {
    const safeDt = Number.isFinite(deltaSec) && deltaSec > 0 ? deltaSec : 1 / 30;
    const activeSpecs = this.activeIds
      .map((id) => CONTACT_INTERACTION_SPECS[id])
      .filter((s): s is ContactInteractionSpec => Boolean(s && (!s.requiresPartner || partner)));

    const hasActive = activeSpecs.length > 0;
    if (!hasActive && this.releaseRampSec > 0 && this.releaseRampSec < 0.6) {
      this.releaseRampSec += safeDt;
    }
    if (hasActive) {
      this.lastEnergyClass = classifyEnergyClass(this.activeIds);
    }
    const maxDegPerSec = getMaxAngularVelocityDegPerSec(this.lastEnergyClass);

    const hasTrackedInit = (this.drivenBones.get(initiator)?.size ?? 0) > 0;
    const hasTrackedPart = partner ? (this.drivenBones.get(partner)?.size ?? 0) > 0 : false;
    if (!hasActive && !hasTrackedInit && !hasTrackedPart) {
      return false;
    }

    // Calibrate rigs BEFORE any bone is modified so restQuats never snapshot a posed limb.
    calibrateRig(initiator);
    if (partner) {
      calibrateRig(partner);
    }

    // Snapshot pre-update local quaternions so energy-class slew clamping runs after all writes.
    this.snapshotActorBones(initiator, this.savedQuatsA);
    if (partner) {
      this.snapshotActorBones(partner, this.savedQuatsB);
    }

    const drivenThisFrameA = new Set<CanonicalBoneName>();
    const drivenThisFrameB = new Set<CanonicalBoneName>();
    const markDriven = (actor: ActorRig, ...names: CanonicalBoneName[]) => {
      const frameSet = actor === initiator ? drivenThisFrameA : drivenThisFrameB;
      let persistent = this.drivenBones.get(actor);
      if (!persistent) {
        persistent = new Set<CanonicalBoneName>();
        this.drivenBones.set(actor, persistent);
      }
      for (const n of names) {
        frameSet.add(n);
        persistent.add(n);
      }
    };

    if (hasActive) {
      this.actionElapsedSec += safeDt;
      const hasKiss = this.activeIds.includes('kiss') && Boolean(partner);
      const hasForehead = this.activeIds.includes('forehead_touch') && Boolean(partner);
      const hasWhisper = this.activeIds.includes('whisper') && Boolean(partner);
      const hasHug = this.activeIds.includes('hug') && Boolean(partner);
      const hasFaceTouch = this.activeIds.some(
        (id) => id === 'caress_face' || id === 'chin_lift' || id === 'pat_head',
      );
      const hasSideBySide = activeSpecs.some((s) => s.facing === 'side_by_side');

      // 1) Staging: smoothly position & face pair at the tightest active separation distance
      //    WITHOUT sliding grounded characters across the floor:
      //    - Kneeling / sitting / lying characters stay pinned on their support surface and
      //      lean forward from Spine/Chest to close the reach gap.
      //    - Standing characters articulate subtle closing steps proportional to actual root travel
      //      (never frozen-leg ice-skating).
      const baseDesiredDist = this.getMinSeparationDistance();
      const isNeckKissActive =
        hasKiss && (this.kissTarget === 'neck_left' || this.kissTarget === 'neck_right');
      // A taller actor bowing down to kiss a shorter partner's neck pivots forward horizontally,
      // so give proportional extra clearance to avoid overshooting past the neck.
      const heightAwareNeckDist =
        isNeckKissActive && partner && initiator.heightMeters > partner.heightMeters + 0.05
          ? 0.3 + Math.min(0.12, (initiator.heightMeters - partner.heightMeters) * 0.28)
          : baseDesiredDist;
      const desiredDist =
        baseDesiredDist !== null && heightAwareNeckDist !== null
          ? Math.max(baseDesiredDist, heightAwareNeckDist)
          : baseDesiredDist;
      const shouldFace = activeSpecs.some((s) => s.facing === 'face_each_other');
      const initGroundedLow = this.isGroundedLowPosture(initiator);
      const partGroundedLow = partner ? this.isGroundedLowPosture(partner) : false;
      const canCloseByLeanOnly = initGroundedLow || partGroundedLow;
      if (partner && desiredDist !== null && !hasSideBySide) {
        const dx = partner.root.position.x - initiator.root.position.x;
        const dz = partner.root.position.z - initiator.root.position.z;
        const dist = Math.hypot(dx, dz);
        const gap = dist - desiredDist;
        if (gap > 0.015) {
          const nx = dx / dist;
          const nz = dz / dist;
          if (canCloseByLeanOnly) {
            // Keep knees/seat anchored on the floor — lean forward naturally instead of sliding!
            const leanGap = Math.min(0.32, gap);
            if (!hasKiss && !hasForehead) {
              this.applyForwardReachLean(initiator, leanGap, safeDt, markDriven);
              if (partGroundedLow && hasHug) {
                this.applyForwardReachLean(partner, leanGap * 0.7, safeDt, markDriven);
              }
            }
          } else {
            const move = Math.min(gap * 0.5, MAX_FINE_ROOT_SPEED_MPS * safeDt);
            initiator.root.position.x += nx * move;
            initiator.root.position.z += nz * move;
            partner.root.position.x -= nx * move;
            partner.root.position.z -= nz * move;
            // Rule: ALWAYS step while translating horizontally (never freeze legs while sliding).
            // Only blend out once the pair has virtually arrived (`gap -> 0`).
            if (!hasFaceTouch && !hasKiss && !hasForehead) {
              const strideBlend = THREE.MathUtils.clamp((gap - 0.015) / 0.12, 0.15, 1);
              this.applyClosingStepCycle(initiator, move, strideBlend, safeDt, markDriven);
              this.applyClosingStepCycle(partner, move, strideBlend, safeDt, markDriven);
            }
          }
        }
        if (shouldFace && dist > 0.01) {
          const smoothYaw = (cur: number, target: number) => {
            let diff = target - cur;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const maxStep = 3.2 * safeDt;
            return cur + Math.max(-maxStep, Math.min(maxStep, diff));
          };
          initiator.root.rotation.y = smoothYaw(initiator.root.rotation.y, Math.atan2(dx, dz));
          partner.root.rotation.y = smoothYaw(partner.root.rotation.y, Math.atan2(-dx, -dz));
        }
      }

      // 1b) If a shorter character reaches for a taller partner's face/head, gently lower the
      // taller partner's head/chest (and Spine + knee dip if >12cm disparity) using calibrated signs.
      // For `caress_face`, partner also turns head gently toward the touching cheek.
      if (hasFaceTouch && !hasKiss && !hasForehead && !hasWhisper && partner) {
        const hasCaress = this.activeIds.includes('caress_face');
        const heightDiff = partner.heightMeters - initiator.heightMeters;
        const alpha = dampAlpha(10, safeDt);
        const pCal = calibrateRig(partner);
        const caressYaw = hasCaress ? -0.22 : 0;
        if (heightDiff > 0.1) {
          const lean = Math.min(0.42, (heightDiff - 0.08) * 1.75);
          const dip =
            !partGroundedLow && heightDiff > 0.14
              ? Math.min(0.21, (heightDiff - 0.1) * 1.35)
              : 0;
          if (dip > 0.005) {
            partner.root.position.y = THREE.MathUtils.lerp(partner.root.position.y, -dip, alpha);
            const legLen = Math.max(0.4, pCal.lengths.thigh + pCal.lengths.shin);
            const thighBend = Math.acos(Math.max(0.45, Math.min(1, 1 - dip / legLen)));
            const kneeBend = thighBend * 2;
            if (partner.bones.LeftUpLeg && partner.bones.LeftLeg) {
              partner.bones.LeftUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(pCal.signs.leftThighFwdX * thighBend, 0, 0),
                ),
                alpha,
              );
              partner.bones.LeftLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(pCal.signs.leftKneeBackX * kneeBend, 0, 0),
                ),
                alpha,
              );
              markDriven(partner, 'LeftUpLeg', 'LeftLeg');
            }
            if (partner.bones.RightUpLeg && partner.bones.RightLeg) {
              partner.bones.RightUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(pCal.signs.rightThighFwdX * thighBend, 0, 0),
                ),
                alpha,
              );
              partner.bones.RightLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(pCal.signs.rightKneeBackX * kneeBend, 0, 0),
                ),
                alpha,
              );
              markDriven(partner, 'RightUpLeg', 'RightLeg');
            }
          }
          if (heightDiff > 0.12 && partner.bones.Spine) {
            partner.bones.Spine.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.spineFwdX * Math.min(0.24, lean * 0.55), 0, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Spine');
          }
          if (partner.bones.Chest) {
            partner.bones.Chest.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.chestFwdX * Math.min(0.32, lean * 0.8), 0, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Chest');
          }
          if (partner.bones.Neck) {
            partner.bones.Neck.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.neckFwdX * Math.min(0.3, lean * 0.7), caressYaw * 0.4, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Neck');
          }
          if (partner.bones.Head) {
            partner.bones.Head.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.headDownX * Math.min(0.36, lean * 0.85), caressYaw * 0.6, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Head');
          }
        } else if (hasCaress) {
          // Equal height or taller initiator: partner gently turns/leans slightly toward the touching hand
          if (partner.bones.Chest) {
            partner.bones.Chest.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(new THREE.Euler(pCal.signs.chestFwdX * 0.06, 0, 0)),
              alpha,
            );
            markDriven(partner, 'Chest');
          }
          if (partner.bones.Neck) {
            partner.bones.Neck.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.neckFwdX * 0.05, caressYaw * 0.4, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Neck');
          }
          if (partner.bones.Head) {
            partner.bones.Head.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(pCal.signs.headDownX * 0.04, caressYaw * 0.6, 0),
              ),
              alpha,
            );
            markDriven(partner, 'Head');
          }
        }
      }

      // 1c) Height-aware head & neck alignment + closed-loop contact for `kiss`, `forehead_touch`, and `whisper`
      if ((hasKiss || hasForehead || hasWhisper) && partner) {
        const activeHeadTarget: SemanticAnchorName = hasKiss
          ? this.kissTarget
          : hasForehead
            ? 'forehead'
            : 'ear_left';
        const selfAnchor: SemanticAnchorName = hasForehead ? 'forehead' : 'lips';
        const targetPos = resolveSemanticAnchor(partner, activeHeadTarget, null);
        const initSelf = resolveSemanticAnchor(initiator, selfAnchor, null);
        const horiz = Math.max(0.04, Math.hypot(targetPos.x - initSelf.x, targetPos.z - initSelf.z));
        const roll =
          hasKiss && this.kissTarget === 'lips' ? 0.08 : hasForehead ? 0 : hasWhisper ? -0.14 : 0.06;

        // Height-difference-compensated posture using STABLE standing heights (not live moving lip bones!)
        // and calibrated per-rig rotation signs from `calibrateRig(actor).signs`.
        const targetHeightRatio =
          activeHeadTarget === 'forehead'
            ? 0.95
            : activeHeadTarget === 'neck_left' || activeHeadTarget === 'neck_right'
              ? 0.84
              : activeHeadTarget === 'shoulder_left' || activeHeadTarget === 'shoulder_right'
                ? 0.82
                : activeHeadTarget === 'chest'
                  ? 0.72
                  : 0.9;
        const stableTargetY = partner.heightMeters * targetHeightRatio;
        const stableInitY = initiator.heightMeters * (hasForehead ? 0.95 : 0.9);
        const stableDy = stableTargetY - stableInitY;
        const stablePitchMag = Math.min(0.45, Math.abs(Math.atan2(stableDy, Math.max(0.2, horiz))));

        const targetIsHand = hasKiss && this.kissTarget === 'palm_left';
        if (targetIsHand) {
          // Partner gently raises left hand so semantic anchor `palm_left` meets initiator's lips
          const lipsTarget = resolveSemanticAnchor(initiator, 'lips', null);
          const pScale = Math.max(0.7, Math.min(1.4, partner.heightMeters / 1.7));
          const pYaw = partner.root.rotation.y;
          const handWristTarget = lipsTarget
            .clone()
            .addScaledVector(new THREE.Vector3(Math.sin(pYaw), 0, Math.cos(pYaw)), -0.05 * pScale);
          this.solveLimbWithPalmIK(partner, 'leftArm', handWristTarget, undefined, 0.98, false);
          this.applySoftFingerCurl(partner, 'left', safeDt);
          markDriven(partner, 'LeftArm', 'LeftForeArm', 'LeftHand');
        }

        const effectiveGap = targetIsHand ? 0 : Math.max(-0.42, Math.min(0.42, stableDy));
        const effInitTaller = effectiveGap < -0.03;
        const effPartTaller = effectiveGap > 0.03;
        const effAbsGap = Math.abs(effectiveGap);

        // Split vertical height difference: gentle knee dip (up to 0.21m to respect floor clamp)
        // plus proportional upper-body lean so taller actors don't overshoot horizontally past shorter ones.
        const isNeckKiss =
          hasKiss && (this.kissTarget === 'neck_left' || this.kissTarget === 'neck_right');
        const isWhisperEar = hasWhisper && !hasKiss && !hasForehead;
        const neckSideSign = this.kissTarget === 'neck_left' ? 1 : -1;
        const extraDip =
          !targetIsHand && !canCloseByLeanOnly && effAbsGap > 0.06
            ? Math.min(0.21, effAbsGap * 0.95)
            : 0;
        const residualGap = Math.max(0, effAbsGap - extraDip);
        const neckBowBoost = isNeckKiss ? (effInitTaller ? 0.26 : 0.14) : 0;
        const tallerSpineMag = Math.min(0.38, 0.03 + residualGap * 1.25 + neckBowBoost * 0.7);
        const tallerChestMag = Math.min(0.42, 0.05 + residualGap * 1.45 + neckBowBoost * 0.8);
        const tallerNeckMag = Math.min(0.4, 0.05 + residualGap * 1.35 + neckBowBoost * 0.75);
        const tallerHeadMag = Math.min(
          0.48,
          Math.max(0.06, residualGap * 1.55 + stablePitchMag * 0.25 + neckBowBoost * 0.8),
        );
        const shorterNeckUpMag = Math.min(0.24, 0.06 + residualGap * 1.1);
        const shorterHeadUpMag = Math.min(0.38, 0.1 + residualGap * 1.5);

        const applyHeadContactPosture = (
          actor: ActorRig,
          isTaller: boolean,
          isShorter: boolean,
          rollSign: number,
          isPartner: boolean,
        ) => {
          const aCal = calibrateRig(actor);
          const headAlpha = dampAlpha(12, safeDt);
          const actorGroundedLow = this.isGroundedLowPosture(actor);
          // For neck kisses: partner tilts/turns head gently away from target side to expose the neck,
          // while initiator turns head/neck slightly toward the target side to align lips laterally.
          // For whisper-to-ear: initiator turns head/neck/chest toward partner's left ear while leaning gently down.
          const yawTarget = isNeckKiss
            ? isPartner
              ? -0.24 * neckSideSign
              : -0.2 * neckSideSign
            : isWhisperEar
              ? isPartner
                ? -0.06
                : -0.46
              : 0;
          const torsoYawTarget = isWhisperEar && !isPartner ? -0.16 : 0;
          const neckRoll = isNeckKiss && isPartner ? 0.16 * neckSideSign : 0;
          if (isTaller && !actorGroundedLow && extraDip > 0.005) {
            actor.root.position.y = THREE.MathUtils.lerp(actor.root.position.y, -extraDip, headAlpha);
            // Exact trigonometric knee-flexion angle so hips actually drop by `extraDip` while feet stay grounded.
            const legLen = Math.max(0.4, aCal.lengths.thigh + aCal.lengths.shin);
            const thighBend = Math.acos(Math.max(0.45, Math.min(1, 1 - extraDip / legLen)));
            const kneeBend = thighBend * 2;
            if (actor.bones.LeftUpLeg && actor.bones.LeftLeg) {
              actor.bones.LeftUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(aCal.signs.leftThighFwdX * thighBend, 0, 0),
                ),
                headAlpha,
              );
              actor.bones.LeftLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(aCal.signs.leftKneeBackX * kneeBend, 0, 0),
                ),
                headAlpha,
              );
              markDriven(actor, 'LeftUpLeg', 'LeftLeg');
            }
            if (actor.bones.RightUpLeg && actor.bones.RightLeg) {
              actor.bones.RightUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(aCal.signs.rightThighFwdX * thighBend, 0, 0),
                ),
                headAlpha,
              );
              actor.bones.RightLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(
                  new THREE.Euler(aCal.signs.rightKneeBackX * kneeBend, 0, 0),
                ),
                headAlpha,
              );
              markDriven(actor, 'RightUpLeg', 'RightLeg');
            }
          }
          if (actor.bones.Spine) {
            actor.bones.Spine.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  aCal.signs.spineFwdX * (isTaller ? tallerSpineMag : isNeckKiss && !isPartner ? 0.14 : 0.02),
                  torsoYawTarget * 0.45,
                  0,
                ),
              ),
              headAlpha,
            );
            markDriven(actor, 'Spine');
          }
          if (actor.bones.Chest) {
            actor.bones.Chest.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  aCal.signs.chestFwdX * (isTaller ? tallerChestMag : isNeckKiss && !isPartner ? 0.18 : 0.04),
                  torsoYawTarget * 0.55,
                  0,
                ),
              ),
              headAlpha,
            );
            markDriven(actor, 'Chest');
          }
          if (actor.bones.Neck) {
            actor.bones.Neck.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  aCal.signs.neckFwdX *
                    (isTaller ? tallerNeckMag : isShorter ? -shorterNeckUpMag : 0.03),
                  yawTarget * 0.45,
                  neckRoll * 0.5,
                ),
              ),
              headAlpha,
            );
            markDriven(actor, 'Neck');
          }
          if (actor.bones.Head) {
            actor.bones.Head.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  aCal.signs.headDownX *
                    (isTaller ? tallerHeadMag : isShorter ? -shorterHeadUpMag : 0.02),
                  yawTarget * 0.55,
                  roll * rollSign + neckRoll * 0.5,
                ),
              ),
              headAlpha,
            );
            markDriven(actor, 'Head');
          }
        };

        applyHeadContactPosture(initiator, effInitTaller, effPartTaller, 1, false);
        if (!targetIsHand) {
          applyHeadContactPosture(partner, effPartTaller, effInitTaller, -1, true);
        }

        // Close any remaining horizontal gap strictly along the pair's facing axis
        // with per-actor speed capped <= MAX_FINE_ROOT_SPEED_MPS to prevent ice-skating.
        const axisDx = partner.root.position.x - initiator.root.position.x;
        const axisDz = partner.root.position.z - initiator.root.position.z;
        const rootDist = Math.hypot(axisDx, axisDz);
        if (rootDist > 0.175) {
          initiator.root.updateMatrixWorld(true);
          partner.root.updateMatrixWorld(true);
          const updatedTarget = resolveSemanticAnchor(partner, activeHeadTarget, null);
          const updatedSelf = resolveSemanticAnchor(initiator, selfAnchor, null);
          const nx = axisDx / rootDist;
          const nz = axisDz / rootDist;
          const forwardGap =
            (updatedTarget.x - updatedSelf.x) * nx + (updatedTarget.z - updatedSelf.z) * nz;
          if (forwardGap > 0.008) {
            if (canCloseByLeanOnly) {
              // Grounded low posture: lean forward to close residual gap instead of sliding roots.
              this.applyForwardReachLean(initiator, Math.min(0.24, forwardGap), safeDt, markDriven);
              if (partGroundedLow) {
                this.applyForwardReachLean(partner, Math.min(0.2, forwardGap * 0.8), safeDt, markDriven);
              }
            } else {
              const halfStep = Math.min(
                forwardGap * 0.38,
                (rootDist - 0.16) * 0.5,
                MAX_FINE_ROOT_SPEED_MPS * safeDt,
              );
              initiator.root.position.x += nx * halfStep;
              initiator.root.position.z += nz * halfStep;
              partner.root.position.x -= nx * halfStep;
              partner.root.position.z -= nz * halfStep;
            }
          }
        }
      }

      // 1d) Gaze-leads-action anticipation: Head/Neck begin orienting toward the target
      // person or contact anchor on frame 1 before limbs reach peak extension.
      if (partner && !hasKiss && !hasForehead && !hasWhisper && !hasSideBySide) {
        const initFocus = hasFaceTouch
          ? resolveSemanticAnchor(
              partner,
              this.activeIds.includes('pat_head')
                ? 'top_of_head'
                : this.activeIds.includes('chin_lift')
                  ? 'chin'
                  : 'cheek_left',
              null,
            )
          : resolveSemanticAnchor(partner, 'lips', null);
        this.applyGazeLeadsAction(initiator, initFocus, safeDt, markDriven);
        if (!hasFaceTouch) {
          this.applyGazeLeadsAction(
            partner,
            resolveSemanticAnchor(initiator, 'lips', null),
            safeDt,
            markDriven,
          );
        }
      }

      // 2) Compose limbs across all active specs without fighting over the same limb channel.
      const claimedLimbs = new Set<string>();
      const orderedSpecs =
        hasKiss && hasHug
          ? [
              ...activeSpecs.filter((s) => s.id === 'hug'),
              ...activeSpecs.filter((s) => s.id !== 'hug'),
            ]
          : activeSpecs;

      for (const spec of orderedSpecs) {
        for (const rule of spec.limbs) {
          // During a hand kiss, don't force the initiator's right arm into the partner's cheek
          // (where elbow geometry brushes the torso capsule); keep it clear/relaxed instead.
          if (
            spec.id === 'kiss' &&
            this.kissTarget === 'palm_left' &&
            rule.actorRole === 'initiator' &&
            rule.limb === 'rightArm'
          ) {
            continue;
          }
          const channelKey = `${rule.actorRole}:${rule.limb}`;
          if (claimedLimbs.has(channelKey)) continue;
          claimedLimbs.add(channelKey);

          const actor = rule.actorRole === 'initiator' ? initiator : partner;
          if (!actor) continue;
          const targetActor =
            rule.targetRole === 'initiator'
              ? initiator
              : rule.targetRole === 'partner'
                ? partner
                : initiator;
          if (!targetActor) continue;

          // Resolve outer-surface target & outward normal from live bone geometry.
          // When `hug` + `kiss` run simultaneously, shift the hugging arms lower onto the
          // partner's mid-back/shoulder blades so hands NEVER drift up near the ears.
          const isBackContact =
            rule.targetAnchor === 'upper_back_left' ||
            rule.targetAnchor === 'upper_back_right' ||
            rule.targetAnchor === 'mid_back';
          let surfaceContact: SurfaceContactPoint | null = null;
          let targetPos: THREE.Vector3;
          if (isBackContact) {
            const heightDiff = actor.heightMeters - targetActor.heightMeters;
            const bowBackRatio =
              hasKiss && hasHug
                ? THREE.MathUtils.clamp(0.74 - Math.max(0, heightDiff) * 0.18, 0.65, 0.78)
                : 0.9;
            surfaceContact = resolveSurfaceContactPoint(targetActor, rule.targetAnchor, {
              backHeightRatio: bowBackRatio,
            });
            targetPos = surfaceContact.point.clone();
          } else {
            if (PALM_AIM_ANCHORS.has(rule.targetAnchor) && rule.targetRole !== 'pair') {
              surfaceContact = resolveSurfaceContactPoint(targetActor, rule.targetAnchor);
              targetPos = surfaceContact.point.clone();
            } else {
              targetPos = resolveSemanticAnchor(
                targetActor,
                rule.targetAnchor,
                rule.targetRole === 'pair' ? partner : null,
              );
            }
          }

          if (rule.heightOffset) {
            const scaleOffset = isBackContact && hasKiss && hasHug ? 0.6 : 1.0;
            targetPos.y += rule.heightOffset * scaleOffset;
          }

          // When wrapping around a partner's back while bowed close (e.g. hug + kiss), if the
          // shoulder-to-back distance falls below the 90° elbow-bend threshold, slide the hand
          // TANGENTIALLY along the back surface (laterally toward the shoulder blade edge) so the
          // palm stays flush on the back surface (0mm hover) without triggering >90° Euler-wrap clamps.
          if (isBackContact && hasKiss && hasHug && surfaceContact) {
            const upperBone = rule.limb === 'leftArm' ? actor.bones.LeftArm : actor.bones.RightArm;
            if (upperBone) {
              const shPos = upperBone.getWorldPosition(new THREE.Vector3());
              const calA = calibrateRig(actor);
              const tScale = Math.max(0.7, Math.min(1.4, targetActor.heightMeters / 1.7));
              const min90Dist = Math.hypot(calA.lengths.upperArm, calA.lengths.foreArm) + 0.022 * tScale;
              if (shPos.distanceTo(targetPos) < min90Dist) {
                const basis = getLiveTorsoBasis(targetActor);
                const latDir = rule.limb === 'leftArm' ? 1 : -1;
                const slideTarget = targetPos.clone();
                // Slide up to 14cm laterally across the shoulder blade (stays on the outer back plane!)
                for (let step = 0; step < 14; step += 1) {
                  if (shPos.distanceTo(slideTarget) >= min90Dist) break;
                  slideTarget.addScaledVector(basis.left, latDir * 0.01 * tScale);
                }
                // Keep hand firmly on the outer back shell (signed clearance = 0).
                targetPos.copy(slideTarget);
              }
            }
          }

          // Anatomical safety ceiling for hug back contacts: never float near neck/ears.
          if (isBackContact && targetActor.bones.Neck) {
            const neckPos = new THREE.Vector3();
            targetActor.bones.Neck.getWorldPosition(neckPos);
            const tScale = Math.max(0.7, Math.min(1.4, targetActor.heightMeters / 1.7));
            const maxBackY = neckPos.y - (hasKiss ? 0.14 : 0.11) * tScale;
            if (targetPos.y > maxBackY) {
              targetPos.y = maxBackY;
            }
          }

          if (rule.oscillate) {
            const s = Math.sin(elapsedSec * Math.PI * 2 * rule.oscillate.freqHz);
            const yaw = actor.root.rotation.y;
            const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
            targetPos
              .addScaledVector(left, rule.oscillate.amp[0] * s)
              .addScaledVector(new THREE.Vector3(0, 1, 0), rule.oscillate.amp[1] * s)
              .addScaledVector(fwd, rule.oscillate.amp[2] * s);
          }

          let poleWorldPos: THREE.Vector3 | undefined;
          if (rule.poleOffset) {
            const yaw = actor.root.rotation.y;
            const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
            const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
            const shoulderBone = rule.limb === 'leftArm' ? actor.bones.LeftArm : actor.bones.RightArm;
            poleWorldPos = new THREE.Vector3();
            if (shoulderBone) {
              shoulderBone.getWorldPosition(poleWorldPos);
            } else {
              poleWorldPos.copy(actor.root.position).setY(actor.heightMeters * 0.78);
            }
            const effPole: [number, number, number] = rule.poleOffset;
            poleWorldPos
              .addScaledVector(left, effPole[0])
              .addScaledVector(new THREE.Vector3(0, 1, 0), effPole[1])
              .addScaledVector(fwd, effPole[2]);
          }

          // Subtle bilateral phase lag so dual arms don't snap identically like mirror robots.
          const phaseDelay = rule.phaseDelaySec ?? 0;
          const phaseScale =
            phaseDelay > 0 ? smoothstep((this.actionElapsedSec - phaseDelay) / 0.25) : 1;
          const effectiveBlend = (rule.blend ?? 0.85) * (phaseDelay > 0 ? Math.max(0.05, phaseScale) : 1);

          const aimPalm =
            (rule.limb === 'leftArm' || rule.limb === 'rightArm') &&
            PALM_AIM_ANCHORS.has(rule.targetAnchor);
          const palmNormalTarget =
            aimPalm && surfaceContact ? surfaceContact.normal.clone().negate() : undefined;
          const allowHingeAlign =
            isBackContact ||
            rule.targetAnchor === 'shoulder_left' ||
            rule.targetAnchor === 'shoulder_right';
          this.solveLimbWithPalmIK(
            actor,
            rule.limb,
            targetPos,
            poleWorldPos,
            effectiveBlend,
            aimPalm,
            palmNormalTarget,
            allowHingeAlign,
          );

          if (rule.limb === 'leftArm') {
            markDriven(actor, 'LeftArm', 'LeftForeArm', 'LeftHand');
            this.applySoftFingerCurl(actor, 'left', safeDt);
          } else if (rule.limb === 'rightArm') {
            markDriven(actor, 'RightArm', 'RightForeArm', 'RightHand');
            this.applySoftFingerCurl(actor, 'right', safeDt);
          } else if (rule.limb === 'leftLeg') {
            markDriven(actor, 'LeftUpLeg', 'LeftLeg');
          } else {
            markDriven(actor, 'RightUpLeg', 'RightLeg');
          }
        }
      }
    }

    // 3) Relax any previously driven bones that are no longer driven this frame back to rest pose.
    const relaxingA = this.relaxUndrivenBones(initiator, drivenThisFrameA, safeDt);
    const relaxingB = partner ? this.relaxUndrivenBones(partner, drivenThisFrameB, safeDt) : false;

    // 4) Enforce self-collision & ROM limits BEFORE final energy-class slew clamping
    // so both constraints hold simultaneously without post-update collision snaps.
    ProceduralPoseController.enforceTorsoSelfCollision(initiator);
    if (partner) {
      ProceduralPoseController.enforceTorsoSelfCollision(partner);
    }

    // 5) Enforce energy-class angular velocity cap on every tracked bone relative to pre-update pose.
    this.clampActorAngularVelocities(initiator, this.savedQuatsA, maxDegPerSec, safeDt);
    if (partner) {
      this.clampActorAngularVelocities(partner, this.savedQuatsB, maxDegPerSec, safeDt);
    }

    return hasActive || relaxingA || relaxingB;
  }

  /**
   * Detects from live WORLD-SPACE bone positions whether an actor is genuinely
   * kneeling, sitting, or lying down — cleanly distinguishing grounded low postures
   * from a standing height-disparity knee dip (where knees stay well above the floor).
   */
  private isGroundedLowPosture(actor: ActorRig): boolean {
    actor.root.updateMatrixWorld(true);
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const euler = new THREE.Euler(0, 0, 0, 'XYZ');
    const pos = new THREE.Vector3();

    // Prone / supine / side_lying: pitched or rolled hips.
    if (actor.bones.Hips) {
      euler.setFromQuaternion(actor.bones.Hips.quaternion, 'XYZ');
      if (Math.abs(euler.x) > 0.55 || Math.abs(euler.z) > 0.55) return true;
      actor.bones.Hips.getWorldPosition(pos);
      // Sitting: hips lowered near chair height with thighs swung forward horizontally.
      if (pos.y < 0.62 * scale) {
        const lThigh = actor.bones.LeftUpLeg;
        const rThigh = actor.bones.RightUpLeg;
        if (lThigh && rThigh) {
          euler.setFromQuaternion(lThigh.quaternion, 'XYZ');
          const lX = Math.abs(euler.x);
          euler.setFromQuaternion(rThigh.quaternion, 'XYZ');
          const rX = Math.abs(euler.x);
          if (lX > 1.05 && rX > 1.05) return true;
        }
      }
    }

    // Kneeling: at least one knee bone is resting close to the floor (y < 0.16 * scale).
    for (const knee of [actor.bones.LeftLeg, actor.bones.RightLeg]) {
      if (!knee) continue;
      knee.getWorldPosition(pos);
      if (pos.y < 0.16 * scale) return true;
    }

    return false;
  }

  /**
   * Leans Spine and Chest forward proportionally toward the partner to close a small
   * horizontal reach gap without dragging pinned feet or knees across the floor.
   */
  private applyForwardReachLean(
    actor: ActorRig,
    gapMeters: number,
    deltaSec: number,
    markDriven: (a: ActorRig, ...names: CanonicalBoneName[]) => void,
  ): void {
    const cal = calibrateRig(actor);
    const alpha = dampAlpha(6.5, deltaSec);
    const leanMag = Math.min(0.32, Math.max(0.06, gapMeters * 1.15));
    if (actor.bones.Spine) {
      const targetQ = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(cal.signs.spineFwdX * leanMag * 0.58, 0, 0),
      );
      actor.bones.Spine.quaternion.slerp(targetQ, alpha);
      markDriven(actor, 'Spine');
    }
    if (actor.bones.Chest) {
      const targetQ = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(cal.signs.chestFwdX * leanMag * 0.45, 0, 0),
      );
      actor.bones.Chest.quaternion.slerp(targetQ, alpha);
      markDriven(actor, 'Chest');
    }
  }

  /**
   * Advances a subtle, anatomically valid closing-step cycle driven strictly by actual
   * root displacement `stepMeters`, eliminating frozen-leg floor sliding when standing
   * actors move closer together. Knees strictly flex backward via `calibrateRig().signs`.
   */
  private applyClosingStepCycle(
    actor: ActorRig,
    stepMeters: number,
    blend: number,
    deltaSec: number,
    markDriven: (a: ActorRig, ...names: CanonicalBoneName[]) => void,
  ): void {
    if (stepMeters <= 0.0002) return;
    const cal = calibrateRig(actor);
    const prevPhase = this.stepPhases.get(actor) ?? 0;
    const nextPhase = prevPhase + (stepMeters / 0.22) * Math.PI;
    this.stepPhases.set(actor, nextPhase);

    const s = Math.sin(nextPhase) * blend;
    const alpha = dampAlpha(12, deltaSec);
    const thighAmp = 0.22 * blend;
    const kneeAmp = 0.3;

    const lThigh = s * thighAmp;
    const rThigh = -s * thighAmp;
    const lKnee = Math.max(0, Math.sin(nextPhase + 0.55)) * kneeAmp * blend;
    const rKnee = Math.max(0, Math.sin(nextPhase + Math.PI + 0.55)) * kneeAmp * blend;

    if (actor.bones.LeftUpLeg) {
      actor.bones.LeftUpLeg.quaternion.slerp(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(cal.signs.leftThighFwdX * lThigh, 0, 0),
        ),
        alpha,
      );
      markDriven(actor, 'LeftUpLeg');
    }
    if (actor.bones.RightUpLeg) {
      actor.bones.RightUpLeg.quaternion.slerp(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(cal.signs.rightThighFwdX * rThigh, 0, 0),
        ),
        alpha,
      );
      markDriven(actor, 'RightUpLeg');
    }
    if (actor.bones.LeftLeg) {
      actor.bones.LeftLeg.quaternion.slerp(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(cal.signs.leftKneeBackX * lKnee, 0, 0),
        ),
        alpha,
      );
      markDriven(actor, 'LeftLeg');
    }
    if (actor.bones.RightLeg) {
      actor.bones.RightLeg.quaternion.slerp(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(cal.signs.rightKneeBackX * rKnee, 0, 0),
        ),
        alpha,
      );
      markDriven(actor, 'RightLeg');
    }
  }

  private snapshotActorBones(
    actor: ActorRig,
    out: Map<CanonicalBoneName, THREE.Quaternion>,
  ): void {
    out.clear();
    for (const name of TRACKED_CONTACT_BONES) {
      const bone = actor.bones[name];
      if (bone) {
        out.set(name, bone.quaternion.clone());
      }
    }
  }

  private clampActorAngularVelocities(
    actor: ActorRig,
    saved: Map<CanonicalBoneName, THREE.Quaternion>,
    maxDegPerSec: number,
    deltaSec: number,
  ): void {
    for (const [name, prevQ] of saved) {
      const bone = actor.bones[name];
      if (bone) {
        clampBoneAngularVelocity(bone, prevQ, maxDegPerSec, deltaSec);
      }
    }
  }

  private relaxUndrivenBones(
    actor: ActorRig,
    drivenThisFrame: Set<CanonicalBoneName>,
    deltaSec: number,
  ): boolean {
    const tracked = this.drivenBones.get(actor);
    if (!tracked || tracked.size === 0) return false;
    const cal = calibrateRig(actor);
    const alpha = dampAlpha(6.0, deltaSec);
    const yieldLegs = this.isGroundedLowPosture(actor);
    let stillRelaxing = false;
    const remaining: CanonicalBoneName[] = [];

    for (const name of tracked) {
      if (drivenThisFrame.has(name)) {
        remaining.push(name);
        continue;
      }
      // Never pull a kneeling/sitting/lying actor's legs back toward standing rest pose —
      // release ownership immediately so BodyPostureController keeps them pinned cleanly.
      if (
        yieldLegs &&
        (name === 'LeftUpLeg' ||
          name === 'RightUpLeg' ||
          name === 'LeftLeg' ||
          name === 'RightLeg')
      ) {
        continue;
      }
      const bone = actor.bones[name];
      const restQ = cal.restQuats.get(name);
      if (!bone || !restQ) continue;

      if (bone.quaternion.angleTo(restQ) <= REST_SNAP_EPS_RAD) {
        bone.quaternion.copy(restQ);
        continue;
      }
      bone.quaternion.slerp(restQ, alpha);
      stillRelaxing = true;
      remaining.push(name);
    }

    if (remaining.length === 0) {
      this.drivenBones.delete(actor);
    } else {
      tracked.clear();
      for (const name of remaining) tracked.add(name);
    }
    return stillRelaxing;
  }

  /**
   * Gaze-leads-action anticipation: orients `Neck`/`Head` smoothly toward the contact
   * target immediately on frame 1 (clamped to human comfort yaw ±55° / pitch ±25°).
   */
  private applyGazeLeadsAction(
    actor: ActorRig,
    targetWorldPos: THREE.Vector3,
    deltaSec: number,
    markDriven: (a: ActorRig, ...names: CanonicalBoneName[]) => void,
  ): void {
    if (!actor.bones.Head) return;
    actor.root.updateMatrixWorld(true);
    const cal = calibrateRig(actor);
    const headPos = new THREE.Vector3();
    actor.bones.Head.getWorldPosition(headPos);

    const dx = targetWorldPos.x - headPos.x;
    const dy = targetWorldPos.y - headPos.y;
    const dz = targetWorldPos.z - headPos.z;
    const horiz = Math.max(0.05, Math.hypot(dx, dz));
    const worldYaw = Math.atan2(dx, dz);
    let relYaw = worldYaw - actor.root.rotation.y;
    while (relYaw > Math.PI) relYaw -= Math.PI * 2;
    while (relYaw < -Math.PI) relYaw += Math.PI * 2;
    relYaw = THREE.MathUtils.clamp(relYaw, -THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(55));
    const pitchDown = THREE.MathUtils.clamp(
      -Math.atan2(dy, horiz),
      -THREE.MathUtils.degToRad(25),
      THREE.MathUtils.degToRad(25),
    );

    // Faster lead rate during the opening anticipation window (0–0.25s) so gaze leads limbs.
    const rate = this.actionElapsedSec < 0.25 ? 11.0 : 5.5;
    const alpha = dampAlpha(rate, deltaSec);

    if (actor.bones.Neck) {
      actor.bones.Neck.quaternion.slerp(
        new THREE.Quaternion().setFromEuler(
          new THREE.Euler(pitchDown * 0.35 * cal.signs.neckFwdX, relYaw * 0.4, 0, 'XYZ'),
        ),
        alpha,
      );
      markDriven(actor, 'Neck');
    }
    actor.bones.Head.quaternion.slerp(
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(pitchDown * 0.65 * cal.signs.headDownX, relYaw * 0.6, 0, 'XYZ'),
      ),
      alpha,
    );
    markDriven(actor, 'Head');
  }

  /**
   * Aligns an arm's humeral roll around the upper-arm axis so its forearm bends as a
   * pure 1-DOF anatomical hinge around its calibrated local Y flexion axis (`rx=0, rz=0`),
   * preventing sideways elbow pops across diverse VRM rigs and wrapped poses.
   */
  private alignArmToElbowHinge(actor: ActorRig, limb: 'leftArm' | 'rightArm'): void {
    const upper = limb === 'leftArm' ? actor.bones.LeftArm : actor.bones.RightArm;
    const mid = limb === 'leftArm' ? actor.bones.LeftForeArm : actor.bones.RightForeArm;
    const end = limb === 'leftArm' ? actor.bones.LeftHand : actor.bones.RightHand;
    if (!upper || !mid || !end || !upper.parent) return;

    // Only realign humeral roll when raw IK elbow Euler twist actually risks hitting
    // downstream non-hinge ROM clamps (leaves clean poses like pat_head/cheek untouched).
    const preE = new THREE.Euler().setFromQuaternion(mid.quaternion, 'XYZ');
    if (Math.abs(preE.x) <= 0.45 && Math.abs(preE.z) <= 0.7) return;

    actor.root.updateMatrixWorld(true);
    const cal = calibrateRig(actor);
    const signY = limb === 'leftArm' ? cal.signs.leftElbowBendY : cal.signs.rightElbowBendY;

    const uPos = upper.getWorldPosition(new THREE.Vector3());
    const mPos = mid.getWorldPosition(new THREE.Vector3());
    const ePos = end.getWorldPosition(new THREE.Vector3());
    const uDir = mPos.clone().sub(uPos);
    const fDir = ePos.clone().sub(mPos);
    if (uDir.lengthSq() < 1e-6 || fDir.lengthSq() < 1e-6) return;
    uDir.normalize();
    fDir.normalize();

    const hingeCross = new THREE.Vector3().crossVectors(uDir, fDir);
    if (hingeCross.length() < 0.08) return;
    const desY = hingeCross.normalize().multiplyScalar(signY);

    const uWorldQ = upper.getWorldQuaternion(new THREE.Quaternion());
    const curY = new THREE.Vector3(0, 1, 0).applyQuaternion(uWorldQ);
    curY.addScaledVector(uDir, -curY.dot(uDir));
    if (curY.lengthSq() < 1e-5) return;
    curY.normalize();

    const sinA = new THREE.Vector3().crossVectors(curY, desY).dot(uDir);
    const cosA = curY.dot(desY);
    const twistQ = new THREE.Quaternion().setFromAxisAngle(uDir, Math.atan2(sinA, cosA));

    const pWorldQ = upper.parent.getWorldQuaternion(new THREE.Quaternion());
    upper.quaternion.copy(pWorldQ.invert().multiply(twistQ.multiply(uWorldQ)));
    upper.updateMatrixWorld(true);

    const bendAngle = Math.acos(THREE.MathUtils.clamp(uDir.dot(fDir), -1, 1));
    mid.quaternion.setFromEuler(new THREE.Euler(0, signY * bendAngle, 0, 'XYZ'));
    mid.updateMatrixWorld(true);
  }

  private solveLimbWithPalmIK(
    actor: ActorRig,
    limb: LimbId,
    targetWorldPos: THREE.Vector3,
    poleWorldPos: THREE.Vector3 | undefined,
    blend: number,
    aimPalm: boolean,
    palmNormalTarget?: THREE.Vector3,
    allowHingeAlign = false,
  ): void {
    const isArm = limb === 'leftArm' || limb === 'rightArm';
    if (!isArm || !aimPalm) {
      solveLimbTwoBoneIK(actor, limb, targetWorldPos, { poleWorldPos, blend });
      solveLimbTwoBoneIK(actor, limb, targetWorldPos, { poleWorldPos, blend });
      return;
    }

    const side: 'left' | 'right' = limb === 'leftArm' ? 'left' : 'right';
    const handBone = side === 'left' ? actor.bones.LeftHand : actor.bones.RightHand;
    const upperBone = side === 'left' ? actor.bones.LeftArm : actor.bones.RightArm;
    const cal = calibrateRig(actor);
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const maxPalmOffset = 0.06 * scale;
    const palmVec = new THREE.Vector3();
    const wristVec = new THREE.Vector3();
    const shoulderVec = new THREE.Vector3();
    const iterTarget = targetWorldPos.clone();

    // First iteration: pull wrist back along shoulder -> target by clamped palm offset so early
    // frames never pull the wrist downward/backward into the actor's own torso cylinder.
    if (upperBone) {
      upperBone.getWorldPosition(shoulderVec);
      const dir = targetWorldPos.clone().sub(shoulderVec);
      if (dir.lengthSq() > 1e-6) {
        iterTarget.addScaledVector(dir.normalize(), -maxPalmOffset);
      }
    }
    solveLimbTwoBoneIK(actor, limb, iterTarget, { poleWorldPos, blend });

    // Second iteration: refine wrist target using updated palm vector (clamped to maxPalmOffset).
    if (handBone) {
      actor.root.updateMatrixWorld(true);
      computePalmWorldPos(actor, side, palmVec);
      handBone.getWorldPosition(wristVec);
      const err = palmVec.sub(wristVec);
      if (err.length() > maxPalmOffset) {
        err.setLength(maxPalmOffset);
      }
      iterTarget.copy(targetWorldPos).sub(err);
      // Avoid unnecessary >88° elbow flexion on palm pullback so downstream XYZ Euler ROM clamps
      // cannot rewrite a valid hinge bend across ±π/2 and pop the hand off the target surface.
      if (upperBone) {
        upperBone.getWorldPosition(shoulderVec);
        const min90Dist = Math.hypot(cal.lengths.upperArm, cal.lengths.foreArm) + 0.002 * scale;
        const fromSh = iterTarget.clone().sub(shoulderVec);
        if (fromSh.length() < min90Dist && targetWorldPos.distanceTo(shoulderVec) >= min90Dist) {
          iterTarget.copy(shoulderVec).addScaledVector(fromSh.normalize(), min90Dist);
        }
      }
      solveLimbTwoBoneIK(actor, limb, iterTarget, { poleWorldPos, blend });
      if (allowHingeAlign) {
        this.alignArmToElbowHinge(actor, limb);
      }

      // Gently align palm normal to press into the target outer surface (clamped to wrist ROM).
      if (palmNormalTarget && palmNormalTarget.lengthSq() > 1e-6) {
        orientPalmToward(actor, side, palmNormalTarget, 0.35 * blend);
      }
    }
  }

  private applySoftFingerCurl(actor: ActorRig, side: 'left' | 'right', deltaSec: number): void {
    const vrm = actor.vrm as
      | { humanoid?: { getNormalizedBoneNode: (name: string) => THREE.Object3D | null } }
      | undefined;
    const humanoid = vrm?.humanoid;
    if (!humanoid) return;
    const sign = side === 'left' ? -1 : 1;
    const prefix = side === 'left' ? 'left' : 'right';
    const alpha = Math.min(1, deltaSec * 8);
    const fingers = ['Index', 'Middle', 'Ring', 'Little'] as const;
    const segs = ['Proximal', 'Intermediate', 'Distal'] as const;
    for (let f = 0; f < fingers.length; f += 1) {
      const curlScale = 0.24 + f * 0.04;
      for (let s = 0; s < segs.length; s += 1) {
        const bone = humanoid.getNormalizedBoneNode(`${prefix}${fingers[f]}${segs[s]}`);
        if (bone) {
          bone.quaternion.slerp(
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(0, 0, sign * curlScale * (s === 0 ? 0.9 : 0.75)),
            ),
            alpha,
          );
        }
      }
    }
  }
}
