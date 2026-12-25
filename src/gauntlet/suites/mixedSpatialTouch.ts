import * as THREE from 'three';
import { ProceduralPoseController } from '../../animation/ProceduralPoseController';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
  inferContactReleaseFromText,
  resolveSemanticAnchor,
  type ContactInteractionId,
} from '../../interaction/ContactInteractionEngine';
import {
  SpatialChoreographyEngine,
  normalizeAngleRad,
  type SpatialActionId,
  type SpatialChoreographyOptions,
} from '../../interaction/SpatialChoreographyEngine';
import { createGauntletRig } from '../metrics';

export interface MixedPhaseSpec {
  label: string;
  durationSec: number;
  spatialAction: SpatialActionId | null;
  spatialOptions?: SpatialChoreographyOptions;
  /** Natural text fed into ContactInteractionEngine inference on phase entry. */
  contactText?: string;
  /** Optional explicit contacts if overriding text inference. */
  explicitContacts?: ContactInteractionId[];
  /** Clear active contact interactions when entering this phase. */
  clearContact?: boolean;
}

export interface MixedSpatialTouchScenario {
  id: string;
  title: string;
  startDistM: number;
  actorHeightM?: number;
  partnerHeightM?: number;
  /** Actor initial yaw offset from facing partner directly (rad). */
  actorYawOffsetRad?: number;
  /** Which metric to measure for `contactGapMm`. */
  contactMetric: 'hug' | 'handshake' | 'kiss' | 'none';
  phases: MixedPhaseSpec[];
}

export interface MixedSpatialTouchMetrics {
  id: string;
  title: string;
  phases: string[];
  finalDistMm: number;
  contactGapMm: number | null;
  steppingAtEnd: boolean;
  maxYawJerkDeg: number;
  /** Peak frame-to-frame Head bone rotation delta (degrees). */
  maxHeadJerkDeg: number;
  /** Peak frame-to-frame combined Head + Neck rotation delta (degrees). */
  maxHeadNeckJerkDeg: number;
  hasBadKnee: boolean;
  /** Diagnostic notes about phase transitions or cross-engine artifacts. */
  transitionIssues: string[];
  /** Phase name where peak yaw jerk occurred. */
  peakYawJerkPhase: string;
  /** Phase name where peak head jerk occurred. */
  peakHeadJerkPhase: string;
  /** Whether actor was still holding contact at end of scenario. */
  activeContactAtEnd: boolean;
}

