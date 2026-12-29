import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import { AutoCastProfileSchema } from '../quickcast/AutoCast';
import {
  DEFAULT_SKIN_DETAILS,
  FACE_SCULPT_SLIDERS,
  SKIN_DETAIL_SLIDERS,
  applyFaceSculptToActor,
  listFaceSculptGroups,
} from '../quickcast/FaceSculptPresets';

describe('Skyrim-style Face Sculpting & Skin Detail customization', () => {
  it('provides grouped face sculpt sliders and layerable skin detail defaults', () => {
    expect(listFaceSculptGroups()).toEqual(['Eyes', 'Brows', 'Nose', 'Lips', 'Cheeks', 'Jaw & Chin']);
    expect(FACE_SCULPT_SLIDERS.length).toBeGreaterThanOrEqual(15);
    expect(SKIN_DETAIL_SLIDERS.length).toBe(6);
    expect(DEFAULT_SKIN_DETAILS.freckles).toBe(0);
    expect(DEFAULT_SKIN_DETAILS.scars).toBe(0);
  });

  it('keeps AutoCastProfileSchema backward-compatible and validates faceMorphs + skinDetails', () => {
    const legacy = AutoCastProfileSchema.parse({ actorId: 'elena' });
    expect(legacy.faceMorphs).toEqual({});
    expect(legacy.skinDetails).toBeUndefined();

    const rich = AutoCastProfileSchema.parse({
      actorId: 'elena',
      faceMorphs: { eye_size: 0.3, jaw_width: -0.25 },
      skinDetails: { freckles: 0.4, scars: 0.1 },
    });
    expect(rich.faceMorphs.eye_size).toBeCloseTo(0.3, 4);
    expect(rich.skinDetails?.freckles).toBeCloseTo(0.4, 4);
    expect(rich.skinDetails?.lipTintIntensity).toBeCloseTo(0.25, 4);
  });

  it('safely applies matching face morph targets and ignores missing ones', () => {
    const rig = createPlaceholderActor({ actorId: 'morph_test', heightMeters: 1.68 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    mesh.morphTargetInfluences = [0, 0];
    rig.blendshapes.set('eye_size', [{ mesh, index: 0, canonicalName: 'eye_size' }]);
    rig.blendshapes.set('jaw_width', [{ mesh, index: 1, canonicalName: 'jaw_width' }]);

    const count = applyFaceSculptToActor(rig, {
      eye_size: 0.65,
      jaw_width: 0.25,
      nonexistent_slider: 0.9,
    });
    expect(count).toBe(2);
    expect(mesh.morphTargetInfluences[0]).toBeCloseTo(0.65, 4);
    expect(mesh.morphTargetInfluences[1]).toBeCloseTo(0.25, 4);
    rig.dispose();
  });
});
