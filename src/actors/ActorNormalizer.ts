import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { disposeObject3D } from '../stage/dispose';
import type {
  ActorRig,
  BlendshapeBinding,
  CanonicalBoneMap,
  CanonicalBoneName,
  NormalizeActorOptions,
  WardrobeSlot,
} from '../types/actor';

const BONE_ALIASES: Record<CanonicalBoneName, string[]> = {
  Hips: ['hips', 'pelvis', 'root_hips', 'j_bip_c_hips'],
  Spine: ['spine', 'spine0', 'j_bip_c_spine'],
  Spine1: ['spine1', 'spine_01', 'upper_waist'],
  Chest: ['chest', 'spine2', 'upperchest', 'upper_chest', 'j_bip_c_chest', 'j_bip_c_upperchest'],
  Neck: ['neck', 'j_bip_c_neck'],
  Head: ['head', 'j_bip_c_head'],
  Jaw: ['jaw', 'chin', 'mouth_jaw', 'j_adj_c_jaw'],
  LeftShoulder: ['leftshoulder', 'l_shoulder', 'shoulder_l', 'j_bip_l_shoulder'],
  LeftArm: ['leftarm', 'leftupperarm', 'upperarm_l', 'l_upperarm', 'j_bip_l_upperarm'],
  LeftForeArm: ['leftforearm', 'leftlowerarm', 'lowerarm_l', 'l_forearm', 'j_bip_l_lowerarm'],
  LeftHand: ['lefthand', 'l_hand', 'hand_l', 'j_bip_l_hand'],
  RightShoulder: ['rightshoulder', 'r_shoulder', 'shoulder_r', 'j_bip_r_shoulder'],
  RightArm: ['rightarm', 'rightupperarm', 'upperarm_r', 'r_upperarm', 'j_bip_r_upperarm'],
  RightForeArm: ['rightforearm', 'rightlowerarm', 'lowerarm_r', 'r_forearm', 'j_bip_r_lowerarm'],
  RightHand: ['righthand', 'r_hand', 'hand_r', 'j_bip_r_hand'],
  LeftUpLeg: ['leftupleg', 'leftthigh', 'thigh_l', 'l_thigh', 'j_bip_l_upperleg'],
  LeftLeg: ['leftleg', 'leftcalf', 'leftshin', 'calf_l', 'l_shin', 'j_bip_l_lowerleg'],
  LeftFoot: ['leftfoot', 'l_foot', 'foot_l', 'j_bip_l_foot'],
  LeftToeBase: ['lefttoebase', 'lefttoes', 'toes_l', 'l_toe', 'j_bip_l_toebase'],
  RightUpLeg: ['rightupleg', 'rightthigh', 'thigh_r', 'r_thigh', 'j_bip_r_upperleg'],
  RightLeg: ['rightleg', 'rightcalf', 'rightshin', 'calf_r', 'r_shin', 'j_bip_r_lowerleg'],
  RightFoot: ['rightfoot', 'r_foot', 'foot_r', 'j_bip_r_foot'],
  RightToeBase: ['righttoebase', 'righttoes', 'toes_r', 'r_toe', 'j_bip_r_toebase'],
};

const LIP_SYNC_CHANNELS = ['jawOpen', 'mouthOpen', 'vrm_aa', 'aa', 'viseme_aa', 'Fcl_MTH_A'];

const BLENDSHAPE_ALIASES: Record<string, string> = {
  // VRM 0.x / VRoid
  fcl_mth_a: 'jawOpen',
  fcl_mth_i: 'mouthStretchLeft',
  fcl_mth_u: 'mouthPucker',
  fcl_mth_e: 'mouthSmileLeft',
  fcl_mth_o: 'mouthFunnel',
  vrm_aa: 'jawOpen',
  aa: 'jawOpen',
  a: 'jawOpen',
  ih: 'mouthStretchLeft',
  ou: 'mouthPucker',
  ee: 'mouthSmileLeft',
  oh: 'mouthFunnel',
  mouthopen: 'jawOpen',
  jawopen: 'jawOpen',
  blink: 'eyeBlinkLeft',
  blink_l: 'eyeBlinkLeft',
  blink_r: 'eyeBlinkRight',
  blinkleft: 'eyeBlinkLeft',
  blinkright: 'eyeBlinkRight',
  fcl_eye_close_l: 'eyeBlinkLeft',
  fcl_eye_close_r: 'eyeBlinkRight',
  fcl_eye_close: 'eyeBlinkLeft',
  joy: 'mouthSmileLeft',
  happy: 'mouthSmileLeft',
  fcl_all_joy: 'mouthSmileLeft',
  fcl_all_fun: 'mouthSmileRight',
  fun: 'mouthSmileRight',
  relaxed: 'mouthSmileLeft',
  sorrow: 'mouthFrownLeft',
  sad: 'mouthFrownLeft',
  fcl_all_sorrow: 'mouthFrownLeft',
  angry: 'browDownLeft',
  fcl_all_angry: 'browDownLeft',
  surprised: 'browInnerUp',
  fcl_all_surprised: 'browInnerUp',
};

