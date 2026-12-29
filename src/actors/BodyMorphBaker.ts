import * as THREE from 'three';

export const BODY_MORPH_KEYS = [
  'build_slim',
  'build_heavy',
  'muscle_tone',
  'shoulder_width',
  'chest_size',
  'breast_size',
  'breast_firmness',
  'breast_spacing',
  'breast_shape',
  'waist_width',
  'stomach_size',
  'stomach_firmness',
  'hip_width',
  'buttock_size',
  'buttock_firmness',
  'buttock_shape',
  'torso_ratio',
] as const;

export type BodyMorphKey = (typeof BODY_MORPH_KEYS)[number];
export type BodyMorphWeights = Partial<Record<BodyMorphKey, number>>;

export interface BodyPresetDefinition {
  id: string;
  label: string;
  defaultHeightMeters: number;
  morphs: BodyMorphWeights;
}

/**
 * 14 curated body presets (PRD Section 3.1: 12–16 curated presets).
 */
export const BODY_PRESETS: Record<string, BodyPresetDefinition> = {
  average: {
    id: 'average',
    label: 'Average',
    defaultHeightMeters: 1.7,
    morphs: {},
  },
  petite_slim: {
    id: 'petite_slim',
    label: 'Petite Slim',
    defaultHeightMeters: 1.56,
    morphs: { build_slim: 0.72, shoulder_width: -0.25, waist_width: -0.35, chest_size: -0.2 },
  },
  slender: {
    id: 'slender',
    label: 'Slender',
    defaultHeightMeters: 1.68,
    morphs: { build_slim: 0.6, waist_width: -0.3, torso_ratio: 0.15 },
  },
  lanky: {
    id: 'lanky',
    label: 'Lanky',
    defaultHeightMeters: 1.86,
    morphs: { build_slim: 0.68, shoulder_width: -0.15, torso_ratio: 0.25 },
  },
  tall_athletic: {
    id: 'tall_athletic',
    label: 'Tall Athletic',
    defaultHeightMeters: 1.84,
    morphs: { muscle_tone: 0.65, shoulder_width: 0.3, waist_width: -0.2 },
  },
  curvy: {
    id: 'curvy',
    label: 'Curvy',
    defaultHeightMeters: 1.65,
    morphs: { chest_size: 0.55, waist_width: -0.35, hip_width: 0.65 },
  },
  hourglass: {
    id: 'hourglass',
    label: 'Hourglass',
    defaultHeightMeters: 1.67,
    morphs: { chest_size: 0.62, waist_width: -0.5, hip_width: 0.72 },
  },
  broad_muscular: {
    id: 'broad_muscular',
    label: 'Broad Muscular',
    defaultHeightMeters: 1.88,
    morphs: { muscle_tone: 0.85, shoulder_width: 0.65, chest_size: 0.45, waist_width: -0.1 },
  },
  stocky: {
    id: 'stocky',
    label: 'Stocky',
    defaultHeightMeters: 1.68,
    morphs: { build_heavy: 0.55, muscle_tone: 0.35, shoulder_width: 0.35, torso_ratio: -0.2 },
  },
  soft: {
    id: 'soft',
    label: 'Soft / Plus',
    defaultHeightMeters: 1.66,
    morphs: { build_heavy: 0.72, hip_width: 0.42, waist_width: 0.35, chest_size: 0.3 },
  },
  swimmer: {
    id: 'swimmer',
    label: 'Swimmer',
    defaultHeightMeters: 1.8,
    morphs: { muscle_tone: 0.55, shoulder_width: 0.45, waist_width: -0.28, hip_width: -0.15 },
  },
  compact: {
    id: 'compact',
    label: 'Compact',
    defaultHeightMeters: 1.6,
    morphs: { muscle_tone: 0.35, shoulder_width: 0.15, torso_ratio: -0.25 },
  },
  statuesque: {
    id: 'statuesque',
    label: 'Statuesque',
    defaultHeightMeters: 1.82,
    morphs: { build_slim: 0.3, hip_width: 0.32, chest_size: 0.25, torso_ratio: 0.2 },
  },
  lean_runner: {
    id: 'lean_runner',
    label: 'Lean Runner',
    defaultHeightMeters: 1.75,
    morphs: { build_slim: 0.45, muscle_tone: 0.4, waist_width: -0.25 },
  },
};

