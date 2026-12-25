import * as THREE from 'three';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
  resolveSemanticAnchor,
  type SemanticAnchorName,
} from '../../interaction/ContactInteractionEngine';
import { ProceduralPoseController } from '../../animation/ProceduralPoseController';
import type { ActorRig } from '../../types/actor';
import { createGauntletRig } from '../metrics';

export type TouchContactProbe = 'lips_to_target' | 'right_hand_to_target';

export interface ExpandedTouchScenario {
  id: string;
  description: string;
  text: string;
  initiatorName: string;
  partnerName: string;
  initiatorHeightM: number;
  partnerHeightM: number;
  startDistM: number;
  durationSec: number;
  targetAnchor: SemanticAnchorName;
  probe: TouchContactProbe;
}

export interface ExpandedTouchResult {
  id: string;
  targetAnchor: SemanticAnchorName;
  detectedInteractions: string[];
  heightPair: string;
  contactGapMm: number;
  finalRootDistMm: number;
  maxHeadJerkDeg: number;
  maxFloorErrorMm: number;
  hasBadKnee: boolean;
  anatomicalPass: boolean;
}

export const ANATOMICAL_MAX_HEAD_JERK_DEG = 10;
export const ANATOMICAL_MAX_FLOOR_ERROR_MM = 30;
export const CONTACT_GAP_PRIORITY_THRESHOLD_MM = 80;

export const EXPANDED_TOUCH_SCENARIOS: ExpandedTouchScenario[] = [
  // Cheek caress
  {
    id: 'cheek_equal_height',
    description: 'Equal-height cheek caress',
    text: 'Alice gently cups her cheek.',
    initiatorName: 'alice',
    partnerName: 'bob',
    initiatorHeightM: 1.65,
    partnerHeightM: 1.65,
    startDistM: 0.72,
    durationSec: 2.0,
    targetAnchor: 'cheek_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'cheek_taller_to_shorter',
    description: 'Taller initiator caresses shorter partner cheek',
    text: 'Melody softly caresses her cheek.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.72,
    durationSec: 2.0,
    targetAnchor: 'cheek_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'cheek_shorter_to_taller',
    description: 'Shorter initiator caresses taller partner cheek',
    text: 'Euphoria tenderly cups her face.',
    initiatorName: 'euphoria',
    partnerName: 'melody',
    initiatorHeightM: 1.433,
    partnerHeightM: 1.694,
    startDistM: 0.72,
    durationSec: 2.0,
    targetAnchor: 'cheek_left',
    probe: 'right_hand_to_target',
  },

  // Neck kiss
  {
    id: 'neck_kiss_taller_to_shorter',
    description: 'Taller initiator kisses shorter partner neck',
    text: 'Melody leans in and kisses her neck softly.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'neck_left',
    probe: 'lips_to_target',
  },
  {
    id: 'neck_kiss_shorter_to_taller',
    description: 'Shorter initiator kisses taller partner neck',
    text: 'Euphoria rises up and kisses her neck.',
    initiatorName: 'euphoria',
    partnerName: 'melody',
    initiatorHeightM: 1.433,
    partnerHeightM: 1.694,
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'neck_left',
    probe: 'lips_to_target',
  },

  // Forehead kiss
  {
    id: 'forehead_kiss_equal_height',
    description: 'Equal-height forehead kiss',
    text: 'Alice gently kisses her forehead.',
    initiatorName: 'alice',
    partnerName: 'bob',
    initiatorHeightM: 1.65,
    partnerHeightM: 1.65,
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'forehead',
    probe: 'lips_to_target',
  },
  {
    id: 'forehead_kiss_taller_to_shorter',
    description: 'Taller initiator kisses shorter partner forehead',
    text: 'Melody presses a warm kiss to her forehead.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'forehead',
    probe: 'lips_to_target',
  },

  // Hand kiss
  {
    id: 'hand_kiss_taller_to_shorter',
    description: 'Taller initiator kisses shorter partner hand',
    text: 'Melody lifts and kisses her hand.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.72,
    durationSec: 2.2,
    targetAnchor: 'palm_left',
    probe: 'lips_to_target',
  },

  // Pat head
  {
    id: 'pat_head_taller_to_shorter',
    description: 'Taller initiator pats shorter partner head',
    text: 'Melody smiles and pats her head.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.78,
    durationSec: 2.0,
    targetAnchor: 'top_of_head',
    probe: 'right_hand_to_target',
  },
  {
    id: 'pat_head_shorter_to_taller',
    description: 'Shorter initiator pats taller partner head',
    text: 'Euphoria reaches up and pats her head.',
    initiatorName: 'euphoria',
    partnerName: 'melody',
    initiatorHeightM: 1.433,
    partnerHeightM: 1.694,
    startDistM: 0.78,
    durationSec: 2.0,
    targetAnchor: 'top_of_head',
    probe: 'right_hand_to_target',
  },

  // Shoulder touch
  {
    id: 'shoulder_touch_equal_height',
    description: 'Equal-height hand on shoulder',
    text: 'Alice rests a hand on her shoulder.',
    initiatorName: 'alice',
    partnerName: 'bob',
    initiatorHeightM: 1.65,
    partnerHeightM: 1.65,
    startDistM: 0.78,
    durationSec: 2.0,
    targetAnchor: 'shoulder_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'shoulder_touch_taller_to_shorter',
    description: 'Taller initiator rests hand on shorter partner shoulder',
    text: 'Melody squeezes her shoulder reassuringly.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.78,
    durationSec: 2.0,
    targetAnchor: 'shoulder_left',
    probe: 'right_hand_to_target',
  },

  // Lips kiss
  {
    id: 'lips_kiss_equal_height',
    description: 'Equal-height lips-to-lips kiss',
    text: 'Alice pulls close and kisses her deeply.',
    initiatorName: 'alice',
    partnerName: 'bob',
    initiatorHeightM: 1.65,
    partnerHeightM: 1.65,
    startDistM: 0.6,
    durationSec: 2.2,
    targetAnchor: 'lips',
    probe: 'lips_to_target',
  },
  {
    id: 'lips_kiss_taller_to_shorter',
    description: 'Taller initiator kisses shorter partner lips',
    text: 'Melody leans down and kisses her lips.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.6,
    durationSec: 2.2,
    targetAnchor: 'lips',
    probe: 'lips_to_target',
  },

  // Hug
  {
    id: 'hug_equal_height',
    description: 'Equal-height mutual hug',
    text: 'Alice pulls her into a warm hug.',
    initiatorName: 'alice',
    partnerName: 'bob',
    initiatorHeightM: 1.65,
    partnerHeightM: 1.65,
    startDistM: 0.72,
    durationSec: 2.2,
    targetAnchor: 'upper_back_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'hug_tall_and_short',
    description: 'Tall/short disparity mutual hug',
    text: 'Melody embraces her tightly in a hug.',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    startDistM: 0.72,
    durationSec: 2.2,
    targetAnchor: 'upper_back_left',
    probe: 'right_hand_to_target',
  },
];

