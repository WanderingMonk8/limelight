import type { MicroExpressionType } from '../director/schemas';
import type { ActorRig } from '../types/actor';

export type ExpressionRecipe = Record<string, number>;

/**
 * Base emotion -> ARKit 52 blendshape recipe table.
 * Covers `custom_voice`'s 24 emotions plus common RP moods.
 */
export const BASE_EXPRESSION_RECIPES: Record<string, ExpressionRecipe> = {
  neutral: {},
  warm_smile: { mouthSmileLeft: 0.55, mouthSmileRight: 0.55, cheekSquintLeft: 0.25, cheekSquintRight: 0.25 },
  happy: { mouthSmileLeft: 0.72, mouthSmileRight: 0.72, cheekSquintLeft: 0.4, cheekSquintRight: 0.4, browInnerUp: 0.15 },
  joyful: { mouthSmileLeft: 0.85, mouthSmileRight: 0.85, cheekSquintLeft: 0.55, cheekSquintRight: 0.55, jawOpen: 0.18 },
  amused: { mouthSmileLeft: 0.5, mouthSmileRight: 0.35, cheekSquintLeft: 0.3 },
  affectionate: { mouthSmileLeft: 0.45, mouthSmileRight: 0.45, browInnerUp: 0.2, eyeSquintLeft: 0.25, eyeSquintRight: 0.25 },
  flirty: { mouthSmileLeft: 0.45, mouthSmileRight: 0.25, browOuterUpLeft: 0.25, eyeSquintRight: 0.22 },
  guarded: { browDownLeft: 0.35, browDownRight: 0.35, mouthPressLeft: 0.35, mouthPressRight: 0.35, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 },
  suspicious: { browDownLeft: 0.4, browOuterUpRight: 0.25, eyeSquintLeft: 0.35, eyeSquintRight: 0.35, mouthPressLeft: 0.3 },
  sad: { browInnerUp: 0.65, mouthFrownLeft: 0.55, mouthFrownRight: 0.55, mouthShrugLower: 0.25 },
  vulnerable: { browInnerUp: 0.7, mouthFrownLeft: 0.35, mouthFrownRight: 0.35, mouthPucker: 0.2 },
  melancholy: { browInnerUp: 0.45, mouthFrownLeft: 0.38, mouthFrownRight: 0.38, eyeBlinkLeft: 0.18, eyeBlinkRight: 0.18 },
  angry: { browDownLeft: 0.8, browDownRight: 0.8, noseSneerLeft: 0.45, noseSneerRight: 0.45, mouthPressLeft: 0.45, mouthPressRight: 0.45 },
  frustrated: { browDownLeft: 0.6, browDownRight: 0.6, jawForward: 0.25, mouthFrownLeft: 0.35, mouthFrownRight: 0.35 },
  fearful: { browInnerUp: 0.8, eyeWideLeft: 0.65, eyeWideRight: 0.65, mouthStretchLeft: 0.45, mouthStretchRight: 0.45, jawOpen: 0.22 },
  anxious: { browInnerUp: 0.55, browDownLeft: 0.25, browDownRight: 0.25, mouthRollLower: 0.35 },
  surprised: { browInnerUp: 0.85, browOuterUpLeft: 0.7, browOuterUpRight: 0.7, eyeWideLeft: 0.7, eyeWideRight: 0.7, jawOpen: 0.45 },
  shy: { mouthSmileLeft: 0.3, mouthSmileRight: 0.3, eyeLookDownLeft: 0.35, eyeLookDownRight: 0.35, browInnerUp: 0.2 },
  embarrassed: { mouthPressLeft: 0.35, mouthPressRight: 0.35, browInnerUp: 0.35, eyeLookInLeft: 0.3 },
  disgusted: { noseSneerLeft: 0.75, noseSneerRight: 0.75, mouthUpperUpLeft: 0.45, browDownLeft: 0.4, browDownRight: 0.4 },
  sarcastic: { mouthSmileRight: 0.45, browOuterUpLeft: 0.4, eyeSquintLeft: 0.25 },
  stern: { browDownLeft: 0.55, browDownRight: 0.55, mouthFrownLeft: 0.28, mouthFrownRight: 0.28 },
  thoughtful: { browInnerUp: 0.22, mouthPucker: 0.2, eyeLookUpLeft: 0.3, eyeLookUpRight: 0.3 },
  tired: { eyeBlinkLeft: 0.35, eyeBlinkRight: 0.35, browInnerUp: 0.2, jawOpen: 0.12 },
  calm: { mouthSmileLeft: 0.18, mouthSmileRight: 0.18, eyeBlinkLeft: 0.08, eyeBlinkRight: 0.08 },
};

/**
 * Transient narration-driven micro-expression impulses with asymmetric
 * attack (80–150ms) -> hold (150–400ms) -> decay (300–600ms) envelopes.
 */
export const MICRO_EXPRESSION_RECIPES: Record<
  MicroExpressionType,
  { recipe: ExpressionRecipe; attackMs: number; holdMs: number; decayMs: number }
