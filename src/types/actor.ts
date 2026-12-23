import type * as THREE from 'three';

export const CANONICAL_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Chest',
  'Neck',
  'Head',
  'Jaw',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
] as const;

export type CanonicalBoneName = (typeof CANONICAL_BONES)[number];

export type CanonicalBoneMap = Partial<Record<CanonicalBoneName, THREE.Bone>>;

export type WardrobeSlot =
  | 'outerwear'
  | 'top'
  | 'bottom'
  | 'full_body'
  | 'underwear'
  | 'legwear'
  | 'shoes';

export type ActorSource = 'custom_glb' | 'quick_cast' | 'placeholder';

export interface BlendshapeBinding {
  mesh: THREE.SkinnedMesh | THREE.Mesh;
  index: number;
  canonicalName: string;
}

export interface ActorRig {
  actorId: string;
  displayName: string;
  source: ActorSource;
  /** Root container grounded at y = 0. */
  root: THREE.Group;
  /** Inner normalized model wrapper scaled to match heightMeters. */
  model: THREE.Object3D;
  heightMeters: number;
  /** Canonical mapped bone references. */
  bones: CanonicalBoneMap;
  /** Optional mapped finger bones (e.g. VRM normalized finger chain) for natural hand curl. */
  fingerBones?: {
    left: Array<{ name: string; bone: THREE.Bone }>;
    right: Array<{ name: string; bone: THREE.Bone }>;
  };
  /** Unrecognized secondary/physics bones preserved intact. */
  secondaryBones: THREE.Bone[];
  /** Blendshape bindings keyed by canonical ARKit/VRM channel name. */
  blendshapes: Map<string, BlendshapeBinding[]>;
  /** Initial jaw bone local X rotation (used for jaw lip-sync fallback). */
  jawRestRotationX: number | null;
  /** Tagged wardrobe sub-meshes keyed by slot. */
  wardrobeMeshes: Map<WardrobeSlot, THREE.Object3D[]>;
  /** Anatomical sub-meshes (hidden when covered by clothing). */
  anatomicalMeshes: THREE.Object3D[];
  /** Available lip-sync strategy. */
  lipSyncMode: 'morph' | 'jaw' | 'none';
  /** True when loaded via `@pixiv/three-vrm` (native MToon outlines & spring-bone physics). */
  isNativeVrm?: boolean;
  /** Optional underlying `@pixiv/three-vrm` instance (used by `MotionPlayer` for `.vrma` clips). */
  vrm?: unknown;
  /** Optional per-frame runtime update (e.g., VRM expressionManager, lookAt, and preset-gated spring bones). */
  update?(deltaSec: number, enableSpringBones?: boolean): void;
  /** Optional world-space look-at target (wired to `vrm.lookAt` when available). */
  setLookAtTarget?(target: THREE.Vector3): void;
  /** Apply normalized RMS lip-sync amplitude in [0, 1]. */
  setLipSync(rms: number): void;
  /** Set a canonical blendshape weight in [0, 1]. */
  setBlendshape(name: string, weight: number): void;
  /** Toggle visibility of a wardrobe slot sub-mesh group. */
  setWardrobeSlotVisible(slot: WardrobeSlot, visible: boolean): void;
  /** Release all GPU resources held by this actor. */
  dispose(): void;
}

export interface NormalizeActorOptions {
  actorId: string;
  displayName?: string;
  heightMeters?: number;
  /** Optional explicit sub-mesh name -> WardrobeSlot overrides. */
  wardrobeTagOverrides?: Record<string, WardrobeSlot>;
  /** Keep secondary/physics bones untouched (default: true). */
  preserveSecondaryBones?: boolean;
}
