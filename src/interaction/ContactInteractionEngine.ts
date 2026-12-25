import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import { solveLimbTwoBoneIK, type LimbId } from './TwoBoneIKSolver';

export type SemanticAnchorName =
  | 'palm_left'
  | 'palm_right'
  | 'lips'
  | 'cheek_left'
  | 'cheek_right'
  | 'neck_left'
  | 'neck_right'
  | 'chin'
  | 'forehead'
  | 'top_of_head'
  | 'shoulder_left'
  | 'shoulder_right'
  | 'upper_back_left'
  | 'upper_back_right'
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
  | 'chin_lift'
  | 'forehead_touch'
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
    distance: 0.35,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'linger',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'cheek_left',
        targetRole: 'partner',
        poleOffset: [-0.26, -0.22, 0.28],
        oscillate: { amp: [0, 0.02, 0.01], freqHz: 0.45 },
        blend: 0.98,
      },
    ],
  },
  pat_head: {
    id: 'pat_head',
    distance: 0.36,
    facing: 'face_each_other',
    requiresPartner: true,
    persistence: 'transient',
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'top_of_head',
        targetRole: 'partner',
        poleOffset: [-0.28, -0.18, 0.24],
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
        poleOffset: [0.68, -0.08, 0.22],
        heightOffset: 0.04,
        blend: 0.98,
      },
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'partner',
        poleOffset: [-0.68, -0.08, 0.22],
        heightOffset: 0.04,
        blend: 0.98,
      },
      {
        actorRole: 'partner',
        limb: 'leftArm',
        targetAnchor: 'upper_back_right',
        targetRole: 'initiator',
        poleOffset: [0.68, -0.2, 0.22],
        heightOffset: -0.06,
        blend: 0.98,
      },
      {
        actorRole: 'partner',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'initiator',
        poleOffset: [-0.68, -0.2, 0.22],
        heightOffset: -0.06,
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
        poleOffset: [-0.26, -0.22, 0.26],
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
  if (/\b(hand\w*\s+on\s+(?:her|his|their)?\s*shoulder|squeez\w*\s+(?:her|his|their)?\s*shoulder)\b/.test(s)) {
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
  if (/\b(neck|throat|jaw)\b/.test(s)) return 'neck_left';
  if (/\b(hand|knuckle|wrist|fingers?|palm)\b/.test(s)) return 'palm_left';
  if (/\b(shoulder)\b/.test(s)) return 'shoulder_left';
  if (/\b(chest|collarbone|clavicle)\b/.test(s)) return 'chest';
  return 'lips';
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
    case 'lips': {
      const headPos = bonePos('Head', 0.89);
      return headPos.addScaledVector(fwd, 0.095 * scale).addScaledVector(up, 0.03 * scale);
    }
    case 'cheek_left':
      return bonePos('Head', 0.9)
        .addScaledVector(left, 0.068 * scale)
        .addScaledVector(fwd, 0.06 * scale);
    case 'cheek_right':
      return bonePos('Head', 0.9)
        .addScaledVector(left, -0.068 * scale)
        .addScaledVector(fwd, 0.06 * scale);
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
      return bonePos('LeftArm', 0.82).addScaledVector(up, 0.04 * scale);
    case 'shoulder_right':
      return bonePos('RightArm', 0.82).addScaledVector(up, 0.04 * scale);
    case 'upper_back_left':
      return bonePos('Chest', 0.74)
        .addScaledVector(left, 0.02 * scale)
        .addScaledVector(fwd, -0.11 * scale)
        .addScaledVector(up, 0.03 * scale);
    case 'upper_back_right':
      return bonePos('Chest', 0.74)
        .addScaledVector(left, -0.02 * scale)
        .addScaledVector(fwd, -0.11 * scale)
        .addScaledVector(up, 0.03 * scale);
    case 'chest':
      return bonePos('Chest', 0.72).addScaledVector(fwd, 0.11 * scale);
    case 'waist':
      return bonePos('Spine', 0.58).addScaledVector(fwd, 0.08 * scale);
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

  setInteraction(id: ContactInteractionId | null, text = ''): void {
    this.setInteractions(id ? [id] : [], text);
  }

  /**
   * Activates one or more contact interactions simultaneously, composing across body
   * channels (e.g. `['kiss', 'hug']` aligns heads/lips AND wraps all four arms).
   */
  setInteractions(ids: ContactInteractionId[], text = ''): void {
    this.activeIds = Array.from(new Set(ids));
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
    if (this.activeIds.length === 0) return null;
    let min: number | null = null;
    for (const id of this.activeIds) {
      let dist: number | undefined;
      if (id === 'kiss') {
        dist =
          this.kissTarget === 'palm_left'
            ? 0.34
            : this.kissTarget === 'neck_left' || this.kissTarget === 'shoulder_left'
              ? 0.22
              : 0.18;
      } else {
        dist = CONTACT_INTERACTION_SPECS[id]?.distance;
      }
      if (dist !== undefined && (min === null || dist < min)) {
        min = dist;
      }
    }
    return min;
  }

  isSoloLegAction(): boolean {
    return this.activeIds.some((id) => id === 'stretch_leg' || id === 'kick');
  }

  /**
   * Returns true when the engine owns the Head/Neck channel (`kiss` or `forehead_touch`),
   * so `updateAllActorsBlinkingAndLookAt` does not fight it at 10 Hz.
   */
  isControllingHead(): boolean {
    return this.activeIds.some((id) => id === 'kiss' || id === 'forehead_touch');
  }

  update(
    initiator: ActorRig,
    partner: ActorRig | null,
    elapsedSec: number,
    deltaSec: number,
  ): boolean {
    if (this.activeIds.length === 0) return false;
    const activeSpecs = this.activeIds
      .map((id) => CONTACT_INTERACTION_SPECS[id])
      .filter((s): s is ContactInteractionSpec => Boolean(s && (!s.requiresPartner || partner)));
    if (activeSpecs.length === 0) return false;

    const hasKiss = this.activeIds.includes('kiss') && Boolean(partner);
    const hasForehead = this.activeIds.includes('forehead_touch') && Boolean(partner);
    const hasHug = this.activeIds.includes('hug') && Boolean(partner);
    const hasFaceTouch = this.activeIds.some(
      (id) => id === 'caress_face' || id === 'chin_lift' || id === 'pat_head',
    );

    // 1) Staging: smoothly position & face pair at the tightest active separation distance
    const desiredDist = this.getMinSeparationDistance();
    const shouldFace = activeSpecs.some((s) => s.facing === 'face_each_other');
    if (partner && desiredDist !== null) {
      const dx = partner.root.position.x - initiator.root.position.x;
      const dz = partner.root.position.z - initiator.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > desiredDist + 0.015) {
        const move = Math.min((dist - desiredDist) * 0.5, 1.35 * deltaSec);
        const nx = dx / dist;
        const nz = dz / dist;
        initiator.root.position.x += nx * move;
        initiator.root.position.z += nz * move;
        partner.root.position.x -= nx * move;
        partner.root.position.z -= nz * move;
      }
      if (shouldFace && dist > 0.01) {
        const smoothYaw = (cur: number, target: number) => {
          let diff = target - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxStep = 3.2 * deltaSec;
          return cur + Math.max(-maxStep, Math.min(maxStep, diff));
        };
        initiator.root.rotation.y = smoothYaw(initiator.root.rotation.y, Math.atan2(dx, dz));
        partner.root.rotation.y = smoothYaw(partner.root.rotation.y, Math.atan2(-dx, -dz));
      }
    }

    // 1b) If a shorter character reaches for a taller partner's face/head, gently lower the
    // taller partner's head/chest so contact is physically reachable without arm dislocation.
    if (hasFaceTouch && !hasKiss && !hasForehead && partner) {
      const heightDiff = partner.heightMeters - initiator.heightMeters;
      if (heightDiff > 0.1) {
        const lean = Math.min(0.24, (heightDiff - 0.08) * 1.15);
        const alpha = Math.min(1, Math.max(0.25, deltaSec * 8));
        if (partner.bones.Chest) {
          partner.bones.Chest.quaternion.slerp(
            new THREE.Quaternion().setFromEuler(new THREE.Euler(-lean * 0.75, 0, 0)),
            alpha,
          );
        }
        if (partner.bones.Neck) {
          partner.bones.Neck.quaternion.slerp(
            new THREE.Quaternion().setFromEuler(new THREE.Euler(-lean * 0.65, 0, 0)),
            alpha,
          );
        }
        if (partner.bones.Head) {
          partner.bones.Head.quaternion.slerp(
            new THREE.Quaternion().setFromEuler(new THREE.Euler(-lean * 0.85, 0, 0)),
            alpha,
          );
        }
      }
    }

    // 1c) Height-aware head & neck alignment + closed-loop contact for `kiss` and `forehead_touch`
    if ((hasKiss || hasForehead) && partner) {
      const activeHeadTarget = hasKiss ? this.kissTarget : 'forehead';
      const selfAnchor: SemanticAnchorName = hasKiss ? 'lips' : 'forehead';
      const targetPos = resolveSemanticAnchor(partner, activeHeadTarget, null);
      const initSelf = resolveSemanticAnchor(initiator, selfAnchor, null);
      const horiz = Math.max(0.04, Math.hypot(targetPos.x - initSelf.x, targetPos.z - initSelf.z));
      const roll = hasKiss && this.kissTarget === 'lips' ? 0.14 : hasForehead ? 0 : 0.08;

      // Height-difference-compensated posture using STABLE standing heights (not live moving lip bones!)
      // to eliminate self-feedback head oscillation/shaking during kiss & forehead_touch.
      // Note: in Three-VRM normalized bone space after rotateVRM0, NEGATIVE X leans FORWARD / nods DOWN
      // and POSITIVE X leans BACKWARD / looks UP.
      const stableDy =
        partner.root.position.y +
        partner.heightMeters * 0.9 -
        (initiator.root.position.y + initiator.heightMeters * 0.9);
      const stablePitch = Math.max(-0.42, Math.min(0.48, Math.atan2(-stableDy, Math.max(0.2, horiz))));

      if (hasKiss && this.kissTarget === 'palm_left') {
        // Partner gently raises left hand to meet initiator's lips during a hand kiss
        const lipsTarget = resolveSemanticAnchor(initiator, 'lips', null);
        solveLimbTwoBoneIK(partner, 'leftArm', lipsTarget, { blend: 0.95 });
        this.applySoftFingerCurl(partner, 'left', deltaSec);
      }

      if (hasForehead || hasKiss) {
        const targetIsHand = hasKiss && this.kissTarget === 'palm_left';
        const effectiveTargetY =
          hasKiss && !targetIsHand
            ? resolveSemanticAnchor(partner, this.kissTarget, null).y
            : partner.root.position.y + partner.heightMeters * 0.9;
        const effectiveGap = targetIsHand
          ? 0
          : Math.max(
              -0.28,
              Math.min(0.28, effectiveTargetY - (initiator.root.position.y + initiator.heightMeters * 0.9)),
            );
        const effInitTaller = effectiveGap < -0.025;
        const effPartTaller = effectiveGap > 0.025;
        const effAbsGap = Math.abs(effectiveGap);

        const tallerSpine = -Math.min(0.18, effAbsGap * 0.72);
        const tallerChest = -Math.min(0.22, 0.08 + effAbsGap * 0.55);
        const tallerNeck = -Math.min(0.18, 0.06 + effAbsGap * 0.5);
        const tallerHead = -Math.min(0.28, Math.max(0.08, Math.abs(stablePitch) * 0.65));
        const shorterNeckUp = Math.min(0.22, 0.08 + effAbsGap * 0.65);
        const shorterHeadUp = Math.min(0.38, 0.14 + effAbsGap * 1.2);
        // Drop vertically via gentle knee bend when height gap > 10cm so tall+short pairs
        // meet cleanly at lips, forehead, OR neck instead of leaning forward over the head.
        const extraDip = !targetIsHand && effAbsGap > 0.1 ? Math.min(0.2, (effAbsGap - 0.1) * 1.1) : 0;

        const applyHeadContactPosture = (
          actor: ActorRig,
          isTaller: boolean,
          isShorter: boolean,
          rollSign: number,
        ) => {
          // Use a firm monotonic blend directly toward the stable target Euler so residual
          // idle/breathing writes from poseController cannot cause head-shake jitter.
          const headAlpha = Math.min(1, Math.max(0.35, deltaSec * 12));
          if (isTaller && extraDip > 0.005) {
            actor.root.position.y = THREE.MathUtils.lerp(actor.root.position.y, -extraDip, headAlpha);
            if (actor.bones.LeftUpLeg && actor.bones.LeftLeg) {
              actor.bones.LeftUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(new THREE.Euler(-extraDip * 2.2, 0, 0)),
                headAlpha,
              );
              actor.bones.LeftLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(new THREE.Euler(extraDip * 4.0, 0, 0)),
                headAlpha,
              );
            }
            if (actor.bones.RightUpLeg && actor.bones.RightLeg) {
              actor.bones.RightUpLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(new THREE.Euler(-extraDip * 2.2, 0, 0)),
                headAlpha,
              );
              actor.bones.RightLeg.quaternion.slerp(
                new THREE.Quaternion().setFromEuler(new THREE.Euler(extraDip * 4.0, 0, 0)),
                headAlpha,
              );
            }
          }
          if (actor.bones.Spine) {
            actor.bones.Spine.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(isTaller ? tallerSpine : -0.06, 0, 0),
              ),
              headAlpha,
            );
          }
          if (actor.bones.Chest) {
            actor.bones.Chest.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(isTaller ? tallerChest : -0.12, 0, 0),
              ),
              headAlpha,
            );
          }
          if (actor.bones.Neck) {
            actor.bones.Neck.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(isTaller ? tallerNeck : isShorter ? shorterNeckUp : -0.08, 0, 0),
              ),
              headAlpha,
            );
          }
          if (actor.bones.Head) {
            actor.bones.Head.quaternion.slerp(
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  isTaller ? tallerHead : isShorter ? shorterHeadUp : -stablePitch * 0.35,
                  0,
                  roll * rollSign,
                ),
              ),
              headAlpha,
            );
          }
        };

        applyHeadContactPosture(initiator, effInitTaller, effPartTaller, 1);
        if (!targetIsHand) {
          applyHeadContactPosture(partner, effPartTaller, effInitTaller, -1);
        }
      }

      // Close any remaining horizontal gap strictly along the pair's facing axis
      // (prevents sideways drift like walking off-camera during forehead_touch).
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
        if (forwardGap > 0.02) {
          const step = Math.min(forwardGap * 0.65, rootDist - 0.16, 1.0 * deltaSec);
          initiator.root.position.x += nx * step;
          initiator.root.position.z += nz * step;
        }
      }
    }

    // 2) Compose limbs across all active specs without fighting over the same limb channel.
    // When `hug` and `kiss` are both active, `hug` claims all wrap-around arms while `kiss`
    // owns the head/neck/lips channel so both happen simultaneously.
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
        const channelKey = `${rule.actorRole}:${rule.limb}`;
        if (claimedLimbs.has(channelKey)) continue;
        claimedLimbs.add(channelKey);

        const actor = rule.actorRole === 'initiator' ? initiator : partner;
        if (!actor) continue;
        const targetActor =
          rule.targetRole === 'initiator' ? initiator : rule.targetRole === 'partner' ? partner : initiator;
        if (!targetActor) continue;

        const targetPos = resolveSemanticAnchor(
          targetActor,
          rule.targetAnchor,
          rule.targetRole === 'pair' ? partner : null,
        );

        if (rule.heightOffset) {
          targetPos.y += rule.heightOffset;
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
          poleWorldPos
            .addScaledVector(left, rule.poleOffset[0])
            .addScaledVector(new THREE.Vector3(0, 1, 0), rule.poleOffset[1])
            .addScaledVector(fwd, rule.poleOffset[2]);
        }

        solveLimbTwoBoneIK(actor, rule.limb, targetPos, {
          poleWorldPos,
          blend: rule.blend ?? 0.85,
        });

        // Soften fingers on hands participating in contact so palms never look rigidly flat
        if (rule.limb === 'leftArm' || rule.limb === 'rightArm') {
          this.applySoftFingerCurl(actor, rule.limb === 'leftArm' ? 'left' : 'right', deltaSec);
        }
      }
    }

    return true;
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
