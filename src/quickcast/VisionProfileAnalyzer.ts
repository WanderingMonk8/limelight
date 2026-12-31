import { BODY_MORPH_KEYS, BODY_PRESETS } from '../actors/BodyMorphBaker';
import { extractJsonFromLlmResponse } from '../director/DirectorService';
import type { AutoCastProfile, BaseMeshId } from './AutoCast';
import {
  DEFAULT_SKIN_DETAILS,
  FACE_SCULPT_SLIDERS,
  SKIN_DETAIL_SLIDERS,
  type SkinDetailSettings,
} from './FaceSculptPresets';

export interface VisionLlmRequest {
  prompt: string;
  imageDataUrls: string[];
  connectionId?: string;
}

export type VisionLlmFn = (req: VisionLlmRequest) => Promise<string>;

export const EMBEDDED_HAIR_STYLE_IDS = [
  'none',
  'Afro01',
  'Bob01',
  'Bob02',
  'Braid01',
  'Long01',
  'Ponytail01',
  'Short01',
  'Short02',
  'Short03',
  'Short04',
] as const;

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function asFinite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function asHex(v: unknown): string | undefined {
  return typeof v === 'string' && HEX_RE.test(v.trim()) ? v.trim().toLowerCase() : undefined;
}

/**
 * Converts an object URL / image URL into a compact JPEG data URL suitable for vision LLM APIs.
 * Already-encoded `data:` URLs are returned as-is.
 */
