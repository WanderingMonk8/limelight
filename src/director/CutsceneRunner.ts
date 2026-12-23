import type { DirectorBeat, DirectorBeatSheet, SceneDirective } from './schemas';

export interface CutsceneRunnerCallbacks {
  onSceneEnter: (scene: SceneDirective, sceneIndex: number, useFade: boolean) => Promise<void> | void;
  onBeatEnter: (beat: DirectorBeat, scene: SceneDirective, beatIndex: number) => void;
  onProgress: (elapsedMs: number, totalMs: number, sceneIndex: number) => void;
  onComplete: () => void;
  onFadeBlack?: (black: boolean) => void;
}

const FADE_DURATION_MS = 400;

/**
 * Multi-scene playback sequencer.
 * Steps through `scenes[] -> beats[]`, honors natural action/narration durations,
 * dynamically scales total duration when `custom_voice:segment-start` reports actual TTS length,
 * and drives `0.4s` CSS fade-to-black transitions between scene swaps.
 */
export class CutsceneRunner {
  private readonly callbacks: CutsceneRunnerCallbacks;
  private sheet: DirectorBeatSheet | null = null;
  private sceneIndex = 0;
  private currentBeatIndex = 0;
  private beatTimer: number | null = null;
  private fadeTimer: number | null = null;
  private playing = false;
  private elapsedMs = 0;
  private totalDurationMs = 0;
  private activeBeatStartedAt = 0;
  private pendingTimeouts: number[] = [];

  constructor(callbacks: CutsceneRunnerCallbacks) {
    this.callbacks = callbacks;
  }

  getSheet(): DirectorBeatSheet | null {
    return this.sheet;
  }

  getSceneIndex(): number {
    return this.sceneIndex;
  }

  getTotalDurationMs(): number {
    return this.totalDurationMs;
  }

  getBeatTickRatios(): number[] {
    if (!this.sheet || this.totalDurationMs <= 0) return [];
    const ticks: number[] = [];
    let acc = 0;
    const allBeats: DirectorBeat[] = [];
    for (const s of this.sheet.scenes) {
      allBeats.push(...s.beats);
    }
    for (let i = 0; i < allBeats.length - 1; i++) {
      acc += allBeats[i].durationMs;
      ticks.push(acc / this.totalDurationMs);
    }
    return ticks;
  }

  load(sheet: DirectorBeatSheet): void {
    this.stop();
    this.sheet = sheet;
    this.sceneIndex = 0;
    this.elapsedMs = 0;
    this.recomputeTotalDuration();
  }

  start(fromSceneIndex = 0): void {
    if (!this.sheet || this.sheet.scenes.length === 0) return;
    this.clearTimers();
    this.playing = true;
    this.sceneIndex = Math.max(0, Math.min(this.sheet.scenes.length - 1, fromSceneIndex));
    this.elapsedMs = this.computeElapsedBeforeScene(this.sceneIndex);
    void this.enterScene(this.sceneIndex, false);
  }

  jumpToScene(sceneIndex: number): void {
    if (!this.sheet) return;
    const target = Math.max(0, Math.min(this.sheet.scenes.length - 1, sceneIndex));
    this.clearTimers();
    this.playing = true;
    this.sceneIndex = target;
    this.elapsedMs = this.computeElapsedBeforeScene(target);
    void this.enterScene(target, true);
  }

  /**
   * Called when `custom_voice:segment-start` reports actual audio duration for a dialogue beat.
   * Updates the beat's duration AND reschedules the active timer so speech never overlaps or stacks.
   */
  updateDialogueDuration(segmentIndex: number, actualDurationMs: number): void {
    if (!this.sheet) return;
    let updatedCurrent = false;
    for (let sIdx = 0; sIdx < this.sheet.scenes.length; sIdx += 1) {
      const scene = this.sheet.scenes[sIdx];
      for (let bIdx = 0; bIdx < scene.beats.length; bIdx += 1) {
        const beat = scene.beats[bIdx];
        if (beat.kind === 'dialogue' && beat.segmentIndex === segmentIndex) {
          beat.durationMs = Math.max(400, actualDurationMs);
          if (sIdx === this.sceneIndex && bIdx === this.currentBeatIndex) {
            updatedCurrent = true;
          }
        }
      }
    }
    this.recomputeTotalDuration();
    if (updatedCurrent) {
      // Natural 220ms breath pause after speech before advancing to the next action beat
      this.rescheduleCurrentBeat(Math.max(400, actualDurationMs) + 220);
    }
  }

