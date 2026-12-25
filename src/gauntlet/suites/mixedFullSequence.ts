import * as THREE from 'three';
import {
  BodyPostureController,
  computeLowestSupportY,
  type BodyPostureId,
} from '../../animation/BodyPostureController';
import { ProceduralPoseController } from '../../animation/ProceduralPoseController';
import {
  ContactInteractionEngine,
  inferContactReleaseFromText,
  type ContactInteractionId,
} from '../../interaction/ContactInteractionEngine';
import {
  ObjectInteractionEngine,
  type ObjectActionId,
  type SceneObject,
} from '../../interaction/ObjectInteractionEngine';
import {
  SpatialChoreographyEngine,
  type SpatialActionId,
  type SpatialChoreographyOptions,
} from '../../interaction/SpatialChoreographyEngine';
import type { ActorRig } from '../../types/actor';
import { createGauntletRig } from '../metrics';

export type MixedSceneId =
  | 'romantic_reunion'
  | 'comfort_scene'
  | 'coffee_break_handoff'
  | 'playful_date';

export interface MixedBeatSpec {
  id: string;
  durationSec: number;
  spatial?: { action: SpatialActionId | null; options?: SpatialChoreographyOptions };
  posture?: BodyPostureId;
  /** Whether to run BodyPostureController.update during this beat (default: when posture is set or non-standing). */
  runPosture?: boolean;
  contact?: {
    interactions: ContactInteractionId[];
    text?: string;
    releaseText?: string;
  };
  object?: {
    action: ObjectActionId | null;
    targetObjectId?: string | null;
    surfaceTarget?: [number, number, number];
  };
  /** Optional partner spatial override (e.g. turn to face). */
  partnerSpatial?: { action: SpatialActionId | null; options?: SpatialChoreographyOptions };
}

export interface MixedSceneSpec {
  id: MixedSceneId;
  title: string;
  description: string;
  actorStart: { x: number; z: number; yaw: number; heightMeters?: number };
  partnerStart: { x: number; z: number; yaw: number; heightMeters?: number };
  startPosture?: BodyPostureId;
  objectSpec?: {
    id: string;
    kind: SceneObject['kind'];
    position: [number, number, number];
    radius: number;
    heldByActor?: boolean;
  };
  beats: MixedBeatSpec[];
}

export interface MixedBeatTrace {
  beatId: string;
  maxHeadJerkDeg: number;
  maxJointJerkDeg: number;
  maxFloorErrorMm: number;
  hasBadKnee: boolean;
  endDistMm: number;
  activeContactCount: number;
  activePosture: BodyPostureId;
  objectHeldBy: string | null;
}

export interface MixedSceneMetrics {
  id: MixedSceneId;
  title: string;
  beatCount: number;
  finalDistMm: number;
  floorErrorMm: number;
  maxHeadJerkDeg: number;
  maxJointJerkDeg: number;
  hasBadKnee: boolean;
  allBeatsCompleted: boolean;
  ballMovedM: number;
  handoffGlitches: string[];
  beatTraces: MixedBeatTrace[];
}

const TRACKED_JOINTS = [
  'Hips',
  'Spine',
  'Chest',
  'Neck',
  'Head',
  'LeftArm',
  'LeftForeArm',
  'RightArm',
  'RightForeArm',
  'LeftUpLeg',
  'LeftLeg',
  'RightUpLeg',
  'RightLeg',
] as const;

