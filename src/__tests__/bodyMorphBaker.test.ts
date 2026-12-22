import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bakeBodyMorphsOnCPU, BODY_PRESETS } from '../actors/BodyMorphBaker';

describe('BodyMorphBaker', () => {
  it('ships between 12 and 16 curated body presets', () => {
    const count = Object.keys(BODY_PRESETS).length;
    expect(count).toBeGreaterThanOrEqual(12);
    expect(count).toBeLessThanOrEqual(16);
  });

  it('applies bodyMorphs on CPU and strips body morph attributes while preserving facial targets', () => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array([0, 0, 0, 1, 0, 0]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.morphTargetsRelative = true;

    const shoulderDelta = new Float32Array([0, 0, 0, 0.2, 0, 0]);
    const jawOpenDelta = new Float32Array([0, -0.05, 0, 0, 0, 0]);
    geo.morphAttributes.position = [
      new THREE.BufferAttribute(shoulderDelta, 3),
      new THREE.BufferAttribute(jawOpenDelta, 3),
    ];
    geo.userData.morphTargetNames = ['shoulder_width', 'jawOpen'];

    const res = bakeBodyMorphsOnCPU(geo, { shoulder_width: 0.5 });

    expect(res.appliedTargets).toEqual(['shoulder_width']);
    expect(res.strippedTargets).toEqual(['shoulder_width']);
    // Vertex 1 X should have moved from 1.0 -> 1.1
    expect(geo.getAttribute('position').getX(1)).toBeCloseTo(1.1, 5);
    // Only non-body morph (`jawOpen`) remains for GPU upload
    expect(geo.morphAttributes.position).toHaveLength(1);
    expect(geo.userData.morphTargetNames).toEqual(['jawOpen']);
  });
});
