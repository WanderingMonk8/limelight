import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { VRMAnimation } from '@pixiv/three-vrm-animation';
import type { ActorRig } from '../types/actor';
import { buildClipForVrm, loadVrmAnimation } from './VrmaLoader';

export interface PlayMotionOptions {
  loop?: boolean;
  fadeSec?: number;
  timeScale?: number;
}

interface ActorMixerState {
  mixer: THREE.AnimationMixer;
  activeAction: THREE.AnimationAction | null;
  activeName: string | null;
  clips: Map<string, THREE.AnimationClip>;
}

/**
 * Manages per-actor `THREE.AnimationMixer` instances for `.vrma` motion-capture clips
 * with smooth crossfading across any compliant `@pixiv/three-vrm` rig.
 */
export class MotionPlayer {
  private readonly library = new Map<string, VRMAnimation>();
  private readonly actors = new Map<string, ActorMixerState>();

  /** Register a parsed `VRMAnimation` under a canonical action name (e.g. `wave`, `walk`, `hug`). */
  registerAnimation(actionName: string, animation: VRMAnimation): void {
    const key = actionName.trim().toLowerCase();
    if (!key) return;
    this.library.set(key, animation);
    // Invalidate per-actor cached clips for this action so new uploads take effect immediately
    for (const state of this.actors.values()) {
      state.clips.delete(key);
    }
  }

  /** Load and register a `.vrma` file/buffer/URL directly into the runtime library. */
  async loadAndRegister(actionName: string, source: ArrayBuffer | File | string): Promise<void> {
    const anim = await loadVrmAnimation(source);
    this.registerAnimation(actionName, anim);
  }

  hasClip(actionName: string): boolean {
    return this.library.has(actionName.trim().toLowerCase());
  }

  listClips(): string[] {
    return Array.from(this.library.keys()).sort();
  }

  /** Returns true when the given actor is currently driven by a `.vrma` clip. */
  isPlayingClip(actorId: string): boolean {
    const state = this.actors.get(actorId);
    return Boolean(state?.activeAction && state.activeAction.isRunning());
  }

  getActiveClipName(actorId: string): string | null {
    return this.actors.get(actorId)?.activeName ?? null;
  }

  /**
   * Crossfades the actor into the requested `.vrma` clip.
   * Returns `false` if the clip is not in the library or the actor isn't a native VRM.
   */
  play(actor: ActorRig, actionName: string, options: PlayMotionOptions = {}): boolean {
    const key = actionName.trim().toLowerCase();
    const anim = this.library.get(key);
    const vrm = actor.vrm as VRM | undefined;
    if (!anim || !vrm) return false;

    let state = this.actors.get(actor.actorId);
    if (!state) {
      state = {
        mixer: new THREE.AnimationMixer(vrm.scene),
        activeAction: null,
        activeName: null,
        clips: new Map(),
      };
      this.actors.set(actor.actorId, state);
    }

    let clip = state.clips.get(key);
    if (!clip) {
      clip = buildClipForVrm(anim, vrm, key);
      state.clips.set(key, clip);
    }

    const next = state.mixer.clipAction(clip);
    const loop = options.loop ?? (key === 'idle' || key === 'walk' || key === 'step_forward' || key === 'step_back');
    const fadeSec = options.fadeSec ?? 0.28;

    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = options.timeScale ?? 1.0;

    if (state.activeAction && state.activeAction !== next) {
      state.activeAction.fadeOut(fadeSec);
      next.fadeIn(fadeSec);
    }
    next.play();

    state.activeAction = next;
    state.activeName = key;
    return true;
  }

  stop(actorId: string, fadeSec = 0.2): void {
    const state = this.actors.get(actorId);
    if (!state || !state.activeAction) return;
    if (fadeSec > 0) {
      state.activeAction.fadeOut(fadeSec);
    } else {
      state.activeAction.stop();
    }
    state.activeAction = null;
    state.activeName = null;
  }

  removeActor(actorId: string): void {
    const state = this.actors.get(actorId);
    if (!state) return;
    state.mixer.stopAllAction();
    this.actors.delete(actorId);
  }

  update(deltaSec: number): void {
    for (const state of this.actors.values()) {
      state.mixer.update(deltaSec);
    }
  }

  dispose(): void {
    for (const state of this.actors.values()) {
      state.mixer.stopAllAction();
    }
    this.actors.clear();
    this.library.clear();
  }
}
