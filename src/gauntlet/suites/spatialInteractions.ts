import * as THREE from 'three';
import {
  SpatialChoreographyEngine,
  inferSpatialActionFromText,
  normalizeAngleRad,
  type SpatialActionId,
  type SpatialChoreographyOptions,
} from '../../interaction/SpatialChoreographyEngine';
import { createGauntletRig } from '../metrics';

export interface SpatialScenario {
  id: string;
  title: string;
  action: SpatialActionId;
  text: string;
  durationSec: number;
  actorStart: { x: number; z: number; yaw: number; heightMeters?: number };
  partnerStart: { x: number; z: number; yaw: number; heightMeters?: number };
  options?: SpatialChoreographyOptions;
}

export interface SpatialScenarioMetrics {
  id: string;
  title: string;
  action: SpatialActionId;
  inferredAction: SpatialActionId | null;
  /** Unsigned angle in degrees between actor forward vector and bearing to partner. */
  facingErrorDeg: number;
  finalDistMm: number;
  isSteppingAtEnd: boolean;
  maxYawJerkDeg: number;
  maxHeadJerkDeg: number;
  hasBadKnee: boolean;
  /** Diagnostics for wave & look_at checks. */
  totalHeadYawDeg: number;
  totalHeadPitchDeg: number;
  rightHandAboveShoulderM: number;
  rightElbowBendDeg: number;
}

export const SPATIAL_SCENARIOS: SpatialScenario[] = [
  {
    id: 'wave_across_room',
    title: 'Wave Across Room',
    action: 'wave_at',
    text: 'Elena waves enthusiastically across the room at Maya.',
    durationSec: 2.2,
    actorStart: { x: 0, z: 0, yaw: 0.4, heightMeters: 1.694 },
    partnerStart: { x: 2.8, z: 2.4, yaw: -Math.PI * 0.75, heightMeters: 1.433 },
  },
  {
    id: 'wave_from_side',
    title: 'Wave From Side (90°)',
    action: 'wave_at',
    text: 'Elena waves at Maya standing off to her side.',
    durationSec: 2.2,
    actorStart: { x: 0, z: 0, yaw: 0, heightMeters: 1.694 },
    partnerStart: { x: -2.2, z: 0.1, yaw: Math.PI / 2, heightMeters: 1.433 },
  },
  {
    id: 'look_at_behind',
    title: 'Look At Partner Behind (180°)',
    action: 'look_at',
    text: 'Elena looks back at Maya standing behind her.',
    durationSec: 2.4,
    actorStart: { x: 0, z: 0, yaw: 0, heightMeters: 1.694 },
    partnerStart: { x: 0.1, z: -2.0, yaw: 0, heightMeters: 1.433 },
  },
  {
    id: 'turn_away',
    title: 'Turn Away (180°)',
    action: 'turn_away',
    text: 'Elena turns away from Maya in quiet hurt.',
    durationSec: 2.4,
    actorStart: { x: 0, z: 0, yaw: 0, heightMeters: 1.694 },
    partnerStart: { x: 0, z: 1.5, yaw: Math.PI, heightMeters: 1.433 },
  },
  {
    id: 'walk_toward_far',
    title: 'Walk Toward Far Partner (3.0m → 0.75m)',
    action: 'walk_toward',
    text: 'Elena walks toward Maya from across the floor.',
    durationSec: 2.8,
    actorStart: { x: 0, z: 0, yaw: 0.35, heightMeters: 1.694 },
    partnerStart: { x: 0.6, z: 3.0, yaw: -Math.PI + 0.2, heightMeters: 1.433 },
    options: { stopDist: 0.75, walkSpeed: 1.35 },
  },
  {
    id: 'walk_toward_already_close',
    title: 'Walk Toward Already Close (0.65m)',
    action: 'walk_toward',
    text: 'Elena steps closer to Maya who is already right in front of her.',
    durationSec: 1.5,
    actorStart: { x: 0, z: 0, yaw: 0, heightMeters: 1.694 },
    partnerStart: { x: 0, z: 0.65, yaw: Math.PI, heightMeters: 1.433 },
    options: { stopDist: 0.75, walkSpeed: 1.35 },
  },
  {
    id: 'walk_away',
    title: 'Walk Away (0.8m → 2.2m)',
    action: 'walk_away',
    text: 'Elena turns and walks away from Maya.',
    durationSec: 2.6,
    actorStart: { x: 0, z: 0, yaw: 0, heightMeters: 1.694 },
    partnerStart: { x: 0, z: 0.8, yaw: Math.PI, heightMeters: 1.433 },
    options: { targetDist: 2.2, walkSpeed: 1.35 },
  },
];

function computeElbowBendDeg(rig: ReturnType<typeof createGauntletRig>): number {
  const upper = rig.bones.RightArm;
  const elbow = rig.bones.RightForeArm;
  const hand = rig.bones.RightHand;
  if (!upper || !elbow || !hand) return 0;

  const pU = new THREE.Vector3();
  const pE = new THREE.Vector3();
  const pH = new THREE.Vector3();
  upper.getWorldPosition(pU);
  elbow.getWorldPosition(pE);
  hand.getWorldPosition(pH);

  const v1 = pU.sub(pE).normalize();
  const v2 = pH.sub(pE).normalize();
  const interiorDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(v1.dot(v2), -1, 1)));
  // Bend angle = 180 - interior (0° = straight arm, 90° = right-angle elbow bend)
  return Math.max(0, 180 - interiorDeg);
}

