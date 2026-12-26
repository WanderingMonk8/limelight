import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  classifyPortraitMaterial,
  enhanceActorPortraitMaterials,
} from '../stage/RealisticPortraitEnhancer';

describe('RealisticPortraitEnhancer', () => {
  it('classifies cornea, eyes, lips, skin, hair, and generic clothing accurately', () => {
    expect(classifyPortraitMaterial('Eye_Outer', 'mat_cornea')).toBe('cornea');
    expect(classifyPortraitMaterial('LeftEye', 'iris_mat')).toBe('eye');
    expect(classifyPortraitMaterial('Lips', 'mat_lip')).toBe('lip');
    expect(classifyPortraitMaterial('Head_Mesh', 'mat_skin')).toBe('skin');
    expect(classifyPortraitMaterial('Hair_Front_Bangs', 'mat_hair')).toBe('hair');
    expect(classifyPortraitMaterial('Jacket_Outer', 'mat_denim')).toBe('other');
  });

  it('upgrades PBR skin/eye/cornea meshes to MeshPhysicalMaterial and preserves maps', () => {
    const group = new THREE.Group();
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 220, 200, 255]), 1, 1);

    const skinMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshStandardMaterial({ name: 'mat_skin', map: dummyTex, roughness: 0.2 }),
    );
    skinMesh.name = 'Face_Skin';

    const corneaMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.02),
      new THREE.MeshStandardMaterial({ name: 'mat_cornea', roughness: 0.5, transparent: true }),
    );
    corneaMesh.name = 'Eye_Cornea';

    const jacketMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 0.2, 0.2),
      new THREE.MeshStandardMaterial({ name: 'mat_denim', roughness: 0.8 }),
    );
    jacketMesh.name = 'Denim_Jacket';

    group.add(skinMesh, corneaMesh, jacketMesh);

    const count = enhanceActorPortraitMaterials(group);
    expect(count).toBe(2);

    const skinPhys = skinMesh.material as THREE.MeshPhysicalMaterial;
    expect(skinPhys).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(skinPhys.map).toBe(dummyTex);
    expect(skinPhys.sheen).toBeGreaterThan(0);
    expect(skinPhys.roughness).toBeGreaterThanOrEqual(0.46);

    const corneaPhys = corneaMesh.material as THREE.MeshPhysicalMaterial;
    expect(corneaPhys).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(corneaPhys.clearcoat).toBe(1.0);
    expect(corneaPhys.envMapIntensity).toBeGreaterThan(1.2);

    // Non-portrait clothing mesh stays untouched
    expect(jacketMesh.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);

    // Calling a second time is idempotent
    expect(enhanceActorPortraitMaterials(group)).toBe(0);
    dummyTex.dispose();
  });
});