  /**
   * Reschedules the currently active beat timer (e.g., once `custom_voice:segment-start`
   * reports the real TTS duration) so dialogue never gets cut off or stacked back-to-back.
   */
  rescheduleCurrentBeat(durationMs: number): void {
    if (!this.playing || !this.sheet) return;
    const scene = this.sheet.scenes[this.sceneIndex];
    if (!scene) return;
    const beatElapsed = Math.max(0, performance.now() - this.activeBeatStartedAt);
    const totalDur = Math.max(400, durationMs);
    const remainingMs = Math.max(120, totalDur - beatElapsed);

    if (this.beatTimer !== null) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = null;
    }

    const activeBeatIdx = this.currentBeatIndex;
    this.beatTimer = window.setTimeout(() => {
      if (!this.playing) return;
      this.elapsedMs += totalDur;
      this.enterBeat(scene, activeBeatIdx + 1);
    }, remainingMs);
  }

  pause(): void {
    this.playing = false;
    this.clearTimers();
  }

  stop(): void {
    this.playing = false;
    this.clearTimers();
    this.callbacks.onFadeBlack?.(false);
  }

  /**
   * Schedules a micro-expression or cue callback relative to the current beat.
   */
  scheduleCue(delayMs: number, fn: () => void): void {
    if (!this.playing) return;
    if (delayMs <= 0) {
      fn();
      return;
    }
    const id = window.setTimeout(() => {
      if (this.playing) fn();
    }, delayMs);
    this.pendingTimeouts.push(id);
  }

  tickProgress(): void {
    if (!this.playing || !this.sheet) return;
    const beatElapsed = performance.now() - this.activeBeatStartedAt;
    const totalNow = Math.min(this.totalDurationMs, this.elapsedMs + beatElapsed);
    this.callbacks.onProgress(totalNow, this.totalDurationMs, this.sceneIndex);
  }

  private async enterScene(idx: number, useFade: boolean): Promise<void> {
    if (!this.sheet || !this.playing) return;
    const scene = this.sheet.scenes[idx];
    if (!scene) {
      this.playing = false;
      this.callbacks.onComplete();
      return;
    }

    if (useFade && scene.locationMode !== 'continue') {
      this.callbacks.onFadeBlack?.(true);
      await this.wait(FADE_DURATION_MS);
      if (!this.playing) return;
      await this.callbacks.onSceneEnter(scene, idx, true);
      this.callbacks.onFadeBlack?.(false);
    } else {
      await this.callbacks.onSceneEnter(scene, idx, false);
    }

    if (!this.playing) return;
    this.enterBeat(scene, 0);
  }

  private enterBeat(scene: SceneDirective, idx: number): void {
    if (!this.playing) return;
    const beat = scene.beats[idx];
    if (!beat) {
      // Advance to next scene
      const nextSceneIdx = this.sceneIndex + 1;
      if (!this.sheet || nextSceneIdx >= this.sheet.scenes.length) {
        this.playing = false;
        this.elapsedMs = this.totalDurationMs;
        this.callbacks.onProgress(this.totalDurationMs, this.totalDurationMs, this.sceneIndex);
        this.callbacks.onComplete();
        return;
      }
      this.sceneIndex = nextSceneIdx;
      void this.enterScene(nextSceneIdx, true);
      return;
    }

    this.currentBeatIndex = idx;
    this.activeBeatStartedAt = performance.now();
    this.callbacks.onBeatEnter(beat, scene, idx);
    this.callbacks.onProgress(this.elapsedMs, this.totalDurationMs, this.sceneIndex);

    const dur = Math.max(250, beat.durationMs);
    this.beatTimer = window.setTimeout(() => {
      if (!this.playing) return;
      this.elapsedMs += dur;
      this.enterBeat(scene, idx + 1);
    }, dur);
  }

  private recomputeTotalDuration(): void {
    if (!this.sheet) {
      this.totalDurationMs = 0;
      return;
    }
    this.totalDurationMs = this.sheet.scenes.reduce(
      (sum, scene) => sum + scene.beats.reduce((bSum, b) => bSum + Math.max(250, b.durationMs), 0),
      0,
    );
  }

  private computeElapsedBeforeScene(sceneIndex: number): number {
    if (!this.sheet) return 0;
    let sum = 0;
    for (let i = 0; i < sceneIndex && i < this.sheet.scenes.length; i++) {
      for (const b of this.sheet.scenes[i].beats) {
        sum += Math.max(250, b.durationMs);
      }
    }
    return sum;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.fadeTimer = window.setTimeout(resolve, ms);
    });
  }

  private clearTimers(): void {
    if (this.beatTimer !== null) {
      window.clearTimeout(this.beatTimer);
      this.beatTimer = null;
    }
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    for (const id of this.pendingTimeouts) {
      window.clearTimeout(id);
    }
    this.pendingTimeouts = [];
  }

  dispose(): void {
    this.stop();
  }
}
