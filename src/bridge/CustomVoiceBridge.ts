import type {
  CustomVoiceAudioFramePayload,
  CustomVoiceCastMember,
  CustomVoicePlaybackPlanPayload,
  CustomVoicePlaybackSegment,
  CustomVoicePlaySfxPayload,
  CustomVoiceSegmentStartPayload,
  CustomVoiceSetAmbiencePayload,
} from '../types/events';
import type { EventBus } from './EventBus';

export interface CustomVoiceBridgeCallbacks {
  onCastUpdated?: (chatId: string, cast: CustomVoiceCastMember[]) => void;
  onPlaybackPlan?: (plan: CustomVoicePlaybackPlanPayload) => void;
  onSegmentStart?: (segment: CustomVoiceSegmentStartPayload) => void;
  onAudioFrame?: (frame: CustomVoiceAudioFramePayload) => void;
  onPlaybackEnd?: (messageId: string, reason: 'completed' | 'stopped' | 'error') => void;
}

/**
 * Bridge between Limelight and `WanderingMonk8/custom_voice` over `ctx.events`.
 * Supports `skipNarrator`, `manualSegmentAdvance`, held segment triggering, and
 * 20–30 Hz RMS audio frame delivery for lip-sync.
 */
export class CustomVoiceBridge {
  private readonly bus: EventBus;
  private readonly unsubscribers: Array<() => void> = [];
  private activeMessageId: string | null = null;
  private lastPlan: CustomVoicePlaybackPlanPayload | null = null;
  private cast: CustomVoiceCastMember[] = [];
  private muted = false;

  // Fallback simulation state for standalone dev/silent playback
  private simTimer: number | null = null;
  private simAudioTimer: number | null = null;

  constructor(bus: EventBus, callbacks: CustomVoiceBridgeCallbacks = {}) {
    this.bus = bus;

    this.unsubscribers.push(
      bus.on('custom_voice:cast-updated', (payload) => {
        this.cast = payload.cast;
        callbacks.onCastUpdated?.(payload.chatId, payload.cast);
      }),
    );

    this.unsubscribers.push(
      bus.on('custom_voice:playback-plan', (payload) => {
        this.lastPlan = payload;
        this.activeMessageId = payload.messageId;
        callbacks.onPlaybackPlan?.(payload);
      }),
    );

    this.unsubscribers.push(
      bus.on('custom_voice:segment-start', (payload) => {
        this.activeMessageId = payload.messageId;
        callbacks.onSegmentStart?.(payload);
      }),
    );

    this.unsubscribers.push(
      bus.on('custom_voice:audio-frame', (payload) => {
        if (this.muted) return;
        callbacks.onAudioFrame?.(payload);
      }),
    );

    this.unsubscribers.push(
      bus.on('custom_voice:playback-end', (payload) => {
        if (this.activeMessageId === payload.messageId) {
          this.activeMessageId = null;
        }
        callbacks.onPlaybackEnd?.(payload.messageId, payload.reason ?? 'completed');
      }),
    );
  }

  getCast(): CustomVoiceCastMember[] {
    return this.cast;
  }