export function runSpatialScenario(scenario: SpatialScenario): SpatialScenarioMetrics {
  const actor = createGauntletRig(
    'melody',
    scenario.actorStart.heightMeters ?? 1.694,
    scenario.actorStart.x,
    scenario.actorStart.z,
    scenario.actorStart.yaw,
  );
  const partner = createGauntletRig(
    'euphoria',
    scenario.partnerStart.heightMeters ?? 1.433,
    scenario.partnerStart.x,
    scenario.partnerStart.z,
    scenario.partnerStart.yaw,
  );

  const engine = new SpatialChoreographyEngine();
  engine.setAction(scenario.action, scenario.options);
  const inferredAction = inferSpatialActionFromText(scenario.text);

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);

  let prevYaw = actor.root.rotation.y;
  const prevHeadQ = actor.bones.Head!.quaternion.clone();
  const prevNeckQ = actor.bones.Neck!.quaternion.clone();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  let maxYawJerkDeg = 0;
  let maxHeadJerkDeg = 0;
  let hasBadKnee = false;

  for (let i = 0; i < totalSteps; i += 1) {
    const elapsed = i * dt;

    if (i > 0) {
      prevYaw = actor.root.rotation.y;
      prevHeadQ.copy(actor.bones.Head!.quaternion);
      prevNeckQ.copy(actor.bones.Neck!.quaternion);
    }

    engine.update(actor, partner, elapsed, dt);

    if (i > 0) {
      const yawDeltaDeg = THREE.MathUtils.radToDeg(
        Math.abs(normalizeAngleRad(actor.root.rotation.y - prevYaw)),
      );
      const headDeltaDeg =
        THREE.MathUtils.radToDeg(actor.bones.Head!.quaternion.angleTo(prevHeadQ)) +
        THREE.MathUtils.radToDeg(actor.bones.Neck!.quaternion.angleTo(prevNeckQ));
      maxYawJerkDeg = Math.max(maxYawJerkDeg, yawDeltaDeg);
      maxHeadJerkDeg = Math.max(maxHeadJerkDeg, headDeltaDeg);
    }

    for (const bone of [actor.bones.LeftLeg, actor.bones.RightLeg]) {
      if (!bone) continue;
      kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
      if (kneeEuler.x < -0.02) hasBadKnee = true;
    }
  }

  actor.root.updateMatrixWorld(true);
  partner.root.updateMatrixWorld(true);

  const dx = partner.root.position.x - actor.root.position.x;
  const dz = partner.root.position.z - actor.root.position.z;
  const finalDist = Math.hypot(dx, dz);
  const bearing = finalDist > 1e-4 ? Math.atan2(dx, dz) : actor.root.rotation.y;
  const facingErrorDeg = THREE.MathUtils.radToDeg(
    Math.abs(normalizeAngleRad(bearing - actor.root.rotation.y)),
  );

  // Check end-of-scenario stepping state
  kneeEuler.setFromQuaternion(actor.bones.LeftLeg!.quaternion, 'XYZ');
  const leftKneeDeg = THREE.MathUtils.radToDeg(Math.abs(kneeEuler.x));
  kneeEuler.setFromQuaternion(actor.bones.RightLeg!.quaternion, 'XYZ');
  const rightKneeDeg = THREE.MathUtils.radToDeg(Math.abs(kneeEuler.x));
  const isSteppingAtEnd = engine.getIsWalking() || Math.max(leftKneeDeg, rightKneeDeg) > 6;

  // Head + Neck combined Euler angles
  const neckE = new THREE.Euler().setFromQuaternion(actor.bones.Neck!.quaternion, 'XYZ');
  const headE = new THREE.Euler().setFromQuaternion(actor.bones.Head!.quaternion, 'XYZ');
  const totalHeadYawDeg = THREE.MathUtils.radToDeg(neckE.y + headE.y);
  const totalHeadPitchDeg = THREE.MathUtils.radToDeg(neckE.x + headE.x);

  const rShoulder = new THREE.Vector3();
  const rHand = new THREE.Vector3();
  actor.bones.RightArm!.getWorldPosition(rShoulder);
  actor.bones.RightHand!.getWorldPosition(rHand);
  const rightHandAboveShoulderM = Number((rHand.y - rShoulder.y).toFixed(3));
  const rightElbowBendDeg = Number(computeElbowBendDeg(actor).toFixed(1));

  return {
    id: scenario.id,
    title: scenario.title,
    action: scenario.action,
    inferredAction,
    facingErrorDeg: Number(facingErrorDeg.toFixed(1)),
    finalDistMm: Math.round(finalDist * 1000),
    isSteppingAtEnd,
    maxYawJerkDeg: Number(maxYawJerkDeg.toFixed(2)),
    maxHeadJerkDeg: Number(maxHeadJerkDeg.toFixed(2)),
    hasBadKnee,
    totalHeadYawDeg: Number(totalHeadYawDeg.toFixed(1)),
    totalHeadPitchDeg: Number(totalHeadPitchDeg.toFixed(1)),
    rightHandAboveShoulderM,
    rightElbowBendDeg,
  };
}