const WARDROBE_KEYWORDS: Array<[WardrobeSlot, string[]]> = [
  ['outerwear', ['jacket', 'coat', 'hoodie', 'blazer', 'cardigan', 'outerwear', 'sweater', 'outer']],
  ['full_body', ['dress', 'jumpsuit', 'robe', 'gown', 'onepiece', 'full_body', 'bodysuit']],
  ['underwear', ['underwear', 'bra', 'panties', 'briefs', 'boxers', 'lingerie', 'undies', 'inner']],
  ['legwear', ['stocking', 'tight', 'sock', 'legging', 'fishnet', 'legwear']],
  ['shoes', ['shoe', 'sneaker', 'boot', 'heel', 'loafer', 'sandal', 'slipper', 'footwear']],
  ['top', ['shirt', 'tshirt', 'tank', 'blouse', 'top', 'vest', 'crop', 'tops']],
  ['bottom', ['pant', 'jean', 'slack', 'short', 'skirt', 'trouser', 'bottom', 'bottoms']],
];

function stripRigPrefix(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/^mixamorig\d*[:_]?/, '')
    .replace(/^armature[:_|/]/, '')
    .replace(/^bip\d*[:_]?/, '')
    .replace(/[\s.-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '');
}

export function resolveCanonicalBoneName(rawName: string): CanonicalBoneName | null {
  const normalized = stripRigPrefix(rawName);
  const compact = normalized.replace(/_/g, '');

  for (const [canonical, aliases] of Object.entries(BONE_ALIASES) as Array<
    [CanonicalBoneName, string[]]
  >) {
    if (canonical.toLowerCase() === compact) return canonical;
    for (const alias of aliases) {
      const aliasCompact = alias.replace(/_/g, '');
      if (normalized === alias || compact === aliasCompact) {
        return canonical;
      }
    }
  }
  return null;
}

export function resolveCanonicalBlendshapeName(rawName: string): string {
  const lower = rawName.toLowerCase().trim();
  return BLENDSHAPE_ALIASES[lower] ?? rawName;
}

export function detectWardrobeSlot(meshName: string): WardrobeSlot | null {
  const lower = meshName.toLowerCase();
  for (const [slot, keywords] of WARDROBE_KEYWORDS) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return slot;
    }
  }
  return null;
}

/**
 * Loads a `.glb`, `.gltf`, or `.vrm` URL or File and normalizes it into a unified `ActorRig`.
 * Automatically activates `@pixiv/three-vrm` (`VRMLoaderPlugin`) for native MToon outlines,
 * expressionManager lip-sync/moods, and VRoid hair/skirt spring-bone physics.
 */
export async function loadAndNormalizeGLB(
  source: string | File | ArrayBuffer,
  options: NormalizeActorOptions,
): Promise<ActorRig> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  let gltf: GLTF;

  if (typeof source === 'string') {
    gltf = await loader.loadAsync(source);
  } else {
    const buffer = source instanceof File ? await source.arrayBuffer() : source;
    gltf = await loader.parseAsync(buffer, '');
  }

  const vrm = gltf.userData.vrm as VRM | undefined;
  if (vrm) {
    // Rotate VRM 0.x models to face +Z toward the Limelight camera
    VRMUtils.rotateVRM0(vrm);
    const rig = normalizeActorModel(vrm.scene, options);
    attachVrmCapabilities(rig, vrm);
    return rig;
  }

  return normalizeActorModel(gltf.scene, options);
}

const CANONICAL_TO_VRM_BONE: Partial<Record<CanonicalBoneName, VRMHumanBoneName>> = {
  Hips: 'hips',
  Spine: 'spine',
  Chest: 'chest',
  Neck: 'neck',
  Head: 'head',
  Jaw: 'jaw',
  LeftShoulder: 'leftShoulder',
  LeftArm: 'leftUpperArm',
  LeftForeArm: 'leftLowerArm',
  LeftHand: 'leftHand',
  RightShoulder: 'rightShoulder',
  RightArm: 'rightUpperArm',
  RightForeArm: 'rightLowerArm',
  RightHand: 'rightHand',
  LeftUpLeg: 'leftUpperLeg',
  LeftLeg: 'leftLowerLeg',
  LeftFoot: 'leftFoot',
  LeftToeBase: 'leftToes',
  RightUpLeg: 'rightUpperLeg',
  RightLeg: 'rightLowerLeg',
  RightFoot: 'rightFoot',
  RightToeBase: 'rightToes',
};