  getLastPlan(): CustomVoicePlaybackPlanPayload | null {
    return this.lastPlan;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  playMessage(
    messageId: string,
    options: {
      skipNarrator?: boolean;
      manualSegmentAdvance?: boolean;
      disableAutoSfx?: boolean;
      preferSavedAudio?: boolean;
    } = {},
  ): void {
    this.activeMessageId = messageId;
    this.bus.emit('custom_voice:play-message', {
      messageId,
      skipNarrator: options.skipNarrator ?? true,
      manualSegmentAdvance: options.manualSegmentAdvance ?? true,
      disableAutoSfx: options.disableAutoSfx ?? true,
      ...(options.preferSavedAudio !== undefined ? { preferSavedAudio: options.preferSavedAudio } : {}),
    });
  }

  playSegment(messageId: string, index: number): void {
    this.activeMessageId = messageId;
    this.bus.emit('custom_voice:play-segment', {
      messageId,
      index,
    });
  }

  /**
   * Emits a one-shot action-synced SFX cue timed directly to rendered animation,
   * contact, or collision events (bypassing narration-text SFX timing).
   */
  playSfx(payload: CustomVoicePlaySfxPayload): void {
    if (this.muted || !payload.cueId.trim()) return;
    const clamped: CustomVoicePlaySfxPayload = {
      cueId: payload.cueId.trim(),
      ...(payload.prompt ? { prompt: payload.prompt } : {}),
      ...(payload.volume !== undefined
        ? { volume: Math.max(0, Math.min(1, payload.volume)) }
        : {}),
      ...(payload.pitchRate !== undefined
        ? { pitchRate: Math.max(0.5, Math.min(2, payload.pitchRate)) }
        : {}),
      ...(payload.pan !== undefined
        ? { pan: Math.max(-1, Math.min(1, payload.pan)) }
        : {}),
    };
    this.bus.emit('custom_voice:play-sfx', clamped);
  }

  /** Updates the continuous scene ambience bed on location or mood changes. */
  setAmbience(payload: CustomVoiceSetAmbiencePayload): void {
    if (!payload.locationId.trim()) return;
    const clamped: CustomVoiceSetAmbiencePayload = {
      locationId: payload.locationId.trim(),
      ...(payload.mood ? { mood: payload.mood } : {}),
      ...(payload.volume !== undefined
        ? { volume: Math.max(0, Math.min(1, payload.volume)) }
        : {}),
      ...(payload.fadeMs !== undefined ? { fadeMs: Math.max(0, payload.fadeMs) } : {}),
    };
    this.bus.emit('custom_voice:set-ambience', clamped);
  }

  /**
   * Simulates a `custom_voice` playback sequence with realistic 25 Hz RMS envelopes.
   * Useful for the standalone dev harness and offline verification when `custom_voice` is absent.
   */
  simulatePlayback(messageId: string, segments: CustomVoicePlaybackSegment[]): void {
    this.stopSimulation();

    const dialogueSegments = segments.filter((s) => !s.isNarrator);
    const plan: CustomVoicePlaybackPlanPayload = {
      messageId,
      segments: dialogueSegments,
    };
    this.bus.emit('custom_voice:playback-plan', plan);

    if (dialogueSegments.length === 0) {
      this.bus.emit('custom_voice:playback-end', { messageId, reason: 'completed' });
      return;
    }

    let currentIdx = 0;

    const runSegment = () => {
      if (currentIdx >= dialogueSegments.length) {
        this.stopSimulation();
        this.bus.emit('custom_voice:playback-end', { messageId, reason: 'completed' });
        return;
      }

      const seg = dialogueSegments[currentIdx];
      this.bus.emit('custom_voice:segment-start', {
        messageId,
        index: seg.index,
        speaker: seg.speaker,
        emotion: seg.emotion,
        durationMs: seg.estimatedDurationMs,
      });

      const startedAt = performance.now();
      const duration = Math.max(400, seg.estimatedDurationMs);

      if (this.simAudioTimer !== null) {
        window.clearInterval(this.simAudioTimer);
      }

      // ~25 Hz RMS envelope matching the PRD contract (20–30 Hz).
      this.simAudioTimer = window.setInterval(() => {
        const elapsed = performance.now() - startedAt;
        const t = elapsed / 1000;
        const env =
          elapsed < 120
            ? elapsed / 120
            : elapsed > duration - 180
              ? Math.max(0, (duration - elapsed) / 180)
              : 1;
        const syllable =
          0.35 +
          0.35 * Math.abs(Math.sin(t * 9.5)) +
          0.2 * Math.abs(Math.sin(t * 17.3 + 0.8)) +
          0.1 * Math.sin(t * 4.1);
        const rms = Math.min(1, Math.max(0, env * syllable));

        this.bus.emit('custom_voice:audio-frame', {
          speaker: seg.speaker,
          rms,
        });
      }, 40);

      this.simTimer = window.setTimeout(() => {
        if (this.simAudioTimer !== null) {
          window.clearInterval(this.simAudioTimer);
          this.simAudioTimer = null;
        }
        this.bus.emit('custom_voice:audio-frame', {
          speaker: seg.speaker,
          rms: 0,
        });
        currentIdx += 1;
        runSegment();
      }, duration);
    };

    runSegment();
  }

  stopSimulation(): void {
    if (this.simTimer !== null) {
      window.clearTimeout(this.simTimer);
      this.simTimer = null;
    }
    if (this.simAudioTimer !== null) {
      window.clearInterval(this.simAudioTimer);
      this.simAudioTimer = null;
    }
  }

  dispose(): void {
    this.stopSimulation();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
  }
}
