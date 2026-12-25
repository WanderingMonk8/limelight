import * as THREE from 'three';
import {
  ObjectInteractionEngine,
  inferObjectActionFromText,
  type ObjectActionId,
  type SceneObject,
  type SceneObjectKind,
} from '../../interaction/ObjectInteractionEngine';
import { createGauntletRig } from '../metrics';

export interface ObjectManipulationScenario {
  id: string;
  title: string;
  text: string;
  expectedAction: ObjectActionId;
  objectKind: SceneObjectKind;
  objectRadius: number;
  startObjectPos: [number, number, number];
  startHeldByActor?: boolean;
  surfaceTarget?: [number, number, number];
  durationSec: number;
}

export interface ObjectScenarioMetrics {
  id: string;
  title: string;
  detectedAction: ObjectActionId | null;
  gripOrStrikeGapMm: number;
  ballMovedMeters: number;
  liftedMeters: number;
  maxJointJerkDeg: number;
  maxFloorErrorMm: number;
  hasBadKnee: boolean;
  heldAtEnd: boolean;
}

export const OBJECT_MANIPULATION_SCENARIOS: ObjectManipulationScenario[] = [
  {
    id: 'pick_up_cup',
    title: 'Pick Up Cup',
    text: 'Elena picks up the cup from the table.',
    expectedAction: 'pick_up_cup',
    objectKind: 'cup',
    objectRadius: 0.045,
    startObjectPos: [0.32, 1.06, 0.16],
    durationSec: 1.8,
  },
  {
    id: 'drink_cup',
    title: 'Drink From Cup',
    text: 'Elena takes a sip from the cup.',
    expectedAction: 'drink_cup',
    objectKind: 'cup',
    objectRadius: 0.045,
    startObjectPos: [0.32, 1.05, 0.15],
    startHeldByActor: true,
    durationSec: 2.0,
  },
  {
    id: 'place_cup',
    title: 'Place Cup on Surface',
    text: 'Elena places the cup down on the table.',
    expectedAction: 'place_cup',
    objectKind: 'cup',
    objectRadius: 0.045,
    startObjectPos: [0.32, 1.15, 0.15],
    startHeldByActor: true,
    surfaceTarget: [0.32, 1.02, 0.15],
    durationSec: 2.0,
  },
  {
    id: 'kick_ball',
    title: 'Kick Ball (Planted Support Foot)',
    text: 'Elena kicks the ball forward across the floor.',
    expectedAction: 'kick_ball',
    objectKind: 'ball',
    objectRadius: 0.11,
    startObjectPos: [0.42, 0.11, 0.09],
    durationSec: 1.8,
  },
  {
    id: 'reach_object',
    title: 'Reach Book / Object',
    text: 'Elena reaches for the book on the shelf.',
    expectedAction: 'reach_object',
    objectKind: 'book',
    objectRadius: 0.06,
    startObjectPos: [0.34, 1.06, 0.16],
    durationSec: 1.6,
  },
];

