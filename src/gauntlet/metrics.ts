import * as THREE from 'three';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
  inferContactReleaseFromText,
  resolveSemanticAnchor,
} from '../interaction/ContactInteractionEngine';
import { ProceduralPoseController } from '../animation/ProceduralPoseController';
import type { ActorRig } from '../types/actor';
import type { GauntletScenario } from './scenarios';

export interface ScenarioMetrics {
  id: string;
  title: string;
  detectedInteractions: string[];
  finalRootDistMm: number;
  /** Primary contact gap at end of scenario (mm), depending on scenario type. */
  primaryContactLabel: string;
  primaryContactGapMm: number | null;
  /** Peak frame-to-frame Head rotation delta (degrees) in the second half (settle phase). */
  maxSettleHeadJerkDeg: number;
  /** Peak absolute distance of the lowest foot from y=0.05m floor (mm). */
  maxFloorErrorMm: number;
  /** Peak elbow angle sign check (never backward hyper-extension). */
  hasNegativeKnee: boolean;
  /** Whether the contact remained active at 40% (for linger test). */
  activeAtMidpoint: boolean;
  /** Whether the contact released cleanly at end (for linger_and_release test). */
  activeAtEnd: boolean;
}

/**
 * Creates a clean anatomically-proportioned test rig with exact limb lengths
 * scaled proportionally to `heightMeters`, usable both in headless Vitest AND in Three.js WebGL.
 */
