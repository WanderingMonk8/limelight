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

function averageRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number, number] {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  const minX = Math.max(0, Math.floor(x0 * width));
  const maxX = Math.min(width - 1, Math.floor(x1 * width));
  const minY = Math.max(0, Math.floor(y0 * height));
  const maxY = Math.min(height - 1, Math.floor(y1 * height));

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 128) continue;
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      count++;
    }
  }

  if (count === 0) return [224, 184, 156];
  return [rSum / count, gSum / count, bSum / count];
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

    // Upper crown region -> hair base hue
    const hairRgb = averageRegion(data, size, size, 0.25, 0.08, 0.75, 0.26);
    // Center face region -> skin base hue
    const skinRgb = averageRegion(data, size, size, 0.35, 0.42, 0.65, 0.62);
    // Mid-upper eye band -> saturated accent / iris hue fallback
    const eyeRgb = averageRegion(data, size, size, 0.32, 0.32, 0.68, 0.42);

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
      const m = mat as { name?: string; color?: THREE.Color };
      if (!m.color) continue;
      const matName = `${m.name ?? ''}`.toLowerCase();
      const combined = `${name} ${matName}`;

      if (/hair|bang|ponytail|braid|mat_hair/.test(combined)) {
        m.color.set(palette.hairBaseHex);
        updatedCount++;
      } else if (/iris|mat_eyes|eye_left|eye_right|eyeball/.test(combined)) {
        m.color.set(palette.irisPrimaryHex);
        updatedCount++;
      } else if (/skin|face|head_mesh|neck_mesh|jaw_mouth|forearm|body_skin|mat_skin/.test(combined)) {
        m.color.set(palette.skinHex);
        updatedCount++;
      }
    }
  });

  return updatedCount;
}
