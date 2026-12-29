import type { ActorRig } from '../types/actor';

export type FaceSculptGroup = 'Eyes' | 'Brows' | 'Nose' | 'Lips' | 'Cheeks' | 'Jaw & Chin';

export interface FaceSculptSliderSpec {
  key: string;
  label: string;
  group: FaceSculptGroup;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

/**
 * Canonical Skyrim-style face-sculpting sliders mapped directly to optional head
 * morph targets on custom/base `.glb` and `.vrm` actors.
 */
export const FACE_SCULPT_SLIDERS: readonly FaceSculptSliderSpec[] = [
  // Eyes
  { key: 'eye_size', label: 'Eye Size', group: 'Eyes', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'eye_spacing', label: 'Eye Spacing', group: 'Eyes', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'eye_tilt', label: 'Eye Tilt', group: 'Eyes', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  // Brows
  { key: 'brow_height', label: 'Brow Height', group: 'Brows', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'brow_arch', label: 'Brow Arch', group: 'Brows', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  // Nose
  { key: 'nose_bridge', label: 'Nose Bridge', group: 'Nose', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'nose_width', label: 'Nose Width', group: 'Nose', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'nose_length', label: 'Nose Length', group: 'Nose', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'nose_tip_angle', label: 'Tip Angle', group: 'Nose', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  // Lips
  { key: 'lip_width', label: 'Lip Width', group: 'Lips', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'lip_fullness_upper', label: 'Upper Lip', group: 'Lips', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'lip_fullness_lower', label: 'Lower Lip', group: 'Lips', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  // Cheeks
  { key: 'cheekbone_width', label: 'Cheekbone Width', group: 'Cheeks', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'cheek_fullness', label: 'Cheek Fullness', group: 'Cheeks', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  // Jaw & Chin
  { key: 'jaw_width', label: 'Jaw Width', group: 'Jaw & Chin', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'chin_length', label: 'Chin Length', group: 'Jaw & Chin', min: -1, max: 1, step: 0.05, defaultValue: 0 },
  { key: 'chin_projection', label: 'Chin Projection', group: 'Jaw & Chin', min: -1, max: 1, step: 0.05, defaultValue: 0 },
] as const;

export interface SkinDetailSettings {
  freckles: number;
  moles: number;
  scars: number;
  blushIntensity: number;
  lipTintIntensity: number;
  browThickness: number;
}

export const DEFAULT_SKIN_DETAILS: SkinDetailSettings = {
  freckles: 0,
  moles: 0,
  scars: 0,
  blushIntensity: 0.15,
  lipTintIntensity: 0.25,
  browThickness: 0.5,
};

export interface SkinDetailSliderSpec {
  key: keyof SkinDetailSettings;
  label: string;
  min: number;
  max: number;
  step: number;
}

export const SKIN_DETAIL_SLIDERS: readonly SkinDetailSliderSpec[] = [
  { key: 'freckles', label: 'Freckles', min: 0, max: 1, step: 0.05 },
  { key: 'moles', label: 'Beauty Marks / Moles', min: 0, max: 1, step: 0.05 },
  { key: 'scars', label: 'Scars', min: 0, max: 1, step: 0.05 },
  { key: 'blushIntensity', label: 'Blush Intensity', min: 0, max: 1, step: 0.05 },
  { key: 'lipTintIntensity', label: 'Lip Tint', min: 0, max: 1, step: 0.05 },
  { key: 'browThickness', label: 'Brow Thickness', min: 0, max: 1, step: 0.05 },
] as const;

/**
 * Applies Skyrim-style `faceMorphs` weights to matching morph target channels on an ActorRig.
 * Safely ignores keys that do not exist on the loaded model (so clean base meshes never error).
 */
export function applyFaceSculptToActor(
  actor: ActorRig,
  faceMorphs: Record<string, number>,
): number {
  let applied = 0;

  // Match case-insensitively both through `actor.blendshapes` and directly on `mesh.morphTargetDictionary`
  // so any `.glb`/`.vrm` with embedded face-sculpt shape keys deforms live immediately.
  const wanted = new Map<string, number>();
  for (const spec of FACE_SCULPT_SLIDERS) {
    const raw = faceMorphs[spec.key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
    wanted.set(spec.key.toLowerCase(), Math.max(spec.min, Math.min(spec.max, raw)));
  }
  if (wanted.size === 0) return 0;

  actor.model.traverse((node) => {
    const mesh = node as {
      isMesh?: boolean;
      morphTargetDictionary?: Record<string, number>;
      morphTargetInfluences?: number[];
    };
    if (!mesh.isMesh || !mesh.morphTargetDictionary || !mesh.morphTargetInfluences) return;
    for (const [rawKey, idx] of Object.entries(mesh.morphTargetDictionary)) {
      const val = wanted.get(rawKey.toLowerCase());
      if (val !== undefined) {
        mesh.morphTargetInfluences[idx] = val;
        applied += 1;
      }
    }
  });

  if (applied === 0) {
    for (const [key, val] of wanted.entries()) {
      const handles = actor.blendshapes.get(key);
      if (!handles || handles.length === 0) continue;
      for (const h of handles) {
        if (h.mesh.morphTargetInfluences) {
          h.mesh.morphTargetInfluences[h.index] = val;
          applied += 1;
        }
      }
    }
  }

  return applied;
}

export function countFaceSculptMorphs(actor: ActorRig): number {
  const wanted = new Set(FACE_SCULPT_SLIDERS.map((s) => s.key.toLowerCase()));
  const found = new Set<string>();
  actor.model.traverse((node) => {
    const mesh = node as {
      isMesh?: boolean;
      morphTargetDictionary?: Record<string, number>;
    };
    if (!mesh.isMesh || !mesh.morphTargetDictionary) return;
    for (const rawKey of Object.keys(mesh.morphTargetDictionary)) {
      const lower = rawKey.toLowerCase();
      if (wanted.has(lower)) found.add(lower);
    }
  });
  for (const key of wanted) {
    if (actor.blendshapes.has(key)) found.add(key);
  }
  return found.size;
}

export function listFaceSculptGroups(): FaceSculptGroup[] {
  return ['Eyes', 'Brows', 'Nose', 'Lips', 'Cheeks', 'Jaw & Chin'];
}
