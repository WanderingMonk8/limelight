import type { AnimePalette, SkinComplexion } from './AutoCast';

export interface FaceAlignment {
  /** Horizontal nudge in [-0.2, 0.2]. */
  offsetX: number;
  /** Vertical nudge in [-0.2, 0.2]. */
  offsetY: number;
  /** Uniform zoom scale in [0.7, 1.5]. */
  scale: number;
}

export interface ProceduralFaceOptions {
  complexion: SkinComplexion;
  eyeColor: string;
  lipColor?: string;
  browColor?: string;
  size?: number;
}

/**
 * Strict UV-ready prompt for `spindle.imageGen.generate()` ("Normalize for 3D")
 * to eliminate 3/4 angles, hair occlusion, or harsh lighting before face-mapping.
 */
export function buildFaceNormalizePrompt(characterSummary?: string): string {
  const base =
    'Symmetrical straight-on front view portrait, flat diffuse studio lighting, neutral closed-mouth expression, hair pulled completely back off forehead and cheeks, plain solid background, UV texture ready, no shadows, no glasses';
  return characterSummary?.trim() ? `${characterSummary.trim()}, ${base}` : base;
}

/**
 * Generates a clean procedural/stylized face texture (PNG/WebP data URL) on a 2D canvas.
 * Used as the zero-artifact fallback when an avatar is heavily stylized, non-frontal, or obscured.
 */
export function renderProceduralFaceDataUrl(options: ProceduralFaceOptions): string | null {
  if (typeof document === 'undefined') return null;
  const size = options.size ?? 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Skin base fill
  ctx.fillStyle = options.complexion.baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle cheek warmth gradient
  const cheekGrad = ctx.createRadialGradient(
    size * 0.3,
    size * 0.58,
    size * 0.02,
    size * 0.3,
    size * 0.58,
    size * 0.16,
  );
  cheekGrad.addColorStop(0, 'rgba(220, 120, 110, 0.18)');
  cheekGrad.addColorStop(1, 'rgba(220, 120, 110, 0)');
  ctx.fillStyle = cheekGrad;
  ctx.fillRect(0, 0, size, size);

  const cheekGradR = ctx.createRadialGradient(
    size * 0.7,
    size * 0.58,
    size * 0.02,
    size * 0.7,
    size * 0.58,
    size * 0.16,
  );
  cheekGradR.addColorStop(0, 'rgba(220, 120, 110, 0.18)');
  cheekGradR.addColorStop(1, 'rgba(220, 120, 110, 0)');
  ctx.fillStyle = cheekGradR;
  ctx.fillRect(0, 0, size, size);

  // Eyebrows
  ctx.strokeStyle = options.browColor ?? '#2f2420';
  ctx.lineWidth = size * 0.018;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.25, size * 0.39);
  ctx.quadraticCurveTo(size * 0.34, size * 0.355, size * 0.42, size * 0.385);
  ctx.moveTo(size * 0.75, size * 0.39);
  ctx.quadraticCurveTo(size * 0.66, size * 0.355, size * 0.58, size * 0.385);
  ctx.stroke();

  // Eyes (sclera + iris + pupil)
  const drawEye = (cx: number, cy: number) => {
    ctx.fillStyle = '#f6f6f8';
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.068, size * 0.036, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = options.eyeColor;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.029, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#14171f';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.014, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - size * 0.009, cy - size * 0.009, size * 0.006, 0, Math.PI * 2);
    ctx.fill();
  };

  drawEye(size * 0.34, size * 0.46);
  drawEye(size * 0.66, size * 0.46);

  // Subtle nose bridge
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
  ctx.lineWidth = size * 0.008;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.48);
  ctx.lineTo(size * 0.5, size * 0.6);
  ctx.stroke();

  // Neutral soft lips
  ctx.fillStyle = options.lipColor ?? '#c47b78';
  ctx.beginPath();
  ctx.moveTo(size * 0.41, size * 0.72);
  ctx.quadraticCurveTo(size * 0.5, size * 0.68, size * 0.59, size * 0.72);
  ctx.quadraticCurveTo(size * 0.5, size * 0.77, size * 0.41, size * 0.72);
  ctx.fill();

  return canvas.toDataURL('image/webp', 0.9);
}