export async function imageUrlToDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:')) return url;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;

  return new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxSide = 768;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 512) * scale));
        const h = Math.max(1, Math.round((img.height || 512) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Builds the strict JSON prompt instructing a Vision LLM to map the character
 * reference image(s) into EVERY Limelight customization option.
 */
export function buildVisionProfilePrompt(actorId: string): string {
  const presetList = Object.keys(BODY_PRESETS).join(', ');
  const hairList = EMBEDDED_HAIR_STYLE_IDS.join(', ');
  const bodyKeys = BODY_MORPH_KEYS.join(', ');
  const faceKeys = FACE_SCULPT_SLIDERS.map((s) => s.key).join(', ');
  const skinKeys = SKIN_DETAIL_SLIDERS.map((s) => s.key).join(', ');

  return `You are a 3D character customization analyzer for Limelight.
Examine the attached reference image(s) for character "${actorId}" and convert their appearance into EVERY customization option below.
Return ONLY a single valid JSON object (no markdown fences, no commentary). Omit nothing you can reasonably infer from the image.

Schema & Ranges:
{
  "baseMesh": "fem_base" | "masc_base" | "neutral_base",
  "bodyPreset": one of [${presetList}],
  "heightMeters": number (1.35 to 2.15),
  "hairAsset": one of [${hairList}],
  "palette": {
    "skinHex": "#rrggbb",
    "blushHex": "#rrggbb",
    "lipHex": "#rrggbb",
    "irisPrimaryHex": "#rrggbb",
    "irisHighlightHex": "#rrggbb",
    "hairBaseHex": "#rrggbb",
    "hairSheenHex": "#rrggbb"
  },
  "bodyMorphs": {
    // Keys: ${bodyKeys}
    // Ranges: chest_size [0..2], breast_size [0..2], buttock_size [-0.5..2], stomach_size [-1..1.5], all others [-1..1]
  },
  "faceMorphs": {
    // Keys: ${faceKeys}
    // Range: all [-1..1], 0 = neutral average
  },
  "skinDetails": {
    // Keys: ${skinKeys}
    // Range: all [0..1] (freckles/moles/scars = count/visibility, browThickness = 0 thin .. 1 thick)
  }
}`;
}

/**
 * Safely merges a raw Vision LLM JSON object into a cloned `AutoCastProfile`,
 * strictly clamping every number to its valid slider range and validating hex colors & enums.
 */
export function mergeVisionResultIntoProfile(
  base: AutoCastProfile,
  rawJson: unknown,
): { profile: AutoCastProfile; appliedFields: number } {
  const next = structuredClone(base);
  if (!rawJson || typeof rawJson !== 'object') {
    return { profile: next, appliedFields: 0 };
  }
  const obj = rawJson as Record<string, unknown>;
  let appliedFields = 0;

  if (obj.baseMesh === 'fem_base' || obj.baseMesh === 'masc_base' || obj.baseMesh === 'neutral_base') {
    next.baseMesh = obj.baseMesh as BaseMeshId;
    appliedFields++;
  }

  if (typeof obj.bodyPreset === 'string' && obj.bodyPreset in BODY_PRESETS) {
    next.bodyPreset = obj.bodyPreset;
    appliedFields++;
  }

  const h = asFinite(obj.heightMeters);
  if (h !== undefined) {
    next.heightMeters = Number(clamp(h, 1.35, 2.15).toFixed(2));
    appliedFields++;
  }

  if (typeof obj.hairAsset === 'string') {
    const clean = obj.hairAsset.trim().replace(/^hair_/i, '');
    const match = EMBEDDED_HAIR_STYLE_IDS.find((id) => id.toLowerCase() === clean.toLowerCase());
    if (match) {
      next.hairAsset = match;
      if (next.modularPicks) next.modularPicks.hair = match;
      appliedFields++;
    }
  }

  if (obj.palette && typeof obj.palette === 'object') {
    const p = obj.palette as Record<string, unknown>;
    if (!next.palette) {
      next.palette = {
        skinHex: next.complexion.baseHex,
        blushHex: '#e89b88',
        lipHex: '#c9786b',
        irisPrimaryHex: next.eyeColor,
        irisHighlightHex: '#d8ecff',
        hairBaseHex: next.hairTint,
        hairSheenHex: '#8a7a72',
      };
    }
    const hexMap: Array<keyof NonNullable<AutoCastProfile['palette']>> = [
      'skinHex',
      'blushHex',
      'lipHex',
      'irisPrimaryHex',
      'irisHighlightHex',
      'hairBaseHex',
      'hairSheenHex',
    ];
    for (const k of hexMap) {
      const hex = asHex(p[k]);
      if (hex) {
        next.palette[k] = hex;
        appliedFields++;
      }
    }
    next.complexion.baseHex = next.palette.skinHex;
    next.hairTint = next.palette.hairBaseHex;
    next.eyeColor = next.palette.irisPrimaryHex;
  }

  if (obj.bodyMorphs && typeof obj.bodyMorphs === 'object') {
    const bm = obj.bodyMorphs as Record<string, unknown>;
    for (const key of BODY_MORPH_KEYS) {
      const v = asFinite(bm[key]);
      if (v === undefined) continue;
      const minVal = key === 'chest_size' || key === 'breast_size' ? 0 : key === 'buttock_size' ? -0.5 : -1;
      const maxVal =
        key === 'chest_size' || key === 'breast_size' || key === 'buttock_size'
          ? 2
          : key === 'stomach_size'
            ? 1.5
            : 1;
      next.bodyMorphs[key] = Number(clamp(v, minVal, maxVal).toFixed(2));
      appliedFields++;
    }
  }

  if (obj.faceMorphs && typeof obj.faceMorphs === 'object') {
    const fm = obj.faceMorphs as Record<string, unknown>;
    if (!next.faceMorphs) next.faceMorphs = {};
    for (const spec of FACE_SCULPT_SLIDERS) {
      const v = asFinite(fm[spec.key]);
      if (v === undefined) continue;
      next.faceMorphs[spec.key] = Number(clamp(v, spec.min, spec.max).toFixed(2));
      appliedFields++;
    }
  }

  if (obj.skinDetails && typeof obj.skinDetails === 'object') {
    const sd = obj.skinDetails as Record<string, unknown>;
    const merged: SkinDetailSettings = {
      ...DEFAULT_SKIN_DETAILS,
      ...(next.skinDetails ?? {}),
    };
    for (const spec of SKIN_DETAIL_SLIDERS) {
      const v = asFinite(sd[spec.key]);
      if (v === undefined) continue;
      merged[spec.key] = Number(clamp(v, spec.min, spec.max).toFixed(2));
      appliedFields++;
    }
    next.skinDetails = merged;
  }

  return { profile: next, appliedFields };
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1] || 'image/jpeg', base64: m[2] };
}

