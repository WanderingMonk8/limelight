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
  | 'midpoint_chests';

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
  limbs: LimbContactRule[];
}

export const CONTACT_INTERACTION_SPECS: Record<ContactInteractionId, ContactInteractionSpec> = {
  handshake: {
    id: 'handshake',
    distance: 0.78,
    facing: 'face_each_other',
    requiresPartner: true,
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
    distance: 0.56,
    facing: 'side_by_side',
    requiresPartner: true,
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'palm_left',
        targetRole: 'partner',
        oscillate: { amp: [0, 0.015, 0.03], freqHz: 0.55 },
        blend: 0.8,
      },
      {
        actorRole: 'partner',
        limb: 'leftArm',
        targetAnchor: 'palm_right',
        targetRole: 'initiator',
        oscillate: { amp: [0, 0.015, 0.03], freqHz: 0.55 },
        blend: 0.8,
      },
    ],
  },
  caress_face: {
    id: 'caress_face',
    distance: 0.36,
    facing: 'face_each_other',
    requiresPartner: true,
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
    distance: 0.44,
    facing: 'face_each_other',
    requiresPartner: true,
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'top_of_head',
        targetRole: 'partner',
        oscillate: { amp: [0.025, 0.02, 0], freqHz: 1.1 },
        blend: 0.95,
      },
    ],
  },
  hand_on_shoulder: {
    id: 'hand_on_shoulder',
    distance: 0.46,
    facing: 'face_each_other',
    requiresPartner: true,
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
    distance: 0.46,
    facing: 'face_each_other',
    requiresPartner: true,
    limbs: [],
  },
  hug: {
    id: 'hug',
    distance: 0.28,
    facing: 'face_each_other',
    requiresPartner: true,
    limbs: [
      {
        actorRole: 'initiator',
        limb: 'leftArm',
        targetAnchor: 'upper_back_right',
        targetRole: 'partner',
        poleOffset: [0.7, -0.1, 0.08],
        heightOffset: 0.04,
        blend: 0.95,
      },
      {
        actorRole: 'initiator',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'partner',
        poleOffset: [-0.7, -0.1, 0.08],
        heightOffset: 0.04,
        blend: 0.95,
      },
      {
        actorRole: 'partner',
        limb: 'leftArm',
        targetAnchor: 'upper_back_right',
        targetRole: 'initiator',
        poleOffset: [0.7, -0.22, 0.08],
        heightOffset: -0.07,
        blend: 0.95,
      },
      {
        actorRole: 'partner',
        limb: 'rightArm',
        targetAnchor: 'upper_back_left',
        targetRole: 'initiator',
        poleOffset: [-0.7, -0.22, 0.08],
        heightOffset: -0.07,
        blend: 0.95,
      },
    ],
  },
  kiss: {
    id: 'kiss',
    distance: 0.2,
    facing: 'face_each_other',
    requiresPartner: true,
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
export function inferContactInteractionFromText(text: string): ContactInteractionId | null {
  const s = text.toLowerCase();
  // Priority order: highest-precision focal contact actions (kiss / face touch) before broader embraces
  if (/\b(kiss\w*|peck\w*|press\w*\s+(?:her|his|their)\s+lips?\s+(?:to|against))\b/.test(s)) {
    return 'kiss';
  }
  if (/\b(forehead\w*\s+(?:against|to|touch)|press\w*\s+foreheads?)\b/.test(s)) {
    return 'forehead_touch';
  }
  if (/\b(lift\w*\s+(?:her|his|their)?\s*chin|tilt\w*\s+(?:her|his|their)?\s*chin)\b/.test(s)) {
    return 'chin_lift';
  }
  if (/\b(caress\w*|cup\w*\s+(?:her|his|their)?\s*(?:face|cheek)|stroke\w*\s+(?:her|his|their)?\s*cheek)\b/.test(s)) {
    return 'caress_face';
  }
  if (/\b(pat\w*\s+(?:her|his|their)?\s*head|head[- ]?pat|ruffl\w*\s+(?:her|his|their)?\s*hair)\b/.test(s)) {
    return 'pat_head';
  }
  if (/\b(hand\w*\s+on\s+(?:her|his|their)?\s*shoulder|squeez\w*\s+(?:her|his|their)?\s*shoulder)\b/.test(s)) {
    return 'hand_on_shoulder';
  }
  if (/\b(handshake|shake\w*\s+hands|shares?\s+a\s+(?:warm\s+)?handshake|takes?\s+\w+'?s\s+hand)\b/.test(s)) {
    return 'handshake';
  }
  if (/\b(hold\w*\s+(?:her|his|their|each\s+other'?s)?\s*hands?|hand[- ]holding|lace\w*\s+fingers)\b/.test(s)) {
    return 'hand_holding';
  }
  if (/\b(hug\w*|embrac\w*|pull\w*\s+into\s+a\s+hug)\b/.test(s)) {
    return 'hug';
  }
  if (/\b(kick\w*|high\s+kick|lunge\s+kick)\b/.test(s)) {
    return 'kick';
  }
  if (/\b(stretch\w*\s+(?:her|his|their|one'?s)?\s*legs?|extends?\s+(?:her|his|their)?\s*leg)\b/.test(s)) {
    return 'stretch_leg';
  }
  return null;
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
    case 'lips':
      return bonePos('Head', 0.89)
        .addScaledVector(fwd, 0.095 * scale)
        .addScaledVector(up, -0.04 * scale);
    case 'cheek_left':
      return bonePos('Head', 0.9)
        .addScaledVector(left, 0.075 * scale)
        .addScaledVector(fwd, 0.08 * scale)
        .addScaledVector(up, -0.02 * scale);
    case 'cheek_right':
      return bonePos('Head', 0.9)
        .addScaledVector(left, -0.075 * scale)
        .addScaledVector(fwd, 0.08 * scale)
        .addScaledVector(up, -0.02 * scale);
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
        .addScaledVector(fwd, 0.095 * scale)
        .addScaledVector(up, -0.065 * scale);
    case 'forehead':
      return bonePos('Head', 0.93)
        .addScaledVector(fwd, 0.095 * scale)
        .addScaledVector(up, 0.055 * scale);
    case 'top_of_head':
      return bonePos('Head', 0.95).addScaledVector(up, 0.125 * scale);
    case 'shoulder_left':
      return bonePos('LeftArm', 0.82).addScaledVector(up, 0.04 * scale);
    case 'shoulder_right':
      return bonePos('RightArm', 0.82).addScaledVector(up, 0.04 * scale);
    case 'upper_back_left':
      return bonePos('Chest', 0.74)
        .addScaledVector(left, 0.02 * scale)
        .addScaledVector(fwd, -0.12 * scale)
        .addScaledVector(up, 0.03 * scale);
    case 'upper_back_right':
      return bonePos('Chest', 0.74)
        .addScaledVector(left, -0.02 * scale)
        .addScaledVector(fwd, -0.12 * scale)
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
  }
}

/**
 * Generalized runtime engine that stages & solves any `ContactInteractionSpec`
 * across arms (elbow pole vector) and legs (knee pole vector).
 */
export class ContactInteractionEngine {
  private activeId: ContactInteractionId | null = null;
  private kissTarget: SemanticAnchorName = 'lips';

  setInteraction(id: ContactInteractionId | null, text = ''): void {
    this.activeId = id;
    this.kissTarget = id === 'kiss' ? inferKissTargetFromText(text) : 'lips';
  }

  getActiveInteraction(): ContactInteractionId | null {
    return this.activeId;
  }

  getKissTarget(): SemanticAnchorName {
    return this.kissTarget;
  }

  /**
   * Returns the desired interpersonal separation distance for the active contact
   * interaction (e.g. `0.26m` for `kiss`, `0.28m` for `hug`), or `null`
   * when no paired spacing rule is active.
   */
  getMinSeparationDistance(): number | null {
    if (!this.activeId) return null;
    if (this.activeId === 'kiss') {
      return this.kissTarget === 'palm_left' ? 0.36 : this.kissTarget === 'neck_left' || this.kissTarget === 'shoulder_left' ? 0.24 : 0.2;
    }
    const spec = CONTACT_INTERACTION_SPECS[this.activeId];
    return spec?.distance ?? null;
  }

  isSoloLegAction(): boolean {
    return this.activeId === 'stretch_leg' || this.activeId === 'kick';
  }

  update(
    initiator: ActorRig,
    partner: ActorRig | null,
    elapsedSec: number,
    deltaSec: number,
  ): boolean {
    if (!this.activeId) return false;
    const spec = CONTACT_INTERACTION_SPECS[this.activeId];
    if (!spec) return false;
    if (spec.requiresPartner && !partner) return false;

    // 1) Staging: smoothly position & face pair for paired interactions
    const desiredDist = this.getMinSeparationDistance();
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
      if (spec.facing === 'face_each_other' && dist > 0.01) {
        initiator.root.rotation.y = Math.atan2(dx, dz);
        partner.root.rotation.y = Math.atan2(-dx, -dz);
      }
    }

    // 1b) Height-aware head & neck alignment + closed-loop lip contact for `kiss`
    if (this.activeId === 'kiss' && partner) {
      const targetPos = resolveSemanticAnchor(partner, this.kissTarget, null);
      const initLips = resolveSemanticAnchor(initiator, 'lips', null);
      const dy = targetPos.y - initLips.y;
      const horiz = Math.max(0.04, Math.hypot(targetPos.x - initLips.x, targetPos.z - initLips.z));
      const pitch = Math.max(-0.42, Math.min(0.48, Math.atan2(-dy, horiz)));
      const roll = this.kissTarget === 'lips' ? 0.14 : 0.08;
      const lerpAlpha = Math.min(1, deltaSec * 9);

      // Gentle upper-body lean forward so lips actually meet without forcing torso roots inside each other
      if (initiator.bones.Chest) {
        initiator.bones.Chest.quaternion.slerp(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, 0, 0)),
          lerpAlpha,
        );
      }
      if (initiator.bones.Neck) {
        initiator.bones.Neck.quaternion.slerp(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.35 + 0.08, 0, 0)),
          lerpAlpha,
        );
      }
      if (initiator.bones.Head) {
        initiator.bones.Head.quaternion.slerp(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.65, 0, roll)),
          lerpAlpha,
        );
      }
      if (partner.bones.Chest && this.kissTarget === 'lips') {
        partner.bones.Chest.quaternion.slerp(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0, 0)),
          lerpAlpha,
        );
      }
      if (partner.bones.Head && this.kissTarget === 'lips') {
        partner.bones.Head.quaternion.slerp(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch * 0.65, 0, -roll)),
          lerpAlpha,
        );
      }

      // Close any remaining horizontal gap between initiator's lips and the target anchor
      initiator.root.updateMatrixWorld(true);
      partner.root.updateMatrixWorld(true);
      const updatedTarget = resolveSemanticAnchor(partner, this.kissTarget, null);
      const updatedLips = resolveSemanticAnchor(initiator, 'lips', null);
      const lipDx = updatedTarget.x - updatedLips.x;
      const lipDz = updatedTarget.z - updatedLips.z;
      const lipHoriz = Math.hypot(lipDx, lipDz);
      if (lipHoriz > 0.025) {
        const rootDist = Math.hypot(
          partner.root.position.x - initiator.root.position.x,
          partner.root.position.z - initiator.root.position.z,
        );
        if (rootDist > 0.2) {
          const step = Math.min(lipHoriz * 0.6, rootDist - 0.18, 0.8 * deltaSec);
          const nx = lipDx / lipHoriz;
          const nz = lipDz / lipHoriz;
          initiator.root.position.x += nx * step;
          initiator.root.position.z += nz * step;
        }
      }
    }

    // 2) Solve every declared limb (arms & legs) via analytical 2-bone IK + pole vector
    for (const rule of spec.limbs) {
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
    }

    return true;
  }
}
