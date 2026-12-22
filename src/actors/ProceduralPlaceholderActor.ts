import * as THREE from 'three';
import { disposeObject3D } from '../stage/dispose';
import type { ActorRig, CanonicalBoneMap, WardrobeSlot } from '../types/actor';

export interface PlaceholderActorOptions {
  actorId: string;
  displayName?: string;
  heightMeters?: number;
  skinColor?: string;
  outfitColor?: string;
  hairColor?: string;
}

/**
 * Lightweight articulated procedural test actor with canonical bones (`Hips`, `Chest`,
 * `Neck`, `Head`, `Jaw`, limbs) so Limelight's stage, camera presets, and RMS lip-sync
 * can be exercised immediately without waiting on external `.glb` files.
 */
export function createPlaceholderActor(options: PlaceholderActorOptions): ActorRig {
  const height = options.heightMeters ?? 1.72;
  const s = height / 1.72;

  const root = new THREE.Group();
  root.name = `placeholder_${options.actorId}`;

  const model = new THREE.Group();
  model.name = 'placeholder_model';
  root.add(model);

  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinColor ?? '#e6c2a8',
    roughness: 0.55,
    metalness: 0.02,
  });
  const outfitMat = new THREE.MeshStandardMaterial({
    color: options.outfitColor ?? '#4a628a',
    roughness: 0.72,
    metalness: 0.04,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: '#232938',
    roughness: 0.78,
    metalness: 0.04,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: '#181a20',
    roughness: 0.65,
    metalness: 0.1,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: options.hairColor ?? '#2f2420',
    roughness: 0.58,
    metalness: 0.05,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: '#1e2838',
    roughness: 0.15,
    metalness: 0.1,
  });

  const makeMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  // Canonical bone hierarchy
  const hips = new THREE.Bone();
  hips.name = 'Hips';
  hips.position.set(0, 0.94 * s, 0);
  model.add(hips);

  const pelvisMesh = makeMesh(new THREE.CapsuleGeometry(0.14 * s, 0.08 * s, 8, 16), pantsMat, 'bottom_pelvis');
  pelvisMesh.rotation.z = Math.PI / 2;
  hips.add(pelvisMesh);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.14 * s, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = 'Chest';
  chest.position.set(0, 0.2 * s, 0);
  spine.add(chest);

  const torsoMesh = makeMesh(new THREE.CapsuleGeometry(0.145 * s, 0.24 * s, 10, 18), outfitMat, 'top_torso');
  torsoMesh.position.set(0, -0.02 * s, 0);
  torsoMesh.scale.set(1.12, 1, 0.78);
  chest.add(torsoMesh);

  const neck = new THREE.Bone();
  neck.name = 'Neck';
  neck.position.set(0, 0.22 * s, 0);
  chest.add(neck);

  const neckMesh = makeMesh(new THREE.CylinderGeometry(0.052 * s, 0.06 * s, 0.1 * s, 14), skinMat, 'neck_mesh');
  neckMesh.position.set(0, 0.04 * s, 0);
  neck.add(neckMesh);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, 0.11 * s, 0);
  neck.add(head);

  const headMesh = makeMesh(new THREE.SphereGeometry(0.115 * s, 24, 20), skinMat, 'head_mesh');
  headMesh.scale.set(0.92, 1.08, 0.98);
  headMesh.position.set(0, 0.095 * s, 0);
  head.add(headMesh);

  // Simple stylized hair cap
  const hairCap = makeMesh(
    new THREE.SphereGeometry(0.122 * s, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
    hairMat,
    'hair_cap',
  );
  hairCap.scale.set(0.95, 1.05, 1.0);
  hairCap.position.set(0, 0.105 * s, -0.01 * s);
  hairCap.rotation.x = -0.18;
  head.add(hairCap);

  // Eyes facing +Z
  const eyeGeo = new THREE.SphereGeometry(0.016 * s, 12, 12);
  const leftEye = makeMesh(eyeGeo, eyeMat, 'eye_left');
  leftEye.position.set(0.04 * s, 0.105 * s, 0.098 * s);
  head.add(leftEye);
  const rightEye = makeMesh(eyeGeo, eyeMat, 'eye_right');
  rightEye.position.set(-0.04 * s, 0.105 * s, 0.098 * s);
  head.add(rightEye);

  // Articulated Jaw bone for visible RMS lip-sync
  const jaw = new THREE.Bone();
  jaw.name = 'Jaw';
  jaw.position.set(0, 0.048 * s, 0.068 * s);
  head.add(jaw);

  const jawMesh = makeMesh(new THREE.CapsuleGeometry(0.022 * s, 0.032 * s, 6, 10), skinMat, 'jaw_mouth');
  jawMesh.rotation.z = Math.PI / 2;
  jawMesh.position.set(0, -0.014 * s, 0.028 * s);
  jaw.add(jawMesh);

  // Arms
  const makeArm = (side: 1 | -1, prefix: 'Left' | 'Right') => {
    const upper = new THREE.Bone();
    upper.name = `${prefix}Arm`;
    upper.position.set(side * 0.21 * s, 0.14 * s, 0);
    upper.rotation.z = side * -0.16;
    chest.add(upper);

    const upperMesh = makeMesh(new THREE.CapsuleGeometry(0.044 * s, 0.24 * s, 8, 12), outfitMat, `top_${prefix.toLowerCase()}_arm`);
    upperMesh.position.set(0, -0.14 * s, 0);
    upper.add(upperMesh);

    const fore = new THREE.Bone();
    fore.name = `${prefix}ForeArm`;
    fore.position.set(0, -0.28 * s, 0);
    upper.add(fore);

    const foreMesh = makeMesh(new THREE.CapsuleGeometry(0.036 * s, 0.22 * s, 8, 12), skinMat, `${prefix.toLowerCase()}_forearm`);
    foreMesh.position.set(0, -0.13 * s, 0);
    fore.add(foreMesh);

    const hand = new THREE.Bone();
    hand.name = `${prefix}Hand`;
    hand.position.set(0, -0.26 * s, 0);
    fore.add(hand);

    return { upper, fore, hand };
  };

  const leftArm = makeArm(1, 'Left');
  const rightArm = makeArm(-1, 'Right');

  // Legs grounded cleanly at y = 0
  const makeLeg = (side: 1 | -1, prefix: 'Left' | 'Right') => {
    const up = new THREE.Bone();
    up.name = `${prefix}UpLeg`;
    up.position.set(side * 0.095 * s, -0.05 * s, 0);
    hips.add(up);

    const thighMesh = makeMesh(new THREE.CapsuleGeometry(0.068 * s, 0.34 * s, 8, 14), pantsMat, `bottom_${prefix.toLowerCase()}_thigh`);
    thighMesh.position.set(0, -0.22 * s, 0);
    up.add(thighMesh);

    const knee = new THREE.Bone();
    knee.name = `${prefix}Leg`;
    knee.position.set(0, -0.42 * s, 0);
    up.add(knee);

    const shinMesh = makeMesh(new THREE.CapsuleGeometry(0.052 * s, 0.34 * s, 8, 14), pantsMat, `bottom_${prefix.toLowerCase()}_shin`);
    shinMesh.position.set(0, -0.21 * s, 0);
    knee.add(shinMesh);

    const foot = new THREE.Bone();
    foot.name = `${prefix}Foot`;
    foot.position.set(0, -0.43 * s, 0.03 * s);
    knee.add(foot);

    const shoeMesh = makeMesh(new THREE.BoxGeometry(0.09 * s, 0.065 * s, 0.21 * s), shoeMat, `shoes_${prefix.toLowerCase()}`);
    shoeMesh.position.set(0, -0.008 * s, 0.035 * s);
    foot.add(shoeMesh);

    return { up, knee, foot };
  };

  const leftLeg = makeLeg(1, 'Left');
  const rightLeg = makeLeg(-1, 'Right');

  const bones: CanonicalBoneMap = {
    Hips: hips,
    Spine: spine,
    Chest: chest,
    Neck: neck,
    Head: head,
    Jaw: jaw,
    LeftArm: leftArm.upper,
    LeftForeArm: leftArm.fore,
    LeftHand: leftArm.hand,
    RightArm: rightArm.upper,
    RightForeArm: rightArm.fore,
    RightHand: rightArm.hand,
    LeftUpLeg: leftLeg.up,
    LeftLeg: leftLeg.knee,
    LeftFoot: leftLeg.foot,
    RightUpLeg: rightLeg.up,
    RightLeg: rightLeg.knee,
    RightFoot: rightLeg.foot,
  };

  const wardrobeMeshes = new Map<WardrobeSlot, THREE.Object3D[]>([
    ['top', [torsoMesh, leftArm.upper.children[0], rightArm.upper.children[0]]],
    ['bottom', [pelvisMesh, leftLeg.up.children[0], rightLeg.up.children[0]]],
    ['shoes', [leftLeg.foot.children[0], rightLeg.foot.children[0]]],
  ]);

  const jawRestRotationX = jaw.rotation.x;

  return {
    actorId: options.actorId,
    displayName: options.displayName ?? options.actorId,
    source: 'placeholder',
    root,
    model,
    heightMeters: height,
    bones,
    secondaryBones: [],
    blendshapes: new Map(),
    jawRestRotationX,
    wardrobeMeshes,
    anatomicalMeshes: [],
    lipSyncMode: 'jaw',
    setLipSync: (rms: number) => {
      const clamped = Math.max(0, Math.min(1, rms));
      jaw.rotation.x = jawRestRotationX + clamped * 0.42;
      jaw.position.y = 0.048 * s - clamped * 0.014 * s;
    },
    setBlendshape: () => {
      // Placeholder uses jaw-bone lip-sync fallback
    },
    setWardrobeSlotVisible: (slot: WardrobeSlot, visible: boolean) => {
      const list = wardrobeMeshes.get(slot);
      if (!list) return;
      for (const obj of list) obj.visible = visible;
    },
    dispose: () => {
      root.parent?.remove(root);
      disposeObject3D(root);
    },
  };
}
