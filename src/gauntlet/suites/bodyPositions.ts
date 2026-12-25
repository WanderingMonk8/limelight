import * as THREE from 'three';
import {
  BodyPostureController,
  computeLowestSupportY,
  type BodyPostureId,
} from '../../animation/BodyPostureController';
import { createGauntletRig } from '../metrics';

export interface BodyPositionScenario {
  id: string;
  title: string;
  startPosture: BodyPostureId;
  targetPosture: BodyPostureId;
  durationSec: number;
  isTransition: boolean;
}

export interface BodyPositionMetrics {
  id: string;
  title: string;
  startPosture: BodyPostureId;
  targetPosture: BodyPostureId;
  lowestSupportYmm: number;
  floorErrorMm: number;
  maxJointJerkDeg: number;
  hasBadKnee: boolean;
  fluidTransition: boolean;
}

export const BODY_POSITION_SCENARIOS: readonly BodyPositionScenario[] = [
  // All 7 canonical postures (held and grounded)
  {
    id: 'standing',
    title: 'Standing upright grounded on feet',
    startPosture: 'standing',
    targetPosture: 'standing',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'crouching',
    title: 'Crouching low grounded on feet',
    startPosture: 'crouching',
    targetPosture: 'crouching',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'kneeling',
    title: 'Kneeling grounded on knees',
    startPosture: 'kneeling',
    targetPosture: 'kneeling',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'sitting',
    title: 'Sitting grounded on feet',
    startPosture: 'sitting',
    targetPosture: 'sitting',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'prone',
    title: 'Prone face-down grounded with body thickness',
    startPosture: 'prone',
    targetPosture: 'prone',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'supine',
    title: 'Supine face-up grounded with body thickness',
    startPosture: 'supine',
    targetPosture: 'supine',
    durationSec: 1.5,
    isTransition: false,
  },
  {
    id: 'side_lying',
    title: 'Side-lying grounded with body thickness',
    startPosture: 'side_lying',
    targetPosture: 'side_lying',
    durationSec: 1.5,
    isTransition: false,
  },
  // Multi-posture smooth transitions
  {
    id: 'standing_to_kneeling',
    title: 'Transition: Standing -> Kneeling',
    startPosture: 'standing',
    targetPosture: 'kneeling',
    durationSec: 2.0,
    isTransition: true,
  },
  {
    id: 'kneeling_to_prone',
    title: 'Transition: Kneeling -> Prone',
    startPosture: 'kneeling',
    targetPosture: 'prone',
    durationSec: 2.0,
    isTransition: true,
  },
  {
    id: 'supine_to_sitting',
    title: 'Transition: Supine -> Sitting',
    startPosture: 'supine',
    targetPosture: 'sitting',
    durationSec: 2.0,
    isTransition: true,
  },
];

const TRACKED_JOINTS = [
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

export function runBodyPositionScenario(scenario: BodyPositionScenario): BodyPositionMetrics {
  const rig = createGauntletRig(`posture_${scenario.id}`, 1.694, 0, 0, 0);
  const controller = new BodyPostureController({ initialPosture: scenario.startPosture });

  // Snap to the starting posture so transitions measure true posture-to-posture motion
  controller.snapToPosture(rig, scenario.startPosture);
  if (scenario.isTransition) {
    controller.setPosture(scenario.targetPosture);
  }

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);
  const prevQuats = new Map<string, THREE.Quaternion>();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  let maxJointJerkDeg = 0;
  let hasBadKnee = false;

  for (let i = 0; i < totalSteps; i += 1) {
    for (const joint of TRACKED_JOINTS) {
      const bone = rig.bones[joint];
      if (!bone) continue;
      if (!prevQuats.has(joint)) {
        prevQuats.set(joint, bone.quaternion.clone());
      } else {
        prevQuats.get(joint)!.copy(bone.quaternion);
      }
    }

    controller.update(rig, dt);

    for (const joint of TRACKED_JOINTS) {
      const bone = rig.bones[joint];
      const prev = prevQuats.get(joint);
      if (!bone || !prev) continue;
      const deltaDeg = THREE.MathUtils.radToDeg(bone.quaternion.angleTo(prev));
      if (deltaDeg > maxJointJerkDeg) {
        maxJointJerkDeg = deltaDeg;
      }
    }

    for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
      if (!bone) continue;
      kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
      if (kneeEuler.x < -0.02) {
        hasBadKnee = true;
      }
    }
  }

  const lowestSupportY = computeLowestSupportY(rig, scenario.targetPosture);
  const lowestSupportYmm = Math.round(lowestSupportY * 1000);
  const floorErrorMm = Math.abs(lowestSupportYmm);
  const fluidTransition = maxJointJerkDeg < 15;

  return {
    id: scenario.id,
    title: scenario.title,
    startPosture: scenario.startPosture,
    targetPosture: scenario.targetPosture,
    lowestSupportYmm,
    floorErrorMm,
    maxJointJerkDeg: Number(maxJointJerkDeg.toFixed(2)),
    hasBadKnee,
    fluidTransition,
  };
}