const CANONICAL_TO_VRM_EXPRESSION: Record<string, string> = {
  jawOpen: 'aa',
  mouthStretchLeft: 'ih',
  mouthPucker: 'ou',
  mouthFunnel: 'oh',
  eyeBlinkLeft: 'blinkLeft',
  eyeBlinkRight: 'blinkRight',
  mouthSmileLeft: 'happy',
  mouthSmileRight: 'happy',
  mouthFrownLeft: 'sad',
  mouthFrownRight: 'sad',
  browDownLeft: 'angry',
  browDownRight: 'angry',
  browInnerUp: 'surprised',
};

function attachVrmCapabilities(rig: ActorRig, vrm: VRM): void {
  rig.isNativeVrm = true;
  rig.vrm = vrm;

  // Bind normalized humanoid bones directly from VRM metadata
  if (vrm.humanoid) {
    for (const [canonical, vrmName] of Object.entries(CANONICAL_TO_VRM_BONE) as Array<
      [CanonicalBoneName, VRMHumanBoneName]
    >) {
      const node = vrm.humanoid.getNormalizedBoneNode(vrmName);
      if (node && (node as THREE.Bone).isBone) {
        rig.bones[canonical] = node as THREE.Bone;
      } else if (node) {
        rig.bones[canonical] = node as unknown as THREE.Bone;
      }
    }

    // Collect normalized finger bones so hands curl naturally instead of staying flat/rigid
    const leftFingerNames: VRMHumanBoneName[] = [
      'leftThumbMetacarpal', 'leftThumbProximal', 'leftThumbDistal',
      'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
      'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
      'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
      'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
    ];
    const rightFingerNames: VRMHumanBoneName[] = [
      'rightThumbMetacarpal', 'rightThumbProximal', 'rightThumbDistal',
      'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
      'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
      'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
      'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
    ];
    const collect = (names: VRMHumanBoneName[]) =>
      names
        .map((name) => {
          const node = vrm.humanoid?.getNormalizedBoneNode(name);
          return node ? { name, bone: node as unknown as THREE.Bone } : null;
        })
        .filter((x): x is { name: VRMHumanBoneName; bone: THREE.Bone } => x !== null);
    const left = collect(leftFingerNames);
    const right = collect(rightFingerNames);
    if (left.length > 0 || right.length > 0) {
      rig.fingerBones = { left, right };
    }
  }

  // Prefer native VRM ExpressionManager for lip-sync & moods
  if (vrm.expressionManager) {
    const baseSetBlendshape = rig.setBlendshape;
    const baseSetLipSync = rig.setLipSync;
    const exprNames = Array.isArray(vrm.expressionManager.expressions)
      ? vrm.expressionManager.expressions.map((e) => e.expressionName)
      : [];
    const exprLookup = new Map<string, string>();
    for (const n of exprNames) {
      exprLookup.set(n.toLowerCase(), n);
    }
    const resolveExprs = (candidates: string[]): string[] => {
      const matched: string[] = [];
      for (const c of candidates) {
        const hit = exprLookup.get(c.toLowerCase());
        if (hit && !matched.includes(hit)) matched.push(hit);
      }
      return matched;
    };

    const blinkExprs = resolveExprs([
      'blink', 'blinkleft', 'blinkright', 'eyeclose', 'eyeblink', 'fcl_eye_close', 'mabataki',
    ]);
    const mouthExprs = resolveExprs([
      'aa', 'a', 'oh', 'mouthopen', 'jawopen', 'fcl_mth_a', 'vrc.v_aa', 'あ',
    ]);

    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug(
        `[Limelight] Model "${rig.displayName}" (${rig.actorId}) expressions=[${exprNames.join(', ')}] blink=[${blinkExprs.join(', ')}] mouth=[${mouthExprs.join(', ')}] morphCount=${rig.blendshapes.size}`,
      );
    }

    rig.lipSyncMode = mouthExprs.length > 0 || rig.blendshapes.size > 0 ? 'morph' : rig.lipSyncMode;
    rig.setBlendshape = (name: string, weight: number) => {
      const clamped = Math.max(0, Math.min(1, weight));
      const vrmExpr = CANONICAL_TO_VRM_EXPRESSION[name] ?? name;
      vrm.expressionManager?.setValue(vrmExpr, clamped);
      if (name === 'eyeBlinkLeft' || name === 'eyeBlinkRight') {
        vrm.expressionManager?.setValue('blink', clamped);
        for (const expr of blinkExprs) {
          vrm.expressionManager?.setValue(expr, clamped);
        }
      }
      baseSetBlendshape(name, clamped);
    };
    rig.setLipSync = (rms: number) => {
      const clamped = Math.max(0, Math.min(1, rms));
      const open = clamped * 0.95;
      vrm.expressionManager?.setValue('aa', open);
      vrm.expressionManager?.setValue('a', open);
      for (const expr of mouthExprs) {
        vrm.expressionManager?.setValue(expr, open);
      }
      baseSetLipSync(clamped);
    };
  }

  // Optional lookAt target helper wired directly to VRM LookAt
  let lookAtDummy: THREE.Object3D | null = null;
  if (vrm.lookAt) {
    lookAtDummy = new THREE.Object3D();
    lookAtDummy.name = 'limelight_vrm_lookat_target';
    vrm.lookAt.target = lookAtDummy;
    rig.setLookAtTarget = (target: THREE.Vector3) => {
      lookAtDummy?.position.copy(target);
    };
  }

  // Preset-gated SpringBone physics + VRM expression/humanoid/lookAt sync
  rig.update = (deltaSec: number, enableSpringBones = true) => {
    if (enableSpringBones) {
      vrm.update(deltaSec);
    } else {
      vrm.humanoid?.update();
      vrm.expressionManager?.update();
      vrm.lookAt?.update(deltaSec);
    }
  };

  // Use VRMUtils.deepDispose for thorough MToon shader/texture/geometry cleanup
  rig.dispose = () => {
    rig.root.parent?.remove(rig.root);
    lookAtDummy = null;
    VRMUtils.deepDispose(vrm.scene);
  };
}