export const MIXED_SPATIAL_TOUCH_SCENARIOS: MixedSpatialTouchScenario[] = [
  {
    id: 'walk_toward_then_hug',
    title: 'Walk Toward (2.4m) → Hug',
    startDistM: 2.4,
    contactMetric: 'hug',
    phases: [
      {
        label: 'walk_toward',
        durationSec: 2.2,
        spatialAction: 'walk_toward',
        spatialOptions: { stopDist: 0.72, walkSpeed: 1.35 },
      },
      {
        label: 'hug',
        durationSec: 1.8,
        spatialAction: null,
        contactText: 'Elena pulls Maya into a warm hug.',
      },
    ],
  },
  {
    id: 'walk_toward_then_handshake',
    title: 'Walk Toward (2.2m) → Handshake',
    startDistM: 2.2,
    contactMetric: 'handshake',
    phases: [
      {
        label: 'walk_toward',
        durationSec: 2.0,
        spatialAction: 'walk_toward',
        spatialOptions: { stopDist: 0.75, walkSpeed: 1.35 },
      },
      {
        label: 'handshake',
        durationSec: 1.8,
        spatialAction: null,
        contactText: 'Elena extends her hand and shares a warm handshake with Maya.',
      },
    ],
  },
  {
    id: 'walk_toward_then_kiss',
    title: 'Walk Toward (2.0m) → Kiss + Hug',
    startDistM: 2.0,
    contactMetric: 'kiss',
    phases: [
      {
        label: 'walk_toward',
        durationSec: 1.9,
        spatialAction: 'walk_toward',
        spatialOptions: { stopDist: 0.7, walkSpeed: 1.35 },
      },
      {
        label: 'kiss+hug',
        durationSec: 2.0,
        spatialAction: null,
        contactText: 'Elena hugs Maya close and kisses her softly.',
      },
    ],
  },
  {
    id: 'wave_then_walk_toward',
    title: 'Wave At (3.0m) → Walk Toward',
    startDistM: 3.0,
    actorYawOffsetRad: 0.35,
    contactMetric: 'none',
    phases: [
      {
        label: 'wave_at',
        durationSec: 1.6,
        spatialAction: 'wave_at',
      },
      {
        label: 'walk_toward',
        durationSec: 2.6,
        spatialAction: 'walk_toward',
        spatialOptions: { stopDist: 0.75, walkSpeed: 1.35 },
      },
    ],
  },
  {
    id: 'kiss_then_release_turn_away',
    title: 'Kiss + Hug (0.6m) → Release → Turn & Walk Away',
    startDistM: 0.6,
    contactMetric: 'kiss',
    phases: [
      {
        label: 'kiss+hug',
        durationSec: 1.8,
        spatialAction: null,
        contactText: 'Elena hugs Maya tightly and kisses her.',
      },
      {
        label: 'release',
        durationSec: 0.4,
        spatialAction: null,
        contactText: 'Elena breaks the kiss and steps back.',
      },
      {
        label: 'turn_away',
        durationSec: 1.4,
        spatialAction: 'turn_away',
      },
      {
        label: 'walk_away',
        durationSec: 2.2,
        spatialAction: 'walk_away',
        spatialOptions: { targetDist: 2.2, walkSpeed: 1.35 },
      },
    ],
  },
];

