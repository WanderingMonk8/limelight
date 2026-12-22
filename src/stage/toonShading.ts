import * as THREE from 'three';

export type ShadingStyle = 'pbr' | 'toon';

let sharedToonGradient: THREE.DataTexture | null = null;

/**
 * Returns a shared 3-band nearest-neighbor gradient texture for crisp anime/VTuber
 * cel-shading with `THREE.MeshToonMaterial`.
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (sharedToonGradient) return sharedToonGradient;
  // 3-step cel ramp: shadow (96), midtone (188), lit (255)
  const data = new Uint8Array([96, 96, 96, 255, 188, 188, 188, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedToonGradient = tex;
  return tex;
}

function toToonMaterial(source: THREE.Material): THREE.MeshToonMaterial {
  const std = source as THREE.MeshStandardMaterial;
  const toon = new THREE.MeshToonMaterial({
    name: source.name ? `${source.name}_toon` : 'limelight_toon',
    color: std.color ? std.color.clone() : new THREE.Color('#ffffff'),
    map: std.map ?? null,
    gradientMap: getToonGradientMap(),
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
    side: source.side,
    depthWrite: source.depthWrite,
    vertexColors: std.vertexColors ?? false,
    emissive: std.emissive ? std.emissive.clone() : new THREE.Color('#000000'),
    emissiveMap: std.emissiveMap ?? null,
    emissiveIntensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 0,
  });
  return toon;
}

/**
 * Non-destructively toggles an Object3D subtree between original PBR materials
 * and anime/VTuber `MeshToonMaterial` cel-shading.
 */
export function applyShadingStyle(root: THREE.Object3D, style: ShadingStyle): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    // Preserve native `@pixiv/three-vrm` MToon materials (outlines, rim light, anime ramp)
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.some((m) => Boolean((m as { isMToonMaterial?: boolean })?.isMToonMaterial))) {
      return;
    }

    if (style === 'toon') {
      if (mesh.userData.__limelightShading === 'toon') return;
      if (!mesh.userData.__limelightOriginalMaterial) {
        mesh.userData.__limelightOriginalMaterial = mesh.material;
      }
      const orig = mesh.userData.__limelightOriginalMaterial as THREE.Material | THREE.Material[];
      mesh.material = Array.isArray(orig) ? orig.map(toToonMaterial) : toToonMaterial(orig);
      mesh.userData.__limelightShading = 'toon';
    } else {
      const orig = mesh.userData.__limelightOriginalMaterial as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (!orig) return;
      const current = mesh.material;
      mesh.material = orig;
      if (Array.isArray(current)) {
        for (const m of current) m.dispose();
      } else {
        current.dispose();
      }
      mesh.userData.__limelightShading = 'pbr';
    }
  });
}
