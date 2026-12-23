import * as THREE from 'three';
import type { ActorRig, CanonicalBoneName } from '../types/actor';

const BONE_DOWN = new THREE.Vector3(0, -1, 0);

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
}

const ACTION_POSES: Record<ProceduralActionPose, PoseOffsets> = {
  neutral: {},
  wave: {
    rightArm: [-1.15, 0.25, -0.85],
    rightForeArm: [-0.9, 0.2, 0.3],
    head: [-0.04, -0.1, 0.08],
    chest: [0, -0.08, 0.04],
  },
  shy_chest: {
    rightArm: [-0.55, 0.4, 0.25],
    rightForeArm: [-1.35, -0.35, 0],
    leftArm: [-0.18, 0, 0.12],
    head: [0.12, -0.14, 0.08],
    chest: [0.06, -0.06, 0],
  },
  look_away: {
    head: [0.04, 0.42, -0.06],
    chest: [0, 0.14, 0],
    spine: [0, 0.06, 0],
  },
  shrug: {
    leftArm: [-0.25, 0, 0.32],
    rightArm: [-0.25, 0, -0.32],
    leftForeArm: [-0.95, 0.35, 0.15],
    rightForeArm: [-0.95, -0.35, -0.15],
    head: [0.06, 0, 0.12],
  },
  nod: {
    head: [0.18, 0, 0],
    chest: [0.05, 0, 0],
  },
  shake_head: {
    head: [0, 0.26, 0],
  },
  think: {
    rightArm: [-0.72, 0.3, 0.22],
    rightForeArm: [-1.55, -0.25, 0.12],
    leftArm: [-0.28, 0, -0.18],
    leftForeArm: [-0.9, 0.4, 0],
    head: [-0.08, -0.12, 0.09],
  },
  cross_arms: {
    leftArm: [-0.45, -0.35, -0.18],
    rightArm: [-0.48, 0.35, 0.18],
    leftForeArm: [-1.25, -0.45, 0],
    rightForeArm: [-1.25, 0.45, 0],
    chest: [-0.04, 0, 0],
  },
  reach_out: {
    rightArm: [-0.88, 0.12, -0.12],
    rightForeArm: [-0.28, 0, 0],
    chest: [0.12, -0.06, 0],
    spine: [0.08, 0, 0],
    head: [-0.06, 0, 0],
  },
  lean_in: {
    spine: [0.14, 0, 0],
    chest: [0.1, 0, 0],
    head: [-0.14, 0.04, 0.04],
    leftArm: [-0.18, 0, 0.08],
    rightArm: [-0.18, 0, -0.08],
  },
  slump_sad: {
    spine: [0.12, 0, 0],
    chest: [0.14, 0, 0],
    head: [0.22, -0.06, 0.06],
    leftArm: [0.08, 0, 0.08],
    rightArm: [0.08, 0, -0.08],
  },
  tense_angry: {
    chest: [-0.06, 0, 0],
    head: [0.08, 0, -0.04],
    leftArm: [-0.18, 0, 0.18],
    rightArm: [-0.18, 0, -0.18],
    leftForeArm: [-0.75, 0, 0],
    rightForeArm: [-0.75, 0, 0],
  },
};

