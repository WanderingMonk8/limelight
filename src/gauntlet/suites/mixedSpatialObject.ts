import * as THREE from 'three';
import {
  BodyPostureController,
  computeLowestSupportY,
  type BodyPostureId,
} from '../../animation/BodyPostureController';
import {
  ObjectInteractionEngine,
  type SceneObject,
  type SceneObjectKind,
} from '../../interaction/ObjectInteractionEngine';
import { SpatialChoreographyEngine } from '../../interaction/SpatialChoreographyEngine';
import { createGauntletRig } from '../metrics';

export type MixedSpatialObjectScenarioId =
  | 'walk_to_cup_pick_drink'
  | 'crouch_pick_up_floor_object'
  | 'walk_toward_kick_ball'
  | 'sit_and_drink_cup';

export interface MixedSpatialObjectMetrics {
  id: MixedSpatialObjectScenarioId;
  phases: string[];
  gripOrStrikeGapMm: number;
  ballMovedM: number;
  floorErrorMm: number;
  maxJointJerkDeg: number;
  hasBadKnee: boolean;
  heldAtEnd: boolean;
}

const TRACKED_BONES = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'RightUpLeg',
  'RightLeg',
] as const;

const DT = 1 / 30;

function createObject(
  id: string,
  kind: SceneObjectKind,
  radius: number,
  pos: [number, number, number],
): SceneObject {
  return {
    id,
    kind,
    position: new THREE.Vector3(...pos),
    velocity: new THREE.Vector3(),
    radius,
    heldBy: null,
  };
}

function measureFloorErrorMm(
  rig: ReturnType<typeof createGauntletRig>,
  posture: BodyPostureId,
): number {
  return Math.abs(computeLowestSupportY(rig, posture)) * 1000;
}

function groundRigSmoothly(
  rig: ReturnType<typeof createGauntletRig>,
  posture: BodyPostureId,
  dt: number,
  targetY = 0,
): number {
  const lowestY = computeLowestSupportY(rig, posture);
  const alpha = 1 - Math.exp(-14 * dt);
  rig.root.position.y += (targetY - lowestY) * alpha;
  rig.root.updateMatrixWorld(true);
  return Math.abs(computeLowestSupportY(rig, posture) - targetY) * 1000;
}

interface FrameTracker {
  prevQuats: Map<string, THREE.Quaternion>;
  kneeEuler: THREE.Euler;
  maxJointJerkDeg: number;
  maxFloorErrorMm: number;
  hasBadKnee: boolean;
  recordBefore(rig: ReturnType<typeof createGauntletRig>): void;
  recordAfter(
    rig: ReturnType<typeof createGauntletRig>,
    posture: BodyPostureId,
    skipFloor?: boolean,
    floorErrOverrideMm?: number,
  ): void;
}

function createFrameTracker(): FrameTracker {
  const prevQuats = new Map<string, THREE.Quaternion>();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  return {
    prevQuats,
    kneeEuler,
    maxJointJerkDeg: 0,
    maxFloorErrorMm: 0,
    hasBadKnee: false,
    recordBefore(rig) {
      for (const name of TRACKED_BONES) {
        const bone = rig.bones[name];
        if (!bone) continue;
        let q = prevQuats.get(name);
        if (!q) {
          q = new THREE.Quaternion();
          prevQuats.set(name, q);
        }
        q.copy(bone.quaternion);
      }
    },
    recordAfter(rig, posture, skipFloor = false, floorErrOverrideMm?: number) {
      for (const name of TRACKED_BONES) {
        const bone = rig.bones[name];
        const prev = prevQuats.get(name);
        if (!bone || !prev) continue;
        const deltaDeg = THREE.MathUtils.radToDeg(bone.quaternion.angleTo(prev));
        if (deltaDeg > this.maxJointJerkDeg) {
          this.maxJointJerkDeg = deltaDeg;
        }
      }

      for (const knee of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
        if (!knee) continue;
        kneeEuler.setFromQuaternion(knee.quaternion, 'XYZ');
        if (kneeEuler.x < -0.02) {
          this.hasBadKnee = true;
        }
      }

      if (!skipFloor) {
        const errMm = floorErrOverrideMm ?? measureFloorErrorMm(rig, posture);
        if (errMm > this.maxFloorErrorMm) {
          this.maxFloorErrorMm = errMm;
        }
      }
    },
  };
}