function enforceFloorContact(rig: ActorRig): number {
  rig.root.updateMatrixWorld(true);
  const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));
  const groundFootY = 0.05 * scale;
  const pos = new THREE.Vector3();
  let lowestY = Infinity;
  if (rig.bones.LeftFoot) {
    rig.bones.LeftFoot.getWorldPosition(pos);
    lowestY = Math.min(lowestY, pos.y);
  }
  if (rig.bones.RightFoot) {
    rig.bones.RightFoot.getWorldPosition(pos);
    lowestY = Math.min(lowestY, pos.y);
  }
  if (!Number.isFinite(lowestY)) return 0;
  const deltaY = groundFootY - lowestY;
  if (Math.abs(deltaY) > 0.004) {
    rig.root.position.y = Math.max(-0.22, Math.min(0.18, rig.root.position.y + deltaY * 0.65));
  }
  rig.root.updateMatrixWorld(true);
  let afterLowest = Infinity;
  if (rig.bones.LeftFoot) {
    rig.bones.LeftFoot.getWorldPosition(pos);
    afterLowest = Math.min(afterLowest, pos.y);
  }
  if (rig.bones.RightFoot) {
    rig.bones.RightFoot.getWorldPosition(pos);
    afterLowest = Math.min(afterLowest, pos.y);
  }
  return Math.abs(afterLowest - groundFootY) * 1000;
}

function enforceSeparation(a: ActorRig, b: ActorRig, engine: ContactInteractionEngine): void {
  const interactionDist = engine.getMinSeparationDistance();
  const minBodyDist =
    interactionDist !== null ? Math.min(0.56, Math.max(0.16, interactionDist - 0.02)) : 0.56;
  const dx = b.root.position.x - a.root.position.x;
  const dz = b.root.position.z - a.root.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist < minBodyDist) {
    const overlap = (minBodyDist - dist) * 0.5;
    const nx = dist > 0.001 ? dx / dist : 1;
    const nz = dist > 0.001 ? dz / dist : 0;
    a.root.position.x -= nx * overlap;
    a.root.position.z -= nz * overlap;
    b.root.position.x += nx * overlap;
    b.root.position.z += nz * overlap;
  }
}

