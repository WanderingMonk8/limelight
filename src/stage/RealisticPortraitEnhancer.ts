import * as THREE from 'three';

export type PortraitMaterialKind = 'cornea' | 'eye' | 'lip' | 'skin' | 'hair' | 'other';

/**
 * Classifies a mesh/material pair so PBR portrait enhancements apply targeted
 * optical properties (wet cornea catchlights, peach-fuzz skin sheen, lip moisture,
 * soft hair sheen) without altering generic clothing or props.
 */
export function classifyPortraitMaterial(
  meshName = '',
  materialName = '',
): PortraitMaterialKind {
  const combined = `${meshName} ${materialName}`.toLowerCase();
  if (/(cornea|eye_?outer|tear|lens|eye_?glass|specular)/.test(combined)) {
    return 'cornea';
  }
  if (/(iris|sclera|eyeball|\beye[s_]?\b|pupil)/.test(combined)) {
    return 'eye';
  }
  if (/(lip|mouth_?outer)/.test(combined)) {
    return 'lip';
  }
  if (/(hair|bang|braid|ponytail|strand|lash|eyelash)/.test(combined)) {
    return 'hair';
  }
  if (/(skin|face|head|body|torso|arm|leg|hand|neck|ear|chest)/.test(combined)) {
    return 'skin';
  }
  return 'other';
}

function upgradeToPhysical(
  source: THREE.Material,
  kind: PortraitMaterialKind,
): THREE.MeshPhysicalMaterial | null {
  if (kind === 'other') return null;
  if ((source as { isMToonMaterial?: boolean }).isMToonMaterial) return null;
  if (!(source instanceof THREE.MeshStandardMaterial)) return null;

  const phys =
    source instanceof THREE.MeshPhysicalMaterial
      ? source
      : new THREE.MeshPhysicalMaterial({
          name: source.name || `limelight_${kind}_phys`,
          color: source.color.clone(),
          map: source.map ?? null,
          normalMap: source.normalMap ?? null,
          normalScale: source.normalScale.clone(),
          roughnessMap: source.roughnessMap ?? null,
          metalnessMap: source.metalnessMap ?? null,
          aoMap: source.aoMap ?? null,
          aoMapIntensity: source.aoMapIntensity,
          emissive: source.emissive.clone(),
          emissiveMap: source.emissiveMap ?? null,
          emissiveIntensity: source.emissiveIntensity,
          roughness: source.roughness,
          metalness: source.metalness,
          transparent: source.transparent,
          opacity: source.opacity,
          alphaTest: source.alphaTest,
          side: source.side,
          depthWrite: source.depthWrite,
          vertexColors: source.vertexColors,
        });

  if (kind === 'cornea') {
    phys.clearcoat = 1.0;
    phys.clearcoatRoughness = 0.035;
    phys.ior = 1.45;
    phys.roughness = Math.min(phys.roughness, 0.08);
    phys.envMapIntensity = 1.5;
  } else if (kind === 'eye') {
    phys.clearcoat = 0.85;
    phys.clearcoatRoughness = 0.06;
    phys.ior = 1.42;
    phys.roughness = Math.min(phys.roughness, 0.22);
    phys.envMapIntensity = 1.25;
  } else if (kind === 'lip') {
    phys.clearcoat = 0.35;
    phys.clearcoatRoughness = 0.28;
    phys.roughness = THREE.MathUtils.clamp(phys.roughness, 0.34, 0.56);
    phys.envMapIntensity = 0.85;
  } else if (kind === 'skin') {
    // Soft peach-fuzz velvet sheen + clamped roughness breaks up the "plastic doll" highlight
    phys.sheen = 0.28;
    phys.sheenRoughness = 0.72;
    phys.sheenColor = new THREE.Color('#ffd8c4');
    phys.roughness = THREE.MathUtils.clamp(phys.roughness, 0.46, 0.74);
    phys.metalness = Math.min(phys.metalness, 0.05);
    phys.envMapIntensity = 0.55;
  } else if (kind === 'hair') {
    phys.sheen = 0.42;
    phys.sheenRoughness = 0.52;
    phys.sheenColor = new THREE.Color('#f0e6dc');
    phys.roughness = THREE.MathUtils.clamp(phys.roughness, 0.38, 0.68);
    phys.envMapIntensity = 0.78;
  }

  phys.needsUpdate = true;
  return phys;
}

/**
 * Non-destructively upgrades PBR actor materials inside `root` for realistic
 * portrait rendering (eye catchlights, peach-fuzz skin sheen, lip moisture,
 * and hair sheen). Safe to call repeatedly; skips MToon and toon-shaded meshes.
 */
export function enhanceActorPortraitMaterials(root: THREE.Object3D): number {
  let upgradedCount = 0;

  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    if (mesh.userData.__limelightShading === 'toon') return;
    if (mesh.userData.__limelightPortraitEnhanced) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let changed = false;
    const next = mats.map((mat) => {
      const kind = classifyPortraitMaterial(mesh.name, mat.name);
      const phys = upgradeToPhysical(mat, kind);
      if (phys && phys !== mat) {
        changed = true;
        upgradedCount += 1;
        return phys;
      }
      if (phys === mat && kind !== 'other') {
        upgradedCount += 1;
      }
      return mat;
    });

    if (changed) {
      if (!mesh.userData.__limelightOriginalMaterial) {
        mesh.userData.__limelightOriginalMaterial = mesh.material;
      }
      mesh.material = Array.isArray(mesh.material) ? next : next[0];
    }
    mesh.userData.__limelightPortraitEnhanced = true;
  });

  return upgradedCount;
}
