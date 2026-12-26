import { describe, expect, it, vi } from 'vitest';
import {
  HybridMotionProvider,
  LibraryMotionProvider,
  SidecarTextToMotionProvider,
  buildPromptCacheKey,
  detectMotionFormatFromName,
} from '../animation/MotionProvider';
import { MotionPlayer } from '../animation/MotionPlayer';

describe('Hybrid Motion Engine (VRMA + optional sidecar)', () => {
  it('saves and retrieves .vrma binaries from LibraryMotionProvider', async () => {
    const lib = new LibraryMotionProvider();
    const fakeVrma = new Uint8Array([1, 2, 3, 4, 5]).buffer;
    await lib.saveClip('Wave', fakeVrma);

    const keys = await lib.listSavedKeys();
    expect(keys).toContain('wave');

    const loaded = await lib.resolveClip({ actionName: 'wave', prompt: 'she waves' });
    expect(loaded?.byteLength).toBe(5);
  });

  it('falls back to SidecarTextToMotionProvider and caches generated clips in library', async () => {
    const fakeBytes = new Uint8Array([10, 20, 30, 40]).buffer;
    const fetchMock = vi.fn(async () => new Response(fakeBytes, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      const lib = new LibraryMotionProvider();
      const sidecar = new SidecarTextToMotionProvider('http://127.0.0.1:8787/generate');
      const hybrid = new HybridMotionProvider(lib, sidecar);

      const first = await hybrid.resolveClip({
        actionName: 'bow',
        prompt: 'she bows politely',
        durationSec: 2.5,
      });
      expect(first?.byteLength).toBe(4);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Second lookup hits library cache with zero extra sidecar call
      const second = await hybrid.resolveClip({
        actionName: 'bow',
        prompt: 'she bows politely',
      });
      expect(second?.byteLength).toBe(4);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('includes built-in core clips and synthesizes generic clips for arbitrary RP text', () => {
    const player = new MotionPlayer();
    expect(player.hasClip('wave')).toBe(true);
    expect(player.hasClip('walk')).toBe(true);
    expect(player.hasClip('handshake')).toBe(true);
    expect(player.listClips().length).toBeGreaterThanOrEqual(15);
    expect(player.listVrmaClips()).toEqual([]);
    expect(player.isPlayingClip('aria')).toBe(false);
    player.dispose();
  });

  it('synthesizes multi-keyframe generic specs for uncovered actions', async () => {
    const { synthesizeGenericClipSpec } = await import('../animation/GenericMotionEngine');
    const bow = synthesizeGenericClipSpec('She bows politely and slowly.', 'calm', 2.4);
    expect(bow.tracks.Spine?.length).toBeGreaterThanOrEqual(3);
    expect(bow.tracks.Head?.length).toBeGreaterThanOrEqual(3);

    const clap = synthesizeGenericClipSpec('She claps excitedly!', 'happy', 2.0);
    expect(clap.tracks.LeftForeArm?.length).toBeGreaterThanOrEqual(4);
    expect(clap.tracks.RightForeArm?.length).toBeGreaterThanOrEqual(4);
  });

  it('deduplicates concurrent requests for the same normalized key in HybridMotionProvider', async () => {
    const fakeBytes = new Uint8Array([7, 8, 9]).buffer;
    const fetchMock = vi.fn(
      async () =>
        new Promise<Response>((resolve) => {
          setTimeout(() => resolve(new Response(fakeBytes, { status: 200 })), 20);
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    try {
      const lib = new LibraryMotionProvider();
      const sidecar = new SidecarTextToMotionProvider({
        endpointUrl: 'https://api.example.com/motion',
        apiKey: 'secret-token',
        providerId: 'cloud-test',
        source: 'cloud_api',
      });
      const hybrid = new HybridMotionProvider(lib, sidecar);

      const cacheKey = buildPromptCacheKey('cloud-test', 'She   spins gracefully', 2.5);
      const [a, b] = await Promise.all([
        hybrid.resolveClip({ actionName: 'spin', prompt: 'She spins gracefully', durationSec: 2.5, cacheKey }),
        hybrid.resolveClip({ actionName: 'spin', prompt: 'She spins gracefully', durationSec: 2.5, cacheKey }),
      ]);

      expect(a?.byteLength).toBe(3);
      expect(b?.byteLength).toBe(3);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-token');

      const meta = await lib.getMetadata(cacheKey);
      expect(meta?.source).toBe('cloud_api');
      expect(meta?.providerId).toBe('cloud-test');
      expect(meta?.pinned).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('supports metadata, pinning, stats, format detection, and evicting unpinned cache entries', async () => {
    const lib = new LibraryMotionProvider();
    await lib.saveClip('fav_dance', new Uint8Array([1, 2, 3, 4]).buffer, {
      source: 'user_import',
      format: detectMotionFormatFromName('dance.bvh'),
      pinned: true,
    });
    await lib.saveClip('temp_shrug', new Uint8Array([5, 6]).buffer, {
      source: 'remote_gpu',
      providerId: 'kaggle',
      pinned: false,
    });

    const statsBefore = await lib.getCacheStats();
    expect(statsBefore.totalCount).toBe(2);
    expect(statsBefore.pinnedCount).toBe(1);
    expect(statsBefore.unpinnedCount).toBe(1);
    expect(statsBefore.totalBytes).toBe(6);

    const removed = await lib.clearUnpinned();
    expect(removed).toBe(1);

    const keysAfter = await lib.listSavedKeys();
    expect(keysAfter).toEqual(['fav_dance']);
    expect((await lib.getMetadata('fav_dance'))?.format).toBe('bvh');

    // Unpin and evict
    expect(await lib.pinClip('fav_dance', false)).toBe(true);
    expect(await lib.clearUnpinned()).toBe(1);
    expect(await lib.listSavedKeys()).toEqual([]);
  });
});