export function inferActionPoseFromBeat(text: string, emotion?: string): ProceduralActionPose {
  const s = `${text} ${emotion ?? ''}`.toLowerCase();
  if (/\b(wave\w*|hello|hey there|greet\w*)\b/.test(s)) return 'wave';
  if (/\b(shrug\w*|i don't know|maybe|who knows)\b/.test(s)) return 'shrug';
  if (/\b(nod\w*|agree\w*|understood|okay)\b/.test(s)) return 'nod';
  if (/\b(shake\w*\s+(?:her|his|their)?\s*head|no way|refus\w*)\b/.test(s)) return 'shake_head';
  if (/\b(look\w*\s+away|glanc\w*\s+aside|avert\w*|turn\w*\s+away)\b/.test(s)) return 'look_away';
  if (/\b(blush\w*|shy|heart|chest|embarrass\w*|fluster\w*|hand\s+over\s+her\s+chest|vulnerable)\b/.test(s)) {
    return 'shy_chest';
  }
  if (/\b(cross\w*\s+arms|fold\w*\s+arms|guarded|suspicious|annoyed)\b/.test(s)) return 'cross_arms';
  if (/\b(think\w*|wonder\w*|chin|ponder\w*|paus\w*|consider\w*)\b/.test(s)) return 'think';
  if (/\b(reach\w*|offer\w*|hand\s+out|touch\w*|take\s+my\s+hand|hold\w*)\b/.test(s)) return 'reach_out';
  if (/\b(lean\w*\s+in|lean\w*\s+forward|whisper\w*|closer|step\w*\s+closer)\b/.test(s)) return 'lean_in';
  if (/\b(sad|slump\w*|sigh\w*|downcast|sorry|tears|lonely|hurt)\b/.test(s)) return 'slump_sad';
  if (/\b(angry|furious|tense|glar\w*|clench\w*|shout\w*|snarl\w*)\b/.test(s)) return 'tense_angry';
  return 'neutral';
}

export class ProceduralPoseController {
  private readonly restQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private readonly relaxedBaseQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private boundActor: ActorRig | null = null;
  private currentAction: ProceduralActionPose = 'neutral';
  private actionBlend = 0;
  private actionTargetBlend = 0;
  private actionStartedAt = 0;
  private lastElapsedSec = 0;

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
    this.currentAction = pose;
    this.actionTargetBlend = pose === 'neutral' ? 0 : 1;
    this.actionStartedAt = this.lastElapsedSec;
  }

  getActionPose(): ProceduralActionPose {
    return this.currentAction;
  }

  getActionBlend(): number {
    return this.actionBlend;
  }

  bind(actor: ActorRig): void {
    this.restQuats.clear();
    this.relaxedBaseQuats.clear();
    this.boundActor = actor;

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
      if (bone) bone.quaternion.copy(q);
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
  update(elapsedSec: number, isSpeaking: boolean, rms: number): void {
    const actor = this.boundActor;
    if (!actor) return;

    this.lastElapsedSec = elapsedSec;
    // Smoothly & responsively ramp action pose blend toward target
    this.actionBlend += (this.actionTargetBlend - this.actionBlend) * 0.22;
    const w = this.actionBlend;
    const pose = ACTION_POSES[this.currentAction];
    const actionT = Math.max(0, elapsedSec - this.actionStartedAt);

    const breathe = Math.sin(elapsedSec * 1.85);
    const sway = Math.sin(elapsedSec * 0.7);
    const talkGain = isSpeaking ? 0.45 + rms * 0.8 : 0;

    // Dynamic oscillation for lively actions (wave, nod, shake_head)
    const waveOsc = this.currentAction === 'wave' ? Math.sin(actionT * 8.0) * 0.34 : 0;
    const nodOsc = this.currentAction === 'nod' ? Math.sin(actionT * 5.6) * 0.18 : 0;
    const shakeOsc = this.currentAction === 'shake_head' ? Math.sin(actionT * 6.5) * 0.26 : 0;

    const applyAdditiveEuler = (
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
      const ax = (actionTuple?.[0] ?? 0) * w + extraRx;
      const ay = (actionTuple?.[1] ?? 0) * w + extraRy;
      const az = (actionTuple?.[2] ?? 0) * w + extraRz;
      const offset = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx + ax, ry + ay, rz + az));
      if (actor.isNativeVrm) {
        // VRM normalized bones align to canonical world axes; pre-multiply so action
        // offsets always swing in predictable character-space directions.
        bone.quaternion.copy(offset).multiply(base);
      } else {
        bone.quaternion.copy(base).multiply(offset);
      }
    };

    // Subtle chest breathing & shoulder rise + action lean
    applyAdditiveEuler('Chest', breathe * 0.024, sway * 0.022, 0, pose.chest);
    applyAdditiveEuler('Spine', breathe * 0.012, sway * 0.018, sway * 0.012, pose.spine);

    // Expressive head idle + speaking nods + action head direction
    const talkNod = isSpeaking ? rms * 0.1 + Math.sin(elapsedSec * 3.1) * 0.032 : 0;
    applyAdditiveEuler(
      'Head',
      Math.sin(elapsedSec * 1.15) * 0.03 + talkNod,
      Math.sin(elapsedSec * 0.58) * 0.06,
      Math.sin(elapsedSec * 0.43) * 0.022,
      pose.head,
      nodOsc * w,
      shakeOsc * w,
      0,
    );

    // Natural relaxed arms + expressive talking gestures + action poses
    const leftGesture = talkGain * Math.sin(elapsedSec * 2.6) * 0.16;
    const rightGesture = talkGain * Math.cos(elapsedSec * 2.2 + 0.7) * 0.15;
    applyAdditiveEuler(
      'LeftArm',
      -leftGesture * 0.75,
      0,
      breathe * 0.02 + leftGesture * 0.35,
      pose.leftArm,
    );
    applyAdditiveEuler(
      'RightArm',
      -rightGesture * 0.75,
      0,
      -breathe * 0.02 - rightGesture * 0.35,
      pose.rightArm,
    );
    applyAdditiveEuler(
      'LeftForeArm',
      -talkGain * 0.22 - Math.abs(leftGesture) * 0.45,
      0,
      0,
      pose.leftForeArm,
    );
    applyAdditiveEuler(
      'RightForeArm',
      -talkGain * 0.2 - Math.abs(rightGesture) * 0.45,
      0,
      0,
      pose.rightForeArm,
      0,
      0,
      waveOsc * w,
    );
  }
}