function computeMouthGapMm(
  rig: ReturnType<typeof createGauntletRig>,
  object: SceneObject,
): number {
  rig.root.updateMatrixWorld(true);
  if (!rig.bones.Head) return 0;
  const headPos = new THREE.Vector3();
  rig.bones.Head.getWorldPosition(headPos);
  const yaw = rig.root.rotation.y;
  const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));
  const mouth = headPos
    .clone()
    .add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.09 * scale))
    .add(new THREE.Vector3(0, -0.05 * scale, 0));
  return object.position.distanceTo(mouth) * 1000;
}

function computeHandGapMm(
  rig: ReturnType<typeof createGauntletRig>,
  object: SceneObject,
): number {
  rig.root.updateMatrixWorld(true);
  if (!rig.bones.RightHand) return 0;
  const handPos = new THREE.Vector3();
  rig.bones.RightHand.getWorldPosition(handPos);
  return handPos.distanceTo(object.position) * 1000;
}

/**
 * Scenario 1: walk toward table/cup -> pick_up_cup -> drink_cup
 */
function runWalkToCupPickDrink(): MixedSpatialObjectMetrics {
  const actor = createGauntletRig('melody', 1.694, 0, 0, 0);
  const cup = createObject('cup_table', 'cup', 0.045, [-0.14, 1.05, 1.64]);
  const tableAnchor = createGauntletRig('table_anchor', 1.694, 0, 1.8, Math.PI);

  const spatial = new SpatialChoreographyEngine();
  const posture = new BodyPostureController({ initialPosture: 'standing' });
  const objEngine = new ObjectInteractionEngine();
  const tracker = createFrameTracker();

  posture.snapToPosture(actor, 'standing');
  spatial.setAction('walk_toward', { stopDist: 0.48, walkSpeed: 1.35 });

  const phases = ['walk_toward', 'pick_up_cup', 'drink_cup'];
  let elapsed = 0;

  // Phase 1: Walk toward table/cup and settle briefly
  let settledFrames = 0;
  for (let i = 0; i < 90; i += 1) {
    tracker.recordBefore(actor);
    spatial.update(actor, tableAnchor, elapsed, DT);
    groundRigSmoothly(actor, 'standing', DT);
    tracker.recordAfter(actor, 'standing');
    elapsed += DT;
    if (!spatial.getIsWalking() && i > 10) {
      settledFrames += 1;
      if (settledFrames >= 8) break;
    }
  }

  // Re-align cup right in front of actor's standing reach on table edge
  actor.root.updateMatrixWorld(true);
  const yaw = actor.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  cup.position
    .copy(actor.root.position)
    .addScaledVector(fwd, 0.32)
    .addScaledVector(left, -0.14);
  cup.position.y = 1.05;

  // Phase 2: Pick up cup
  objEngine.setAction('pick_up_cup', cup.id);
  for (let i = 0; i < 48; i += 1) {
    tracker.recordBefore(actor);
    objEngine.update(actor, cup, DT);
    groundRigSmoothly(actor, 'standing', DT);
    tracker.recordAfter(actor, 'standing');
    elapsed += DT;
  }

  // Phase 3: Drink from cup
  objEngine.setAction('drink_cup', cup.id);
  for (let i = 0; i < 60; i += 1) {
    tracker.recordBefore(actor);
    objEngine.update(actor, cup, DT);
    groundRigSmoothly(actor, 'standing', DT);
    tracker.recordAfter(actor, 'standing');
    elapsed += DT;
  }

  return {
    id: 'walk_to_cup_pick_drink',
    phases,
    gripOrStrikeGapMm: Math.round(computeMouthGapMm(actor, cup)),
    ballMovedM: 0,
    floorErrorMm: Math.round(tracker.maxFloorErrorMm),
    maxJointJerkDeg: Number(tracker.maxJointJerkDeg.toFixed(2)),
    hasBadKnee: tracker.hasBadKnee,
    heldAtEnd: cup.heldBy === actor.actorId,
  };
}

/**
 * Scenario 2: crouch -> pick up object on floor -> stand holding it
 */
