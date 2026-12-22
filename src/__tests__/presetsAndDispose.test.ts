import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObject3D } from '../stage/dispose';
import { GRAPHICS_PRESETS } from '../types/stage';

describe('Graphics presets & disposeObject3D', () => {
  it('defines all 4 PRD graphical presets with valid budgets', () => {
    expect(Object.keys(GRAPHICS_PRESETS)).toEqual(['lite', 'balanced', 'high', 'ultra']);
    expect(GRAPHICS_PRESETS.lite.shadowMode).toBe('off');
    expect(GRAPHICS_PRESETS.lite.fpsCap).toBe(30);
    expect(GRAPHICS_PRESETS.lite.backdropMode).toBe('2d');
    expect(GRAPHICS_PRESETS.balanced.backdropMode).toBe('skybox360');
    expect(GRAPHICS_PRESETS.high.secondaryPhysics).toBe(true);
    expect(GRAPHICS_PRESETS.ultra.shadowMapSize).toBe(2048);
  });

  it('recursively disposes geometries, materials, and textures', () => {
    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const tex = new THREE.Texture();
    const mat = new THREE.MeshStandardMaterial({ map: tex });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    const geoSpy = vi.spyOn(geo, 'dispose');
    const matSpy = vi.spyOn(mat, 'dispose');
    const texSpy = vi.spyOn(tex, 'dispose');

    disposeObject3D(group);

    expect(geoSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
    expect(texSpy).toHaveBeenCalledTimes(1);
  });
});