export interface BakeBodyMorphsResult {
  appliedTargets: string[];
  strippedTargets: string[];
}

/**
 * Applies `bodyMorphs` directly to vertex positions (and normals) on the CPU once at
 * load time, then **deletes those morph attributes before GPU upload** so runtime VRAM
 * and shader-compile times stay minimal on mobile WebGL.
 *
 * Non-body morph targets (e.g., ARKit 52 facial targets on a separated Head mesh)
 * are preserved untouched.
 */
export function bakeBodyMorphsOnCPU(
  geometry: THREE.BufferGeometry,
  weights: BodyMorphWeights,
): BakeBodyMorphsResult {
  const result: BakeBodyMorphsResult = {
    appliedTargets: [],
    strippedTargets: [],
  };

  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  const morphPositions = geometry.morphAttributes.position as THREE.BufferAttribute[] | undefined;
  if (!posAttr || !morphPositions || morphPositions.length === 0) {
    return result;
  }

  // Read target names from userData or morphTargetNames convention
  const metaNames = (geometry.userData?.morphTargetNames as string[] | undefined) ?? [];
  const normAttr = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const morphNormals = geometry.morphAttributes.normal as THREE.BufferAttribute[] | undefined;

  const isBodyKeySet = new Set<string>(BODY_MORPH_KEYS);
  const keepPositions: THREE.BufferAttribute[] = [];
  const keepNormals: THREE.BufferAttribute[] = [];
  const keepNames: string[] = [];

  for (let i = 0; i < morphPositions.length; i++) {
    const targetName = metaNames[i] ?? morphPositions[i].name ?? '';
    const isBodyTarget = isBodyKeySet.has(targetName);

    if (!isBodyTarget) {
      keepPositions.push(morphPositions[i]);
      if (morphNormals?.[i]) keepNormals.push(morphNormals[i]);
      if (metaNames[i]) keepNames.push(metaNames[i]);
      continue;
    }

    const weight = weights[targetName as BodyMorphKey] ?? 0;
    const deltaPos = morphPositions[i];

    if (Math.abs(weight) > 0.0001) {
      const relative = geometry.morphTargetsRelative;
      for (let v = 0; v < posAttr.count; v++) {
        if (relative) {
          posAttr.setXYZ(
            v,
            posAttr.getX(v) + deltaPos.getX(v) * weight,
            posAttr.getY(v) + deltaPos.getY(v) * weight,
            posAttr.getZ(v) + deltaPos.getZ(v) * weight,
          );
        } else {
          posAttr.setXYZ(
            v,
            posAttr.getX(v) + (deltaPos.getX(v) - posAttr.getX(v)) * weight,
            posAttr.getY(v) + (deltaPos.getY(v) - posAttr.getY(v)) * weight,
            posAttr.getZ(v) + (deltaPos.getZ(v) - posAttr.getZ(v)) * weight,
          );
        }
      }
      posAttr.needsUpdate = true;

      if (normAttr && morphNormals?.[i]) {
        const deltaNorm = morphNormals[i];
        for (let v = 0; v < normAttr.count; v++) {
          normAttr.setXYZ(
            v,
            normAttr.getX(v) + deltaNorm.getX(v) * weight,
            normAttr.getY(v) + deltaNorm.getY(v) * weight,
            normAttr.getZ(v) + deltaNorm.getZ(v) * weight,
          );
        }
        normAttr.needsUpdate = true;
      }

      result.appliedTargets.push(targetName);
    }

    result.strippedTargets.push(targetName);
  }

  // Replace morphAttributes with only non-body targets (or delete entirely)
  if (keepPositions.length === 0) {
    delete geometry.morphAttributes.position;
    delete geometry.morphAttributes.normal;
    delete geometry.userData.morphTargetNames;
  } else {
    geometry.morphAttributes.position = keepPositions;
    if (keepNormals.length === keepPositions.length) {
      geometry.morphAttributes.normal = keepNormals;
    } else {
      delete geometry.morphAttributes.normal;
    }
    geometry.userData.morphTargetNames = keepNames;
  }

  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return result;
}
