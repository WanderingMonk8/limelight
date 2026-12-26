import type { BodyMorphWeights } from '../actors/BodyMorphBaker';
import { inferAutoCastFromDescription, type AutoCastProfile } from './AutoCast';

export interface CardScanInput {
  cardName?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  avatarUrl?: string;
  userName?: string;
  userDescription?: string;
  userAvatarUrl?: string;
}

export interface ScannedCharacterCandidate {
  actorId: string;
  displayName: string;
  isUserPersona: boolean;
  avatarUrl?: string;
  description: string;
  profile: AutoCastProfile;
}

export interface CharacterSliderSpec {
  key: keyof BodyMorphWeights;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export const CHARACTER_BODY_SLIDERS: readonly CharacterSliderSpec[] = [
  { key: 'build_slim', label: 'Slim Build', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'build_heavy', label: 'Heavy Build', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'muscle_tone', label: 'Muscle Tone', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'shoulder_width', label: 'Shoulder Width', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'waist_width', label: 'Waist Width', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'hip_width', label: 'Hip Width', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'chest_size', label: 'Chest Size', min: -1, max: 2, step: 0.05, defaultValue: 0 },
  { key: 'torso_ratio', label: 'Torso / Leg Ratio', min: -1, max: 1, step: 0.05, defaultValue: 0 },
] as const;

function slugifyId(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'character'
  );
}

/**
 * Scans a character card (and optional user persona) to produce pre-populated
 * character candidates with inferred Auto-Cast profiles and avatar references.
 */
export function scanCardForCharacters(input: CardScanInput): ScannedCharacterCandidate[] {
  const candidates: ScannedCharacterCandidate[] = [];
  const combinedDesc = [input.description, input.personality, input.scenario]
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .join('\n')
    .trim();

  if (input.cardName?.trim()) {
    const displayName = input.cardName.trim();
    const actorId = slugifyId(displayName);
    const profile = inferAutoCastFromDescription({
      actorId,
      description: combinedDesc || displayName,
      isUserPersona: false,
    });
    candidates.push({
      actorId,
      displayName,
      isUserPersona: false,
      avatarUrl: input.avatarUrl?.trim() || undefined,
      description: combinedDesc,
      profile,
    });
  }

  if (input.userName?.trim() || input.userDescription?.trim() || input.userAvatarUrl?.trim()) {
    const displayName = input.userName?.trim() || 'User';
    const desc = input.userDescription?.trim() || displayName;
    const profile = inferAutoCastFromDescription({
      actorId: 'user',
      description: desc,
      isUserPersona: true,
    });
    candidates.push({
      actorId: 'user',
      displayName,
      isUserPersona: true,
      avatarUrl: input.userAvatarUrl?.trim() || undefined,
      description: desc,
      profile,
    });
  }

  return candidates;
}

/**
 * Merges Skyrim-style slider edits into a cloned `BodyMorphWeights` record,
 * clamping every value to its canonical slider spec bounds.
 */
export function applySliderValuesToMorphs(
  base: BodyMorphWeights,
  sliders: Partial<Record<keyof BodyMorphWeights, number>>,
): BodyMorphWeights {
  const next: BodyMorphWeights = { ...base };
  for (const spec of CHARACTER_BODY_SLIDERS) {
    const raw = sliders[spec.key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      next[spec.key] = Math.max(spec.min, Math.min(spec.max, Number(raw.toFixed(3))));
    }
  }
  return next;
}
