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
 * Finds the dominant color cluster inside a normalized region using quantized RGB
 * histogram binning (`binSize = 24`) with mild center-weighting so background
 * margins and narrow specular highlights don't pull the result toward gray.
 * Works accurately for black, brown, blonde, red, silver, white, and pastel colors
 * against both light and dark backgrounds.
 */
export function sampleDominantRegionColor(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number, number] {
  const minX = Math.max(0, Math.floor(x0 * width));
  const maxX = Math.min(width - 1, Math.floor(x1 * width));
  const minY = Math.max(0, Math.floor(y0 * height));
  const maxY = Math.min(height - 1, Math.floor(y1 * height));

  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const halfW = Math.max(1, (maxX - minX) * 0.5);
  const halfH = Math.max(1, (maxY - minY) * 0.5);

  const bins = new Map<number, { rSum: number; gSum: number; bSum: number; weight: number }>();
  const shift = 4; // 16-level quantization per channel

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 128) continue;

      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // Gaussian center weight strongly favors subject pixels over background corners
      const nx = (x - cx) / halfW;
      const ny = (y - cy) / halfH;
      const w = Math.exp(-3.2 * (nx * nx + ny * ny));

      const key = ((r >> shift) << 8) | ((g >> shift) << 4) | (b >> shift);
      let bin = bins.get(key);
      if (!bin) {
        bin = { rSum: 0, gSum: 0, bSum: 0, weight: 0 };
        bins.set(key, bin);
      }
      bin.rSum += r * w;
      bin.gSum += g * w;
      bin.bSum += b * w;
      bin.weight += w;
    }
  }

  let best: { rSum: number; gSum: number; bSum: number; weight: number } | null = null;
  for (const bin of bins.values()) {
    if (!best || bin.weight > best.weight) {
      best = bin;
    }
  }

  if (!best || best.weight <= 0) return [224, 184, 156];
  return [best.rSum / best.weight, best.gSum / best.weight, best.bSum / best.weight];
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

    // Dominant color clustering with Gaussian center weight works for any hair color against light or dark backgrounds
    const hairRgb = sampleDominantRegionColor(data, size, size, 0.28, 0.1, 0.72, 0.28);
    const skinRgb = sampleDominantRegionColor(data, size, size, 0.34, 0.42, 0.66, 0.62);
    const eyeRgb = sampleDominantRegionColor(data, size, size, 0.32, 0.32, 0.68, 0.42);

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

      if (/teeth|tongue/.test(combined)) {
        continue;
      }

      if (/hair|bang|ponytail|braid|mat_hair|eyebrow|eyelash/.test(combined)) {
        applyColor(palette.hairBaseHex, 0.55);
        if (m.isMToonMaterial && m.parametricRimColorFactor) {
          m.parametricRimColorFactor.set(palette.hairSheenHex).multiplyScalar(0.45);
        }
        updatedCount++;
      } else if (/low-poly|base_eyes|eyeball/.test(combined) && !/iris/.test(combined)) {
        // Combined sclera+iris eyeball textures (e.g. MPFB2 Low-poly) must stay white
        // so multiplying mat.color doesn't tint the white sclera dark!
        m.color.set('#ffffff');
        updatedCount++;
      } else if (/iris|mat_eyes|eye_left|eye_right/.test(combined)) {
        applyColor(palette.irisPrimaryHex, 0.75);
        updatedCount++;
      } else if (/skin|face|head_mesh|neck_mesh|jaw_mouth|forearm|body_skin|mat_skin|\.body\b|base_body/.test(combined)) {
        applyColor(palette.skinHex, 0.86);
        updatedCount++;
      }
    }
  });

  return updatedCount;
}
