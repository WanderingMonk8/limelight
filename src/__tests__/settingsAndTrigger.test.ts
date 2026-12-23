import { describe, expect, it } from 'vitest';
import { buildFallbackBeatSheet } from '../director/DirectorService';
import type { LumiverseStorageAdapter } from '../types/stage';
import {
  DEFAULT_LIMELIGHT_SETTINGS,
  loadLimelightSettings,
  saveLimelightSettings,
} from '../utils/settings';

function createMemoryStorage(): LumiverseStorageAdapter {
  const map = new Map<string, unknown>();
  return {
    get: (k) => (map.has(k) ? (map.get(k) as never) : null),
    set: (k, v) => {
      map.set(k, v);
    },
    remove: (k) => {
      map.delete(k);
    },
  };
}

describe('LimelightSettings & buildFallbackBeatSheet', () => {
  it('loads defaults and persists updated graphics preset, playback trigger, and privacy', async () => {
    const storage = createMemoryStorage();
    const initial = await loadLimelightSettings(storage);
    expect(initial).toEqual(DEFAULT_LIMELIGHT_SETTINGS);

    await saveLimelightSettings(storage, {
      graphicsPreset: 'high',
      playbackTrigger: 'auto',
      shadingStyle: 'toon',
      messageLlmConnectionId: 'conn-fast-text',
      imageLlmConnectionId: 'conn-vision-pro',
      idleUnloadMinutes: 5,
      keepClothed: true,
    });

    const reloaded = await loadLimelightSettings(storage);
    expect(reloaded.graphicsPreset).toBe('high');
    expect(reloaded.playbackTrigger).toBe('auto');
    expect(reloaded.shadingStyle).toBe('toon');
    expect(reloaded.messageLlmConnectionId).toBe('conn-fast-text');
    expect(reloaded.imageLlmConnectionId).toBe('conn-vision-pro');
    expect(reloaded.idleUnloadMinutes).toBe(5);
    expect(reloaded.keepClothed).toBe(true);
  });

  it('splits narration and quoted dialogue into ordered beats without capping duration', () => {
    const sheet = buildFallbackBeatSheet({
      messageId: 'msg-77',
      swipeId: '2',
      messageText: 'She stepped closer. "You actually came back." She smiled. "Sit with me."',
      previousLocationId: 'loc_cafe',
      primaryActorId: 'aria',
    });

    expect(sheet.messageId).toBe('msg-77');
    expect(sheet.swipeId).toBe('2');
    expect(sheet.scenes[0].locationMode).toBe('continue');
    expect(sheet.scenes[0].beats.map((b) => b.kind)).toEqual([
      'narration',
      'dialogue',
      'narration',
      'dialogue',
    ]);
    expect(sheet.scenes[0].beats[1].text).toBe('You actually came back.');
    expect(sheet.scenes[0].beats[3].text).toBe('Sit with me.');
  });
});