function enforceFloorContact(rig: ReturnType<typeof createGauntletRig>): number {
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
  if (Math.abs(deltaY) > 0.002) {
    rig.root.position.y = Math.max(-0.22, Math.min(0.18, rig.root.position.y + deltaY * 0.75));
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

/**
 * Runs a single Suite 1 object manipulation scenario deterministically at 30 FPS.
 */
export function runObjectManipulationScenario(
  scenario: ObjectManipulationScenario,
): ObjectScenarioMetrics {
  const actor = createGauntletRig('melody', 1.694, 0, 0, Math.PI / 2);
  const startObjPos = new THREE.Vector3(...scenario.startObjectPos);
  const sceneObject: SceneObject = {
    id: `${scenario.id}_obj`,
    kind: scenario.objectKind,
    position: startObjPos.clone(),
    velocity: new THREE.Vector3(),
    radius: scenario.objectRadius,
    heldBy: scenario.startHeldByActor ? actor.actorId : null,
  };

  if (scenario.startHeldByActor && actor.bones.RightHand) {
    sceneObject.position.copy(startObjPos);
  }

  const engine = new ObjectInteractionEngine();
  const detectedAction = inferObjectActionFromText(scenario.text);
  const surfaceTarget = scenario.surfaceTarget
    ? new THREE.Vector3(...scenario.surfaceTarget)
    : undefined;
  engine.setAction(detectedAction ?? scenario.expectedAction, sceneObject.id, { surfaceTarget });

  const trackedBones: (THREE.Bone | undefined)[] = [
    actor.bones.Head,
    actor.bones.RightArm,
    actor.bones.RightForeArm,
    actor.bones.LeftUpLeg,
    actor.bones.LeftLeg,
    actor.bones.RightUpLeg,
    actor.bones.RightLeg,
  ];
  const prevQuats = trackedBones.map(() => new THREE.Quaternion());
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  const dt = 1 / 30;
  const totalSteps = Math.round(scenario.durationSec * 30);

  let maxJointJerkDeg = 0;
  let maxFloorErrorMm = 0;
  let hasBadKnee = false;
  let maxHeightY = startObjPos.y;

  for (let i = 0; i < totalSteps; i += 1) {
    if (i > 0) {
      trackedBones.forEach((bone, idx) => {
        if (bone) prevQuats[idx].copy(bone.quaternion);
      });
    }

    engine.update(actor, sceneObject, dt, { surfaceTarget });
    const floorErr = enforceFloorContact(actor);
    maxFloorErrorMm = Math.max(maxFloorErrorMm, floorErr);
    maxHeightY = Math.max(maxHeightY, sceneObject.position.y);

    // Measure joint jerk across tracked bones after initial frame.
    if (i > 0) {
      trackedBones.forEach((bone, idx) => {
        if (!bone) return;
        const deltaDeg = THREE.MathUtils.radToDeg(bone.quaternion.angleTo(prevQuats[idx]));
        maxJointJerkDeg = Math.max(maxJointJerkDeg, deltaDeg);
      });
    }

    // Check anatomical knee bend (negative X euler = backward hyper-extension).
    for (const knee of [actor.bones.LeftLeg, actor.bones.RightLeg]) {
      if (!knee) continue;
      kneeEuler.setFromQuaternion(knee.quaternion, 'XYZ');
      if (kneeEuler.x < -0.02) {
        hasBadKnee = true;
      }
    }
  }

  actor.root.updateMatrixWorld(true);
  let gripOrStrikeGapMm = 0;
  const tmp = new THREE.Vector3();

  if (scenario.expectedAction === 'kick_ball') {
    gripOrStrikeGapMm = engine.getMinStrikeGapMeters() * 1000;
  } else if (scenario.expectedAction === 'drink_cup' && actor.bones.Head) {
    actor.bones.Head.getWorldPosition(tmp);
    const yaw = actor.root.rotation.y;
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const mouth = tmp
      .clone()
      .add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(0.09 * scale))
      .add(new THREE.Vector3(0, -0.05 * scale, 0));
    gripOrStrikeGapMm = sceneObject.position.distanceTo(mouth) * 1000;
  } else if (scenario.expectedAction === 'place_cup' && surfaceTarget) {
    gripOrStrikeGapMm = sceneObject.position.distanceTo(surfaceTarget) * 1000;
  } else if (actor.bones.RightHand) {
    actor.bones.RightHand.getWorldPosition(tmp);
    gripOrStrikeGapMm = tmp.distanceTo(sceneObject.position) * 1000;
  }

  const ballMovedMeters =
    scenario.expectedAction === 'kick_ball' ? sceneObject.position.distanceTo(startObjPos) : 0;

  return {
    id: scenario.id,
    title: scenario.title,
    detectedAction,
    gripOrStrikeGapMm: Math.round(gripOrStrikeGapMm),
    ballMovedMeters: Number(ballMovedMeters.toFixed(3)),
    liftedMeters: Number(Math.max(0, maxHeightY - startObjPos.y).toFixed(3)),
    maxJointJerkDeg: Number(maxJointJerkDeg.toFixed(2)),
    maxFloorErrorMm: Math.round(maxFloorErrorMm),
    hasBadKnee,
    heldAtEnd: sceneObject.heldBy === actor.actorId,
  };
}
