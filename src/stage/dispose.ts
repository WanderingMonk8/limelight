import * as THREE from 'three';

function disposeMaterial(material: THREE.Material): void {
  const mat = material as unknown as Record<string, unknown>;
  for (const key of Object.keys(mat)) {
    const value = mat[key];
    if (value && typeof value === 'object' && 'isTexture' in value) {
      (value as THREE.Texture).dispose();
    }
  }
  material.dispose();
}

/**
 * Recursively disposes geometries, materials, textures, and skeleton resources
 * in a Three.js subtree. Required on every scene swap, outfit swap, or idle unload.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry && typeof mesh.geometry.dispose === 'function') {
      mesh.geometry.dispose();
    }

    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const mat of mesh.material) {
          disposeMaterial(mat);
        }
      } else {
        disposeMaterial(mesh.material);
      }
    }

    const skinned = node as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      skinned.skeleton.dispose();
    }
  });
}

/**
 * Safely disposes a PMREM/WebGLRenderTarget when tearing down environment maps.
 */
export function disposeRenderTarget(target: THREE.WebGLRenderTarget | null | undefined): void {
  if (!target) return;
  target.texture?.dispose();
  target.dispose();
}
