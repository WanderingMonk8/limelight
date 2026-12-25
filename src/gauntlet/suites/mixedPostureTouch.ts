import * as THREE from 'three';
import {
  BodyPostureController,
  computeLowestSupportY,
  type BodyPostureId,
} from '../../animation/BodyPostureController';
import {
  ContactInteractionEngine,
  resolveSemanticAnchor,
  type ContactInteractionId,
  type SemanticAnchorName,
} from '../../interaction/ContactInteractionEngine';
import { ProceduralPoseController } from '../../animation/ProceduralPoseController';
import type { ActorRig } from '../../types/actor';
import { createGauntletRig } from '../metrics';

export type MixedContactProbe = 'lips_to_lips' | 'hands_midpoint' | 'right_hand_to_target';

export interface MixedPostureTouchScenario {
  id: string;
  title: string;
  initiatorName: string;
  partnerName: string;
  initiatorHeightM: number;
  partnerHeightM: number;
  initiatorPosture: BodyPostureId;
  partnerPosture: BodyPostureId;
  contact: ContactInteractionId;
  contactText: string;
  startDistM: number;
  durationSec: number;
  targetAnchor?: SemanticAnchorName;
  probe: MixedContactProbe;
}

export interface MixedPostureTouchResult {
  id: string;
  title: string;
  postures: string;
  contact: ContactInteractionId;
  contactGapMm: number;
  floorErrorMm: number;
  maxHeadJerkDeg: number;
  hasBadKnee: boolean;
  fluidPass: boolean;
  conflicts: string[];
}

export const MIXED_MAX_HEAD_JERK_DEG = 15;
export const MIXED_MAX_FLOOR_ERROR_MM = 35;
export const MIXED_CONTACT_GAP_WARN_MM = 100;

export const MIXED_POSTURE_TOUCH_SCENARIOS: readonly MixedPostureTouchScenario[] = [
  {
    id: 'kneeling_hand_holding',
    title: 'One kneeling, one standing, holding hands',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'kneeling',
    partnerPosture: 'standing',
    contact: 'hand_holding',
    contactText: 'Melody kneels and holds her hands.',
    startDistM: 0.65,
    durationSec: 2.2,
    probe: 'hands_midpoint',
  },
  {
    id: 'kneeling_hug',
    title: 'Both kneeling in a mutual hug',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'kneeling',
    partnerPosture: 'kneeling',
    contact: 'hug',
    contactText: 'Both kneel and pull each other into a warm hug.',
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'upper_back_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'sitting_shoulder_touch',
    title: 'Both sitting, hand on shoulder',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'sitting',
    partnerPosture: 'sitting',
    contact: 'hand_on_shoulder',
    contactText: 'Seated beside her, Melody rests a hand on her shoulder.',
    startDistM: 0.62,
    durationSec: 2.2,
    targetAnchor: 'shoulder_left',
    probe: 'right_hand_to_target',
  },
  {
    id: 'sitting_lips_kiss',
    title: 'Both sitting, lips-to-lips kiss',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'sitting',
    partnerPosture: 'sitting',
    contact: 'kiss',
    contactText: 'Seated close, Melody leans in and kisses her lips.',
    startDistM: 0.56,
    durationSec: 2.4,
    targetAnchor: 'lips',
    probe: 'lips_to_lips',
  },
  {
    id: 'kneeling_pat_head',
    title: 'Standing patting kneeling partner head',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'standing',
    partnerPosture: 'kneeling',
    contact: 'pat_head',
    contactText: 'Melody stands and gently pats her head while she kneels.',
    startDistM: 0.65,
    durationSec: 2.2,
    targetAnchor: 'top_of_head',
    probe: 'right_hand_to_target',
  },
  {
    id: 'supine_caress_cheek',
    title: 'Partner supine, initiator kneeling beside them caressing cheek',
    initiatorName: 'melody',
    partnerName: 'euphoria',
    initiatorHeightM: 1.694,
    partnerHeightM: 1.433,
    initiatorPosture: 'kneeling',
    partnerPosture: 'supine',
    contact: 'caress_face',
    contactText: 'Melody kneels beside her as she lies supine and softly caresses her cheek.',
    startDistM: 0.58,
    durationSec: 2.2,
    targetAnchor: 'cheek_left',
    probe: 'right_hand_to_target',
  },
];