function enforceSeparation(
  a: ReturnType<typeof createGauntletRig>,
  b: ReturnType<typeof createGauntletRig>,
  contactEngine: ContactInteractionEngine,
): void {
  const interactionDist = contactEngine.getMinSeparationDistance();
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

function measureContactGapMm(
  metric: MixedSpatialTouchScenario['contactMetric'],
  actor: ReturnType<typeof createGauntletRig>,
  partner: ReturnType<typeof createGauntletRig>,
): number | null {
  actor.root.updateMatrixWorld(true);
  partner.root.updateMatrixWorld(true);
  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();

  switch (metric) {
    case 'kiss': {
      return Math.round(
        resolveSemanticAnchor(actor, 'lips', null).distanceTo(
          resolveSemanticAnchor(partner, 'lips', null),
        ) * 1000,
      );
    }
    case 'hug': {
      actor.bones.RightHand!.getWorldPosition(pA);
      return Math.round(
        pA.distanceTo(resolveSemanticAnchor(partner, 'upper_back_left', null)) * 1000,
      );
    }
    case 'handshake': {
      actor.bones.RightHand!.getWorldPosition(pA);
      partner.bones.RightHand!.getWorldPosition(pB);
      return Math.round(pA.distanceTo(pB) * 1000);
    }
    case 'none':
      return null;
  }
}

export function runMixedSpatialTouchScenario(
  scenario: MixedSpatialTouchScenario,
): MixedSpatialTouchMetrics {
  const actor = createGauntletRig(
    'melody',
    scenario.actorHeightM ?? 1.694,
    -scenario.startDistM * 0.5,
    0,
    Math.PI / 2 + (scenario.actorYawOffsetRad ?? 0),
  );
  const partner = createGauntletRig(
    'euphoria',
    scenario.partnerHeightM ?? 1.433,
    scenario.startDistM * 0.5,
    0,
    -Math.PI / 2,
  );

  const spatial = new SpatialChoreographyEngine();
  const contact = new ContactInteractionEngine();

  const dt = 1 / 30;
  let elapsed = 0;
  let globalStep = 0;

  let prevActorYaw = actor.root.rotation.y;
  let prevPartnerYaw = partner.root.rotation.y;
  const prevActorHeadQ = actor.bones.Head!.quaternion.clone();
  const prevActorNeckQ = actor.bones.Neck!.quaternion.clone();
  const prevPartnerHeadQ = partner.bones.Head!.quaternion.clone();
  const prevPartnerNeckQ = partner.bones.Neck!.quaternion.clone();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  let maxYawJerkDeg = 0;
  let maxHeadJerkDeg = 0;
  let maxHeadNeckJerkDeg = 0;
  let peakYawJerkPhase = '';
  let peakHeadJerkPhase = '';
  let hasBadKnee = false;
  let contactGapMm: number | null = null;
  const transitionIssues: string[] = [];

  for (const phase of scenario.phases) {
    // Enter phase
    spatial.setAction(phase.spatialAction, phase.spatialOptions);

    if (phase.clearContact) {
      contact.setInteractions([]);
    } else if (phase.explicitContacts) {
      contact.setInteractions(phase.explicitContacts, phase.contactText ?? '');
    } else if (phase.contactText) {
      if (inferContactReleaseFromText(phase.contactText)) {
        contact.setInteractions([]);
      } else {
        const inferred = inferContactInteractionsFromText(phase.contactText);
        if (inferred.length > 0) {
          contact.setInteractions(inferred, phase.contactText);
        }
      }
    }

    const phaseSteps = Math.max(1, Math.round(phase.durationSec * 30));
    let phaseYawJerk = 0;
    let phaseHeadJerk = 0;
    let phaseHeadNeckJerk = 0;

    for (let i = 0; i < phaseSteps; i += 1) {
      if (globalStep > 0) {
        prevActorYaw = actor.root.rotation.y;
        prevPartnerYaw = partner.root.rotation.y;
        prevActorHeadQ.copy(actor.bones.Head!.quaternion);
        prevActorNeckQ.copy(actor.bones.Neck!.quaternion);
        prevPartnerHeadQ.copy(partner.bones.Head!.quaternion);
        prevPartnerNeckQ.copy(partner.bones.Neck!.quaternion);
      }

      if (phase.spatialAction !== null) {
        spatial.update(actor, partner, elapsed, dt);
      }

      if (contact.getActiveInteractions().length > 0) {
        contact.update(actor, partner, elapsed, dt);
      }

      enforceSeparation(actor, partner, contact);
      ProceduralPoseController.enforceTorsoSelfCollision(actor);
      ProceduralPoseController.enforceTorsoSelfCollision(partner);

      actor.root.updateMatrixWorld(true);
      partner.root.updateMatrixWorld(true);

      if (globalStep > 0) {
        const yawDeltaActor = THREE.MathUtils.radToDeg(
          Math.abs(normalizeAngleRad(actor.root.rotation.y - prevActorYaw)),
        );
        const yawDeltaPartner = THREE.MathUtils.radToDeg(
          Math.abs(normalizeAngleRad(partner.root.rotation.y - prevPartnerYaw)),
        );
        const yawDelta = Math.max(yawDeltaActor, yawDeltaPartner);

        const headOnlyActor = THREE.MathUtils.radToDeg(
          actor.bones.Head!.quaternion.angleTo(prevActorHeadQ),
        );
        const headOnlyPartner = THREE.MathUtils.radToDeg(
          partner.bones.Head!.quaternion.angleTo(prevPartnerHeadQ),
        );
        const headDelta = Math.max(headOnlyActor, headOnlyPartner);

        const headNeckActor =
          headOnlyActor +
          THREE.MathUtils.radToDeg(actor.bones.Neck!.quaternion.angleTo(prevActorNeckQ));
        const headNeckPartner =
          headOnlyPartner +
          THREE.MathUtils.radToDeg(partner.bones.Neck!.quaternion.angleTo(prevPartnerNeckQ));
        const headNeckDelta = Math.max(headNeckActor, headNeckPartner);

        if (yawDelta > phaseYawJerk) phaseYawJerk = yawDelta;
        if (headDelta > phaseHeadJerk) phaseHeadJerk = headDelta;
        if (headNeckDelta > phaseHeadNeckJerk) phaseHeadNeckJerk = headNeckDelta;

        if (yawDelta > maxYawJerkDeg) {
          maxYawJerkDeg = yawDelta;
          peakYawJerkPhase = phase.label;
        }
        if (headDelta > maxHeadJerkDeg) {
          maxHeadJerkDeg = headDelta;
          peakHeadJerkPhase = phase.label;
        }
        if (headNeckDelta > maxHeadNeckJerkDeg) {
          maxHeadNeckJerkDeg = headNeckDelta;
        }
      }

      for (const rig of [actor, partner]) {
        for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
          if (!bone) continue;
          kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
          if (kneeEuler.x < -0.02) hasBadKnee = true;
        }
      }

      elapsed += dt;
      globalStep += 1;
    }

    // Record contact gap at the end of the active contact phase matching the scenario metric
    const activeContacts = contact.getActiveInteractions();
    if (
      scenario.contactMetric !== 'none' &&
      ((scenario.contactMetric === 'kiss' && activeContacts.includes('kiss')) ||
        (scenario.contactMetric === 'hug' && activeContacts.includes('hug')) ||
        (scenario.contactMetric === 'handshake' && activeContacts.includes('handshake')))
    ) {
      contactGapMm = measureContactGapMm(scenario.contactMetric, actor, partner);
    }

    if (phaseYawJerk >= 10) {
      transitionIssues.push(`yaw jerk ${phaseYawJerk.toFixed(2)}° in phase "${phase.label}"`);
    }
    if (phaseHeadJerk >= 15) {
      transitionIssues.push(`head-only jerk ${phaseHeadJerk.toFixed(2)}° in phase "${phase.label}"`);
    }
    if (phaseHeadNeckJerk >= 15) {
      transitionIssues.push(
        `head+neck jerk ${phaseHeadNeckJerk.toFixed(2)}° in phase "${phase.label}" (opposite pitch-sign convention between SpatialChoreographyEngine and ContactInteractionEngine)`,
      );
    }
  }

  actor.root.updateMatrixWorld(true);
  partner.root.updateMatrixWorld(true);
  const finalDistMm = Math.round(
    Math.hypot(
      partner.root.position.x - actor.root.position.x,
      partner.root.position.z - actor.root.position.z,
    ) * 1000,
  );

  // Check end-of-scenario stepping state
  kneeEuler.setFromQuaternion(actor.bones.LeftLeg!.quaternion, 'XYZ');
  const leftKneeDeg = THREE.MathUtils.radToDeg(Math.abs(kneeEuler.x));
  kneeEuler.setFromQuaternion(actor.bones.RightLeg!.quaternion, 'XYZ');
  const rightKneeDeg = THREE.MathUtils.radToDeg(Math.abs(kneeEuler.x));
  const steppingAtEnd =
    spatial.getIsWalking() ||
    (contact.getActiveInteractions().length === 0 && Math.max(leftKneeDeg, rightKneeDeg) > 6);

  if (contactGapMm !== null && contactGapMm > 80) {
    transitionIssues.push(`contact gap ${contactGapMm}mm (${scenario.contactMetric}) > 80mm`);
  }
  if (steppingAtEnd) {
    transitionIssues.push('still stepping at scenario end');
  }
  if (hasBadKnee) {
    transitionIssues.push('negative knee hyper-extension detected');
  }

  return {
    id: scenario.id,
    title: scenario.title,
    phases: scenario.phases.map((p) => p.label),
    finalDistMm,
    contactGapMm,
    steppingAtEnd,
    maxYawJerkDeg: Number(maxYawJerkDeg.toFixed(2)),
    maxHeadJerkDeg: Number(maxHeadJerkDeg.toFixed(2)),
    maxHeadNeckJerkDeg: Number(maxHeadNeckJerkDeg.toFixed(2)),
    hasBadKnee,
    transitionIssues,
    peakYawJerkPhase,
    peakHeadJerkPhase,
    activeContactAtEnd: contact.getActiveInteractions().length > 0,
  };
}
