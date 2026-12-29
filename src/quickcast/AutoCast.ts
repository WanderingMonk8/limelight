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

export const AnimePaletteSchema = z.object({
  skinHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#f2dcd2'),
  blushHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#f2a6a6'),
  lipHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#d97e82'),
  irisPrimaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3d5a80'),
  irisHighlightHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#d8ecff'),
  hairBaseHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#2f2420'),
  hairSheenHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#6a5850'),
});
export type AnimePalette = z.infer<typeof AnimePaletteSchema>;

export const ModularPicksSchema = z.object({
  hair: z.string().default('hair_medium_wavy'),
  eyeStyle: z.string().default('soft_anime'),
  browStyle: z.string().default('gentle'),
  wardrobe: z.array(z.string()).default(['top', 'bottom', 'shoes']),
});
export type ModularPicks = z.infer<typeof ModularPicksSchema>;

export const SkinDetailsSchema = z.object({
  freckles: z.number().min(0).max(1).default(0),
  moles: z.number().min(0).max(1).default(0),
  scars: z.number().min(0).max(1).default(0),
  blushIntensity: z.number().min(0).max(1).default(0.15),
  lipTintIntensity: z.number().min(0).max(1).default(0.25),
  browThickness: z.number().min(0).max(1).default(0.5),
});
export type SkinDetails = z.infer<typeof SkinDetailsSchema>;

export const AutoCastProfileSchema = z.object({
  actorId: z.string().min(1),
  source: z.enum(['card_avatar', 'persona_avatar', 'custom']).default('card_avatar'),
  baseMesh: BaseMeshIdSchema.default('fem_base'),
  bodyPreset: z.string().default('average'),
  bodyMorphs: z.record(z.number()).default({}),
  faceMorphs: z.record(z.number()).default({}),
  skinDetails: SkinDetailsSchema.optional(),
  heightMeters: z.number().min(1.2).max(2.3).default(1.7),
  hairAsset: z.string().default('hair_medium_wavy'),
  hairTint: z.string().default('#2f2420'),
  eyeColor: z.string().default('#3d5a80'),
  faceMode: FaceModeSchema.default('procedural'),
  palette: AnimePaletteSchema.optional(),
  modularPicks: ModularPicksSchema.optional(),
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

  let eyeColor = '#3d5a80';
  let irisHighlightHex = '#d8ecff';
  if (/\b(red eyes|crimson eyes|ruby eyes)\b/.test(text)) {
    eyeColor = '#b01e32';
    irisHighlightHex = '#ffd6dc';
  } else if (/\b(green eyes|emerald eyes)\b/.test(text)) {
    eyeColor = '#2e7d52';
    irisHighlightHex = '#d6ffe6';
  } else if (/\b(amber eyes|gold eyes|golden eyes)\b/.test(text)) {
    eyeColor = '#b57b28';
    irisHighlightHex = '#fff0c7';
  } else if (/\b(violet eyes|purple eyes|amethyst eyes)\b/.test(text)) {
    eyeColor = '#6f42a6';
    irisHighlightHex = '#ecd8ff';
  } else if (/\b(brown eyes|dark eyes)\b/.test(text)) {
    eyeColor = '#4a3123';
    irisHighlightHex = '#e6c9b8';
  }

  return AutoCastProfileSchema.parse({
    actorId: params.actorId,
    source: params.isUserPersona ? 'persona_avatar' : 'card_avatar',
    baseMesh,
    bodyPreset,
    bodyMorphs: { ...(presetDef.morphs as BodyMorphWeights) },
    heightMeters,
    hairAsset,
    hairTint,
    eyeColor,
    faceMode: 'procedural',
    palette: {
      skinHex: baseHex,
      blushHex: undertone === 'cool' ? '#f4a8b4' : '#e89b88',
      lipHex: undertone === 'cool' ? '#d47c86' : '#c9786b',
      irisPrimaryHex: eyeColor,
      irisHighlightHex,
      hairBaseHex: hairTint,
      hairSheenHex: hairTint === '#1a1a1f' ? '#4f5266' : '#8a7a72',
    },
    modularPicks: {
      hair: hairAsset,
      eyeStyle: 'soft_anime',
      browStyle: 'gentle',
      wardrobe: ['top', 'bottom', 'shoes'],
    },
    complexion: {
      baseHex,
      undertone,
      roughness: 0.55,
      details,
    },
    confirmed: false,
  });
}
