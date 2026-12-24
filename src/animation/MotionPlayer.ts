import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { VRMAnimation } from '@pixiv/three-vrm-animation';
import type { ActorRig } from '../types/actor';
import {
  BUILT_IN_CLIP_SPECS,
  compileClipSpecForActor,
  listBuiltInClipNames,
} from './BuiltInClipFactory';
import { synthesizeGenericClipSpec } from './GenericMotionEngine';
import { buildClipForVrm, loadVrmAnimation } from './VrmaLoader';

export interface PlayMotionOptions {
  loop?: boolean;
  fadeSec?: number;
  timeScale?: number;
  /** Optional raw sentence text & emotion used by the generic fallback synthesizer. */
  text?: string;
  emotion?: string;
  durationSec?: number;
}

interface ActorMixerState {
  mixer: THREE.AnimationMixer;
  activeAction: THREE.AnimationAction | null;
  activeName: string | null;
  clips: Map<string, THREE.AnimationClip>;
}

/**
 * Manages per-actor `THREE.AnimationMixer` instances with priority fallback:
 * 1) User-imported or sidecar `.vrma` mocap clips
 * 2) Built-in 16-clip core starter pack (`BuiltInClipFactory`)
 * 3) On-demand generic semantic clip synthesizer (`GenericMotionEngine`)
 */
export class MotionPlayer {
  private readonly library = new Map<string, VRMAnimation>();
  private readonly actors = new Map<string, ActorMixerState>();

  /** Register a parsed `VRMAnimation` under a canonical action name (overrides built-in clip). */
  registerAnimation(actionName: string, animation: VRMAnimation): void {
    const key = actionName.trim().toLowerCase();
    if (!key) return;
    this.library.set(key, animation);
    for (const state of this.actors.values()) {
      state.clips.delete(key);
    }
  }

  /** Load and register a `.vrma` file/buffer/URL directly into the runtime library. */
  async loadAndRegister(actionName: string, source: ArrayBuffer | File | string): Promise<void> {
    const anim = await loadVrmAnimation(source);
    this.registerAnimation(actionName, anim);
  }

  /** True if an imported/sidecar `.vrma` OR built-in clip exists for `actionName`. */
  hasClip(actionName: string): boolean {
    const key = actionName.trim().toLowerCase();
    return this.library.has(key) || key in BUILT_IN_CLIP_SPECS;
  }

  /** Lists all available clips (imported `.vrma` + built-in starter pack). */
  listClips(): string[] {
    const all = new Set<string>([...listBuiltInClipNames(), ...this.library.keys()]);
    return Array.from(all).sort();
  }

  /** Lists only user-imported or sidecar `.vrma` clips. */
  listVrmaClips(): string[] {
    return Array.from(this.library.keys()).sort();
  }

  /** Returns true when the given actor is currently driven by an active mixer clip. */
  isPlayingClip(actorId: string): boolean {
    const state = this.actors.get(actorId);
    return Boolean(state?.activeAction && state.activeAction.isRunning());
  }

  getActiveClipName(actorId: string): string | null {
    return this.actors.get(actorId)?.activeName ?? null;
  }

  private getOrCreateActorState(actor: ActorRig): ActorMixerState {
    let state = this.actors.get(actor.actorId);
    if (!state) {
      const root = (actor.vrm as VRM | undefined)?.scene ?? actor.root;
      state = {
        mixer: new THREE.AnimationMixer(root),
        activeAction: null,
        activeName: null,
        clips: new Map(),
      };
      this.actors.set(actor.actorId, state);
    }
    return state;
  }

  /**
   * Crossfades the actor into the requested motion using:
   * `.vrma` clip -> built-in starter clip -> generic synthesized clip from `options.text`.
   */
  play(actor: ActorRig, actionName: string, options: PlayMotionOptions = {}): boolean {
    const key = actionName.trim().toLowerCase();
    const state = this.getOrCreateActorState(actor);
    const vrm = actor.vrm as VRM | undefined;

    let clip: THREE.AnimationClip | null = null;
    let loop =
      options.loop ?? (key === 'idle' || key === 'walk' || key === 'step_forward' || key === 'step_back');

    // Tier 1: Imported / sidecar `.vrma` clip
    const vrmaAnim = this.library.get(key);
    if (vrmaAnim && vrm) {
      clip = state.clips.get(key) ?? null;
      if (!clip) {
        clip = buildClipForVrm(vrmaAnim, vrm, key);
        state.clips.set(key, clip);
      }
    }

    // Tier 2: Built-in multi-keyframe starter pack
    if (!clip && key in BUILT_IN_CLIP_SPECS) {
      const spec = BUILT_IN_CLIP_SPECS[key];
      loop = options.loop ?? Boolean(spec.loop);
      clip = state.clips.get(`builtin:${key}`) ?? compileClipSpecForActor(spec, actor);
      if (clip) state.clips.set(`builtin:${key}`, clip);
    }

    // Tier 3: Generic semantic clip synthesized from arbitrary RP text
    if (!clip && options.text && options.text.trim().length > 0) {
      const spec = synthesizeGenericClipSpec(
        options.text,
        options.emotion,
        options.durationSec ?? 2.2,
      );
      clip = compileClipSpecForActor(spec, actor);
      loop = false;
    }

    if (!clip) return false;

    const next = state.mixer.clipAction(clip);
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
    state.activeName = clip.name;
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
