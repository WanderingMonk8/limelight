import { describe, expect, it } from 'vitest';
import { ReferenceGallery } from '../quickcast/ReferenceGallery';

describe('ReferenceGallery & OverlayTransformMemory', () => {
  it('manages isolated per-character reference galleries with primary avatar binding', () => {
    const gallery = new ReferenceGallery();

    const p1 = gallery.setPrimaryAvatar('aria', 'https://example.com/aria.png', 'card_avatar');
    const p2 = gallery.addReference('aria', { url: 'https://example.com/aria_side.png', label: 'Side' });
    const u1 = gallery.setPrimaryAvatar('user', 'https://example.com/user.png', 'persona_avatar');

    expect(p1.assetId).toBe('limelight_ref_aria_0');
    expect(u1.source).toBe('persona_avatar');
    expect(gallery.list('aria')).toHaveLength(2);
    expect(gallery.list('user')).toHaveLength(1);

    // Updating primary avatar replaces only the primary slot
    gallery.setPrimaryAvatar('aria', 'https://example.com/aria_v2.png', 'card_avatar');
    expect(gallery.list('aria')).toHaveLength(2);
    expect(gallery.list('aria')[0].url).toBe('https://example.com/aria_v2.png');

    // Remove additional reference
    expect(gallery.removeReference('aria', p2.id)).toBe(true);
    expect(gallery.list('aria')).toHaveLength(1);
  });

  it('persists per-image ReferenceOverlay transform & opacity memory with clamping', () => {
    const gallery = new ReferenceGallery();
    const ref = gallery.addReference('aria', { url: 'https://example.com/front.png' });

    const def = gallery.getOverlayTransform(ref.id);
    expect(def.opacity).toBeCloseTo(0.4, 2);
    expect(def.scale).toBe(1);

    const updated = gallery.setOverlayTransform(ref.id, {
      translateX: 42,
      translateY: -18,
      scale: 12, // must clamp to 5
      rotateDeg: 15,
      flipX: true,
      opacity: 0.01, // must clamp to 0.1
    });

    expect(updated.translateX).toBe(42);
    expect(updated.translateY).toBe(-18);
    expect(updated.scale).toBe(5);
    expect(updated.opacity).toBeCloseTo(0.1, 2);
    expect(updated.flipX).toBe(true);

    const reset = gallery.resetOverlayTransform(ref.id);
    expect(reset.translateX).toBe(0);
    expect(reset.opacity).toBeCloseTo(0.4, 2);
    expect(reset.flipX).toBe(false);
  });
});