function enforcePairSeparation(
  a: ActorRig,
  b: ActorRig,
  engine: ContactInteractionEngine,
): void {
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

export function runMixedPostureTouchScenario(
  scenario: MixedPostureTouchScenario,
): MixedPostureTouchResult {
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

  const initPosture = new BodyPostureController({ initialPosture: scenario.initiatorPosture });
  const partPosture = new BodyPostureController({ initialPosture: scenario.partnerPosture });
  initPosture.snapToPosture(initiator, scenario.initiatorPosture);
  partPosture.snapToPosture(partner, scenario.partnerPosture);

  const contactEngine = new ContactInteractionEngine();
  contactEngine.setInteractions([scenario.contact], scenario.contactText);

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);

  const prevInitHead = new THREE.Quaternion();
  const prevPartHead = new THREE.Quaternion();
  const postPostureInitHead = new THREE.Quaternion();
  const postPosturePartHead = new THREE.Quaternion();
  const postPostureInitKneeL = new THREE.Quaternion();
  const postPosturePartKneeL = new THREE.Quaternion();
  const preClampInitHips = new THREE.Quaternion();
  const preClampPartHips = new THREE.Quaternion();
  const preClampInitThighL = new THREE.Quaternion();
  const preClampPartThighL = new THREE.Quaternion();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  let maxHeadJerkDeg = 0;
  let floorErrorMm = 0;
  let hasBadKnee = false;
  let rootYTugEvents = 0;
  let kneeOverwriteDegMax = 0;
  let headOverwriteDegMax = 0;
  let hipsClampDegMax = 0;
  let thighClampDegMax = 0;
  let supineYawChanged = false;
  let preGroundFloorErrMax = 0;

  const initialPartnerYaw = partner.root.rotation.y;

  for (let i = 0; i < totalSteps; i += 1) {
    const elapsed = i * dt;

    if (i > 0) {
      prevInitHead.copy(initiator.bones.Head!.quaternion);
      prevPartHead.copy(partner.bones.Head!.quaternion);
    }

    // Layer 1: BodyPostureController applies posture rotations and grounds lowest support to y = 0
    initPosture.update(initiator, dt);
    partPosture.update(partner, dt);

    const postPostureInitY = initiator.root.position.y;
    const postPosturePartY = partner.root.position.y;
    postPostureInitHead.copy(initiator.bones.Head!.quaternion);
    postPosturePartHead.copy(partner.bones.Head!.quaternion);
    postPostureInitKneeL.copy(initiator.bones.LeftLeg!.quaternion);
    postPosturePartKneeL.copy(partner.bones.LeftLeg!.quaternion);

    // Layer 2: ContactInteractionEngine runs staging, head/spine alignment, and limb IK
    contactEngine.update(initiator, partner, elapsed, dt);

    // Detect cross-engine conflicts immediately after contactEngine overwrites posture state
    if (
      Math.abs(initiator.root.position.y - postPostureInitY) > 0.005 ||
      Math.abs(partner.root.position.y - postPosturePartY) > 0.005
    ) {
      rootYTugEvents += 1;
    }
    const initKneeOverwrite = THREE.MathUtils.radToDeg(
      initiator.bones.LeftLeg!.quaternion.angleTo(postPostureInitKneeL),
    );
    const partKneeOverwrite = THREE.MathUtils.radToDeg(
      partner.bones.LeftLeg!.quaternion.angleTo(postPosturePartKneeL),
    );
    kneeOverwriteDegMax = Math.max(kneeOverwriteDegMax, initKneeOverwrite, partKneeOverwrite);

    const initHeadOverwrite = THREE.MathUtils.radToDeg(
      initiator.bones.Head!.quaternion.angleTo(postPostureInitHead),
    );
    const partHeadOverwrite = THREE.MathUtils.radToDeg(
      partner.bones.Head!.quaternion.angleTo(postPosturePartHead),
    );
    headOverwriteDegMax = Math.max(headOverwriteDegMax, initHeadOverwrite, partHeadOverwrite);

    if (
      scenario.partnerPosture === 'supine' &&
      Math.abs(partner.root.rotation.y - initialPartnerYaw) > 0.05
    ) {
      supineYawChanged = true;
    }

    // Layer 3: Separation and torso self-collision guard (which internally runs clampAllJointLimits)
    enforcePairSeparation(initiator, partner, contactEngine);
    preClampInitHips.copy(initiator.bones.Hips!.quaternion);
    preClampPartHips.copy(partner.bones.Hips!.quaternion);
    preClampInitThighL.copy(initiator.bones.LeftUpLeg!.quaternion);
    preClampPartThighL.copy(partner.bones.LeftUpLeg!.quaternion);

    ProceduralPoseController.enforceTorsoSelfCollision(initiator);
    ProceduralPoseController.enforceTorsoSelfCollision(partner);

    hipsClampDegMax = Math.max(
      hipsClampDegMax,
      THREE.MathUtils.radToDeg(initiator.bones.Hips!.quaternion.angleTo(preClampInitHips)),
      THREE.MathUtils.radToDeg(partner.bones.Hips!.quaternion.angleTo(preClampPartHips)),
    );
    thighClampDegMax = Math.max(
      thighClampDegMax,
      THREE.MathUtils.radToDeg(initiator.bones.LeftUpLeg!.quaternion.angleTo(preClampInitThighL)),
      THREE.MathUtils.radToDeg(partner.bones.LeftUpLeg!.quaternion.angleTo(preClampPartThighL)),
    );

    // Measure raw floor penetration introduced before the end-of-frame posture ground pass
    const rawErrInit = Math.abs(computeLowestSupportY(initiator, scenario.initiatorPosture)) * 1000;
    const rawErrPart = Math.abs(computeLowestSupportY(partner, scenario.partnerPosture)) * 1000;
    preGroundFloorErrMax = Math.max(preGroundFloorErrMax, rawErrInit, rawErrPart);

    // Final end-of-frame grounding pass keeping each actor's active posture support on y = 0
    initiator.root.position.y -= computeLowestSupportY(initiator, scenario.initiatorPosture);
    partner.root.position.y -= computeLowestSupportY(partner, scenario.partnerPosture);
    initiator.root.updateMatrixWorld(true);
    partner.root.updateMatrixWorld(true);

    // Re-measure floor error against each actor's actual posture support point
    const errInit = Math.abs(computeLowestSupportY(initiator, scenario.initiatorPosture)) * 1000;
    const errPart = Math.abs(computeLowestSupportY(partner, scenario.partnerPosture)) * 1000;
    floorErrorMm = Math.max(floorErrorMm, errInit, errPart);

    // Measure settle-phase head jerk (after initial 0.7s blend)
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

  let contactGapMm: number;
  if (scenario.probe === 'lips_to_lips') {
    contactGapMm =
      resolveSemanticAnchor(initiator, 'lips', null).distanceTo(
        resolveSemanticAnchor(partner, 'lips', null),
      ) * 1000;
  } else if (scenario.probe === 'hands_midpoint') {
    const r = new THREE.Vector3();
    const l = new THREE.Vector3();
    initiator.bones.RightHand!.getWorldPosition(r);
    partner.bones.LeftHand!.getWorldPosition(l);
    contactGapMm = r.distanceTo(l) * 1000;
  } else {
    const handPos = new THREE.Vector3();
    initiator.bones.RightHand!.getWorldPosition(handPos);
    const targetPos = resolveSemanticAnchor(partner, scenario.targetAnchor!, null);
    contactGapMm = handPos.distanceTo(targetPos) * 1000;
  }

  const conflicts: string[] = [];
  if (rootYTugEvents > 0) {
    conflicts.push(
      `root.y tug-of-war (${rootYTugEvents} frames: ContactInteractionEngine overrides BodyPostureController grounding)`,
    );
  }
  if (kneeOverwriteDegMax > 1.0) {
    conflicts.push(
      `knee/leg overwrite (max ${kneeOverwriteDegMax.toFixed(1)} deg/frame: ContactInteractionEngine bends knees already owned by BodyPostureController)`,
    );
  }
  if (headOverwriteDegMax > 1.0) {
    conflicts.push(
      `head rotation overwrite (max ${headOverwriteDegMax.toFixed(1)} deg/frame: ContactInteractionEngine fights BodyPostureController Head target)`,
    );
  }
  if (hipsClampDegMax > 1.0) {
    conflicts.push(
      `Hips ROM clamp conflict (max ${hipsClampDegMax.toFixed(1)} deg/frame: ProceduralPoseController.clampAllJointLimits clamps Hips to [-0.35, 0.35] rad, breaking horizontal postures like supine/prone/side_lying)`,
    );
  }
  if (thighClampDegMax > 1.0) {
    conflicts.push(
      `thigh ROM clamp conflict (max ${thighClampDegMax.toFixed(1)} deg/frame: ProceduralPoseController.clampAllJointLimits clamps UpLeg.x to [-1.25, 0.55] rad, overriding sitting flexion -1.52 rad)`,
    );
  }
  if (preGroundFloorErrMax >= MIXED_MAX_FLOOR_ERROR_MM) {
    conflicts.push(
      `pre-ground floor drift (${Math.round(preGroundFloorErrMax)}mm before end-of-frame re-grounding, caused by cross-engine bone/root overwrites)`,
    );
  }
  if (supineYawChanged) {
    conflicts.push(
      'supine facing yaw forced toward partner (BodyPostureController horizontal pitch rotates around local X, causing unintended yaw drift)',
    );
  }
  if (Math.round(contactGapMm) > MIXED_CONTACT_GAP_WARN_MM) {
    conflicts.push(
      `contact gap > ${MIXED_CONTACT_GAP_WARN_MM}mm (${Math.round(contactGapMm)}mm: posture height/orientation mismatch with ContactInteractionEngine)`,
    );
  }

  const roundedGap = Math.round(contactGapMm);
  const roundedFloorErr = Math.round(floorErrorMm);
  const roundedJerk = Number(maxHeadJerkDeg.toFixed(2));
  const fluidPass =
    !hasBadKnee &&
    roundedJerk < MIXED_MAX_HEAD_JERK_DEG &&
    roundedFloorErr < MIXED_MAX_FLOOR_ERROR_MM;

  return {
    id: scenario.id,
    title: scenario.title,
    postures: `${scenario.initiatorPosture}+${scenario.partnerPosture}`,
    contact: scenario.contact,
    contactGapMm: roundedGap,
    floorErrorMm: roundedFloorErr,
    maxHeadJerkDeg: roundedJerk,
    hasBadKnee,
    fluidPass,
    conflicts,
  };
}

export function runMixedPostureTouchSuite(): MixedPostureTouchResult[] {
  return MIXED_POSTURE_TOUCH_SCENARIOS.map((scenario) => runMixedPostureTouchScenario(scenario));
}
