import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import {
  applyPaletteToActor,
  sampleDominantRegionColor,
  samplePaletteFromImageUrl,
} from '../quickcast/PaletteSampler';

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

  it('extracts dominant hair color for both dark-on-light and light-on-dark images', () => {
    const size = 16;
    // Case 1: black subject in center surrounded by bright white background
    const darkOnLight = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const isHair = x >= 4 && x <= 11 && y >= 2 && y <= 13;
        const v = isHair ? 24 : 250;
        darkOnLight[i] = v;
        darkOnLight[i + 1] = v;
        darkOnLight[i + 2] = isHair ? 30 : 250;
        darkOnLight[i + 3] = 255;
      }
    }
    const [dr, dg, db] = sampleDominantRegionColor(darkOnLight, size, size, 0, 0, 1, 1);
    expect(dr).toBeLessThan(40);
    expect(dg).toBeLessThan(40);
    expect(db).toBeLessThan(45);

    // Case 2: bright blonde hair in center surrounded by dark background
    const blondeOnDark = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const isHair = x >= 4 && x <= 11 && y >= 2 && y <= 13;
        blondeOnDark[i] = isHair ? 235 : 15;
        blondeOnDark[i + 1] = isHair ? 200 : 15;
        blondeOnDark[i + 2] = isHair ? 120 : 20;
        blondeOnDark[i + 3] = 255;
      }
    }
    const [br, bg, bb] = sampleDominantRegionColor(blondeOnDark, size, size, 0, 0, 1, 1);
    expect(br).toBeGreaterThan(200);
    expect(bg).toBeGreaterThan(170);
    expect(bb).toBeGreaterThan(90);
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
