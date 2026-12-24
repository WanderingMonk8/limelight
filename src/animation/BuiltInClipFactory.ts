import * as THREE from 'three';
import type { ActorRig, CanonicalBoneName } from '../types/actor';

const DEG = Math.PI / 180;

/**
 * Generates real multi-keyframe `THREE.AnimationClip` assets directly on any
 * VRM / canonical humanoid rig — zero external downloads, zero user setup.
 * Imported `.vrma` clips or sidecar-generated clips automatically override these.
 */

export type EulerTuple = [number, number, number];

export interface BoneKeyframe {
  time: number;
  euler: EulerTuple;
}

export interface ClipSpec {
  name: string;
  duration: number;
  loop?: boolean;
  /** Bone tracks keyed by canonical bone name (relative to actor's relaxed/rest pose). */
  tracks: Partial<Record<CanonicalBoneName, BoneKeyframe[]>>;
}

function makeQuatTrack(
  boneName: string,
  restQuat: THREE.Quaternion,
  frames: BoneKeyframe[],
  preMultiply: boolean,
): THREE.QuaternionKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  const qOffset = new THREE.Quaternion();
  const qFinal = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');

  for (const f of frames) {
    times.push(f.time);
    euler.set(f.euler[0], f.euler[1], f.euler[2], 'XYZ');
    qOffset.setFromEuler(euler);
    if (preMultiply) {
      qFinal.copy(qOffset).multiply(restQuat);
    } else {
      qFinal.copy(restQuat).multiply(qOffset);
    }
    values.push(qFinal.x, qFinal.y, qFinal.z, qFinal.w);
  }

  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

/**
 * Compiles a `ClipSpec` into a real `THREE.AnimationClip` bound to the actor's actual bone names.
 */
export function compileClipSpecForActor(
  spec: ClipSpec,
  actor: ActorRig,
  relaxedBaseQuats?: Map<CanonicalBoneName, THREE.Quaternion>,
): THREE.AnimationClip | null {
  const tracks: THREE.KeyframeTrack[] = [];
  const preMultiply = Boolean(actor.isNativeVrm);

  for (const [canonical, frames] of Object.entries(spec.tracks) as Array<
    [CanonicalBoneName, BoneKeyframe[] | undefined]
  >) {
    if (!frames || frames.length === 0) continue;
    const bone = actor.bones[canonical];
    if (!bone || !bone.name) continue;
    const restQuat = relaxedBaseQuats?.get(canonical) ?? bone.quaternion.clone();
    tracks.push(makeQuatTrack(bone.name, restQuat, frames, preMultiply));
  }

  if (tracks.length === 0) return null;
  return new THREE.AnimationClip(spec.name, spec.duration, tracks);
}

function buildWalkSpec(name: string, reverse = false): ClipSpec {
  const dir = reverse ? -1 : 1;
  const hipKeys: Array<[number, number]> = [
    [0.0, 26], [0.12, 20], [0.3, 0], [0.5, -16], [0.62, -6], [0.73, 14], [0.87, 28], [1.0, 26],
  ];
  const kneeKeys: Array<[number, number]> = [
    [0.0, 3], [0.12, 18], [0.32, 4], [0.5, 16], [0.6, 38], [0.73, 62], [0.87, 28], [1.0, 3],
  ];
  const ankleKeys: Array<[number, number]> = [
    [0.0, 0], [0.08, -8], [0.32, 8], [0.52, -14], [0.6, -20], [0.73, -2], [0.87, 2], [1.0, 0],
  ];

  const sample = (keys: Array<[number, number]>, p: number): number => {
    const t = ((p % 1) + 1) % 1;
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
  };

  const duration = 0.95;
  const steps = 12;
  const leftUp: BoneKeyframe[] = [];
  const rightUp: BoneKeyframe[] = [];
  const leftKnee: BoneKeyframe[] = [];
  const rightKnee: BoneKeyframe[] = [];
  const leftFoot: BoneKeyframe[] = [];
  const rightFoot: BoneKeyframe[] = [];
  const hips: BoneKeyframe[] = [];
  const chest: BoneKeyframe[] = [];
  const leftArm: BoneKeyframe[] = [];
  const rightArm: BoneKeyframe[] = [];
  const leftFore: BoneKeyframe[] = [];
  const rightFore: BoneKeyframe[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const t = u * duration;
    const lp = reverse ? 1 - u : u;
    const rp = (lp + 0.5) % 1;
    const sin = Math.sin(u * Math.PI * 2) * dir;

    leftUp.push({ time: t, euler: [-sample(hipKeys, lp), 0, 0] });
    rightUp.push({ time: t, euler: [-sample(hipKeys, rp), 0, 0] });
    leftKnee.push({ time: t, euler: [sample(kneeKeys, lp), 0, 0] });
    rightKnee.push({ time: t, euler: [sample(kneeKeys, rp), 0, 0] });
    leftFoot.push({ time: t, euler: [-sample(ankleKeys, lp), 0, 0] });
    rightFoot.push({ time: t, euler: [-sample(ankleKeys, rp), 0, 0] });
    hips.push({ time: t, euler: [0, -sin * 0.1, sin * 0.06] });
    chest.push({ time: t, euler: [0.04 * dir, sin * 0.08, 0] });
    leftArm.push({ time: t, euler: [sin * 0.34, 0, 0.04] });
    rightArm.push({ time: t, euler: [-sin * 0.34, 0, -0.04] });
    leftFore.push({ time: t, euler: [0, -0.18 - Math.max(0, -sin) * 0.18, 0] });
    rightFore.push({ time: t, euler: [0, 0.18 + Math.max(0, sin) * 0.18, 0] });
  }

  return {
    name,
    duration,
    loop: true,
    tracks: {
      Hips: hips,
      Chest: chest,
      LeftUpLeg: leftUp,
      RightUpLeg: rightUp,
      LeftLeg: leftKnee,
      RightLeg: rightKnee,
      LeftFoot: leftFoot,
      RightFoot: rightFoot,
      LeftArm: leftArm,
      RightArm: rightArm,
      LeftForeArm: leftFore,
      RightForeArm: rightFore,
    },
  };
}