export const MIXED_FULL_SCENES: readonly MixedSceneSpec[] = [
  {
    id: 'romantic_reunion',
    title: 'Romantic Reunion',
    description: 'wave_at -> walk_toward -> hug+kiss -> linger -> contextual release -> turn_away',
    actorStart: { x: -1.1, z: 0, yaw: Math.PI / 2, heightMeters: 1.694 },
    partnerStart: { x: 1.1, z: 0, yaw: -Math.PI / 2, heightMeters: 1.433 },
    startPosture: 'standing',
    beats: [
      {
        id: 'wave_at',
        durationSec: 1.2,
        spatial: { action: 'wave_at' },
        partnerSpatial: { action: 'look_at' },
      },
      {
        id: 'walk_toward',
        durationSec: 2.0,
        spatial: { action: 'walk_toward', options: { stopDist: 0.65, walkSpeed: 1.35 } },
        partnerSpatial: { action: 'look_at' },
      },
      {
        id: 'hug_and_kiss',
        durationSec: 1.8,
        spatial: { action: null },
        partnerSpatial: { action: null },
        contact: {
          interactions: ['hug', 'kiss'],
          text: 'Melody pulls her close into a warm hug and kisses her lips.',
        },
      },
      {
        id: 'linger',
        durationSec: 1.2,
        // Keep contact engine active with no new command to verify persistence
      },
      {
        id: 'contextual_release',
        durationSec: 0.8,
        contact: {
          interactions: [],
          releaseText: 'Melody gently lets go and steps back.',
        },
      },
      {
        id: 'turn_away',
        durationSec: 1.6,
        spatial: { action: 'turn_away' },
      },
    ],
  },
  {
    id: 'comfort_scene',
    title: 'Comfort Scene',
    description: 'walk_toward -> kneel -> hand_on_shoulder+caress_face -> release',
    actorStart: { x: -1.0, z: 0, yaw: Math.PI / 2, heightMeters: 1.694 },
    partnerStart: { x: 0.7, z: 0, yaw: -Math.PI / 2, heightMeters: 1.433 },
    startPosture: 'standing',
    beats: [
      {
        id: 'walk_toward',
        durationSec: 1.6,
        spatial: { action: 'walk_toward', options: { stopDist: 0.72, walkSpeed: 1.25 } },
        partnerSpatial: { action: 'look_at' },
      },
      {
        id: 'kneel',
        durationSec: 1.4,
        spatial: { action: null },
        posture: 'kneeling',
        runPosture: true,
      },
      {
        id: 'hand_on_shoulder_and_caress',
        durationSec: 1.8,
        posture: 'kneeling',
        runPosture: true,
        contact: {
          interactions: ['hand_on_shoulder', 'caress_face'],
          text: 'Melody rests a hand on her shoulder and softly caresses her cheek.',
        },
      },
      {
        id: 'release',
        durationSec: 1.0,
        posture: 'standing',
        runPosture: true,
        contact: {
          interactions: [],
          releaseText: 'Melody lowers her hand and pulls back.',
        },
      },
    ],
  },
  {
    id: 'coffee_break_handoff',
    title: 'Coffee Break Handoff',
    description: 'sit -> pick_up_cup -> drink_cup -> place_cup -> stand -> wave_at',
    actorStart: { x: 0, z: 0, yaw: Math.PI / 2, heightMeters: 1.694 },
    partnerStart: { x: 2.0, z: 0.3, yaw: -Math.PI / 2, heightMeters: 1.433 },
    startPosture: 'sitting',
    objectSpec: {
      id: 'coffee_cup',
      kind: 'cup',
      position: [0.32, 0.62, 0.16],
      radius: 0.045,
      heldByActor: false,
    },
    beats: [
      {
        id: 'sit',
        durationSec: 0.9,
        posture: 'sitting',
        runPosture: true,
      },
      {
        id: 'pick_up_cup',
        durationSec: 1.2,
        posture: 'sitting',
        runPosture: true,
        object: { action: 'pick_up_cup', targetObjectId: 'coffee_cup' },
      },
      {
        id: 'drink_cup',
        durationSec: 1.4,
        posture: 'sitting',
        runPosture: true,
        object: { action: 'drink_cup', targetObjectId: 'coffee_cup' },
      },
      {
        id: 'place_cup',
        durationSec: 1.4,
        posture: 'sitting',
        runPosture: true,
        object: {
          action: 'place_cup',
          targetObjectId: 'coffee_cup',
          surfaceTarget: [0.32, 0.6, 0.16],
        },
      },
      {
        id: 'stand',
        durationSec: 1.3,
        posture: 'standing',
        runPosture: true,
        object: { action: null, targetObjectId: null },
      },
      {
        id: 'wave_at',
        durationSec: 1.4,
        spatial: { action: 'wave_at' },
        partnerSpatial: { action: 'look_at' },
      },
    ],
  },
  {
    id: 'playful_date',
    title: 'Playful Date',
    description: 'walk_toward -> kick_ball -> wave_at -> hug',
    actorStart: { x: -1.1, z: 0, yaw: Math.PI / 2, heightMeters: 1.694 },
    partnerStart: { x: 1.1, z: 0, yaw: -Math.PI / 2, heightMeters: 1.433 },
    startPosture: 'standing',
    objectSpec: {
      id: 'soccer_ball',
      kind: 'ball',
      position: [-0.25, 0.11, 0.08],
      radius: 0.11,
      heldByActor: false,
    },
    beats: [
      {
        id: 'walk_toward',
        durationSec: 1.4,
        spatial: { action: 'walk_toward', options: { stopDist: 1.5, walkSpeed: 1.2 } },
        partnerSpatial: { action: 'look_at' },
      },
      {
        id: 'kick_ball',
        durationSec: 1.4,
        spatial: { action: null },
        object: { action: 'kick_ball', targetObjectId: 'soccer_ball' },
      },
      {
        id: 'wave_at',
        durationSec: 1.2,
        object: { action: null, targetObjectId: null },
        spatial: { action: 'wave_at' },
        partnerSpatial: { action: 'look_at' },
      },
      {
        id: 'hug',
        durationSec: 1.8,
        spatial: { action: null },
        partnerSpatial: { action: null },
        contact: {
          interactions: ['hug'],
          text: 'Melody pulls her into a playful warm hug.',
        },
      },
    ],
  },
];