/**
 * Composites a portrait image onto a skin-toned 512px–1024px WebP texture using
 * an oval feathered alpha mask and eye/mouth alignment nudge.
 */
export function compositePortraitFaceToDataUrl(
  image: CanvasImageSource,
  complexion: SkinComplexion,
  alignment: FaceAlignment = { offsetX: 0, offsetY: 0, scale: 1 },
  size = 512,
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Fill background with reconciled complexion base color
  ctx.fillStyle = complexion.baseHex;
  ctx.fillRect(0, 0, size, size);

  // Draw portrait into an offscreen mask canvas for feathered oval alpha compositing
  const faceLayer = document.createElement('canvas');
  faceLayer.width = size;
  faceLayer.height = size;
  const fCtx = faceLayer.getContext('2d');
  if (!fCtx) return null;

  const drawSize = size * Math.max(0.7, Math.min(1.5, alignment.scale));
  const dx = (size - drawSize) / 2 + alignment.offsetX * size;
  const dy = (size - drawSize) / 2 + alignment.offsetY * size;
  fCtx.drawImage(image, dx, dy, drawSize, drawSize);

  // Feathered oval alpha mask
  fCtx.globalCompositeOperation = 'destination-in';
  const maskGrad = fCtx.createRadialGradient(
    size * 0.5,
    size * 0.52,
    size * 0.24,
    size * 0.5,
    size * 0.52,
    size * 0.44,
  );
  maskGrad.addColorStop(0, 'rgba(0,0,0,1)');
  maskGrad.addColorStop(0.75, 'rgba(0,0,0,0.92)');
  maskGrad.addColorStop(1, 'rgba(0,0,0,0)');
  fCtx.fillStyle = maskGrad;
  fCtx.fillRect(0, 0, size, size);

  ctx.drawImage(faceLayer, 0, 0);
  return canvas.toDataURL('image/webp', 0.9);
}

/**
 * Vision-to-VRM 2D Canvas synthesizer for `mat_skin`:
 * Layers base skin tone + soft cheek blush + lip tint without warping a 2D photo.
 */
export function synthesizeAnimeSkinTextureDataUrl(
  palette: AnimePalette,
  size = 512,
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = palette.skinHex;
  ctx.fillRect(0, 0, size, size);

  // Soft anime cheek blush ovals
  const drawBlush = (cx: number, cy: number) => {
    const grad = ctx.createRadialGradient(cx, cy, size * 0.02, cx, cy, size * 0.16);
    grad.addColorStop(0, palette.blushHex);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.globalAlpha = 0.36;
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  };
  drawBlush(size * 0.28, size * 0.56);
  drawBlush(size * 0.72, size * 0.56);

  // Subtle clean lip tint band
  ctx.fillStyle = palette.lipHex;
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.72, size * 0.09, size * 0.028, 0, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/webp', 0.9);
}

/**
 * Vision-to-VRM 2D Canvas synthesizer for `mat_eyes`:
 * Layers iris gradient + dark pupil + crisp anime highlight glint.
 */
export function synthesizeAnimeIrisTextureDataUrl(
  palette: AnimePalette,
  size = 512,
): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = size * 0.5;
  const cy = size * 0.5;

  // Sclera backdrop
  ctx.fillStyle = '#fbfbfd';
  ctx.fillRect(0, 0, size, size);

  // Layered iris gradient
  const grad = ctx.createRadialGradient(cx, cy * 1.08, size * 0.06, cx, cy, size * 0.42);
  grad.addColorStop(0, palette.irisHighlightHex);
  grad.addColorStop(0.55, palette.irisPrimaryHex);
  grad.addColorStop(1, '#1a1c28');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // Pupil
  ctx.fillStyle = '#14151e';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.16, 0, Math.PI * 2);
  ctx.fill();

  // Crisp anime specular catchlight
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(cx - size * 0.13, cy - size * 0.15, size * 0.075, size * 0.055, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + size * 0.15, cy + size * 0.14, size * 0.032, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toDataURL('image/webp', 0.9);
}
