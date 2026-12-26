import * as THREE from 'three';
import type { ActorRig, CanonicalBoneName } from '../types/actor';
import { calibrateRig } from './RigFrame';

const BONE_DOWN = new THREE.Vector3(0, -1, 0);
const DEG = Math.PI / 180;

/**
 * Biomechanical sagittal-plane walk-cycle keyframes (0.0 .. 1.0 of a full stride).
 * Values in degrees:
 * - hip: +flexion (forward), -extension (backward)
 * - knee: +flexion (shin bends backward) — double-peaked (loading ~18°, peak swing ~62°)
 * - ankle: +dorsiflexion (toes up), -plantarflexion (push-off down)
 */
const GAIT_HIP_KEYS: Array<[number, number]> = [
  [0.0, 26], [0.12, 20], [0.3, 0], [0.5, -16], [0.62, -6], [0.73, 14], [0.87, 28], [1.0, 26],
];
const GAIT_KNEE_KEYS: Array<[number, number]> = [
  [0.0, 3], [0.12, 18], [0.32, 4], [0.5, 16], [0.6, 38], [0.73, 62], [0.87, 28], [1.0, 3],
];
const GAIT_ANKLE_KEYS: Array<[number, number]> = [
  [0.0, 0], [0.08, -8], [0.32, 8], [0.52, -14], [0.6, -20], [0.73, -2], [0.87, 2], [1.0, 0],
];

function sampleCyclicCurve(keys: Array<[number, number]>, phase01: number): number {
  const t = ((phase01 % 1) + 1) % 1;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t >= t0 && t <= t1) {
      const u = (t - t0) / Math.max(1e-5, t1 - t0);
      const s = u * u * (3 - 2 * u);
      return (v0 + (v1 - v0) * s) * DEG;
    }
  }
  return keys[0][1] * DEG;
}

/**
 * Computes the local quaternion delta that rotates a limb bone toward a desired
 * world-space direction (e.g., relaxing horizontal T-pose arms downward toward the body).
 * Works across Humanoit, Mixamo, and VRM bone axis conventions without hardcoding +/-Z.
 */
function computeLocalDeltaTowardWorldDir(
  bone: THREE.Bone,
  childBone: THREE.Bone | undefined,
  desiredWorldDir: THREE.Vector3,
  blend: number,
): THREE.Quaternion | null {
  if (!childBone || !bone.parent) return null;

  const boneWorldPos = new THREE.Vector3();
  const childWorldPos = new THREE.Vector3();
  bone.getWorldPosition(boneWorldPos);
  childBone.getWorldPosition(childWorldPos);

  const currentWorldDir = childWorldPos.sub(boneWorldPos);
  if (currentWorldDir.lengthSq() < 0.00001) return null;
  currentWorldDir.normalize();

  const target = desiredWorldDir.clone().normalize();
  const fullWorldDelta = new THREE.Quaternion().setFromUnitVectors(currentWorldDir, target);
  const blendedWorldDelta = new THREE.Quaternion().slerp(fullWorldDelta, blend);

  const parentWorldQuat = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentWorldQuat);

  const boneWorldQuat = new THREE.Quaternion();
  bone.getWorldQuaternion(boneWorldQuat);

  const nextWorldQuat = blendedWorldDelta.multiply(boneWorldQuat);
  const nextLocalQuat = parentWorldQuat.invert().multiply(nextWorldQuat);
  return nextLocalQuat;
}

/**
 * Procedural pose & idle/talking gesture controller.
 * Automatically relaxes T-pose `.glb` actors into a natural standing stance on load
 * and adds breathing, subtle sway, and RMS-reactive speaking gestures during playback.
 */
export type ProceduralActionPose =
  | 'neutral'
  | 'step_forward'
  | 'step_back'
  | 'handshake'
  | 'wave'
  | 'shy_chest'
  | 'look_away'
  | 'shrug'
  | 'nod'
  | 'shake_head'
  | 'think'
  | 'cross_arms'
  | 'reach_out'
  | 'lean_in'
  | 'slump_sad'
  | 'tense_angry';

interface PoseOffsets {
  head?: [number, number, number];
  chest?: [number, number, number];
  spine?: [number, number, number];
  leftArm?: [number, number, number];
  rightArm?: [number, number, number];
  leftForeArm?: [number, number, number];
  rightForeArm?: [number, number, number];
  /** Forward Z offset in meters relative to the actor's anchor position. */
  stepZ?: number;
  /** If true, adds a persistent forward step instead of sliding back on the next pose. */
  persistentStep?: boolean;
}

const ACTION_POSES: Record<ProceduralActionPose, PoseOffsets> = {
  neutral: {},
  step_forward: {
    spine: [0.06, 0, 0],
    chest: [0.04, 0, 0],
    head: [-0.04, 0, 0],
    stepZ: 0.55,
    persistentStep: true,
  },
  step_back: {
    spine: [0, 0, 0],
    chest: [0, 0, 0],
    head: [0.02, 0, 0],
    stepZ: -0.45,
    persistentStep: true,
  },
  handshake: {
    rightArm: [-0.75, 0.1, -0.05],
    rightForeArm: [0, 0.45, 0],
    chest: [0.08, 0, 0],
    spine: [0.05, 0, 0],
  },
  wave: {
    // Raise right upper arm outward & up, bend right elbow forward/up
    rightArm: [-0.55, 0.15, -1.05],
    rightForeArm: [0, 1.15, -0.35],
    head: [-0.04, -0.1, 0.08],
    chest: [0, -0.08, 0.04],
  },
  shy_chest: {
    // Bring right upper arm forward & across torso, bend elbow sharply inward to chest
    rightArm: [-0.72, 0.45, 0.32],
    rightForeArm: [0, 1.75, 0.45],
    leftArm: [-0.15, 0, 0.12],
    leftForeArm: [0, -0.35, 0],
    head: [0.14, -0.12, 0.08],
    chest: [0.08, -0.06, 0],
  },
  look_away: {
    head: [0.04, 0.52, -0.08],
    chest: [0, 0.18, 0],
    spine: [0, 0.08, 0],
  },
  shrug: {
    // Raise arms slightly out, bend both elbows forward/outward with palms up
    leftArm: [-0.25, 0, 0.42],
    rightArm: [-0.25, 0, -0.42],
    leftForeArm: [0, -1.15, 0.2],
    rightForeArm: [0, 1.15, -0.2],
    head: [0.08, 0, 0.14],
  },
  nod: {
    head: [0.22, 0, 0],
    chest: [0.06, 0, 0],
  },
  shake_head: {
    head: [0, 0.32, 0],
  },
  think: {
    // Right elbow bent up toward chin; left arm lightly bent across torso
    rightArm: [-0.82, 0.3, 0.2],
    rightForeArm: [0, 1.85, 0.55],
    leftArm: [-0.28, -0.18, -0.12],
    leftForeArm: [0, -1.25, 0],
    head: [-0.08, -0.14, 0.1],
  },
  cross_arms: {
    leftArm: [-0.52, -0.35, -0.12],
    rightArm: [-0.54, 0.35, 0.12],
    leftForeArm: [0, -1.55, -0.15],
    rightForeArm: [0, 1.55, 0.15],
    chest: [-0.04, 0, 0],
  },
  reach_out: {
    rightArm: [-0.95, 0.12, -0.12],
    rightForeArm: [0, 0.32, 0],
    chest: [0.14, -0.06, 0],
    spine: [0.1, 0, 0],
    head: [-0.08, 0, 0],
    stepZ: 0.22,
  },
  lean_in: {
    spine: [0.16, 0, 0],
    chest: [0.12, 0, 0],
    head: [-0.1, 0.04, 0.03],
    leftArm: [-0.2, 0, 0.1],
    rightArm: [-0.2, 0, -0.1],
    leftForeArm: [0, -0.45, 0],
    rightForeArm: [0, 0.45, 0],
    stepZ: 0.22,
  },
  slump_sad: {
    spine: [0.14, 0, 0],
    chest: [0.16, 0, 0],
    head: [0.24, -0.06, 0.06],
    leftArm: [0.08, 0, 0.08],
    rightArm: [0.08, 0, -0.08],
    leftForeArm: [0, -0.25, 0],
    rightForeArm: [0, 0.25, 0],
  },
  tense_angry: {
    chest: [-0.06, 0, 0],
    head: [0.08, 0, -0.04],
    leftArm: [-0.18, 0, 0.18],
    rightArm: [-0.18, 0, -0.18],
    leftForeArm: [0, -0.85, 0],
    rightForeArm: [0, 0.85, 0],
  },
};