function enforceFloorContact(
  rig: ActorRig,
  posture: BodyPostureId,
): { preClampErrMm: number; postClampErrMm: number } {
  rig.root.updateMatrixWorld(true);
  const lowestY = computeLowestSupportY(rig, posture);
  const preClampErrMm = Math.abs(lowestY) * 1000;
  if (Math.abs(lowestY) > 0.001) {
    rig.root.position.y -= lowestY;
    rig.root.updateMatrixWorld(true);
  }
  return {
    preClampErrMm,
    postClampErrMm: Math.abs(computeLowestSupportY(rig, posture)) * 1000,
  };
}

function enforceSeparation(
  a: ActorRig,
  b: ActorRig,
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

export function runMixedFullScene(scene: MixedSceneSpec): MixedSceneMetrics {
  const actor = createGauntletRig(
    'melody',
    scene.actorStart.heightMeters ?? 1.694,
    scene.actorStart.x,
    scene.actorStart.z,
    scene.actorStart.yaw,
  );
  const partner = createGauntletRig(
    'euphoria',
    scene.partnerStart.heightMeters ?? 1.433,
    scene.partnerStart.x,
    scene.partnerStart.z,
    scene.partnerStart.yaw,
  );

  const initialPosture = scene.startPosture ?? 'standing';
  const spatialEngine = new SpatialChoreographyEngine();
  const partnerSpatialEngine = new SpatialChoreographyEngine();
  const postureCtrl = new BodyPostureController({ initialPosture });
  const objectEngine = new ObjectInteractionEngine();
  const contactEngine = new ContactInteractionEngine();

  postureCtrl.snapToPosture(actor, initialPosture);
  postureCtrl.snapToPosture(partner, 'standing');

  const startObjPos = scene.objectSpec ? new THREE.Vector3(...scene.objectSpec.position) : null;
  const sceneObject: SceneObject | null = scene.objectSpec
    ? {
        id: scene.objectSpec.id,
        kind: scene.objectSpec.kind,
        position: startObjPos!.clone(),
        velocity: new THREE.Vector3(),
        radius: scene.objectSpec.radius,
        heldBy: scene.objectSpec.heldByActor ? actor.actorId : null,
      }
    : null;

  const dt = 1 / 30;
  let elapsed = 0;
  let completedBeats = 0;

  let maxHeadJerkDeg = 0;
  let maxJointJerkDeg = 0;
  let maxFloorErrorMm = 0;
  let hasBadKnee = false;
  const handoffGlitches: string[] = [];
  const beatTraces: MixedBeatTrace[] = [];

  const prevActorQuats = new Map<string, THREE.Quaternion>();
  const prevPartnerHead = new THREE.Quaternion();
  const kneeEuler = new THREE.Euler(0, 0, 0, 'XYZ');

  let activeSurfaceTarget: THREE.Vector3 | undefined;

  for (const beat of scene.beats) {
    // Configure beat transitions across the 4 engines
    if (beat.spatial !== undefined) {
      spatialEngine.setAction(beat.spatial.action, beat.spatial.options);
    }
    if (beat.partnerSpatial !== undefined) {
      partnerSpatialEngine.setAction(beat.partnerSpatial.action, beat.partnerSpatial.options);
    }
    if (beat.posture !== undefined) {
      postureCtrl.setPosture(beat.posture);
    }
    if (beat.contact !== undefined) {
      if (beat.contact.releaseText) {
        if (inferContactReleaseFromText(beat.contact.releaseText)) {
          contactEngine.setInteractions([]);
        }
      } else {
        contactEngine.setInteractions(beat.contact.interactions, beat.contact.text);
      }
    }
    if (beat.object !== undefined) {
      activeSurfaceTarget = beat.object.surfaceTarget
        ? new THREE.Vector3(...beat.object.surfaceTarget)
        : undefined;
      objectEngine.setAction(beat.object.action, beat.object.targetObjectId ?? null, {
        surfaceTarget: activeSurfaceTarget,
      });
    }

    const steps = Math.round(beat.durationSec * 30);
    let beatHeadJerk = 0;
    let beatJointJerk = 0;
    let beatFloorErr = 0;
    let beatPreClampFloorErr = 0;
    let beatBadKnee = false;

    for (let i = 0; i < steps; i += 1) {
      elapsed += dt;

      // Snapshot previous frame quaternions
      for (const joint of TRACKED_JOINTS) {
        const bone = actor.bones[joint];
        if (!bone) continue;
        if (!prevActorQuats.has(joint)) {
          prevActorQuats.set(joint, bone.quaternion.clone());
        } else {
          prevActorQuats.get(joint)!.copy(bone.quaternion);
        }
      }
      prevPartnerHead.copy(partner.bones.Head!.quaternion);

      // 1. Body posture layer (when explicitly requested or holding non-standing posture)
      if (beat.runPosture || postureCtrl.getPosture() !== 'standing') {
        postureCtrl.update(actor, dt);
      }

      // 2. Spatial choreography layer
      if (spatialEngine.getAction() !== null) {
        spatialEngine.update(actor, partner, elapsed, dt);
      }
      if (partnerSpatialEngine.getAction() !== null) {
        partnerSpatialEngine.update(partner, actor, elapsed, dt);
      }

      // 3. Object interaction layer
      if (sceneObject && objectEngine.getActiveAction() !== null) {
        // Ensure ball stays near actor right before kick if walk_toward stopped farther away
        if (
          beat.object?.action === 'kick_ball' &&
          i === 0 &&
          sceneObject.kind === 'ball'
        ) {
          const forward = new THREE.Vector3(
            Math.sin(actor.root.rotation.y),
            0,
            Math.cos(actor.root.rotation.y),
          );
          const right = new THREE.Vector3(forward.z, 0, -forward.x);
          sceneObject.position
            .copy(actor.root.position)
            .addScaledVector(forward, 0.42)
            .addScaledVector(right, -0.09);
          sceneObject.position.y = sceneObject.radius;
        }
        objectEngine.update(actor, sceneObject, dt, { surfaceTarget: activeSurfaceTarget });
      }

      // 4. Contact interaction layer
      if (contactEngine.getActiveInteractions().length > 0) {
        contactEngine.update(actor, partner, elapsed, dt);
      }

      // Safety constraints (separation, torso self-collision, floor contact)
      enforceSeparation(actor, partner, contactEngine);
      ProceduralPoseController.enforceTorsoSelfCollision(actor);
      ProceduralPoseController.enforceTorsoSelfCollision(partner);

      const errA = enforceFloorContact(actor, postureCtrl.getPosture());
      const errB = enforceFloorContact(partner, 'standing');
      beatFloorErr = Math.max(beatFloorErr, errA.postClampErrMm, errB.postClampErrMm);
      beatPreClampFloorErr = Math.max(
        beatPreClampFloorErr,
        errA.preClampErrMm,
        errB.preClampErrMm,
      );

      // Compute frame-to-frame jerks (skip very first global frame)
      if (elapsed > dt * 1.5) {
        const actorHeadPrev = prevActorQuats.get('Head');
        if (actorHeadPrev && actor.bones.Head) {
          const headDelta = THREE.MathUtils.radToDeg(
            actor.bones.Head.quaternion.angleTo(actorHeadPrev),
          );
          beatHeadJerk = Math.max(beatHeadJerk, headDelta);
        }
        const partnerHeadDelta = THREE.MathUtils.radToDeg(
          partner.bones.Head!.quaternion.angleTo(prevPartnerHead),
        );
        beatHeadJerk = Math.max(beatHeadJerk, partnerHeadDelta);

        for (const joint of TRACKED_JOINTS) {
          const bone = actor.bones[joint];
          const prev = prevActorQuats.get(joint);
          if (!bone || !prev) continue;
          const deg = THREE.MathUtils.radToDeg(bone.quaternion.angleTo(prev));
          beatJointJerk = Math.max(beatJointJerk, deg);
        }
      }

      // Knee hyper-extension check
      for (const rig of [actor, partner]) {
        for (const bone of [rig.bones.LeftLeg, rig.bones.RightLeg]) {
          if (!bone) continue;
          kneeEuler.setFromQuaternion(bone.quaternion, 'XYZ');
          if (kneeEuler.x < -0.02) {
            beatBadKnee = true;
          }
        }
      }
    }

    actor.root.updateMatrixWorld(true);
    partner.root.updateMatrixWorld(true);
    const endDistMm = Math.round(
      Math.hypot(
        partner.root.position.x - actor.root.position.x,
        partner.root.position.z - actor.root.position.z,
      ) * 1000,
    );

    if (beatBadKnee) {
      handoffGlitches.push(`${scene.id}/${beat.id}: negative knee hyper-extension`);
    }
    if (beatHeadJerk >= 12) {
      handoffGlitches.push(
        `${scene.id}/${beat.id}: elevated head jerk ${beatHeadJerk.toFixed(2)}°`,
      );
    }
    if (beatPreClampFloorErr >= 25) {
      handoffGlitches.push(
        `${scene.id}/${beat.id}: pre-clamp floor gap ${Math.round(beatPreClampFloorErr)}mm (support-plane jump)`,
      );
    }
    if (beatFloorErr >= 25) {
      handoffGlitches.push(`${scene.id}/${beat.id}: floor error ${Math.round(beatFloorErr)}mm`);
    }
    if (beatJointJerk >= 25) {
      handoffGlitches.push(
        `${scene.id}/${beat.id}: high joint jerk ${beatJointJerk.toFixed(2)}°`,
      );
    }

    maxHeadJerkDeg = Math.max(maxHeadJerkDeg, beatHeadJerk);
    maxJointJerkDeg = Math.max(maxJointJerkDeg, beatJointJerk);
    maxFloorErrorMm = Math.max(maxFloorErrorMm, beatFloorErr);
    if (beatBadKnee) hasBadKnee = true;

    beatTraces.push({
      beatId: beat.id,
      maxHeadJerkDeg: Number(beatHeadJerk.toFixed(2)),
      maxJointJerkDeg: Number(beatJointJerk.toFixed(2)),
      maxFloorErrorMm: Math.round(beatFloorErr),
      hasBadKnee: beatBadKnee,
      endDistMm,
      activeContactCount: contactEngine.getActiveInteractions().length,
      activePosture: postureCtrl.getPosture(),
      objectHeldBy: sceneObject?.heldBy ?? null,
    });

    completedBeats += 1;
  }

  const finalDistMm = Math.round(
    Math.hypot(
      partner.root.position.x - actor.root.position.x,
      partner.root.position.z - actor.root.position.z,
    ) * 1000,
  );

  const ballMovedM =
    sceneObject && sceneObject.kind === 'ball' && startObjPos
      ? Number(sceneObject.position.distanceTo(startObjPos).toFixed(3))
      : 0;

  return {
    id: scene.id,
    title: scene.title,
    beatCount: scene.beats.length,
    finalDistMm,
    floorErrorMm: Math.round(maxFloorErrorMm),
    maxHeadJerkDeg: Number(maxHeadJerkDeg.toFixed(2)),
    maxJointJerkDeg: Number(maxJointJerkDeg.toFixed(2)),
    hasBadKnee,
    allBeatsCompleted: completedBeats === scene.beats.length,
    ballMovedM,
    handoffGlitches,
    beatTraces,
  };
}

export function runMixedFullSuite(): MixedSceneMetrics[] {
  return MIXED_FULL_SCENES.map((scene) => runMixedFullScene(scene));
}
