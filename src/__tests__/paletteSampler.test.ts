import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import { applyPaletteToActor, samplePaletteFromImageUrl } from '../quickcast/PaletteSampler';

describe('PaletteSampler', () => {
  it('applies skin, hair, and iris palette colors live to actor materials', () => {
    const actor = createPlaceholderActor({ actorId: 'tint_test' });
    const updated = applyPaletteToActor(actor, {
      skinHex: '#f1d6c5',
      blushHex: '#f4a8b4',
      lipHex: '#d47c86',
      irisPrimaryHex: '#b01e32',
      irisHighlightHex: '#ffd6dc',
      hairBaseHex: '#18181f',
      hairSheenHex: '#4f5266',
    });

    expect(updated).toBeGreaterThanOrEqual(4);

    let hairHex = '';
    let eyeHex = '';
    let headHex = '';
    actor.model.traverse((node) => {
      const m = node as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (m.name === 'hair_cap') hairHex = `#${mat.color.getHexString()}`;
      if (m.name === 'eye_left') eyeHex = `#${mat.color.getHexString()}`;
      if (m.name === 'head_mesh') headHex = `#${mat.color.getHexString()}`;
    });

    expect(hairHex).toBe('#18181f');
    expect(eyeHex).toBe('#b01e32');
    expect(headHex).toBe('#f1d6c5');
    actor.dispose();
  });

  it('returns fallback palette cleanly when DOM Image is unavailable', async () => {
    const fallback = {
      skinHex: '#e0b89c',
      blushHex: '#e89b88',
      lipHex: '#c9786b',
      irisPrimaryHex: '#3d5a80',
      irisHighlightHex: '#d8ecff',
      hairBaseHex: '#2f2420',
      hairSheenHex: '#6a5850',
    };
    const res = await samplePaletteFromImageUrl('blob:fake', fallback);
    expect(res).toEqual(fallback);
  });
});
