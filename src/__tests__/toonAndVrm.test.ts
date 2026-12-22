import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveCanonicalBlendshapeName } from '../actors/ActorNormalizer';
import { applyShadingStyle, getToonGradientMap } from '../stage/toonShading';

describe('VRoid/VRM aliases & Anime Toon shading switch', () => {
  it('maps VRM 0.x and VRM 1.0 facial expression and viseme aliases', () => {
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_A')).toBe('jawOpen');
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_I')).toBe('mouthStretchLeft');
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_U')).toBe('mouthPucker');
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_E')).toBe('mouthSmileLeft');
    expect(resolveCanonicalBlendshapeName('Fcl_MTH_O')).toBe('mouthFunnel');
    expect(resolveCanonicalBlendshapeName('Fcl_ALL_Joy')).toBe('mouthSmileLeft');
    expect(resolveCanonicalBlendshapeName('Fcl_ALL_Angry')).toBe('browDownLeft');
    expect(resolveCanonicalBlendshapeName('Fcl_ALL_Sorrow')).toBe('mouthFrownLeft');
    expect(resolveCanonicalBlendshapeName('Fcl_ALL_Surprised')).toBe('browInnerUp');
    expect(resolveCanonicalBlendshapeName('blinkLeft')).toBe('eyeBlinkLeft');
    expect(resolveCanonicalBlendshapeName('blinkRight')).toBe('eyeBlinkRight');
    expect(resolveCanonicalBlendshapeName('happy')).toBe('mouthSmileLeft');
    expect(resolveCanonicalBlendshapeName('sad')).toBe('mouthFrownLeft');
    expect(resolveCanonicalBlendshapeName('relaxed')).toBe('mouthSmileLeft');
  });

  it('non-destructively switches MeshStandardMaterial to MeshToonMaterial and back to PBR', () => {
    const tex = new THREE.Texture();
    const original = new THREE.MeshStandardMaterial({ color: '#f2dcd2', map: tex, alphaTest: 0.3 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), original);

    const grad = getToonGradientMap();
    expect(grad.minFilter).toBe(THREE.NearestFilter);
    expect(grad.magFilter).toBe(THREE.NearestFilter);

    applyShadingStyle(mesh, 'toon');
    expect(mesh.material).toBeInstanceOf(THREE.MeshToonMaterial);
    const toon = mesh.material as THREE.MeshToonMaterial;
    expect(toon.map).toBe(tex);
    expect(toon.alphaTest).toBeCloseTo(0.3, 4);
    expect(toon.gradientMap).toBe(grad);

    applyShadingStyle(mesh, 'pbr');
    expect(mesh.material).toBe(original);

    mesh.geometry.dispose();
    original.dispose();
    tex.dispose();
  });
});
