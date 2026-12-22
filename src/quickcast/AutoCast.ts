import { z } from 'zod';
import { BODY_PRESETS, type BodyMorphWeights } from '../actors/BodyMorphBaker';

export const BaseMeshIdSchema = z.enum(['fem_base', 'masc_base', 'neutral_base']);
export type BaseMeshId = z.infer<typeof BaseMeshIdSchema>;

export const SkinUndertoneSchema = z.enum(['warm', 'neutral', 'cool']);
export type SkinUndertone = z.infer<typeof SkinUndertoneSchema>;

export const FaceModeSchema = z.enum(['portrait_map', 'procedural']);
export type FaceMode = z.infer<typeof FaceModeSchema>;

export const SkinComplexionSchema = z.object({
  baseHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#e0b89c'),
  undertone: SkinUndertoneSchema.default('neutral'),
  roughness: z.number().min(0.1).max(1.0).default(0.55),
  details: z.array(z.string()).default([]),
});
export type SkinComplexion = z.infer<typeof SkinComplexionSchema>;

export const AutoCastProfileSchema = z.object({
  actorId: z.string().min(1),
  source: z.enum(['card_avatar', 'persona_avatar', 'custom']).default('card_avatar'),
  baseMesh: BaseMeshIdSchema.default('fem_base'),
  bodyPreset: z.string().default('average'),
  bodyMorphs: z.record(z.number()).default({}),
  heightMeters: z.number().min(1.2).max(2.3).default(1.7),
  hairAsset: z.string().default('hair_medium_wavy'),
  hairTint: z.string().default('#2f2420'),
  eyeColor: z.string().default('#3d5a80'),
  faceMode: FaceModeSchema.default('portrait_map'),
  complexion: SkinComplexionSchema.default({
    baseHex: '#e0b89c',
    undertone: 'neutral',
    roughness: 0.55,
    details: [],
  }),
  confirmed: z.boolean().default(false),
});
export type AutoCastProfile = z.infer<typeof AutoCastProfileSchema>;

/**
 * Deterministic description-only Auto-Cast fallback used when vision LLM is unavailable
 * or to reconcile explicit text traits (which take priority for unseen proportions & height).
 */
export function inferAutoCastFromDescription(params: {
  actorId: string;
  description: string;
  isUserPersona?: boolean;
}): AutoCastProfile {
  const text = params.description.toLowerCase();

  let baseMesh: BaseMeshId = 'neutral_base';
  if (/\b(woman|female|she|her|girl|lady|feminine)\b/.test(text)) {
    baseMesh = 'fem_base';
  } else if (/\b(man|male|he|him|boy|gentleman|masculine)\b/.test(text)) {
    baseMesh = 'masc_base';
  }

  let bodyPreset = 'average';
  if (/\b(petite|tiny|delicate|small frame)\b/.test(text)) bodyPreset = 'petite_slim';
  else if (/\b(curvy|voluptuous|hourglass)\b/.test(text)) bodyPreset = 'hourglass';
  else if (/\b(muscular|broad|hulking|ripped|jacked)\b/.test(text)) bodyPreset = 'broad_muscular';
  else if (/\b(athletic|toned|fit|strong)\b/.test(text)) bodyPreset = 'tall_athletic';
  else if (/\b(slender|slim|lithe|thin)\b/.test(text)) bodyPreset = 'slender';
  else if (/\b(lanky|gangly)\b/.test(text)) bodyPreset = 'lanky';
  else if (/\b(stocky|heavyset|solid build)\b/.test(text)) bodyPreset = 'stocky';
  else if (/\b(soft|plump|chubby|plus[- ]size)\b/.test(text)) bodyPreset = 'soft';

  const presetDef = BODY_PRESETS[bodyPreset] ?? BODY_PRESETS.average;
  let heightMeters = presetDef.defaultHeightMeters;

  // Explicit height parsing (e.g. "178 cm", "1.78m", "5'10\"")
  const cmMatch = text.match(/\b(1[3-9]\d|2[0-2]\d)\s*cm\b/);
  const mMatch = text.match(/\b(1\.\d{1,2}|2\.[0-2]\d?)\s*m\b/);
  const ftInMatch = text.match(/\b([4-7])\s*['′]\s*(\d{1,2})\s*["″]?/);
  if (mMatch) {
    heightMeters = Math.max(1.2, Math.min(2.3, parseFloat(mMatch[1])));
  } else if (cmMatch) {
    heightMeters = Math.max(1.2, Math.min(2.3, parseInt(cmMatch[1], 10) / 100));
  } else if (ftInMatch) {
    const inches = parseInt(ftInMatch[1], 10) * 12 + parseInt(ftInMatch[2], 10);
    heightMeters = Math.max(1.2, Math.min(2.3, Number((inches * 0.0254).toFixed(2))));
  } else if (/\btall\b/.test(text)) {
    heightMeters = Math.min(2.1, heightMeters + 0.12);
  } else if (/\bshort\b/.test(text)) {
    heightMeters = Math.max(1.45, heightMeters - 0.12);
  }

  let baseHex = '#e0b89c';
  let undertone: SkinUndertone = 'neutral';
  if (/\b(dark skin|deep brown|ebony|rich brown)\b/.test(text)) {
    baseHex = '#6d4732';
    undertone = 'warm';
  } else if (/\b(tan|olive|golden|bronze)\b/.test(text)) {
    baseHex = '#c18e67';
    undertone = 'warm';
  } else if (/\b(pale|fair|porcelain|ivory)\b/.test(text)) {
    baseHex = '#f1d6c5';
    undertone = 'cool';
  }

  const details: string[] = [];
  if (/\bfreckle/.test(text)) details.push('freckles');
  if (/\bscar\b|\bscars\b/.test(text)) details.push('scar');
  if (/\bdimple/.test(text)) details.push('dimples');

  let hairTint = '#2f2420';
  if (/\b(blonde|golden hair)\b/.test(text)) hairTint = '#cfa76b';
  else if (/\b(redhead|auburn|ginger)\b/.test(text)) hairTint = '#8f3b28';
  else if (/\b(silver|white hair|platinum)\b/.test(text)) hairTint = '#d5d8de';
  else if (/\b(black hair|raven|jet black)\b/.test(text)) hairTint = '#1a1a1f';

  let hairAsset = 'hair_medium_wavy';
  if (/\b(ponytail)\b/.test(text)) hairAsset = 'hair_ponytail';
  else if (/\b(buzz|shaved)\b/.test(text)) hairAsset = 'hair_buzz';
  else if (/\b(bob|pixie)\b|\bshort\s+(?:\w+\s+)?hair\b/.test(text)) hairAsset = 'hair_short';
  else if (/\blong\s+(?:\w+\s+)?hair\b/.test(text)) hairAsset = 'hair_long_wavy';

  return AutoCastProfileSchema.parse({
    actorId: params.actorId,
    source: params.isUserPersona ? 'persona_avatar' : 'card_avatar',
    baseMesh,
    bodyPreset,
    bodyMorphs: { ...(presetDef.morphs as BodyMorphWeights) },
    heightMeters,
    hairAsset,
    hairTint,
    faceMode: 'portrait_map',
    complexion: {
      baseHex,
      undertone,
      roughness: 0.55,
      details,
    },
    confirmed: false,
  });
}
