# `WanderingMonk8/custom_voice` Event Bridge Spec

Limelight communicates with `WanderingMonk8/custom_voice` over Lumiverse's `ctx.events` bus using the contracts defined in [`src/types/events.ts`](../src/types/events.ts).

## Incoming Listeners to Add in `custom_voice`

### 1. `custom_voice:play-message`
Extend the existing handler options:
```ts
{
  messageId: string;
  skipNarrator?: boolean;          // When true, skip narrator segments (dialogue only)
  manualSegmentAdvance?: boolean;  // When true, wait for `custom_voice:play-segment` between clips
  disableAutoSfx?: boolean;        // When true, suppress narration-text SFX timing (Limelight triggers SFX on rendered actions)
}
```

### 2. `custom_voice:play-segment`
Add a listener so Limelight can hold audio during fade-to-black scene transitions:
```ts
{
  messageId: string;
  index: number;
}
```

### 3. `custom_voice:play-sfx` & `custom_voice:set-ambience` *(Action-Synced SFX Pipeline)*
When Limelight directs a scene, narration text is skipped and actions run on Limelight's own animation/physics timeline—so narration-timed SFX in `custom_voice` will drift or misfire. Instead, Limelight reuses `custom_voice`'s sound asset cache/mixer and triggers cues directly from rendered animation, contact, and collision events:
```ts
// custom_voice:play-sfx (one-shot action/impact cue)
{
  cueId: string;           // e.g. 'footstep_wood', 'cup_set_down', 'ball_kick', 'cloth_rustle', 'impact_punch'
  prompt?: string;         // Optional sound description for cache lookup / generation if uncached
  volume?: number;         // 0..1 scaled by impact velocity / energyClass
  pitchRate?: number;      // Subtle variation (e.g. 0.92..1.08) to avoid repetitive footsteps
  pan?: number;            // Optional -1..1 stereo pan derived from actor screen X
}

// custom_voice:set-ambience (continuous scene bed, swapped only on location/mood change)
{
  locationId: string;
  mood?: string;           // e.g. 'rain_window', 'quiet_cafe', 'night_room', 'stop'
  volume?: number;
  fadeMs?: number;
}
```

## Outgoing Events to Emit from `custom_voice`

| Event | Payload | Purpose |
| :--- | :--- | :--- |
| `custom_voice:cast-updated` | `{ chatId, cast }` | Keeps Limelight's actor roster synced with aliases & voices. |
| `custom_voice:playback-plan` | `{ messageId, segments }` | Gives Limelight estimated durations and progress bar tick positions. |
| `custom_voice:segment-start` | `{ messageId, index, speaker, emotion, durationMs }` | Drives active speaker framing, base expression, and exact duration scaling. |
| `custom_voice:audio-frame` | `{ speaker, rms }` (20–30 Hz) | Web Audio `AnalyserNode` RMS amplitude in `[0, 1]` for live lip-sync. |
| `custom_voice:playback-end` | `{ messageId, reason }` | Stops lip-sync and transitions stage back to zero-GPU resting state. |

## RMS `AnalyserNode` Snippet
```ts
const analyser = audioContext.createAnalyser();
analyser.fftSize = 256;
const data = new Uint8Array(analyser.fftSize);

// Poll every 40ms (~25 Hz) while speaking
const timer = setInterval(() => {
  analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.min(1, Math.sqrt(sum / data.length) * 2.5);
  ctx.events.emit('custom_voice:audio-frame', { speaker, rms });
}, 40);
```