function runCrouchPickUpFloorObject(): MixedSpatialObjectMetrics {
  const actor = createGauntletRig('melody', 1.694, 0, 0, 0);
  const floorItem = createObject('floor_cup', 'cup', 0.045, [-0.15, 0.25, 0.34]);

  const posture = new BodyPostureController({ initialPosture: 'standing' });
  const objEngine = new ObjectInteractionEngine();
  const tracker = createFrameTracker();

  posture.snapToPosture(actor, 'standing');
  const phases = ['crouch', 'pick_up_floor', 'stand_holding'];

  // Phase 1: Smoothly crouch down
  posture.setPosture('crouching');
  for (let i = 0; i < 45; i += 1) {
    tracker.recordBefore(actor);
    posture.update(actor, DT);
    tracker.recordAfter(actor, 'crouching', i < 20);
  }

  // Place object directly within crouched floor-level hand reach
  actor.root.updateMatrixWorld(true);
  if (actor.bones.RightHand) {
    const h = new THREE.Vector3();
    actor.bones.RightHand.getWorldPosition(h);
    floorItem.position.set(h.x, Math.max(0.05, h.y), h.z + 0.08);
  }

  // Phase 2: Pick up object while crouching (keep torso/legs crouched; let objEngine drive RightArm)
  objEngine.setAction('pick_up_cup', floorItem.id);
  const savedRightArm = new THREE.Quaternion();
  const savedRightForeArm = new THREE.Quaternion();
  for (let i = 0; i < 50; i += 1) {
    tracker.recordBefore(actor);
    if (actor.bones.RightArm) savedRightArm.copy(actor.bones.RightArm.quaternion);
    if (actor.bones.RightForeArm) savedRightForeArm.copy(actor.bones.RightForeArm.quaternion);
    posture.update(actor, DT);
    if (i > 0) {
      if (actor.bones.RightArm) actor.bones.RightArm.quaternion.copy(savedRightArm);
      if (actor.bones.RightForeArm) actor.bones.RightForeArm.quaternion.copy(savedRightForeArm);
    }
    objEngine.update(actor, floorItem, DT);
    groundRigSmoothly(actor, 'crouching', DT);
    tracker.recordAfter(actor, 'crouching');
  }

  // Phase 3: Stand back up while holding the object
  posture.setPosture('standing');
  for (let i = 0; i < 60; i += 1) {
    tracker.recordBefore(actor);
    if (actor.bones.RightArm) savedRightArm.copy(actor.bones.RightArm.quaternion);
    if (actor.bones.RightForeArm) savedRightForeArm.copy(actor.bones.RightForeArm.quaternion);
    posture.update(actor, DT);
    if (actor.bones.RightArm) actor.bones.RightArm.quaternion.copy(savedRightArm);
    if (actor.bones.RightForeArm) actor.bones.RightForeArm.quaternion.copy(savedRightForeArm);
    objEngine.update(actor, floorItem, DT);
    groundRigSmoothly(actor, 'standing', DT);
    tracker.recordAfter(actor, 'standing', i < 20);
  }

  return {
    id: 'crouch_pick_up_floor_object',
    phases,
    gripOrStrikeGapMm: Math.round(computeHandGapMm(actor, floorItem)),
    ballMovedM: 0,
    floorErrorMm: Math.round(tracker.maxFloorErrorMm),
    maxJointJerkDeg: Number(tracker.maxJointJerkDeg.toFixed(2)),
    hasBadKnee: tracker.hasBadKnee,
    heldAtEnd: floorItem.heldBy === actor.actorId,
  };
}

/**
 * Scenario 3: walk up to ball -> kick_ball -> ball flies forward
 */