> = {
  flash_surprise: {
    recipe: { browInnerUp: 0.85, browOuterUpLeft: 0.65, browOuterUpRight: 0.65, eyeWideLeft: 0.6, eyeWideRight: 0.6 },
    attackMs: 90,
    holdMs: 180,
    decayMs: 360,
  },
  jaw_clench: {
    recipe: { jawForward: 0.45, mouthPressLeft: 0.7, mouthPressRight: 0.7, cheekSquintLeft: 0.2, cheekSquintRight: 0.2 },
    attackMs: 110,
    holdMs: 320,
    decayMs: 420,
  },
  lip_bite: {
    recipe: { mouthRollLower: 0.75, mouthPressLeft: 0.35, mouthPressRight: 0.35, browInnerUp: 0.2 },
    attackMs: 120,
    holdMs: 360,
    decayMs: 380,
  },
  gaze_avert: {
    recipe: { eyeLookOutRight: 0.7, eyeLookInLeft: 0.7, eyeLookDownLeft: 0.25, eyeLookDownRight: 0.25 },
    attackMs: 100,
    holdMs: 380,
    decayMs: 520,
  },
  nose_scrunch: {
    recipe: { noseSneerLeft: 0.72, noseSneerRight: 0.72, browDownLeft: 0.25, browDownRight: 0.25 },
    attackMs: 95,
    holdMs: 220,
    decayMs: 340,
  },
  brow_twitch: {
    recipe: { browDownLeft: 0.55, browOuterUpRight: 0.45 },
    attackMs: 80,
    holdMs: 150,
    decayMs: 300,
  },
  tight_smile: {
    recipe: { mouthSmileLeft: 0.48, mouthSmileRight: 0.48, mouthPressLeft: 0.55, mouthPressRight: 0.55 },
    attackMs: 130,
    holdMs: 300,
    decayMs: 480,
  },
};

interface ActiveMicroImpulse {
  type: MicroExpressionType;
  elapsedMs: number;
  intensity: number;
  attackMs: number;
  holdMs: number;
  decayMs: number;
}

export function evaluateMicroEnvelope(
  elapsedMs: number,
  attackMs: number,
  holdMs: number,
  decayMs: number,
): number {
  if (elapsedMs < 0) return 0;
  if (elapsedMs < attackMs) {
    return elapsedMs / Math.max(1, attackMs);
  }
  if (elapsedMs < attackMs + holdMs) {
    return 1;
  }
  const decayElapsed = elapsedMs - (attackMs + holdMs);
  if (decayElapsed < decayMs) {
    return Math.max(0, 1 - decayElapsed / Math.max(1, decayMs));
  }
  return 0;
}

/**
 * 3-Layer ARKit 52 Expression Mixer:
 * 1. Sustained base emotion recipe
 * 2. Transient micro-expression impulses (asymmetric attack/hold/decay)
 * 3. Procedural blinking, subtle eye saccades, and `custom_voice` RMS lip-sync
 *
 * Clamps weights to `0.7` max when `portraitMode` is enabled to prevent 2D texture stretching.
 */
export class ExpressionMixer {
  private baseEmotion = 'neutral';
  private baseTarget: ExpressionRecipe = {};
  private currentWeights = new Map<string, number>();
  private activeMicros: ActiveMicroImpulse[] = [];
  private lipSyncRms = 0;
  private portraitMode = false;

  // Procedural blink & saccade timers
  private blinkTimerSec = 2.8;
  private blinkPhaseSec = -1;
  private saccadeTimerSec = 1.6;
  private saccadeX = 0;
  private saccadeY = 0;

  setPortraitMode(enabled: boolean): void {
    this.portraitMode = enabled;
  }

  getMaxWeight(): number {
    return this.portraitMode ? 0.7 : 1.0;
  }

  getBaseEmotion(): string {
    return this.baseEmotion;
  }

  setBaseEmotion(emotion: string): void {
    const key = emotion.toLowerCase().trim();
    this.baseEmotion = key in BASE_EXPRESSION_RECIPES ? key : 'neutral';
    this.baseTarget = BASE_EXPRESSION_RECIPES[this.baseEmotion] ?? {};
  }

  triggerMicro(
    type: MicroExpressionType,
    options?: { intensity?: number; attackMs?: number; holdMs?: number; decayMs?: number },
  ): void {
    const def = MICRO_EXPRESSION_RECIPES[type];
    this.activeMicros.push({
      type,
      elapsedMs: 0,
      intensity: Math.max(0, Math.min(1, options?.intensity ?? 0.85)),
      attackMs: options?.attackMs ?? def.attackMs,
      holdMs: options?.holdMs ?? def.holdMs,
      decayMs: options?.decayMs ?? def.decayMs,
    });
  }

  setLipSyncRms(rms: number): void {
    this.lipSyncRms = Math.max(0, Math.min(1, rms));
  }

  getWeight(channel: string): number {
    return this.currentWeights.get(channel) ?? 0;
  }

