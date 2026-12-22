import * as THREE from 'three';
import { disposeObject3D } from '../stage/dispose';
import type { ActorRig } from '../types/actor';

export type LiquidType = 'water' | 'soapy' | 'oil' | 'rain';

export interface WetnessParams {
  wetness: number;
  soapiness: number;
  liquidType: LiquidType;
}

/**
 * Computes PBR material response for skin/hair/clothes under wetness & soapiness.
 * Lowers roughness (`~0.55 -> ~0.12`), boosts clearcoat sheen, and darkens wet fabric.
 */
export function computeWetnessMaterialParams(params: WetnessParams): {
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  fabricDarkenFactor: number;
  mtoonRimLift: number;
  mtoonRimPower: number;
} {
  const w = Math.max(0, Math.min(1, params.wetness));
  const oilBoost = params.liquidType === 'oil' ? 0.15 : 0;
  const soapBoost = params.soapiness * 0.1;

  const roughness = Math.max(0.08, 0.55 - w * 0.43 - oilBoost * 0.5);
  const clearcoat = Math.min(1, w * 0.9 + oilBoost + soapBoost);
  const clearcoatRoughness = Math.max(0.05, 0.35 - w * 0.25);
  const fabricDarkenFactor = 1 - w * 0.28;
  // Crisp anime specular sheen driven via MToon parametric rim lighting
  const mtoonRimLift = Math.min(1, w * 0.65 + oilBoost * 0.8 + soapBoost * 0.5);
  const mtoonRimPower = Math.max(1.5, 5.0 - w * 2.8);

  return {
    roughness,
    clearcoat,
    clearcoatRoughness,
    fabricDarkenFactor,
    mtoonRimLift,
    mtoonRimPower,
  };
}

/**
 * Applies wetness/soapiness specular response across an actor's mesh materials.
 * Supports both native `MToonMaterial` (parametric rim sheen without breaking cel-shading)
 * and standard PBR materials (`roughness` / `clearcoat`).
 */
export function applyWetnessToActor(actor: ActorRig, params: WetnessParams): void {
  const pbr = computeWetnessMaterialParams(params);
  actor.model.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const maybeMToon = mat as {
        isMToonMaterial?: boolean;
        parametricRimLiftFactor?: number;
        parametricRimFresnelPowerFactor?: number;
        parametricRimColorFactor?: THREE.Color;
      };
      if (maybeMToon.isMToonMaterial) {
        if (typeof maybeMToon.parametricRimLiftFactor === 'number') {
          maybeMToon.parametricRimLiftFactor = pbr.mtoonRimLift;
        }
        if (typeof maybeMToon.parametricRimFresnelPowerFactor === 'number') {
          maybeMToon.parametricRimFresnelPowerFactor = pbr.mtoonRimPower;
        }
        if (maybeMToon.parametricRimColorFactor && params.wetness > 0.01) {
          maybeMToon.parametricRimColorFactor.set(
            params.liquidType === 'oil' ? '#ffe8c2' : '#d8f0ff',
          );
        }
        continue;
      }

      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.roughness = pbr.roughness;
        mat.needsUpdate = true;
      }
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        mat.clearcoat = pbr.clearcoat;
        mat.clearcoatRoughness = pbr.clearcoatRoughness;
      }
    }
  });
}

/**
 * Creates a single-draw-call `THREE.InstancedMesh` rain/shower streak emitter.
 */
export class WaterStreakEmitter {
  readonly mesh: THREE.InstancedMesh;
  private readonly count: number;
  private readonly areaRadius: number;
  private readonly height: number;
  private readonly positions: Float32Array;
  private readonly speeds: Float32Array;
  private readonly dummy = new THREE.Object3D();

  constructor(options?: { count?: number; areaRadius?: number; height?: number; color?: string }) {
    this.count = options?.count ?? 160;
    this.areaRadius = options?.areaRadius ?? 1.8;
    this.height = options?.height ?? 2.6;

    const geo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.16, 4);
    const mat = new THREE.MeshBasicMaterial({
      color: options?.color ?? '#c8e4ff',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, this.count);
    this.mesh.name = 'limelight_water_streaks';
    this.mesh.frustumCulled = false;

    this.positions = new Float32Array(this.count * 3);
    this.speeds = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      this.resetDrop(i, true);
    }
    this.syncMatrices();
  }

  private resetDrop(i: number, randomY: boolean): void {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * this.areaRadius;
    this.positions[i * 3] = Math.cos(angle) * r;
    this.positions[i * 3 + 1] = randomY ? Math.random() * this.height : this.height;
    this.positions[i * 3 + 2] = Math.sin(angle) * r;
    this.speeds[i] = 3.2 + Math.random() * 2.2;
  }

  update(deltaSec: number): void {
    for (let i = 0; i < this.count; i++) {
      this.positions[i * 3 + 1] -= this.speeds[i] * deltaSec;
      if (this.positions[i * 3 + 1] < 0) {
        this.resetDrop(i, false);
      }
    }
    this.syncMatrices();
  }

  private syncMatrices(): void {
    for (let i = 0; i < this.count; i++) {
      this.dummy.position.set(
        this.positions[i * 3],
        this.positions[i * 3 + 1],
        this.positions[i * 3 + 2],
      );
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.parent?.remove(this.mesh);
    disposeObject3D(this.mesh);
  }
}

/**
 * Fitted bath/pool water surface plane with subtle animated ripple height.
 */
export function createWaterSurfacePlane(width: number, depth: number, yLevel = 0.42): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, depth, 12, 12);
  const mat = new THREE.MeshPhysicalMaterial({
    color: '#3c8da8',
    roughness: 0.14,
    metalness: 0.08,
    transmission: 0.35,
    transparent: true,
    opacity: 0.78,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const plane = new THREE.Mesh(geo, mat);
  plane.name = 'limelight_water_surface';
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = yLevel;
  return plane;
}