function runWalkTowardKickBall(): MixedSpatialObjectMetrics {
  const actor = createGauntletRig('melody', 1.694, 0, 0, 0);
  const startBallPos = new THREE.Vector3(-0.09, 0.11, 1.9);
  const ball = createObject('soccer_ball', 'ball', 0.11, [
    startBallPos.x,
    startBallPos.y,
    startBallPos.z,
  ]);
  const ballAnchor = createGauntletRig('ball_anchor', 1.694, 0, 1.9, Math.PI);

  const spatial = new SpatialChoreographyEngine();
  const posture = new BodyPostureController({ initialPosture: 'standing' });
  const objEngine = new ObjectInteractionEngine();
  const tracker = createFrameTracker();

  posture.snapToPosture(actor, 'standing');
  spatial.setAction('walk_toward', { stopDist: 0.42, walkSpeed: 1.35 });

  const phases = ['walk_toward', 'kick_ball', 'ball_flight'];
  let elapsed = 0;

  // Phase 1: Walk up to ball and settle gait before winding up the kick
  let settledFrames = 0;
  for (let i = 0; i < 95; i += 1) {
    tracker.recordBefore(actor);
    spatial.update(actor, ballAnchor, elapsed, DT);
    groundRigSmoothly(actor, 'standing', DT);
    tracker.recordAfter(actor, 'standing');
    elapsed += DT;
    if (!spatial.getIsWalking() && i > 10) {
      settledFrames += 1;
      if (settledFrames >= 15) break;
    }
  }

  // Align ball slightly ahead of right foot relative to actor's final yaw
  actor.root.updateMatrixWorld(true);
  const yaw = actor.root.rotation.y;
  const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  ball.position
    .copy(actor.root.position)
    .addScaledVector(fwd, 0.42)
    .addScaledVector(left, -0.09);
  ball.position.y = ball.radius;
  const kickStartPos = ball.position.clone();

  // Phase 2 & 3: Kick ball and let it fly forward.
  // Note: ObjectInteractionEngine.kick_ball plants the left foot at y = 0.05 * scale,
  // whereas BodyPostureController grounds feet at y = 0. Match the active engine's floor
  // height here so the two conventions don't fight and flip the planted knee IK.
  const kickFootGroundY = 0.05 * Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
  objEngine.setAction('kick_ball', ball.id);
  for (let i = 0; i < 65; i += 1) {
    tracker.recordBefore(actor);
    objEngine.update(actor, ball, DT);
    const floorErr = groundRigSmoothly(actor, 'standing', DT, kickFootGroundY);
    tracker.recordAfter(actor, 'standing', false, floorErr);
    elapsed += DT;
  }

  const ballMovedM = ball.position.distanceTo(kickStartPos);

  return {
    id: 'walk_toward_kick_ball',
    phases,
    gripOrStrikeGapMm: Math.round(objEngine.getMinStrikeGapMeters() * 1000),
    ballMovedM: Number(ballMovedM.toFixed(3)),
    floorErrorMm: Math.round(tracker.maxFloorErrorMm),
    maxJointJerkDeg: Number(tracker.maxJointJerkDeg.toFixed(2)),
    hasBadKnee: tracker.hasBadKnee,
    heldAtEnd: ball.heldBy === actor.actorId,
  };
}

/**
 * Scenario 4: sitting posture -> pick_up_cup -> drink_cup
 */
function runSitAndDrinkCup(): MixedSpatialObjectMetrics {
  const actor = createGauntletRig('melody', 1.694, 0, 0, 0);
  const cup = createObject('seated_cup', 'cup', 0.045, [-0.14, 0.65, 0.34]);

  const posture = new BodyPostureController({ initialPosture: 'sitting' });
  const objEngine = new ObjectInteractionEngine();
  const tracker = createFrameTracker();

  posture.snapToPosture(actor, 'sitting');
  const phases = ['sitting', 'pick_up_cup', 'drink_cup'];

  // Phase 1: Settle seated posture
  for (let i = 0; i < 12; i += 1) {
    tracker.recordBefore(actor);
    posture.update(actor, DT);
    tracker.recordAfter(actor, 'sitting');
  }

  // Place cup at comfortable seated reach on side table
  actor.root.updateMatrixWorld(true);
  if (actor.bones.RightHand) {
    const h = new THREE.Vector3();
    actor.bones.RightHand.getWorldPosition(h);
    cup.position.set(h.x, h.y + 0.08, h.z + 0.22);
  }

  // Phase 2: Pick up cup while seated
  objEngine.setAction('pick_up_cup', cup.id);
  for (let i = 0; i < 48; i += 1) {
    tracker.recordBefore(actor);
    posture.update(actor, DT);
    objEngine.update(actor, cup, DT);
    groundRigSmoothly(actor, 'sitting', DT);
    tracker.recordAfter(actor, 'sitting');
  }

  // Phase 3: Drink cup while seated
  objEngine.setAction('drink_cup', cup.id);
  for (let i = 0; i < 65; i += 1) {
    tracker.recordBefore(actor);
    posture.update(actor, DT);
    objEngine.update(actor, cup, DT);
    groundRigSmoothly(actor, 'sitting', DT);
    tracker.recordAfter(actor, 'sitting');
  }

  return {
    id: 'sit_and_drink_cup',
    phases,
    gripOrStrikeGapMm: Math.round(computeMouthGapMm(actor, cup)),
    ballMovedM: 0,
    floorErrorMm: Math.round(tracker.maxFloorErrorMm),
    maxJointJerkDeg: Number(tracker.maxJointJerkDeg.toFixed(2)),
    hasBadKnee: tracker.hasBadKnee,
    heldAtEnd: cup.heldBy === actor.actorId,
  };
}

export function runAllMixedSpatialObjectScenarios(): MixedSpatialObjectMetrics[] {
  return [
    runWalkToCupPickDrink(),
    runCrouchPickUpFloorObject(),
    runWalkTowardKickBall(),
    runSitAndDrinkCup(),
  ];
}