/**
 * Non-destructive Tier 2 Actor Normalizer.
 * - Scales & grounds any model to `y = 0` at `heightMeters` via `Box3().setFromObject(model, true)`.
 * - Maps Humanoit, Mixamo (`mixamorig:*`), and VRM bones to canonical names while preserving
 *   all unrecognized secondary/physics bones and anatomical sub-meshes.
 * - Maps ARKit/VRM blendshapes with `Jaw` bone fallback for RMS lip-sync.
 * - Tags wardrobe sub-meshes for slot-based visibility toggling.
 */
export function normalizeActorModel(
  model: THREE.Object3D,
  options: NormalizeActorOptions,
): ActorRig {
  const root = new THREE.Group();
  root.name = `actor_${options.actorId}`;
  root.add(model);

  // Measure actual bounds including skinned mesh transforms when available
  model.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(model, true);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawHeight = rawSize.y;

  const targetHeight = options.heightMeters ?? (rawHeight > 0.01 ? Math.min(2.3, Math.max(1.2, rawHeight)) : 1.7);

  if (rawHeight > 0.0001 && Number.isFinite(rawHeight)) {
    const scaleFactor = targetHeight / rawHeight;
    model.scale.multiplyScalar(scaleFactor);
    model.updateMatrixWorld(true);
  }

  // Ground soles cleanly to y = 0 and center XZ
  const scaledBox = new THREE.Box3().setFromObject(model, true);
  if (Number.isFinite(scaledBox.min.y)) {
    model.position.y -= scaledBox.min.y;
  }
  const center = scaledBox.getCenter(new THREE.Vector3());
  if (Number.isFinite(center.x) && Number.isFinite(center.z)) {
    model.position.x -= center.x;
    model.position.z -= center.z;
  }
  model.updateMatrixWorld(true);

  const bones: CanonicalBoneMap = {};
  const secondaryBones: THREE.Bone[] = [];
  const blendshapes = new Map<string, BlendshapeBinding[]>();
  const wardrobeMeshes = new Map<WardrobeSlot, THREE.Object3D[]>();
  const anatomicalMeshes: THREE.Object3D[] = [];
  const seenBoneSet = new Set<THREE.Bone>();

  model.traverse((node) => {
    if ((node as THREE.Bone).isBone) {
      const bone = node as THREE.Bone;
      if (!seenBoneSet.has(bone)) {
        seenBoneSet.add(bone);
        const canonical = resolveCanonicalBoneName(bone.name);
        if (canonical && !bones[canonical]) {
          bones[canonical] = bone;
        } else {
          // Preserve all unrecognized secondary/physics/anatomical bones intact
          secondaryBones.push(bone);
        }
      }
    }

    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const isTranslucentOrOverlay = mats.some((m) => {
        if (!m || typeof m !== 'object') return false;
        const mat = m as THREE.MeshStandardMaterial;
        return Boolean(
          mat.transparent ||
            (typeof mat.alphaTest === 'number' && mat.alphaTest > 0) ||
            (typeof mat.opacity === 'number' && mat.opacity < 0.99),
        );
      });
      const isDelicateOverlayName = /hair|bang|lash|brow|lace|trim|cornea|tear|glass|eye_outer/i.test(
        mesh.name,
      );

      // Avoid blocky self-shadow acne and depth clipping on alpha-blended hair, lace, and eye overlays
      mesh.castShadow = !isTranslucentOrOverlay && !isDelicateOverlayName;
      mesh.receiveShadow = !isTranslucentOrOverlay && !isDelicateOverlayName;
      if (isTranslucentOrOverlay || isDelicateOverlayName) {
        mesh.renderOrder = 2;
      }

      // Register blendshapes (morph targets)
      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        for (const [rawName, index] of Object.entries(mesh.morphTargetDictionary)) {
          const canonicalName = resolveCanonicalBlendshapeName(rawName);
          let list = blendshapes.get(canonicalName);
          if (!list) {
            list = [];
            blendshapes.set(canonicalName, list);
          }
          list.push({ mesh, index, canonicalName });
        }
      }

      // Tag wardrobe sub-meshes (explicit override first, then mesh name, then material name for VRoid splits)
      const overrideSlot = options.wardrobeTagOverrides?.[mesh.name];
      const matNameMatch = mats
        .map((m) => (m && typeof m === 'object' ? (m as { name?: string }).name ?? '' : ''))
        .find((n) => detectWardrobeSlot(n) !== null);
      const detectedSlot =
        overrideSlot ?? detectWardrobeSlot(mesh.name) ?? (matNameMatch ? detectWardrobeSlot(matNameMatch) : null);
      if (detectedSlot) {
        let list = wardrobeMeshes.get(detectedSlot);
        if (!list) {
          list = [];
          wardrobeMeshes.set(detectedSlot, list);
        }
        list.push(mesh);
      } else if (/anat|genital|nipple|pubic|intimate/i.test(mesh.name)) {
        anatomicalMeshes.push(mesh);
      }

      // Embedded optional hairstyles (hair_Afro01, hair_Bob01, etc.) start hidden so base models default to Bald
      if (/^hair_/i.test(mesh.name)) {
        mesh.visible = false;
      }
    }
  });

  const jawRestRotationX = bones.Jaw ? bones.Jaw.rotation.x : null;

  let lipSyncMode: ActorRig['lipSyncMode'] = 'none';
  if (LIP_SYNC_CHANNELS.some((ch) => blendshapes.has(ch))) {
    lipSyncMode = 'morph';
  } else if (bones.Jaw) {
    lipSyncMode = 'jaw';
  }

  const setBlendshape = (name: string, weight: number): void => {
    const clamped = Math.max(0, Math.min(1, weight));
    const bindings = blendshapes.get(name);
    if (!bindings) return;
    for (const b of bindings) {
      if (b.mesh.morphTargetInfluences && b.index < b.mesh.morphTargetInfluences.length) {
        b.mesh.morphTargetInfluences[b.index] = clamped;
      }
    }
  };

  const setLipSync = (rms: number): void => {
    const clamped = Math.max(0, Math.min(1, rms));
    if (lipSyncMode === 'morph') {
      for (const ch of LIP_SYNC_CHANNELS) {
        if (blendshapes.has(ch)) {
          setBlendshape(ch, clamped * 0.85);
        }
      }
    } else if (lipSyncMode === 'jaw' && bones.Jaw && jawRestRotationX !== null) {
      // Natural downward jaw pitch proportional to RMS
      bones.Jaw.rotation.x = jawRestRotationX + clamped * 0.32;
    }
  };

  const setWardrobeSlotVisible = (slot: WardrobeSlot, visible: boolean): void => {
    const items = wardrobeMeshes.get(slot);
    if (!items) return;
    for (const item of items) {
      item.visible = visible;
    }
  };

  return {
    actorId: options.actorId,
    displayName: options.displayName ?? options.actorId,
    source: 'custom_glb',
    root,
    model,
    heightMeters: targetHeight,
    bones,
    secondaryBones,
    blendshapes,
    jawRestRotationX,
    wardrobeMeshes,
    anatomicalMeshes,
    lipSyncMode,
    setLipSync,
    setBlendshape,
    setWardrobeSlotVisible,
    dispose: () => {
      root.parent?.remove(root);
      disposeObject3D(root);
    },
  };
}
