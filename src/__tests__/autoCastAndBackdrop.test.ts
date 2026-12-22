import { describe, expect, it, vi } from 'vitest';
import { inferAutoCastFromDescription } from '../quickcast/AutoCast';
import { buildFaceNormalizePrompt } from '../quickcast/FaceCompositor';
import { AsyncBackdropManager, buildBackdropPrompt } from '../spaces/AsyncBackdropManager';

describe('AutoCast, FaceCompositor & AsyncBackdropManager', () => {
  it('infers base mesh, height, complexion, and hair from description text', () => {
    const profile = inferAutoCastFromDescription({
      actorId: 'elena',
      description: 'A tall athletic woman, 178 cm, tan skin with freckles and long blonde hair.',
    });

    expect(profile.baseMesh).toBe('fem_base');
    expect(profile.bodyPreset).toBe('tall_athletic');
    expect(profile.heightMeters).toBeCloseTo(1.78, 2);
    expect(profile.complexion.undertone).toBe('warm');
    expect(profile.complexion.details).toContain('freckles');
    expect(profile.hairAsset).toBe('hair_long_wavy');
  });

  it('includes UV-ready and empty-environment guardrails in prompts', () => {
    const facePrompt = buildFaceNormalizePrompt('calm woman');
    expect(facePrompt.toLowerCase()).toContain('symmetrical straight-on front view');
    expect(facePrompt.toLowerCase()).toContain('flat diffuse studio lighting');

    const bgPrompt = buildBackdropPrompt('rainy neon alley', 'skybox360');
    expect(bgPrompt.toLowerCase()).toContain('empty environment');
    expect(bgPrompt.toLowerCase()).toContain('no people');
    expect(bgPrompt.toLowerCase()).toContain('360 equirectangular');
  });

  it('caches async backdrops non-blockingly by locationId', async () => {
    const mgr = new AsyncBackdropManager();
    const onReady = vi.fn();

    const sync = mgr.requestBackdrop({
      locationId: 'loc_park',
      description: 'sunny park bench',
      mode: 'skybox360',
      generateFn: async () => 'data:image/webp;base64,AAA',
      onReady,
    });
    expect(sync).toBeNull();
    expect(mgr.hasPending('loc_park')).toBe(true);

    // Wait a tick for async resolution
    await new Promise((r) => setTimeout(r, 10));
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(mgr.getCached('loc_park')?.assetId).toBe('limelight_backdrop_loc_park');
  });
});