export function runExpandedTouchScenario(scenario: ExpandedTouchScenario): ExpandedTouchResult {
  const initiator = createGauntletRig(
    scenario.initiatorName,
    scenario.initiatorHeightM,
    -scenario.startDistM * 0.5,
    0,
    Math.PI / 2,
  );
  const partner = createGauntletRig(
    scenario.partnerName,
    scenario.partnerHeightM,
    scenario.startDistM * 0.5,
    0,
    -Math.PI / 2,
  );

  const engine = new ContactInteractionEngine();
  const detected = inferContactInteractionsFromText(scenario.text);
  engine.setInteractions(detected, scenario.text);

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);

  let maxHeadJerkDeg = 0;
  let maxFloorErrorMm = 0;
  let hasBadKnee = false;
  const prevInitHead = new THREE.Quaternion();
  const prevPartHead = new THREE.Quaternion();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  for (let i = 0; i < totalSteps; i += 1) {
    const elapsed = i * dt;

    if (i > 0) {
      prevInitHead.copy(initiator.bones.Head!.quaternion);
      prevPartHead.copy(partner.bones.Head!.quaternion);
    }

    engine.update(initiator, partner, elapsed, dt);
    enforceSeparation(initiator, partner, engine);
    ProceduralPoseController.enforceTorsoSelfCollision(initiator);
    ProceduralPoseController.enforceTorsoSelfCollision(partner);

    const floorErrA = enforceFloorContact(initiator);
    const floorErrB = enforceFloorContact(partner);
    maxFloorErrorMm = Math.max(maxFloorErrorMm, floorErrA, floorErrB);

    // Measure settle-phase head jerk (after initial 0.7s transition)
    if (i > 21) {
      const degA = THREE.MathUtils.radToDeg(initiator.bones.Head!.quaternion.angleTo(prevInitHead));
      const degB = THREE.MathUtils.radToDeg(partner.bones.Head!.quaternion.angleTo(prevPartHead));
      maxHeadJerkDeg = Math.max(maxHeadJerkDeg, degA, degB);
    }

    for (const rig of [initiator, partner]) {
      for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
        if (!bone) continue;
        kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
        if (kneeEuler.x < -0.02) hasBadKnee = true;
      }
    }
  }

  initiator.root.updateMatrixWorld(true);
  partner.root.updateMatrixWorld(true);

  const finalRootDistMm = Math.round(
    Math.hypot(
      partner.root.position.x - initiator.root.position.x,
      partner.root.position.z - initiator.root.position.z,
    ) * 1000,
  );

  const targetPos = resolveSemanticAnchor(partner, scenario.targetAnchor, null);
  let probePos: THREE.Vector3;
  if (scenario.probe === 'lips_to_target') {
    probePos = resolveSemanticAnchor(initiator, 'lips', null);
  } else {
    probePos = new THREE.Vector3();
    initiator.bones.RightHand!.getWorldPosition(probePos);
  }
  const contactGapMm = Math.round(probePos.distanceTo(targetPos) * 1000);
  const roundedJerk = Number(maxHeadJerkDeg.toFixed(2));
  const roundedFloorErr = Math.round(maxFloorErrorMm);
  const anatomicalPass =
    !hasBadKnee &&
    roundedJerk < ANATOMICAL_MAX_HEAD_JERK_DEG &&
    roundedFloorErr < ANATOMICAL_MAX_FLOOR_ERROR_MM;

  return {
    id: scenario.id,
    targetAnchor: scenario.targetAnchor,
    detectedInteractions: detected,
    heightPair: `${scenario.initiatorHeightM.toFixed(3)}m->${scenario.partnerHeightM.toFixed(3)}m`,
    contactGapMm,
    finalRootDistMm,
    maxHeadJerkDeg: roundedJerk,
    maxFloorErrorMm: roundedFloorErr,
    hasBadKnee,
    anatomicalPass,
  };
}

export function runExpandedTouchSuite(): ExpandedTouchResult[] {
  return EXPANDED_TOUCH_SCENARIOS.map((scenario) => runExpandedTouchScenario(scenario));
}
