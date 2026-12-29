import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import type { SkinDetailSettings } from './FaceSculptPresets';
import type { AnimePalette } from './AutoCast';

interface FaceUvBounds {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  uCenter: number;
  vCenter: number;
}

interface CachedSkinMaterial {
  baseCanvas: HTMLCanvasElement;
  workCanvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  faceUv: FaceUvBounds;
  origMap: THREE.Texture | null;
}

const skinCache = new WeakMap<THREE.Material, CachedSkinMaterial>();
const browOrigOpacity = new WeakMap<THREE.Material, number>();

function isSkinMaterial(meshName: string, matName: string): boolean {
  const combined = `${meshName} ${matName}`.toLowerCase();
  if (/teeth|tongue|eyebrow|eyelash|low-poly|base_eyes|iris|eyeball|hair|bang|braid|ponytail/.test(combined)) {
    return false;
  }
  return /skin|face|head_mesh|neck_mesh|jaw_mouth|forearm|body_skin|mat_skin|\.body\b|base_body/.test(combined);
}

function isBrowMaterial(meshName: string, matName: string): boolean {
  const combined = `${meshName} ${matName}`.toLowerCase();
  return /eyebrow|brow/.test(combined);
}

/** Deterministic fast PRNG for repeatable freckles/moles/scars per actor. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function estimateFaceUvBounds(mesh: THREE.Mesh, actor: ActorRig): FaceUvBounds {
  const geo = mesh.geometry;
  const pos = geo?.getAttribute('position');
  const uv = geo?.getAttribute('uv');
  if (!pos || !uv || pos.count === 0) {
    return { uMin: 0.25, uMax: 0.75, vMin: 0.5, vMax: 0.9, uCenter: 0.5, vCenter: 0.7 };
  }

  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const height = Math.max(0.2, yMax - yMin);

  // Use head bone height if present; otherwise top ~16% of mesh vertices
  let headYThreshold = yMax - height * 0.16;
  const headBone = actor.bones.Head;
  if (headBone) {
    const worldHead = new THREE.Vector3();
    headBone.getWorldPosition(worldHead);
    const localHead = mesh.worldToLocal(worldHead.clone());
    if (Number.isFinite(localHead.y) && localHead.y > yMin && localHead.y < yMax) {
      headYThreshold = Math.min(localHead.y - height * 0.015, yMax - height * 0.06);
    }
  }

  // Filter to front-facing head vertices (positive Z in glTF Y-up convention)
  let zFrontMax = -Infinity;
  let zFrontMin = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) >= headYThreshold) {
      const z = pos.getZ(i);
      if (z > zFrontMax) zFrontMax = z;
      if (z < zFrontMin) zFrontMin = z;
    }
  }
  const zMid = (zFrontMax + zFrontMin) * 0.5;

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  let count = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y >= headYThreshold && z >= zMid) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) {
        if (u < uMin) uMin = u;
        if (u > uMax) uMax = u;
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
        count++;
      }
    }
  }

  if (count < 16 || !Number.isFinite(uMin) || uMax - uMin < 0.02 || vMax - vMin < 0.02) {
    return { uMin: 0.25, uMax: 0.75, vMin: 0.5, vMax: 0.9, uCenter: 0.5, vCenter: 0.7 };
  }

  return {
    uMin,
    uMax,
    vMin,
    vMax,
    uCenter: (uMin + uMax) * 0.5,
    vCenter: (vMin + vMax) * 0.5,
  };
}

function getOrCreateCache(
  mesh: THREE.Mesh,
  mat: THREE.MeshStandardMaterial,
  actor: ActorRig,
): CachedSkinMaterial | null {
  const existing = skinCache.get(mat);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;

  const origMap = mat.map ?? null;
  const img = origMap?.image as
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;

  const width = Math.min(
    1024,
    Math.max(256, img && 'width' in img && img.width > 0 ? img.width : 512),
  );
  const height = Math.min(
    1024,
    Math.max(256, img && 'height' in img && img.height > 0 ? img.height : 512),
  );

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;
  const bctx = baseCanvas.getContext('2d');
  if (!bctx) return null;

  if (img) {
    try {
      bctx.drawImage(img as CanvasImageSource, 0, 0, width, height);
    } catch {
      bctx.fillStyle = `#${mat.color.getHexString()}`;
      bctx.fillRect(0, 0, width, height);
    }
  } else {
    bctx.fillStyle = `#${mat.color.getHexString()}`;
    bctx.fillRect(0, 0, width, height);
  }

  const workCanvas = document.createElement('canvas');
  workCanvas.width = width;
  workCanvas.height = height;

  const texture = new THREE.CanvasTexture(workCanvas);
  if (origMap) {
    texture.flipY = origMap.flipY;
    texture.wrapS = origMap.wrapS;
    texture.wrapT = origMap.wrapT;
    texture.colorSpace = origMap.colorSpace;
  } else {
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
  }

  const faceUv = estimateFaceUvBounds(mesh, actor);
  const entry: CachedSkinMaterial = { baseCanvas, workCanvas, texture, faceUv, origMap };
  skinCache.set(mat, entry);
  return entry;
}

function hexToRgba(hex: string, alpha: number): string {
  const c = new THREE.Color(hex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/**
 * Composites non-destructive Skyrim-style Skin Details & Makeup (`freckles`, `moles`,
 * `scars`, `blushIntensity`, `lipTintIntensity`) onto the actor's skin diffuse texture
 * and drives eyebrow opacity/contrast via `browThickness`.
 */
