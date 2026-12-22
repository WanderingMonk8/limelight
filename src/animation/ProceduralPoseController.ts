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
export class ProceduralPoseController {
  private readonly restQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private readonly relaxedBaseQuats = new Map<CanonicalBoneName, THREE.Quaternion>();
  private boundActor: ActorRig | null = null;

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

        if (dotDown < 0.72) {
          // Arm is raised (T-pose / wide A-pose) — gently lower toward body
          const targetDir = new THREE.Vector3(sideSign * 0.22, -0.96, 0.08).normalize();
          const relaxed = computeLocalDeltaTowardWorldDir(arm, fore, targetDir, 0.92);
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
   * Updates subtle procedural breathing, weight shift, head motion, and
   * RMS-reactive speaking gestures on top of the relaxed base pose.
   */
  update(elapsedSec: number, isSpeaking: boolean, rms: number): void {
    const actor = this.boundActor;
    if (!actor) return;

    const breathe = Math.sin(elapsedSec * 1.85);
    const sway = Math.sin(elapsedSec * 0.7);
    const talkGain = isSpeaking ? 0.35 + rms * 0.65 : 0;

    const applyAdditiveEuler = (
      name: CanonicalBoneName,
      rx: number,
      ry: number,
      rz: number,
    ) => {
      const bone = actor.bones[name];
      const base = this.relaxedBaseQuats.get(name) ?? this.restQuats.get(name);
      if (!bone || !base) return;
      const offset = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
      bone.quaternion.copy(base).multiply(offset);
    };

    // Subtle chest breathing & shoulder rise
    applyAdditiveEuler('Chest', breathe * 0.022, sway * 0.018, 0);
    applyAdditiveEuler('Spine', breathe * 0.01, sway * 0.015, sway * 0.01);

    // Gentle head idle + speaking nods
    const talkNod = isSpeaking ? rms * 0.085 + Math.sin(elapsedSec * 3.1) * 0.025 : 0;
    applyAdditiveEuler(
      'Head',
      Math.sin(elapsedSec * 1.15) * 0.028 + talkNod,
      Math.sin(elapsedSec * 0.58) * 0.055,
      Math.sin(elapsedSec * 0.43) * 0.018,
    );

    // Natural relaxed arms + subtle expressive talking gesture
    const leftGesture = talkGain * Math.sin(elapsedSec * 2.6) * 0.09;
    const rightGesture = talkGain * Math.cos(elapsedSec * 2.2 + 0.7) * 0.08;
    applyAdditiveEuler('LeftArm', -leftGesture * 0.7, 0, breathe * 0.018 + leftGesture * 0.35);
    applyAdditiveEuler('RightArm', -rightGesture * 0.7, 0, -breathe * 0.018 - rightGesture * 0.35);
    applyAdditiveEuler('LeftForeArm', -talkGain * 0.14 - Math.abs(leftGesture) * 0.4, 0, 0);
    applyAdditiveEuler('RightForeArm', -talkGain * 0.12 - Math.abs(rightGesture) * 0.4, 0, 0);
  }
}