const ACTION_MATCHERS: Array<{ pose: ProceduralActionPose; regex: RegExp }> = [
  { pose: 'handshake', regex: /\b(handshake|shake\w*\s+hands|shares?\s+a\s+(?:warm\s+)?handshake|takes?\s+\w+'?s\s+hand)\b/i },
  { pose: 'step_forward', regex: /\b(step\w*\s+(?:closer|forward)|walk\w*\s+(?:closer|forward|over)|mov\w*\s+closer|approach\w*)\b/i },
  { pose: 'step_back', regex: /\b(step\w*\s+back|back\w*\s+away|retreat\w*|pull\w*\s+back)\b/i },
  { pose: 'wave', regex: /\b(wave\w*|hello|hey there|greet\w*)\b/i },
  { pose: 'shrug', regex: /\b(shrug\w*|i don't know|maybe|who knows)\b/i },
  { pose: 'nod', regex: /\b(nod\w*|agree\w*|understood)\b/i },
  { pose: 'shake_head', regex: /\b(shake\w*\s+(?:her|his|their)?\s*head|no way|refus\w*)\b/i },
  { pose: 'look_away', regex: /\b(look\w*\s+away|glanc\w*\s+(?:away|aside)|avert\w*|turn\w*\s+away)\b/i },
  {
    pose: 'shy_chest',
    regex: /\b(hand\s+(?:on|over)\s+(?:her|his|their)?\s*chest|press\w*\s+a\s+hand\s+over\s+(?:her|his|their)?\s*chest|blush\w*|shy|heart|chest|embarrass\w*|fluster\w*|vulnerable)\b/i,
  },
  { pose: 'cross_arms', regex: /\b(cross\w*\s+arms|fold\w*\s+arms|guarded|suspicious|annoyed)\b/i },
  { pose: 'think', regex: /\b(think\w*|wonder\w*|chin|ponder\w*|paus\w*|consider\w*)\b/i },
  { pose: 'reach_out', regex: /\b(reach\w*|offer\w*|hand\s+out|touch\w*|take\s+my\s+hand|hold\w*)\b/i },
  { pose: 'lean_in', regex: /\b(lean\w*\s+in|lean\w*\s+forward|whisper\w*)\b/i },
  { pose: 'slump_sad', regex: /\b(sad|slump\w*|sigh\w*|downcast|sorry|tears|lonely|hurt)\b/i },
  { pose: 'tense_angry', regex: /\b(angry|furious|tense|glar\w*|clench\w*|shout\w*|snarl\w*)\b/i },
];

/**
 * Extracts all matching actions in the order they appear in the beat text.
 */
export function inferActionSequenceFromBeat(
  text: string,
  emotion?: string,
  maxActions = 4,
): ProceduralActionPose[] {
  const source = text ?? '';
  const hits: Array<{ pose: ProceduralActionPose; index: number }> = [];
  const seen = new Set<ProceduralActionPose>();

  for (const { pose, regex } of ACTION_MATCHERS) {
    const match = regex.exec(source);
    if (match && !seen.has(pose)) {
      seen.add(pose);
      hits.push({ pose, index: match.index });
    }
  }

  if (hits.length === 0 && emotion) {
    for (const { pose, regex } of ACTION_MATCHERS) {
      if (regex.test(emotion) && !seen.has(pose)) {
        seen.add(pose);
        hits.push({ pose, index: 0 });
        break;
      }
    }
  }

  hits.sort((a, b) => a.index - b.index);
  const ordered = hits.slice(0, maxActions).map((h) => h.pose);
  return ordered.length > 0 ? ordered : ['neutral'];
}

export function inferActionPoseFromBeat(text: string, emotion?: string): ProceduralActionPose {
  return inferActionSequenceFromBeat(text, emotion, 1)[0];
}

export class ProceduralPoseController {
  private readonly restQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private readonly relaxedBaseQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private readonly currentQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private readonly fingerCurlState = new Map<string, number>();
  private boundActor: ActorRig | null = null;
  private currentAction: ProceduralActionPose = 'neutral';
  private actionBlend = 0;
  private actionTargetBlend = 0;
  private actionStartedAt = 0;
  private lastElapsedSec = 0;
  private anchorRootZ = 0;
  private anchorRootY = 0;
  private anchorRootX = 0;
  private persistentStepZ = 0;
  private persistentStepX = 0;
  private currentStepZ = 0;
  private currentStepX = 0;
  private currentLeanZ = 0;
  private walkPhase = 0;
  private stepTargetWorld: { x: number; z: number; minDist: number } | null = null;

  setAnchorRootZ(z: number, x?: number): void {
    this.anchorRootZ = z;
    if (x !== undefined) this.anchorRootX = x;
    this.persistentStepZ = 0;
    this.persistentStepX = 0;
    this.currentStepZ = 0;
    this.currentStepX = 0;
    this.currentLeanZ = 0;
  }

  /**
   * Optional partner world position for 2-character scenes so `step_forward` walks
   * directly toward the other character instead of blindly toward the camera (+Z).
   */
  setStepTargetPosition(target: { x: number; z: number } | null, minDist = 0.56): void {
    this.stepTargetWorld = target ? { x: target.x, z: target.z, minDist } : null;
  }

  getStepZOffset(): number {
    return this.currentStepZ + this.currentLeanZ;
  }

  getBoundActor(): ActorRig | null {
    return this.boundActor;
  }

  ensureBound(actor: ActorRig): void {
    if (this.boundActor !== actor) {
      this.bind(actor);
    }
  }

  setActionFromBeat(text: string, emotion?: string): ProceduralActionPose {
    const inferred = inferActionPoseFromBeat(text, emotion);
    this.setActionPose(inferred);
    return inferred;
  }

  setActionPose(pose: ProceduralActionPose): void {
    const prev = this.currentAction;
    this.currentAction = pose;
    this.actionTargetBlend = pose === 'neutral' ? 0 : 1;
    this.actionStartedAt = this.lastElapsedSec;
    // Persist forward/backward progress when taking a real step so the next pose doesn't slide back
    const def = ACTION_POSES[pose];
    if (pose === 'step_forward' && prev !== 'step_forward') {
      const dist = def.stepZ ?? 0.55;
      if (this.stepTargetWorld && this.boundActor) {
        // Use actual live root position (not stale anchor+persistent offset) so characters
        // never step in place when already brought close by ContactInteractionEngine.
        const liveX = this.boundActor.root.position.x;
        const liveZ = this.boundActor.root.position.z;
        this.persistentStepX = liveX - this.anchorRootX;
        this.persistentStepZ = liveZ - this.anchorRootZ;
        this.currentStepX = this.persistentStepX;
        this.currentStepZ = this.persistentStepZ;
        const dx = this.stepTargetWorld.x - liveX;
        const dz = this.stepTargetWorld.z - liveZ;
        const curDist = Math.hypot(dx, dz);
        const maxMove = Math.max(0, curDist - this.stepTargetWorld.minDist);
        const move = Math.min(dist, maxMove);
        if (curDist > 0.01 && move > 0.04) {
          this.persistentStepX += (dx / curDist) * move;
          this.persistentStepZ += (dz / curDist) * move;
        }
      } else {
        this.persistentStepZ = Math.min(1.1, this.persistentStepZ + dist);
      }
    } else if (pose === 'step_back' && prev !== 'step_back') {
      const dist = Math.abs(def.stepZ ?? -0.45);
      if (this.stepTargetWorld && this.boundActor) {
        const curX = this.anchorRootX + this.persistentStepX;
        const curZ = this.anchorRootZ + this.persistentStepZ;
        const dx = curX - this.stepTargetWorld.x;
        const dz = curZ - this.stepTargetWorld.z;
        const curDist = Math.hypot(dx, dz);
        if (curDist > 0.01) {
          this.persistentStepX += (dx / curDist) * dist;
          this.persistentStepZ += (dz / curDist) * dist;
        }
      } else {
        this.persistentStepZ = Math.max(-0.8, this.persistentStepZ - dist);
      }
    }
  }

  getActionPose(): ProceduralActionPose {
    return this.currentAction;
  }

  getActionBlend(): number {
    return this.actionBlend;
  }

  bind(actor: ActorRig): void {
    // Restore previous actor's torso & head upright so switching speakers never freezes anyone leaning back
    if (this.boundActor && this.boundActor !== actor) {
      for (const boneName of ['Hips', 'Spine', 'Chest', 'Head'] as CanonicalBoneName[]) {
        const prevBone = this.boundActor.bones[boneName];
        const prevRest = this.relaxedBaseQuats.get(boneName) ?? this.restQuats.get(boneName);
        if (prevBone && prevRest) prevBone.quaternion.copy(prevRest);
      }
      this.boundActor.update?.(0, false);
    }
    this.restQuats.clear();
    this.relaxedBaseQuats.clear();
    this.currentQuats.clear();
    this.fingerCurlState.clear();
    this.boundActor = actor;
    this.anchorRootX = actor.root.position.x;
    this.anchorRootZ = actor.root.position.z;
    this.anchorRootY = actor.root.position.y;
    this.persistentStepX = 0;
    this.persistentStepZ = 0;
    this.currentStepX = 0;
    this.currentStepZ = 0;
    this.currentLeanZ = 0;
    this.walkPhase = 0;

    // Record exact bind/rest local quaternions so updates never drift
    for (const [name, bone] of Object.entries(actor.bones) as Array<
      [CanonicalBoneName, THREE.Bone | undefined]
    >) {
      if (bone) {
        this.restQuats.set(name, bone.quaternion.clone());
      }
    }

    this.computeRelaxedBase(actor);
    this.applyRelaxedBase();
    // Push normalized bone rotations through VRM humanoid updater immediately so models
    // leave T/A-pose on the very first rendered frame (even before Play).
    actor.update?.(0, false);
  }

  private computeRelaxedBase(actor: ActorRig): void {
    actor.root.updateMatrixWorld(true);

    // Relax upper arms downward (~78% toward straight down with a slight outward & forward angle)
    const relaxArm = (
      armName: 'LeftArm' | 'RightArm',
      foreName: 'LeftForeArm' | 'RightForeArm',
      sideSign: number,
    ) => {
      const arm = actor.bones[armName];
      const fore = actor.bones[foreName];
      if (!arm) return;

      if (fore) {
        // Compute current arm angle relative to down so we only relax T-pose / wide arms
        const pA = new THREE.Vector3();
        const pB = new THREE.Vector3();
        arm.getWorldPosition(pA);
        fore.getWorldPosition(pB);
        const dir = pB.sub(pA).normalize();
        const dotDown = dir.dot(BONE_DOWN);

        if (dotDown < 0.92) {
          // Arm is raised (T-pose or A-pose) — smoothly lower close to the body
          const targetDir = new THREE.Vector3(sideSign * 0.14, -0.985, 0.06).normalize();
          const relaxed = computeLocalDeltaTowardWorldDir(arm, fore, targetDir, 0.96);
          if (relaxed) {
            this.relaxedBaseQuats.set(armName, relaxed);
            arm.quaternion.copy(relaxed);
            arm.updateMatrixWorld(true);
            return;
          }
        }
      }
      this.relaxedBaseQuats.set(armName, arm.quaternion.clone());
    };

    relaxArm('LeftArm', 'LeftForeArm', 1);
    relaxArm('RightArm', 'RightForeArm', -1);

    // Gentle natural elbow bend toward front so hands aren't rigid sticks
    const relaxForeArm = (
      foreName: 'LeftForeArm' | 'RightForeArm',
      handName: 'LeftHand' | 'RightHand',
      sideSign: number,
    ) => {
      const fore = actor.bones[foreName];
      const hand = actor.bones[handName];
      if (!fore) return;
      if (hand) {
        const targetDir = new THREE.Vector3(sideSign * 0.08, -0.88, 0.45).normalize();
        const bent = computeLocalDeltaTowardWorldDir(fore, hand, targetDir, 0.48);
        if (bent) {
          this.relaxedBaseQuats.set(foreName, bent);
          fore.quaternion.copy(bent);
          fore.updateMatrixWorld(true);
          return;
        }
      }
      this.relaxedBaseQuats.set(foreName, fore.quaternion.clone());
    };

    relaxForeArm('LeftForeArm', 'LeftHand', 1);
    relaxForeArm('RightForeArm', 'RightHand', -1);
  }

  /**
   * Immediately puts the actor into the relaxed resting stance (even before Play).
   */
  applyRelaxedBase(): void {
    if (!this.boundActor) return;
    for (const [name, q] of this.relaxedBaseQuats.entries()) {
      const bone = this.boundActor.bones[name];
      if (bone) {
        bone.quaternion.copy(q);
        this.currentQuats.set(name, q.clone());
      }
    }
  }

  /**
   * Restores the original bind/rest pose quaternions.
   */
  resetToBindPose(): void {
    if (!this.boundActor) return;
    for (const [name, q] of this.restQuats.entries()) {
      const bone = this.boundActor.bones[name];
      if (bone) bone.quaternion.copy(q);
    }
  }

  /**
   * Updates natural breathing, weight shift, head motion, RMS-reactive speaking gestures,
   * and smoothly blended beat-driven action poses on top of the relaxed base stance.
   */
  update(elapsedSec: number, isSpeaking: boolean, rms: number, deltaSec = 1 / 60): void {
    const actor = this.boundActor;
    if (!actor) return;

    const dt = Math.max(0.001, Math.min(0.1, deltaSec > 0 ? deltaSec : elapsedSec - this.lastElapsedSec || 1 / 60));
    this.lastElapsedSec = elapsedSec;

    // Frame-rate-independent exponential smoothing (zero snapping between poses!)
    const poseAlpha = 1 - Math.exp(-5.2 * dt);
    const stepAlpha = 1 - Math.exp(-3.0 * dt);
    this.actionBlend += (this.actionTargetBlend - this.actionBlend) * poseAlpha;
    const pose = ACTION_POSES[this.currentAction];
    const actionT = Math.max(0, elapsedSec - this.actionStartedAt);

    // Stop stepping immediately if live root is already within minDist of step target
    if (this.currentAction === 'step_forward' && this.stepTargetWorld) {
      const liveDist = Math.hypot(
        this.stepTargetWorld.x - actor.root.position.x,
        this.stepTargetWorld.z - actor.root.position.z,
      );
      if (liveDist <= this.stepTargetWorld.minDist + 0.03) {
        this.persistentStepX = actor.root.position.x - this.anchorRootX;
        this.persistentStepZ = actor.root.position.z - this.anchorRootZ;
        this.currentStepX = this.persistentStepX;
        this.currentStepZ = this.persistentStepZ;
      }
    }

    // Persistent forward/backward XZ step using steady walk speed (~0.62 m/s) so legs finish a clear stride
    const remX = this.persistentStepX - this.currentStepX;
    const remZ = this.persistentStepZ - this.currentStepZ;
    const remainingDist = Math.hypot(remX, remZ);
    const maxStepDelta = 0.62 * dt;
    if (remainingDist <= maxStepDelta) {
      this.currentStepX = this.persistentStepX;
      this.currentStepZ = this.persistentStepZ;
    } else if (remainingDist > 0.0001) {
      this.currentStepX += (remX / remainingDist) * maxStepDelta;
      this.currentStepZ += (remZ / remainingDist) * maxStepDelta;
    }
    const targetLeanZ = pose.persistentStep ? 0 : (pose.stepZ ?? 0) * (this.actionTargetBlend > 0 ? 1 : 0);
    this.currentLeanZ += (targetLeanZ - this.currentLeanZ) * stepAlpha;
    if (remainingDist > 0.015) {
      actor.root.position.x = this.anchorRootX + this.currentStepX;
      actor.root.position.z = this.anchorRootZ + this.currentStepZ + (this.stepTargetWorld ? 0 : this.currentLeanZ);
    }

    // Biomechanical 8-phase gait cycle (double-peaked knee, ankle push-off, pelvic drop/twist, double bounce)
    const isStepping = remainingDist > 0.015;
    const stepDir = this.currentAction === 'step_back' ? -1 : 1;
    if (isStepping) {
      // ~0.95 full stride cycles per second at natural walking cadence
      this.walkPhase += dt * 1.15 * stepDir;
    }
    const walkAmp = isStepping ? Math.min(1, remainingDist / 0.14) : 0;
    const leftPhase = this.walkPhase;
    const rightPhase = this.walkPhase + 0.5; // Exact 180° opposite leg phase

    // VRM right-hand rule (+X = left): thigh forward is -X, knee bend back is +X, toes up is -X
    const leftThighRx = -sampleCyclicCurve(GAIT_HIP_KEYS, leftPhase) * walkAmp;
    const rightThighRx = -sampleCyclicCurve(GAIT_HIP_KEYS, rightPhase) * walkAmp;
    const leftKneeRx = sampleCyclicCurve(GAIT_KNEE_KEYS, leftPhase) * walkAmp;
    const rightKneeRx = sampleCyclicCurve(GAIT_KNEE_KEYS, rightPhase) * walkAmp;
    const leftFootRx = -sampleCyclicCurve(GAIT_ANKLE_KEYS, leftPhase) * walkAmp;
    const rightFootRx = -sampleCyclicCurve(GAIT_ANKLE_KEYS, rightPhase) * walkAmp;

    const strideSin = Math.sin(this.walkPhase * Math.PI * 2) * walkAmp;
    const stepArmSwing = strideSin * 0.34;
    const pelvisTwistY = -strideSin * 0.1;
    const pelvisDropZ = Math.sin(this.walkPhase * Math.PI * 2) * (4 * DEG) * walkAmp;
    // Double-bounce vertical CoM (lowest at double support 0% / 50%, highest at mid-stance 25% / 75%)
    const hipBobY = (0.5 - 0.5 * Math.cos(this.walkPhase * Math.PI * 4)) * 0.028 * walkAmp;
    actor.root.position.y = this.anchorRootY + hipBobY;

    const breathe = Math.sin(elapsedSec * 1.85);
    const sway = Math.sin(elapsedSec * 0.7);
    const talkGain = isSpeaking ? 0.45 + rms * 0.8 : 0;

    // Dynamic oscillation for lively actions (wave, nod, shake_head)
    const waveOsc = this.currentAction === 'wave' ? Math.sin(actionT * 6.5) * 0.3 : 0;
    const nodOsc = this.currentAction === 'nod' ? Math.sin(actionT * 4.8) * 0.18 : 0;
    const shakeOsc = this.currentAction === 'shake_head' ? Math.sin(actionT * 5.6) * 0.24 : 0;
    const targetWeight = this.actionTargetBlend > 0 ? 1 : 0;

    const applySmoothedEuler = (
      name: CanonicalBoneName,
      rx: number,
      ry: number,
      rz: number,
      actionTuple?: [number, number, number],
      extraRx = 0,
      extraRy = 0,
      extraRz = 0,
    ) => {
      const bone = actor.bones[name];
      const base = this.relaxedBaseQuats.get(name) ?? this.restQuats.get(name);
      if (!bone || !base) return;

      const ax = (actionTuple?.[0] ?? 0) * targetWeight + extraRx;
      const ay = (actionTuple?.[1] ?? 0) * targetWeight + extraRy;
      const az = (actionTuple?.[2] ?? 0) * targetWeight + extraRz;
      const offset = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx + ax, ry + ay, rz + az));
      const targetQuat = actor.isNativeVrm
        ? offset.clone().multiply(base)
        : base.clone().multiply(offset);

      let cur = this.currentQuats.get(name);
      if (!cur) {
        cur = bone.quaternion.clone();
        this.currentQuats.set(name, cur);
      }
      cur.slerp(targetQuat, poseAlpha);
      bone.quaternion.copy(cur);
    };

    // Subtle chest breathing & shoulder rise + pelvis twist/drop during steps + action lean
    applySmoothedEuler('Hips', 0, pelvisTwistY, pelvisDropZ);
    applySmoothedEuler('Chest', breathe * 0.024, sway * 0.022 - pelvisTwistY * 0.6, 0, pose.chest);
    applySmoothedEuler('Spine', breathe * 0.012, sway * 0.018, sway * 0.012, pose.spine);

    // Expressive head idle + speaking nods + action head direction
    const talkNod = isSpeaking ? rms * 0.1 + Math.sin(elapsedSec * 3.1) * 0.032 : 0;
    applySmoothedEuler(
      'Head',
      Math.sin(elapsedSec * 1.15) * 0.03 + talkNod,
      Math.sin(elapsedSec * 0.58) * 0.06,
      Math.sin(elapsedSec * 0.43) * 0.022,
      pose.head,
      nodOsc * targetWeight,
      shakeOsc * targetWeight,
      0,
    );

    // Natural relaxed arms + expressive talking gestures + walking swing + action poses
    const leftGesture = talkGain * Math.sin(elapsedSec * 2.6) * 0.16;
    const rightGesture = talkGain * Math.cos(elapsedSec * 2.2 + 0.7) * 0.15;
    applySmoothedEuler(
      'LeftArm',
      -leftGesture * 0.75 + stepArmSwing,
      0,
      breathe * 0.02 + leftGesture * 0.35,
      pose.leftArm,
    );
    applySmoothedEuler(
      'RightArm',
      -rightGesture * 0.75 - stepArmSwing,
      0,
      -breathe * 0.02 - rightGesture * 0.35,
      pose.rightArm,
    );
    // Natural alternating leg stride & ankle flex while stepping (smoothly settles back to standing)
    applySmoothedEuler('LeftUpLeg', leftThighRx, 0, 0);
    applySmoothedEuler('RightUpLeg', rightThighRx, 0, 0);
    applySmoothedEuler('LeftLeg', leftKneeRx, 0, 0);
    applySmoothedEuler('RightLeg', rightKneeRx, 0, 0);
    applySmoothedEuler('LeftFoot', leftFootRx, 0, 0);
    applySmoothedEuler('RightFoot', rightFootRx, 0, 0);
    // Elbow hinge bend on Y-axis (left negative Y, right positive Y bends forward in VRM space)
    applySmoothedEuler(
      'LeftForeArm',
      0,
      -talkGain * 0.28 - Math.abs(leftGesture) * 0.55,
      0,
      pose.leftForeArm,
    );
    applySmoothedEuler(
      'RightForeArm',
      0,
      talkGain * 0.26 + Math.abs(rightGesture) * 0.55,
      0,
      pose.rightForeArm,
      0,
      0,
      waveOsc * targetWeight,
    );

    // Keep palms naturally facing inward toward the body's sides (unless waving/shrugging/reaching)
    const openPalms =
      this.currentAction === 'wave' ||
      this.currentAction === 'shrug' ||
      this.currentAction === 'reach_out';
    const palmTwist = openPalms ? 0.0 : 0.38;
    applySmoothedEuler('LeftHand', -palmTwist, 0, 0);
    applySmoothedEuler('RightHand', -palmTwist, 0, 0);

    // Palm-to-target CCD IK for self-contact poses ("hand on chest", "hand on chin")
    if (this.actionTargetBlend > 0 && (this.currentAction === 'shy_chest' || this.currentAction === 'think')) {
      this.applySelfContactArmIK(actor, this.currentAction, this.actionBlend);
    }

    // Natural relaxed finger curl (never flat/rigid straight fingers)
    this.updateFingerCurl(actor, elapsedSec, isSpeaking, rms, poseAlpha);
  }

  /**
   * Public world-space CCD IK helper pulling a single actor's right palm (`RightHand`)
   * directly onto an arbitrary world-space target (used for paired handshakes so both
   * palms genuinely meet and shake up and down together).
   */
  static solveRightHandToWorldTarget(
    actor: ActorRig,
    target: THREE.Vector3,
    weight = 1,
  ): void {
    const upper = actor.bones.RightArm;
    const lower = actor.bones.RightForeArm;
    const hand = actor.bones.RightHand;
    if (!upper || !lower || !hand) return;
    const blend = Math.max(0, Math.min(1, weight));
    if (blend < 0.02) return;

    actor.root.updateMatrixWorld(true);

    // Keep IK target outside the actor's own torso cylinder so the arm never cuts through the body
    const safeTarget = target.clone();
    const chest = actor.bones.Chest ?? actor.bones.Spine;
    const hips = actor.bones.Hips;
    if (chest) {
      const torsoCenter = new THREE.Vector3();
      chest.getWorldPosition(torsoCenter);
      if (hips) {
        const hp = new THREE.Vector3();
        hips.getWorldPosition(hp);
        torsoCenter.lerp(hp, 0.3);
      }
      const dx = safeTarget.x - torsoCenter.x;
      const dz = safeTarget.z - torsoCenter.z;
      const horizDist = Math.hypot(dx, dz);
      const minTorsoRadius = 0.17;
      if (horizDist < minTorsoRadius && safeTarget.y > (hips ? hips.getWorldPosition(new THREE.Vector3()).y - 0.05 : 0.7)) {
        if (horizDist > 0.001) {
          safeTarget.x = torsoCenter.x + (dx / horizDist) * minTorsoRadius;
          safeTarget.z = torsoCenter.z + (dz / horizDist) * minTorsoRadius;
        } else {
          // Push directly out along actor forward (+Z rotated by root yaw)
          const fwd = new THREE.Vector3(
            Math.sin(actor.root.rotation.y),
            0,
            Math.cos(actor.root.rotation.y),
          );
          safeTarget.addScaledVector(fwd, minTorsoRadius);
        }
      }
    }

    const jointPos = new THREE.Vector3();
    const effPos = new THREE.Vector3();
    const toEff = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const parentWorldQ = new THREE.Quaternion();
    const boneWorldQ = new THREE.Quaternion();
    const deltaQ = new THREE.Quaternion();

    const chain: THREE.Bone[] = [lower, upper];
    for (let iter = 0; iter < 8; iter += 1) {
      for (const joint of chain) {
        if (!joint.parent) continue;
        joint.getWorldPosition(jointPos);
        hand.getWorldPosition(effPos);
        toEff.subVectors(effPos, jointPos);
        toTarget.subVectors(safeTarget, jointPos);
        if (toEff.lengthSq() < 1e-6 || toTarget.lengthSq() < 1e-6) continue;
        toEff.normalize();
        toTarget.normalize();
        deltaQ.setFromUnitVectors(toEff, toTarget);
        const partial = new THREE.Quaternion().slerp(deltaQ, 0.45 * blend);

        joint.parent.getWorldQuaternion(parentWorldQ);
        joint.getWorldQuaternion(boneWorldQ);
        const nextWorldQ = partial.multiply(boneWorldQ);
        const nextLocalQ = parentWorldQ.invert().multiply(nextWorldQ);
        joint.quaternion.copy(nextLocalQ);

        // Enforce anatomical socket limits after every IK step so shoulders never dislocate
        const maxAngle = joint === upper ? 1.55 : 1.9;
        const identity = new THREE.Quaternion();
        if (joint.quaternion.angleTo(identity) > maxAngle) {
          joint.quaternion.slerp(identity, 1 - maxAngle / joint.quaternion.angleTo(identity));
        }
        joint.updateMatrixWorld(true);
      }
    }

    // Post-IK guard: if the elbow bent inside the torso cylinder, swing RightArm slightly outward
    if (chest) {
      const torsoCenter = new THREE.Vector3();
      chest.getWorldPosition(torsoCenter);
      const elbowPos = new THREE.Vector3();
      lower.getWorldPosition(elbowPos);
      const edx = elbowPos.x - torsoCenter.x;
      const edz = elbowPos.z - torsoCenter.z;
      const eDist = Math.hypot(edx, edz);
      if (eDist < 0.145) {
        const rightDir = new THREE.Vector3(
          -Math.cos(actor.root.rotation.y),
          0,
          Math.sin(actor.root.rotation.y),
        );
        const outTarget = elbowPos.addScaledVector(rightDir, 0.16 - eDist);
        if (upper.parent) {
          upper.getWorldPosition(jointPos);
          lower.getWorldPosition(effPos);
          toEff.subVectors(effPos, jointPos).normalize();
          toTarget.subVectors(outTarget, jointPos).normalize();
          deltaQ.setFromUnitVectors(toEff, toTarget);
          upper.parent.getWorldQuaternion(parentWorldQ);
          upper.getWorldQuaternion(boneWorldQ);
          upper.quaternion.copy(parentWorldQ.invert().multiply(deltaQ.multiply(boneWorldQ)));
          upper.updateMatrixWorld(true);
        }
      }
    }
  }

  /**
   * Mandatory post-pose / post-IK self-collision constraint for BOTH arms (`Left` and `Right`).
   * Guarantees neither elbow nor wrist/palm can ever clip inside the actor's own torso
   * cylinder — regardless of whether the pose came from `ProceduralPoseController`,
   * `applySelfContactArmIK`, `handshake`, or `PairedInteractionController`.
   */
  static enforceTorsoSelfCollision(
    actor: ActorRig,
    options: { allowFullBodyOrientation?: boolean } = {},
  ): void {
    const chest = actor.bones.Chest ?? actor.bones.Spine;
    const hips = actor.bones.Hips;
    if (!chest) return;

    actor.root.updateMatrixWorld(true);
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const torsoRadius = 0.165 * scale;
    const elbowRadius = 0.15 * scale;

    const chestPos = new THREE.Vector3();
    chest.getWorldPosition(chestPos);
    const hipsPos = new THREE.Vector3();
    if (hips) {
      hips.getWorldPosition(hipsPos);
    } else {
      hipsPos.copy(chestPos).setY(chestPos.y - 0.35 * scale);
    }
    const minY = hipsPos.y - 0.06 * scale;
    const maxY = chestPos.y + 0.18 * scale;

    const fwdX = Math.sin(actor.root.rotation.y);
    const fwdZ = Math.cos(actor.root.rotation.y);
    const leftX = Math.cos(actor.root.rotation.y);
    const leftZ = -Math.sin(actor.root.rotation.y);

    const jointPos = new THREE.Vector3();
    const effPos = new THREE.Vector3();
    const torsoPt = new THREE.Vector3();
    const target = new THREE.Vector3();
    const toEff = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const parentWorldQ = new THREE.Quaternion();
    const boneWorldQ = new THREE.Quaternion();
    const deltaQ = new THREE.Quaternion();

    const aimToward = (joint: THREE.Bone, eff: THREE.Bone, dest: THREE.Vector3, weight = 0.9) => {
      if (!joint.parent) return;
      joint.getWorldPosition(jointPos);
      eff.getWorldPosition(effPos);
      toEff.subVectors(effPos, jointPos);
      toTarget.subVectors(dest, jointPos);
      if (toEff.lengthSq() < 1e-6 || toTarget.lengthSq() < 1e-6) return;
      toEff.normalize();
      toTarget.normalize();
      deltaQ.setFromUnitVectors(toEff, toTarget);
      const partial = new THREE.Quaternion().slerp(deltaQ, weight);
      joint.parent.getWorldQuaternion(parentWorldQ);
      joint.getWorldQuaternion(boneWorldQ);
      joint.quaternion.copy(parentWorldQ.invert().multiply(partial.multiply(boneWorldQ)));
      joint.updateMatrixWorld(true);
    };

    const enforceSide = (
      upper: THREE.Bone | undefined,
      lower: THREE.Bone | undefined,
      hand: THREE.Bone | undefined,
      sideSign: number, // +1 for Left, -1 for Right
    ) => {
      if (!upper || !lower) return;

      // 1) Guard elbow (`lower`) against torso capsule
      lower.getWorldPosition(effPos);
      if (effPos.y >= minY && effPos.y <= maxY) {
        const t = Math.max(0, Math.min(1, (effPos.y - hipsPos.y) / Math.max(0.05, chestPos.y - hipsPos.y)));
        torsoPt.lerpVectors(hipsPos, chestPos, t);
        const dx = effPos.x - torsoPt.x;
        const dz = effPos.z - torsoPt.z;
        const d = Math.hypot(dx, dz);
        if (d < elbowRadius) {
          const pushX = d > 0.01 ? dx / d : sideSign * leftX * 0.7 + fwdX * 0.7;
          const pushZ = d > 0.01 ? dz / d : sideSign * leftZ * 0.7 + fwdZ * 0.7;
          target.set(
            torsoPt.x + pushX * (elbowRadius + 0.02),
            effPos.y,
            torsoPt.z + pushZ * (elbowRadius + 0.02),
          );
          aimToward(upper, lower, target, 0.95);
        }
      }

      // 2) Guard wrist/palm (`hand`) against torso capsule
      if (hand) {
        hand.getWorldPosition(effPos);
        if (effPos.y >= minY && effPos.y <= maxY) {
          const t = Math.max(0, Math.min(1, (effPos.y - hipsPos.y) / Math.max(0.05, chestPos.y - hipsPos.y)));
          torsoPt.lerpVectors(hipsPos, chestPos, t);
          const dx = effPos.x - torsoPt.x;
          const dz = effPos.z - torsoPt.z;
          const d = Math.hypot(dx, dz);
          if (d < torsoRadius) {
            // Bias pushed-out wrist forward (+Z) and slightly to the arm's own side so it wraps cleanly outside
            let pushX = dx;
            let pushZ = dz;
            if (d < 0.015) {
              pushX = fwdX * 0.85 + sideSign * leftX * 0.5;
              pushZ = fwdZ * 0.85 + sideSign * leftZ * 0.5;
            } else {
              pushX = (dx / d) * 0.7 + fwdX * 0.3;
              pushZ = (dz / d) * 0.7 + fwdZ * 0.3;
            }
            const plen = Math.hypot(pushX, pushZ) || 1;
            target.set(
              torsoPt.x + (pushX / plen) * (torsoRadius + 0.025),
              effPos.y,
              torsoPt.z + (pushZ / plen) * (torsoRadius + 0.025),
            );
            aimToward(lower, hand, target, 0.95);
          }
        }
      }
    };

    enforceSide(actor.bones.LeftArm, actor.bones.LeftForeArm, actor.bones.LeftHand, 1);
    enforceSide(actor.bones.RightArm, actor.bones.RightForeArm, actor.bones.RightHand, -1);

    // Full-body anatomical joint-limit clamps (every major joint in the rig)
    ProceduralPoseController.clampAllJointLimits(actor, options);
  }

  /**
   * Enforces realistic human range-of-motion (ROM) limits across every major body joint
   * (`Hips`, `Spine`, `Chest`, `Neck`, `Head`, shoulders/arms, elbows, wrists/hands,
   * thighs, knees, and ankles/feet) so no action or IK pass can ever bend a joint unnaturally.
   */
  static clampAllJointLimits(
    actor: ActorRig,
    options: { allowFullBodyOrientation?: boolean } = {},
  ): void {
    const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
    const invRest = new THREE.Quaternion();
    const deltaQ = new THREE.Quaternion();
    const b = actor.bones;
    const { restQuats, signs } = calibrateRig(actor);

    // Clamp relative to each bone's calibrated rest quaternion so non-VRM GLB rigs
    // (Mixamo, Humanoit, MPFB2, Unreal) with non-identity bind rotations are never twisted.
    const clampAxis = (
      boneName: CanonicalBoneName,
      bone: THREE.Bone | undefined,
      rx: [number, number],
      ry: [number, number],
      rz: [number, number],
    ) => {
      if (!bone) return;
      const restQ = restQuats.get(boneName);
      if (restQ) {
        invRest.copy(restQ).invert();
        deltaQ.copy(invRest).multiply(bone.quaternion);
      } else {
        deltaQ.copy(bone.quaternion);
      }
      tmpEuler.setFromQuaternion(deltaQ, 'XYZ');
      const cx = Math.max(rx[0], Math.min(rx[1], tmpEuler.x));
      const cy = Math.max(ry[0], Math.min(ry[1], tmpEuler.y));
      const cz = Math.max(rz[0], Math.min(rz[1], tmpEuler.z));
      if (cx !== tmpEuler.x || cy !== tmpEuler.y || cz !== tmpEuler.z) {
        tmpEuler.set(cx, cy, cz, 'XYZ');
        deltaQ.setFromEuler(tmpEuler);
        if (restQ) {
          bone.quaternion.copy(restQ).multiply(deltaQ).normalize();
        } else {
          bone.quaternion.copy(deltaQ);
        }
      }
    };

    // Core torso & head (skip Hips pitch/roll clamp when lying prone/supine/side-lying)
    if (!options.allowFullBodyOrientation) {
      clampAxis('Hips', b.Hips, [-0.35, 0.35], [-0.45, 0.45], [-0.22, 0.22]);
    }
    clampAxis('Spine', b.Spine, signs.spineFwdX === -1 ? [-0.38, 0.55] : [-0.55, 0.38], [-0.45, 0.45], [-0.28, 0.28]);
    clampAxis('Chest', b.Chest, signs.chestFwdX === -1 ? [-0.36, 0.45] : [-0.45, 0.36], [-0.45, 0.45], [-0.25, 0.25]);
    clampAxis('Neck', b.Neck, [-0.42, 0.42], [-0.65, 0.65], [-0.3, 0.3]);
    clampAxis('Head', b.Head, [-0.48, 0.55], [-1.05, 1.05], [-0.42, 0.42]);

    // Shoulders / upper arms (allow full natural reach up toward taller partner's cheek/head)
    clampAxis('LeftArm', b.LeftArm, [-1.75, 1.75], [-1.55, 1.55], [-1.75, 1.75]);
    clampAxis('RightArm', b.RightArm, [-1.75, 1.75], [-1.55, 1.55], [-1.75, 1.75]);

    // Elbows (strictly 1-DOF hinge on Y using per-rig probed flexion sign, relative to rest pose).
    // Use 'YXZ' Euler order so the hinge axis Y is extracted FIRST, eliminating
    // XYZ gimbal wrap when deep hug bends exceed 90° (1.57 rad)!
    const clampElbowYXZ = (
      boneName: CanonicalBoneName,
      bone: THREE.Bone | undefined,
      ry: [number, number],
    ) => {
      if (!bone) return;
      const restQ = restQuats.get(boneName);
      if (restQ) {
        invRest.copy(restQ).invert();
        deltaQ.copy(invRest).multiply(bone.quaternion);
      } else {
        deltaQ.copy(bone.quaternion);
      }
      tmpEuler.setFromQuaternion(deltaQ, 'YXZ');
      const cx = Math.max(-0.55, Math.min(0.55, tmpEuler.x));
      const cy = Math.max(ry[0], Math.min(ry[1], tmpEuler.y));
      const cz = Math.max(-0.85, Math.min(0.85, tmpEuler.z));
      if (cx !== tmpEuler.x || cy !== tmpEuler.y || cz !== tmpEuler.z) {
        tmpEuler.set(cx, cy, cz, 'YXZ');
        deltaQ.setFromEuler(tmpEuler);
        if (restQ) {
          bone.quaternion.copy(restQ).multiply(deltaQ).normalize();
        } else {
          bone.quaternion.copy(deltaQ);
        }
      }
    };
    clampElbowYXZ(
      'LeftForeArm',
      b.LeftForeArm,
      signs.leftElbowBendY === -1 ? [-2.25, 0.15] : [-0.15, 2.25],
    );
    clampElbowYXZ(
      'RightForeArm',
      b.RightForeArm,
      signs.rightElbowBendY === 1 ? [-0.15, 2.25] : [-2.25, 0.15],
    );

    // Wrists / hands (prevent impossible palm flips/twists)
    clampAxis('LeftHand', b.LeftHand, [-0.75, 0.75], [-0.55, 0.55], [-0.45, 0.45]);
    clampAxis('RightHand', b.RightHand, [-0.75, 0.75], [-0.55, 0.55], [-0.45, 0.45]);

    // Legs / hips (thigh — calibrated per rig so forward flexion always works on VRM 0.x & 1.0)
    clampAxis(
      'LeftUpLeg',
      b.LeftUpLeg,
      signs.leftThighFwdX === -1 ? [-1.65, 0.55] : [-0.55, 1.65],
      [-0.55, 0.55],
      [-0.45, 0.45],
    );
    clampAxis(
      'RightUpLeg',
      b.RightUpLeg,
      signs.rightThighFwdX === -1 ? [-1.65, 0.55] : [-0.55, 1.65],
      [-0.55, 0.55],
      [-0.45, 0.45],
    );

    // Knees (strictly one-way backward hinge using per-rig probed flexion sign!)
    clampAxis(
      'LeftLeg',
      b.LeftLeg,
      signs.leftKneeBackX === 1 ? [0.0, 2.05] : [-2.05, 0.0],
      [-0.15, 0.15],
      [-0.08, 0.08],
    );
    clampAxis(
      'RightLeg',
      b.RightLeg,
      signs.rightKneeBackX === 1 ? [0.0, 2.05] : [-2.05, 0.0],
      [-0.15, 0.15],
      [-0.08, 0.08],
    );

    // Ankles / feet
    clampAxis('LeftFoot', b.LeftFoot, [-0.55, 0.65], [-0.28, 0.28], [-0.25, 0.25]);
    clampAxis('RightFoot', b.RightFoot, [-0.55, 0.65], [-0.28, 0.28], [-0.25, 0.25]);
  }

  /**
   * World-space CCD IK solver pulling the right palm (`RightHand`) directly onto
   * the actor's chest (`shy_chest`) or chin (`think`), automatically adapting to
   * any VRM height, shoulder width, chest size, or arm length.
   */
  private applySelfContactArmIK(
    actor: ActorRig,
    action: 'shy_chest' | 'think',
    weight: number,
  ): void {
    const upper = actor.bones.RightArm;
    const lower = actor.bones.RightForeArm;
    const hand = actor.bones.RightHand;
    const chest = actor.bones.Chest ?? actor.bones.Spine;
    const head = actor.bones.Head;
    if (!upper || !lower || !hand || (!chest && !head)) return;

    const blend = Math.max(0, Math.min(1, weight));
    if (blend < 0.02) return;

    actor.root.updateMatrixWorld(true);

    // Compute character forward vector (+Z rotated by root world yaw)
    const rootQuat = new THREE.Quaternion();
    actor.root.getWorldQuaternion(rootQuat);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rootQuat).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(rootQuat).normalize();

    const target = new THREE.Vector3();
    if (action === 'shy_chest' && chest) {
      chest.getWorldPosition(target);
      target
        .addScaledVector(forward, 0.145)
        .addScaledVector(up, 0.05)
        .addScaledVector(left, 0.03);
    } else if (action === 'think' && head) {
      head.getWorldPosition(target);
      target
        .addScaledVector(forward, 0.125)
        .addScaledVector(up, -0.055)
        .addScaledVector(left, -0.015);
    } else {
      return;
    }

    const jointPos = new THREE.Vector3();
    const effPos = new THREE.Vector3();
    const toEff = new THREE.Vector3();
    const toTarget = new THREE.Vector3();
    const parentWorldQ = new THREE.Quaternion();
    const boneWorldQ = new THREE.Quaternion();
    const deltaQ = new THREE.Quaternion();

    const chain: THREE.Bone[] = [lower, upper];
    for (let iter = 0; iter < 5; iter += 1) {
      for (const joint of chain) {
        if (!joint.parent) continue;
        joint.getWorldPosition(jointPos);
        hand.getWorldPosition(effPos);
        toEff.subVectors(effPos, jointPos);
        toTarget.subVectors(target, jointPos);
        if (toEff.lengthSq() < 1e-6 || toTarget.lengthSq() < 1e-6) continue;
        toEff.normalize();
        toTarget.normalize();
        deltaQ.setFromUnitVectors(toEff, toTarget);
        const partial = new THREE.Quaternion().slerp(deltaQ, 0.58 * blend);

        joint.parent.getWorldQuaternion(parentWorldQ);
        joint.getWorldQuaternion(boneWorldQ);
        const nextWorldQ = partial.multiply(boneWorldQ);
        const nextLocalQ = parentWorldQ.invert().multiply(nextWorldQ);
        joint.quaternion.copy(nextLocalQ);
        joint.updateMatrixWorld(true);
      }
    }
  }

  /**
   * Drives natural resting, speaking, and pose-aware finger curl across VRM finger chains.
   */
  private updateFingerCurl(
    actor: ActorRig,
    elapsedSec: number,
    isSpeaking: boolean,
    rms: number,
    alpha: number,
  ): void {
    const fingers = actor.fingerBones;
    if (!fingers) return;

    const baseCurl =
      this.currentAction === 'tense_angry'
        ? 1.05
        : this.currentAction === 'wave' || this.currentAction === 'reach_out'
          ? 0.08
          : this.currentAction === 'shy_chest'
            ? 0.14
            : this.currentAction === 'shrug'
              ? 0.18
              : 0.28;
    const talkFlex = isSpeaking ? Math.sin(elapsedSec * 4.2) * 0.06 + rms * 0.08 : 0;

    const applySide = (list: Array<{ name: string; bone: THREE.Bone }>, sideSign: number) => {
      for (const { name, bone } of list) {
        // Progressive natural curl from index -> little finger (and subtle thumb curve)
        let factor = 1.0;
        if (/Index/i.test(name)) factor = 0.72;
        else if (/Middle/i.test(name)) factor = 0.95;
        else if (/Ring/i.test(name)) factor = 1.15;
        else if (/Little/i.test(name)) factor = 1.32;
        else if (/Thumb/i.test(name)) factor = 0.45;

        const isProximal = /Proximal|Metacarpal/i.test(name);
        const segmentScale = isProximal ? 1.0 : 0.78;
        const target = Math.max(0.04, Math.min(1.35, (baseCurl + talkFlex) * factor * segmentScale));

        const prev = this.fingerCurlState.get(name) ?? target;
        const next = prev + (target - prev) * alpha;
        this.fingerCurlState.set(name, next);

        if (/Thumb/i.test(name)) {
          bone.quaternion.setFromEuler(new THREE.Euler(0, sideSign * next * 0.65, sideSign * next * 0.35));
        } else {
          // VRM normalized fingers curl inward around Z (left negative Z, right positive Z)
          bone.quaternion.setFromEuler(new THREE.Euler(0, 0, -sideSign * next));
        }
      }
    };

    applySide(fingers.left, 1);
    applySide(fingers.right, -1);
  }
}
