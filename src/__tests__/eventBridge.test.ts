import { describe, expect, it, vi } from 'vitest';
import { CustomVoiceBridge } from '../bridge/CustomVoiceBridge';
import { EventBus } from '../bridge/EventBus';

describe('EventBus & CustomVoiceBridge', () => {
  it('emits play-message with skipNarrator and manualSegmentAdvance flags', () => {
    const bus = new EventBus();
    const received: unknown[] = [];
    bus.on('custom_voice:play-message', (p) => received.push(p));

    const bridge = new CustomVoiceBridge(bus);
    bridge.playMessage('msg-42');

    expect(received).toEqual([
      {
        messageId: 'msg-42',
        skipNarrator: true,
        manualSegmentAdvance: true,
        disableAutoSfx: true,
      },
    ]);

    bridge.dispose();
    bus.dispose();
  });

  it('forwards RMS audio frames and respects mute toggle', () => {
    const bus = new EventBus();
    const onAudioFrame = vi.fn();
    const bridge = new CustomVoiceBridge(bus, { onAudioFrame });

    bus.emit('custom_voice:audio-frame', { speaker: 'aria', rms: 0.62 });
    expect(onAudioFrame).toHaveBeenCalledTimes(1);
    expect(onAudioFrame).toHaveBeenCalledWith({ speaker: 'aria', rms: 0.62 });

    bridge.setMuted(true);
    bus.emit('custom_voice:audio-frame', { speaker: 'aria', rms: 0.9 });
    expect(onAudioFrame).toHaveBeenCalledTimes(1);

    bridge.dispose();
    bus.dispose();
  });

  it('tracks cast and playback plan updates', () => {
    const bus = new EventBus();
    const onPlaybackPlan = vi.fn();
    const bridge = new CustomVoiceBridge(bus, { onPlaybackPlan });

    bus.emit('custom_voice:cast-updated', {
      chatId: 'chat-1',
      cast: [{ actorId: 'aria', name: 'Aria', aliases: ['A'] }],
    });
    expect(bridge.getCast()).toHaveLength(1);

    bus.emit('custom_voice:playback-plan', {
      messageId: 'm1',
      segments: [
        {
          index: 0,
          speaker: 'aria',
          text: 'Hello',
          isNarrator: false,
          estimatedDurationMs: 1200,
        },
      ],
    });
    expect(onPlaybackPlan).toHaveBeenCalledTimes(1);
    expect(bridge.getLastPlan()?.messageId).toBe('m1');

    bridge.dispose();
    bus.dispose();
  });

  it('emits clamped action-synced SFX and ambience cues while respecting mute', () => {
    const bus = new EventBus();
    const sfx: unknown[] = [];
    const ambience: unknown[] = [];
    bus.on('custom_voice:play-sfx', (p) => sfx.push(p));
    bus.on('custom_voice:set-ambience', (p) => ambience.push(p));

    const bridge = new CustomVoiceBridge(bus);
    bridge.playSfx({ cueId: 'cup_set_down', volume: 1.5, pitchRate: 0.96, pan: -2 });
    expect(sfx).toEqual([
      { cueId: 'cup_set_down', volume: 1, pitchRate: 0.96, pan: -1 },
    ]);

    bridge.setMuted(true);
    bridge.playSfx({ cueId: 'footstep_wood', volume: 0.5 });
    expect(sfx).toHaveLength(1);

    bridge.setAmbience({ locationId: 'loc_cafe', mood: 'quiet_cafe', volume: 0.4, fadeMs: 600 });
    expect(ambience).toEqual([
      { locationId: 'loc_cafe', mood: 'quiet_cafe', volume: 0.4, fadeMs: 600 },
    ]);

    bridge.dispose();
    bus.dispose();
  });
});