export function createGauntletRig(
  actorId: string,
  heightMeters: number,
  x: number,
  z: number,
  yaw: number,
): ActorRig {
  const s = heightMeters / 1.7;
  const root = new THREE.Group();
  root.name = `gauntlet_${actorId}`;
  root.position.set(x, 0, z);
  root.rotation.y = yaw;

  const hips = new THREE.Bone();
  hips.position.set(0, 0.9 * s, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.position.set(0, 0.14 * s, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.position.set(0, 0.19 * s, 0);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.position.set(0, 0.16 * s, 0);
  chest.add(neck);

  const head = new THREE.Bone();
  head.position.set(0, 0.08 * s, 0);
  neck.add(head);

  const leftArm = new THREE.Bone();
  leftArm.position.set(0.16 * s, 0.12 * s, 0);
  chest.add(leftArm);
  const leftForeArm = new THREE.Bone();
  leftForeArm.position.set(0.25 * s, 0, 0);
  leftArm.add(leftForeArm);
  const leftHand = new THREE.Bone();
  leftHand.position.set(0.23 * s, 0, 0);
  leftForeArm.add(leftHand);

  const rightArm = new THREE.Bone();
  rightArm.position.set(-0.16 * s, 0.12 * s, 0);
  chest.add(rightArm);
  const rightForeArm = new THREE.Bone();
  rightForeArm.position.set(-0.25 * s, 0, 0);
  rightArm.add(rightForeArm);
  const rightHand = new THREE.Bone();
  rightHand.position.set(-0.23 * s, 0, 0);
  rightForeArm.add(rightHand);

  const leftUpLeg = new THREE.Bone();
  leftUpLeg.position.set(0.09 * s, -0.04 * s, 0);
  hips.add(leftUpLeg);
  const leftLeg = new THREE.Bone();
  leftLeg.position.set(0, -0.41 * s, 0);
  leftUpLeg.add(leftLeg);
  const leftFoot = new THREE.Bone();
  leftFoot.position.set(0, -0.4 * s, 0);
  leftLeg.add(leftFoot);

  const rightUpLeg = new THREE.Bone();
  rightUpLeg.position.set(-0.09 * s, -0.04 * s, 0);
  hips.add(rightUpLeg);
  const rightLeg = new THREE.Bone();
  rightLeg.position.set(0, -0.41 * s, 0);
  rightUpLeg.add(rightLeg);
  const rightFoot = new THREE.Bone();
  rightFoot.position.set(0, -0.4 * s, 0);
  rightLeg.add(rightFoot);

  root.updateMatrixWorld(true);

  return {
    actorId,
    displayName: actorId,
    heightMeters,
    root,
    bones: {
      Hips: hips,
      Spine: spine,
      Chest: chest,
      Neck: neck,
      Head: head,
      LeftArm: leftArm,
      LeftForeArm: leftForeArm,
      LeftHand: leftHand,
      RightArm: rightArm,
      RightForeArm: rightForeArm,
      RightHand: rightHand,
      LeftUpLeg: leftUpLeg,
      LeftLeg: leftLeg,
      LeftFoot: leftFoot,
      RightUpLeg: rightUpLeg,
      RightLeg: rightLeg,
      RightFoot: rightFoot,
    },
    blendShapes: {},
    materials: [],
    isNativeVrm: true,
    dispose: () => {},
    setLipSync: () => {},
    setBlink: () => {},
    setExpression: () => {},
    resetExpressions: () => {},
  } as unknown as ActorRig;
}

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

/**
 * Runs a single scenario deterministically at 30 FPS and returns exact millimeter/degree metrics.
 */
export function runScenarioSimulation(scenario: GauntletScenario): ScenarioMetrics {
  // Match real Melody1.vrm (1.694m) vs Euphoria.vrm (1.433m) height difference (~26cm)
  const taller = createGauntletRig('melody', 1.694, -scenario.startDist * 0.5, 0, Math.PI / 2);
  const shorter = createGauntletRig('euphoria', 1.433, scenario.startDist * 0.5, 0, -Math.PI / 2);
  const initiator = scenario.shorterInitiates ? shorter : taller;
  const partner = scenario.shorterInitiates ? taller : shorter;

  const engine = new ContactInteractionEngine();
  const detected = inferContactInteractionsFromText(scenario.text);
  engine.setInteractions(detected, scenario.text);

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);
  const midpointStep = Math.round(totalSteps * 0.4);
  const releaseStep =
    scenario.releaseAtRatio !== undefined ? Math.round(totalSteps * scenario.releaseAtRatio) : -1;

  let activeAtMidpoint = false;
  let released = false;
  let maxSettleHeadJerkDeg = 0;
  let maxFloorErrorMm = 0;
  let hasNegativeKnee = false;
  const prevInitHead = new THREE.Quaternion();
  const prevPartHead = new THREE.Quaternion();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  for (let i = 0; i < totalSteps; i += 1) {
    const elapsed = i * dt;

    if (i === releaseStep && !released && scenario.releaseText) {
      released = true;
      if (inferContactReleaseFromText(scenario.releaseText)) {
        engine.setInteractions([]);
      }
    }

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

    if (i === midpointStep) {
      activeAtMidpoint = engine.getActiveInteractions().length > 0;
    }

    // Measure settle-phase head jerk (after first 0.7s transition)
    if (i > 21) {
      const degA = THREE.MathUtils.radToDeg(initiator.bones.Head!.quaternion.angleTo(prevInitHead));
      const degB = THREE.MathUtils.radToDeg(partner.bones.Head!.quaternion.angleTo(prevPartHead));
      maxSettleHeadJerkDeg = Math.max(maxSettleHeadJerkDeg, degA, degB);
    }

    for (const rig of [initiator, partner]) {
      for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
        if (!bone) continue;
        kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
        if (kneeEuler.x < -0.02) hasNegativeKnee = true;
      }
    }
  }

  initiator.root.updateMatrixWorld(true);
  partner.root.updateMatrixWorld(true);
  const finalRootDistMm =
    Math.hypot(
      partner.root.position.x - initiator.root.position.x,
      partner.root.position.z - initiator.root.position.z,
    ) * 1000;

  let primaryContactLabel = 'none';
  let primaryContactGapMm: number | null = null;
  const p = new THREE.Vector3();

  if (scenario.expectedInteractions.includes('kiss')) {
    primaryContactLabel = 'lips-to-lips';
    primaryContactGapMm =
      resolveSemanticAnchor(initiator, 'lips', null).distanceTo(
        resolveSemanticAnchor(partner, 'lips', null),
      ) * 1000;
  } else if (scenario.expectedInteractions.includes('forehead_touch')) {
    primaryContactLabel = 'forehead-to-forehead';
    primaryContactGapMm =
      resolveSemanticAnchor(initiator, 'forehead', null).distanceTo(
        resolveSemanticAnchor(partner, 'forehead', null),
      ) * 1000;
  } else if (scenario.expectedInteractions.includes('caress_face')) {
    primaryContactLabel = 'rightHand-to-cheek';
    initiator.bones.RightHand!.getWorldPosition(p);
    primaryContactGapMm = p.distanceTo(resolveSemanticAnchor(partner, 'cheek_left', null)) * 1000;
  } else if (scenario.expectedInteractions.includes('hand_on_shoulder')) {
    primaryContactLabel = 'rightHand-to-shoulder';
    initiator.bones.RightHand!.getWorldPosition(p);
    primaryContactGapMm =
      p.distanceTo(resolveSemanticAnchor(partner, 'shoulder_left', null)) * 1000;
  } else if (scenario.expectedInteractions.includes('chin_lift')) {
    primaryContactLabel = 'rightHand-to-chin';
    initiator.bones.RightHand!.getWorldPosition(p);
    primaryContactGapMm = p.distanceTo(resolveSemanticAnchor(partner, 'chin', null)) * 1000;
  } else if (scenario.expectedInteractions.includes('hand_holding')) {
    primaryContactLabel = 'hands-apart';
    const r = new THREE.Vector3();
    const l = new THREE.Vector3();
    initiator.bones.RightHand!.getWorldPosition(r);
    partner.bones.LeftHand!.getWorldPosition(l);
    primaryContactGapMm = r.distanceTo(l) * 1000;
  } else if (scenario.expectedInteractions.includes('handshake')) {
    primaryContactLabel = 'hands-apart';
    const rA = new THREE.Vector3();
    const rB = new THREE.Vector3();
    initiator.bones.RightHand!.getWorldPosition(rA);
    partner.bones.RightHand!.getWorldPosition(rB);
    primaryContactGapMm = rA.distanceTo(rB) * 1000;
  } else if (scenario.expectedInteractions.includes('hug')) {
    primaryContactLabel = 'rightHand-to-upperBack';
    initiator.bones.RightHand!.getWorldPosition(p);
    primaryContactGapMm =
      p.distanceTo(resolveSemanticAnchor(partner, 'upper_back_left', null)) * 1000;
  }

  return {
    id: scenario.id,
    title: scenario.title,
    detectedInteractions: detected,
    finalRootDistMm: Math.round(finalRootDistMm),
    primaryContactLabel,
    primaryContactGapMm: primaryContactGapMm !== null ? Math.round(primaryContactGapMm) : null,
    maxSettleHeadJerkDeg: Number(maxSettleHeadJerkDeg.toFixed(2)),
    maxFloorErrorMm: Math.round(maxFloorErrorMm),
    hasNegativeKnee,
    activeAtMidpoint,
    activeAtEnd: engine.getActiveInteractions().length > 0,
  };
}