/**
 * Default Lumiverse REST vision-completion caller using the real
 * `POST /api/v1/generate/quiet` endpoint and Lumiverse's native `image` part schema.
 */
export async function callLumiverseVisionLlm(req: VisionLlmRequest): Promise<string> {
  if (typeof fetch !== 'function') {
    throw new Error('fetch unavailable');
  }
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: req.prompt }];
  for (const dataUrl of req.imageDataUrls.slice(0, 4)) {
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) continue;
    content.push({
      type: 'image',
      data: parsed.base64,
      mime_type: parsed.mimeType,
    });
  }

  const body: Record<string, unknown> = {
    ...(req.connectionId ? { connection_id: req.connectionId } : {}),
    messages: [{ role: 'user', content }],
    parameters: {
      temperature: 0.2,
      max_tokens: 2400,
    },
  };

  const res = await fetch('/api/v1/generate/quiet', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: string };
      detail = errBody?.error ? `: ${errBody.error}` : '';
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(`HTTP ${res.status}${detail}`);
  }
  const data = (await res.json()) as {
    content?: string;
    text?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.content ?? data.text ?? data.choices?.[0]?.message?.content ?? '';
  if (!text) throw new Error('Vision LLM returned empty response');
  return text;
}

/**
 * Parses Vision LLM output tolerantly: strips `<think>...</think>` blocks,
 * markdown fences, JS `//` comments, and trailing commas, and falls back to
 * closing an accidentally truncated JSON object if needed.
 */
export function parseVisionJsonTolerantly(rawText: string): unknown {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .replace(/```/g, '')
    .trim();

  try {
    return extractJsonFromLlmResponse(cleaned);
  } catch {
    // Strip // comments & trailing commas before retrying
    const start = cleaned.indexOf('{');
    if (start < 0) throw new Error('No JSON object found in Vision LLM response');
    let body = cleaned
      .slice(start)
      .replace(/\/\/[^\n]*/g, '')
      .replace(/,\s*([}\]])/g, '$1');

    // Attempt full parse first
    try {
      return JSON.parse(body);
    } catch {
      // Repair truncated JSON: trim incomplete trailing property & balance braces
      body = body.replace(/,\s*"[^"]*"\s*:\s*[^,{}[\]]*$/, '');
      body = body.replace(/,\s*$/, '');
      const openCurly = (body.match(/\{/g) ?? []).length;
      const closeCurly = (body.match(/\}/g) ?? []).length;
      if (openCurly > closeCurly) {
        body += '}'.repeat(openCurly - closeCurly);
      }
      return JSON.parse(body);
    }
  }
}

/**
 * Analyzes reference image URLs with the configured Vision LLM (if provided or reachable)
 * and merges every valid customization option onto `baseProfile`.
 */
export async function analyzeReferencesWithVisionLlm(params: {
  baseProfile: AutoCastProfile;
  imageUrls: string[];
  visionLlm?: VisionLlmFn | null;
  connectionId?: string;
}): Promise<{
  profile: AutoCastProfile;
  usedVision: boolean;
  appliedFields: number;
  error?: string;
}> {
  const dataUrls = (
    await Promise.all(params.imageUrls.slice(-4).map((u) => imageUrlToDataUrl(u)))
  ).filter((u): u is string => Boolean(u));

  if (dataUrls.length === 0) {
    return {
      profile: structuredClone(params.baseProfile),
      usedVision: false,
      appliedFields: 0,
      error: 'Could not encode reference image',
    };
  }

  const prompt = buildVisionProfilePrompt(params.baseProfile.actorId);
  const caller = params.visionLlm ?? callLumiverseVisionLlm;
  try {
    const rawText = await caller({
      prompt,
      imageDataUrls: dataUrls,
      connectionId: params.connectionId,
    });
    const parsed = parseVisionJsonTolerantly(rawText);
    const { profile, appliedFields } = mergeVisionResultIntoProfile(params.baseProfile, parsed);
    return {
      profile,
      usedVision: appliedFields > 0,
      appliedFields,
      error: appliedFields === 0 ? 'Vision LLM returned no matching fields' : undefined,
    };
  } catch (err) {
    return {
      profile: structuredClone(params.baseProfile),
      usedVision: false,
      appliedFields: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
