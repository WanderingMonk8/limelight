import { describe, expect, it, vi } from 'vitest';
import {
  HybridMotionProvider,
  LibraryMotionProvider,
  SidecarTextToMotionProvider,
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
});