/**
 * Built-in core starter pack of 16 smooth multi-keyframe RP clips.
 */
export const BUILT_IN_CLIP_SPECS: Record<string, ClipSpec> = {
  idle: {
    name: 'idle',
    duration: 3.6,
    loop: true,
    tracks: {
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 1.8, euler: [0.025, 0.02, 0] },
        { time: 3.6, euler: [0, 0, 0] },
      ],
      Spine: [
        { time: 0, euler: [0, 0, 0] },
        { time: 1.8, euler: [0.012, -0.015, 0.012] },
        { time: 3.6, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 1.2, euler: [0.02, 0.04, 0.015] },
        { time: 2.4, euler: [-0.015, -0.035, -0.012] },
        { time: 3.6, euler: [0, 0, 0] },
      ],
    },
  },
  walk: buildWalkSpec('walk', false),
  step_forward: buildWalkSpec('step_forward', false),
  step_back: buildWalkSpec('step_back', true),
  wave: {
    name: 'wave',
    duration: 2.2,
    tracks: {
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [-0.55, 0.12, -1.05] },
        { time: 1.75, euler: [-0.55, 0.12, -1.05] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [0, 1.05, -0.25] },
        { time: 0.65, euler: [0, 1.05, 0.25] },
        { time: 0.95, euler: [0, 1.05, -0.25] },
        { time: 1.25, euler: [0, 1.05, 0.25] },
        { time: 1.55, euler: [0, 1.05, -0.25] },
        { time: 1.85, euler: [0, 0.85, 0] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [-0.04, -0.08, 0.08] },
        { time: 1.8, euler: [-0.04, -0.08, 0.08] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
    },
  },
  nod: {
    name: 'nod',
    duration: 1.4,
    tracks: {
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.28, euler: [0.22, 0, 0] },
        { time: 0.56, euler: [0.02, 0, 0] },
        { time: 0.84, euler: [0.18, 0, 0] },
        { time: 1.4, euler: [0, 0, 0] },
      ],
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [0.05, 0, 0] },
        { time: 0.9, euler: [0.04, 0, 0] },
        { time: 1.4, euler: [0, 0, 0] },
      ],
    },
  },
  shake_head: {
    name: 'shake_head',
    duration: 1.5,
    tracks: {
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.28, euler: [0, 0.3, 0] },
        { time: 0.62, euler: [0, -0.3, 0] },
        { time: 0.98, euler: [0, 0.22, 0] },
        { time: 1.5, euler: [0, 0, 0] },
      ],
    },
  },
  shrug: {
    name: 'shrug',
    duration: 1.8,
    tracks: {
      LeftArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [-0.22, 0, 0.4] },
        { time: 1.25, euler: [-0.22, 0, 0.4] },
        { time: 1.8, euler: [0, 0, 0] },
      ],
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [-0.22, 0, -0.4] },
        { time: 1.25, euler: [-0.22, 0, -0.4] },
        { time: 1.8, euler: [0, 0, 0] },
      ],
      LeftForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [0, -1.1, 0.18] },
        { time: 1.25, euler: [0, -1.1, 0.18] },
        { time: 1.8, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.35, euler: [0, 1.1, -0.18] },
        { time: 1.25, euler: [0, 1.1, -0.18] },
        { time: 1.8, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [0.06, 0, 0.14] },
        { time: 1.25, euler: [0.06, 0, 0.14] },
        { time: 1.8, euler: [0, 0, 0] },
      ],
    },
  },
  think: {
    name: 'think',
    duration: 2.2,
    tracks: {
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.75, 0.25, 0.2] },
        { time: 1.7, euler: [-0.75, 0.25, 0.2] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, 1.75, 0.45] },
        { time: 1.7, euler: [0, 1.75, 0.45] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.5, euler: [-0.08, -0.14, 0.1] },
        { time: 1.7, euler: [-0.08, -0.14, 0.1] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
    },
  },
  shy_chest: {
    name: 'shy_chest',
    duration: 2.2,
    tracks: {
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.65, 0.4, 0.28] },
        { time: 1.7, euler: [-0.65, 0.4, 0.28] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, 1.65, 0.35] },
        { time: 1.7, euler: [0, 1.65, 0.35] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0.12, -0.12, 0.08] },
        { time: 1.7, euler: [0.12, -0.12, 0.08] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
    },
  },
  look_away: {
    name: 'look_away',
    duration: 2.0,
    tracks: {
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [0.04, 0.48, -0.06] },
        { time: 1.45, euler: [0.04, 0.48, -0.06] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, 0.16, 0] },
        { time: 1.45, euler: [0, 0.16, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
    },
  },
  cross_arms: {
    name: 'cross_arms',
    duration: 2.4,
    tracks: {
      LeftArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.48, -0.32, -0.12] },
        { time: 1.9, euler: [-0.48, -0.32, -0.12] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.5, 0.32, 0.12] },
        { time: 1.9, euler: [-0.5, 0.32, 0.12] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
      LeftForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, -1.48, -0.12] },
        { time: 1.9, euler: [0, -1.48, -0.12] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, 1.48, 0.12] },
        { time: 1.9, euler: [0, 1.48, 0.12] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
    },
  },
  reach_out: {
    name: 'reach_out',
    duration: 1.9,
    tracks: {
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.88, 0.1, -0.1] },
        { time: 1.45, euler: [-0.88, 0.1, -0.1] },
        { time: 1.9, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0, 0.3, 0] },
        { time: 1.45, euler: [0, 0.3, 0] },
        { time: 1.9, euler: [0, 0, 0] },
      ],
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0.12, -0.05, 0] },
        { time: 1.45, euler: [0.12, -0.05, 0] },
        { time: 1.9, euler: [0, 0, 0] },
      ],
    },
  },
  lean_in: {
    name: 'lean_in',
    duration: 2.0,
    tracks: {
      Spine: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0.16, 0, 0] },
        { time: 1.55, euler: [0.16, 0, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [0.12, 0, 0] },
        { time: 1.55, euler: [0.12, 0, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.45, euler: [-0.1, 0.04, 0.03] },
        { time: 1.55, euler: [-0.1, 0.04, 0.03] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
    },
  },
  handshake: {
    name: 'handshake',
    duration: 2.2,
    tracks: {
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [0.05, -1.25, 0.85] },
        { time: 0.75, euler: [0.14, -1.25, 0.85] },
        { time: 1.05, euler: [-0.02, -1.25, 0.85] },
        { time: 1.35, euler: [0.14, -1.25, 0.85] },
        { time: 1.65, euler: [-0.02, -1.25, 0.85] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [0, 0.35, 0] },
        { time: 0.75, euler: [0, 0.45, 0] },
        { time: 1.05, euler: [0, 0.28, 0] },
        { time: 1.35, euler: [0, 0.45, 0] },
        { time: 1.65, euler: [0, 0.28, 0] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
      RightHand: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.4, euler: [0, 0, 0.42] },
        { time: 1.7, euler: [0, 0, 0.42] },
        { time: 2.2, euler: [0, 0, 0] },
      ],
    },
  },
  slump_sad: {
    name: 'slump_sad',
    duration: 2.4,
    tracks: {
      Spine: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.6, euler: [0.14, 0, 0] },
        { time: 1.85, euler: [0.14, 0, 0] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.6, euler: [0.16, 0, 0] },
        { time: 1.85, euler: [0.16, 0, 0] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.6, euler: [0.22, -0.05, 0.05] },
        { time: 1.85, euler: [0.22, -0.05, 0.05] },
        { time: 2.4, euler: [0, 0, 0] },
      ],
    },
  },
  tense_angry: {
    name: 'tense_angry',
    duration: 2.0,
    tracks: {
      Chest: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [-0.06, 0, 0] },
        { time: 1.55, euler: [-0.06, 0, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      Head: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [0.08, 0, -0.04] },
        { time: 1.55, euler: [0.08, 0, -0.04] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      LeftArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [-0.18, 0, 0.16] },
        { time: 1.55, euler: [-0.18, 0, 0.16] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      RightArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [-0.18, 0, -0.16] },
        { time: 1.55, euler: [-0.18, 0, -0.16] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      LeftForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [0, -0.82, 0] },
        { time: 1.55, euler: [0, -0.82, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
      RightForeArm: [
        { time: 0, euler: [0, 0, 0] },
        { time: 0.3, euler: [0, 0.82, 0] },
        { time: 1.55, euler: [0, 0.82, 0] },
        { time: 2.0, euler: [0, 0, 0] },
      ],
    },
  },
};

export function listBuiltInClipNames(): string[] {
  return Object.keys(BUILT_IN_CLIP_SPECS).sort();
}
