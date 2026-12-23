import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import type { AnimePalette } from './AutoCast';

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const a = new THREE.Color(hexA);
  const b = new THREE.Color(hexB);
  a.lerp(b, Math.max(0, Math.min(1, t)));
  return `#${a.getHexString()}`;
}

/**
 * Computes a robust representative color from the given region.
 * For hair (`mode: 'darkest'`), uses the 25th-percentile luminance pixels so
 * bright sky/backgrounds or white specular highlights don't wash out black/dark hair.
 */
function sampleRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  mode: 'average' | 'darkest' = 'average',
): [number, number, number] {
  const pixels: Array<{ r: number; g: number; b: number; lum: number }> = [];

  const minX = Math.max(0, Math.floor(x0 * width));
  const maxX = Math.min(width - 1, Math.floor(x1 * width));
  const minY = Math.max(0, Math.floor(y0 * height));
  const maxY = Math.min(height - 1, Math.floor(y1 * height));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 128) continue;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      pixels.push({ r, g, b, lum: 0.2126 * r + 0.7152 * g + 0.0722 * b });
    }
  }

  if (pixels.length === 0) return [224, 184, 156];

  let subset = pixels;
  if (mode === 'darkest' && pixels.length >= 4) {
    pixels.sort((a, b) => a.lum - b.lum);
    // Focus on the darker 10%–35% band to skip bright backgrounds & pure #000 outlines
    const start = Math.floor(pixels.length * 0.1);
    const end = Math.max(start + 1, Math.floor(pixels.length * 0.35));
    subset = pixels.slice(start, end);
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const p of subset) {
    rSum += p.r;
    gSum += p.g;
    bSum += p.b;
  }
  return [rSum / subset.length, gSum / subset.length, bSum / subset.length];
}

/**
 * Samples dominant hair, skin, and eye hues directly from a reference image URL
 * on an offscreen 64x64 HTML5 Canvas (zero external API cost).
 */
export async function samplePaletteFromImageUrl(
  url: string,
  fallback?: AnimePalette,
): Promise<AnimePalette> {
  const def: AnimePalette = fallback ?? {
    skinHex: '#f2dcd2',
    blushHex: '#f2a6a6',
    lipHex: '#d97e82',
    irisPrimaryHex: '#3d5a80',
    irisHighlightHex: '#d8ecff',
    hairBaseHex: '#2f2420',
    hairSheenHex: '#6a5850',
  };

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { ...def };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = url;
    });

    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ...def };

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Upper crown region -> hair base hue (use darkest band to ignore bright sky/background)
    const hairRgb = sampleRegion(data, size, size, 0.25, 0.08, 0.75, 0.28, 'darkest');
    // Center face region -> skin base hue
    const skinRgb = sampleRegion(data, size, size, 0.35, 0.42, 0.65, 0.62, 'average');
    // Mid-upper eye band -> saturated accent / iris hue fallback
    const eyeRgb = sampleRegion(data, size, size, 0.32, 0.32, 0.68, 0.42, 'average');

    const hairBaseHex = rgbToHex(hairRgb[0], hairRgb[1], hairRgb[2]);
    const skinHex = rgbToHex(skinRgb[0], skinRgb[1], skinRgb[2]);
    const eyeHex = rgbToHex(eyeRgb[0], eyeRgb[1], eyeRgb[2]);

    return {
      skinHex,
      blushHex: mixHex(skinHex, '#e87a84', 0.45),
      lipHex: mixHex(skinHex, '#c95e6a', 0.55),
      irisPrimaryHex: eyeHex,
      irisHighlightHex: mixHex(eyeHex, '#ffffff', 0.6),
      hairBaseHex,
      hairSheenHex: mixHex(hairBaseHex, '#ffffff', 0.28),
    };
  } catch {
    return { ...def };
  }
}

/**
 * Applies `AnimePalette` colors live onto an actor's skin, hair, and eye materials
 * across PBR (`MeshStandardMaterial`), `MeshToonMaterial`, and `MToonMaterial`.
 */
export function applyPaletteToActor(actor: ActorRig, palette: AnimePalette): number {
  let updatedCount = 0;

  actor.model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    const name = `${mesh.name}`.toLowerCase();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const mat of mats) {
      const m = mat as {
        name?: string;
        color?: THREE.Color;
        isMToonMaterial?: boolean;
        shadeColorFactor?: THREE.Color;
        parametricRimColorFactor?: THREE.Color;
        matcapFactor?: THREE.Color;
      };
      if (!m.color) continue;
      const matName = `${m.name ?? ''}`.toLowerCase();
      const combined = `${name} ${matName}`;

      const applyColor = (hex: string, shadeMult = 0.7) => {
        m.color!.set(hex);
        if (m.isMToonMaterial) {
          if (m.shadeColorFactor) {
            m.shadeColorFactor.set(hex).multiplyScalar(shadeMult);
          }
          if (m.matcapFactor) {
            // Keep MToon matcap highlight from washing dark hair back out to white
            m.matcapFactor.set(hex).lerp(new THREE.Color('#ffffff'), 0.2);
          }
        }
      };

      if (/hair|bang|ponytail|braid|mat_hair/.test(combined)) {
        applyColor(palette.hairBaseHex, 0.55);
        if (m.isMToonMaterial && m.parametricRimColorFactor) {
          m.parametricRimColorFactor.set(palette.hairSheenHex).multiplyScalar(0.45);
        }
        updatedCount++;
      } else if (/iris|mat_eyes|eye_left|eye_right|eyeball/.test(combined)) {
        applyColor(palette.irisPrimaryHex, 0.75);
        updatedCount++;
      } else if (/skin|face|head_mesh|neck_mesh|jaw_mouth|forearm|body_skin|mat_skin/.test(combined)) {
        applyColor(palette.skinHex, 0.86);
        updatedCount++;
      }
    }
  });

  return updatedCount;
}