  /**
   * Advances all 3 expression layers and applies final clamped weights to `actor`.
   */
  update(deltaSec: number, actor: ActorRig | null): Map<string, number> {
    const deltaMs = deltaSec * 1000;
    const maxWeight = this.getMaxWeight();
    const nextWeights = new Map<string, number>();

    // Layer 1: Sustained base emotion (smoothly blended)
    const blendRate = Math.min(1, deltaSec * 6.5);
    const channels = new Set<string>([
      ...Object.keys(this.baseTarget),
      ...this.currentWeights.keys(),
    ]);

    for (const ch of channels) {
      const target = this.baseTarget[ch] ?? 0;
      const prev = this.currentWeights.get(ch) ?? 0;
      const blended = prev + (target - prev) * blendRate;
      if (blended > 0.002) {
        nextWeights.set(ch, blended);
      }
    }

    // Layer 2: Transient micro-expression impulses
    const survivingMicros: ActiveMicroImpulse[] = [];
    for (const impulse of this.activeMicros) {
      impulse.elapsedMs += deltaMs;
      const env = evaluateMicroEnvelope(
        impulse.elapsedMs,
        impulse.attackMs,
        impulse.holdMs,
        impulse.decayMs,
      );
      if (env > 0) {
        const def = MICRO_EXPRESSION_RECIPES[impulse.type];
        for (const [ch, weight] of Object.entries(def.recipe)) {
          const add = weight * impulse.intensity * env;
          nextWeights.set(ch, (nextWeights.get(ch) ?? 0) + add);
        }
        survivingMicros.push(impulse);
      }
    }
    this.activeMicros = survivingMicros;

    // Layer 3: Procedural blink & eye saccades
    this.blinkTimerSec -= deltaSec;
    if (this.blinkTimerSec <= 0 && this.blinkPhaseSec < 0) {
      this.blinkPhaseSec = 0;
      this.blinkTimerSec = 2.6 + Math.random() * 2.8;
    }
    if (this.blinkPhaseSec >= 0) {
      this.blinkPhaseSec += deltaSec;
      const blinkDur = 0.16;
      if (this.blinkPhaseSec < blinkDur) {
        const half = blinkDur / 2;
        const w =
          this.blinkPhaseSec < half
            ? this.blinkPhaseSec / half
            : Math.max(0, 1 - (this.blinkPhaseSec - half) / half);
        nextWeights.set('eyeBlinkLeft', (nextWeights.get('eyeBlinkLeft') ?? 0) + w * 0.92);
        nextWeights.set('eyeBlinkRight', (nextWeights.get('eyeBlinkRight') ?? 0) + w * 0.92);
      } else {
        this.blinkPhaseSec = -1;
      }
    }

    this.saccadeTimerSec -= deltaSec;
    if (this.saccadeTimerSec <= 0) {
      this.saccadeTimerSec = 1.2 + Math.random() * 2.0;
      this.saccadeX = (Math.random() - 0.5) * 0.16;
      this.saccadeY = (Math.random() - 0.5) * 0.1;
    }
    if (this.saccadeX > 0) {
      nextWeights.set('eyeLookOutLeft', (nextWeights.get('eyeLookOutLeft') ?? 0) + this.saccadeX);
    } else if (this.saccadeX < 0) {
      nextWeights.set('eyeLookOutRight', (nextWeights.get('eyeLookOutRight') ?? 0) - this.saccadeX);
    }
    if (this.saccadeY > 0) {
      nextWeights.set('eyeLookUpLeft', (nextWeights.get('eyeLookUpLeft') ?? 0) + this.saccadeY);
      nextWeights.set('eyeLookUpRight', (nextWeights.get('eyeLookUpRight') ?? 0) + this.saccadeY);
    }

    // Clamp all channels (portrait guardrail: ~0.7 max)
    for (const [ch, val] of nextWeights.entries()) {
      const clamped = Math.max(0, Math.min(maxWeight, val));
      nextWeights.set(ch, clamped);
      actor?.setBlendshape(ch, clamped);
    }

    // Clear previously active channels that fell to zero
    for (const oldCh of this.currentWeights.keys()) {
      if (!nextWeights.has(oldCh)) {
        actor?.setBlendshape(oldCh, 0);
      }
    }

    // Layer 3b: Lip-sync RMS with subtle ih/ou vowel variation
    const lipWeight = Math.min(maxWeight, this.lipSyncRms);
    actor?.setLipSync(lipWeight);
    if (lipWeight > 0.05) {
      const wave = Math.sin(this.saccadeTimerSec * 7.5);
      actor?.setBlendshape('mouthStretchLeft', Math.max(0, wave) * lipWeight * 0.22);
      actor?.setBlendshape('mouthPucker', Math.max(0, -wave) * lipWeight * 0.18);
    } else {
      actor?.setBlendshape('mouthStretchLeft', 0);
      actor?.setBlendshape('mouthPucker', 0);
    }

    this.currentWeights = nextWeights;
    return nextWeights;
  }

  reset(): void {
    this.baseEmotion = 'neutral';
    this.baseTarget = {};
    this.activeMicros = [];
    this.currentWeights.clear();
    this.lipSyncRms = 0;
  }
}