export function applySkinDetailsToActor(
  actor: ActorRig,
  details: SkinDetailSettings,
  palette?: AnimePalette,
): number {
  let updated = 0;

  actor.model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

    for (const rawMat of mats) {
      const mat = rawMat as THREE.MeshStandardMaterial;
      const matName = mat.name ?? '';

      // 1. Brow Thickness → eyebrow opacity/visibility & subtle darkening
      if (isBrowMaterial(mesh.name, matName)) {
        if (!browOrigOpacity.has(mat)) {
          browOrigOpacity.set(mat, typeof mat.opacity === 'number' ? mat.opacity : 1);
        }
        const baseOp = browOrigOpacity.get(mat) ?? 1;
        const t = Math.max(0, Math.min(1, details.browThickness));
        mat.transparent = true;
        mat.opacity = Math.max(0.08, Math.min(1, baseOp * (0.2 + t * 1.15)));
        mat.needsUpdate = true;
        updated++;
        continue;
      }

      // 2. Skin Details & Makeup Canvas compositor
      if (!isSkinMaterial(mesh.name, matName)) continue;

      const cache = getOrCreateCache(mesh, mat, actor);
      if (!cache) continue;

      const { baseCanvas, workCanvas, texture, faceUv } = cache;
      const w = workCanvas.width;
      const h = workCanvas.height;
      const ctx = workCanvas.getContext('2d');
      if (!ctx) continue;

      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(baseCanvas, 0, 0);

      // Map glTF UV (v=0 bottom) to Canvas coords depending on texture.flipY
      const uvToX = (u: number) => u * w;
      const uvToY = (v: number) => (texture.flipY ? (1 - v) * h : v * h);

      const spanU = Math.max(0.04, faceUv.uMax - faceUv.uMin);
      const spanV = Math.max(0.04, faceUv.vMax - faceUv.vMin);
      const facePx = Math.max(24, Math.min(w * spanU, h * spanV));

      const blushHex = palette?.blushHex ?? '#e87a84';
      const lipHex = palette?.lipHex ?? '#c95e6a';

      // Blush (left & right cheeks)
      if (details.blushIntensity > 0.01) {
        const alpha = Math.min(0.55, details.blushIntensity * 0.45);
        const r = facePx * 0.16;
        for (const side of [-1, 1]) {
          const cx = uvToX(faceUv.uCenter + side * spanU * 0.22);
          const cy = uvToY(faceUv.vCenter - spanV * 0.05);
          const grad = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
          grad.addColorStop(0, hexToRgba(blushHex, alpha));
          grad.addColorStop(1, hexToRgba(blushHex, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Lip Tint
      if (details.lipTintIntensity > 0.01) {
        const alpha = Math.min(0.75, details.lipTintIntensity * 0.65);
        const cx = uvToX(faceUv.uCenter);
        const cy = uvToY(faceUv.vCenter - spanV * 0.26);
        const rx = facePx * 0.12;
        const ry = facePx * 0.048;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(1, ry / Math.max(1, rx));
        const grad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        grad.addColorStop(0, hexToRgba(lipHex, alpha));
        grad.addColorStop(1, hexToRgba(lipHex, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Freckles across nose bridge & upper cheeks
      // Fixed tiny radius & natural opacity; slider strictly controls COUNT / density.
      if (details.freckles > 0.01) {
        const rand = mulberry32(4219);
        const count = Math.round(details.freckles * 260);
        for (let i = 0; i < count; i++) {
          // Gaussian-ish cluster biased toward nose bridge & cheekbones
          const g1 = (rand() + rand() - 1) * 0.5;
          const g2 = (rand() + rand() - 1) * 0.5;
          const du = g1 * spanU * 0.68;
          const dv = g2 * spanV * 0.24 - spanV * 0.03;
          const x = uvToX(faceUv.uCenter + du);
          const y = uvToY(faceUv.vCenter + dv);
          const rad = Math.max(0.6, Math.min(1.4, facePx * (0.0018 + rand() * 0.0018)));
          const alpha = 0.2 + rand() * 0.22;
          ctx.fillStyle = `rgba(116, 66, 36, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Beauty marks / Moles
      // Fixed delicate spot size; slider strictly controls HOW MANY appear.
      if (details.moles > 0.01) {
        const rand = mulberry32(9917);
        const count = Math.max(1, Math.round(details.moles * 12));
        for (let i = 0; i < count; i++) {
          const du = (rand() - 0.5) * spanU * 0.68;
          const dv = (rand() - 0.5) * spanV * 0.55;
          const x = uvToX(faceUv.uCenter + du);
          const y = uvToY(faceUv.vCenter + dv);
          const rad = Math.max(0.85, Math.min(1.9, facePx * (0.0028 + rand() * 0.002)));
          const alpha = 0.55 + rand() * 0.2;
          ctx.fillStyle = `rgba(58, 34, 22, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Scars (subtle diagonal healed line across cheek/brow)
      if (details.scars > 0.01) {
        const alpha = Math.min(0.75, details.scars * 0.72);
        const x1 = uvToX(faceUv.uCenter + spanU * 0.14);
        const y1 = uvToY(faceUv.vCenter + spanV * 0.14);
        const x2 = uvToX(faceUv.uCenter + spanU * 0.28);
        const y2 = uvToY(faceUv.vCenter - spanV * 0.18);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = `rgba(176, 108, 108, ${(alpha * 0.65).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.8, facePx * 0.014);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(242, 214, 206, ${(alpha * 0.75).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.8, facePx * 0.006);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
      }

      mat.map = texture;
      texture.needsUpdate = true;
      mat.needsUpdate = true;
      updated++;
    }
  });

  return updated;
}
