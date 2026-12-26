import * as THREE from 'three';
import type { PropsPatchOp, RoomTemplateId } from '../director/schemas';
import { disposeObject3D } from '../stage/dispose';
import type { MountedRoom, RoomAnchor, RoomTemplateSpec } from './RoomTemplateLoader';

export type ProceduralFurnitureKind =
  | 'sofa'
  | 'bed'
  | 'table'
  | 'cafe_table'
  | 'desk'
  | 'bookshelf'
  | 'rug'
  | 'lamp'
  | 'plant'
  | 'tub'
  | 'vanity'
  | 'bar';

export interface RoomOpeningSpec {
  id: string;
  kind: 'window' | 'door';
  wall: 'back' | 'left' | 'right';
  /** Offset along the wall relative to wall center (meters). */
  offset: number;
  width: number;
  height: number;
  bottomY: number;
}

export interface RoomFurniturePlacement {
  id: string;
  slotName: string;
  kind: ProceduralFurnitureKind;
  width: number;
  height: number;
  depth: number;
  position: [x: number, y: number, z: number];
  rotationY: number;
  color: string;
}

export interface RoomRecipe {
  locationId: string;
  label: string;
  templateId: RoomTemplateId;
  seed: number;
  width: number;
  depth: number;
  height: number;
  wallColor: string;
  floorColor: string;
  trimColor: string;
  accentColor: string;
  openings: RoomOpeningSpec[];
  furniture: RoomFurniturePlacement[];
  slots: Record<string, [number, number, number]>;
  anchors: Record<string, { position: [number, number, number]; rotationY: number }>;
}

/** Deterministic string hash for seeding room generation from `locationId`. */
export function hashLocationSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

const PALETTES: Record<
  RoomTemplateId,
  Array<{ wall: string; floor: string; trim: string; accent: string }>
> = {
  apartment_living: [
    { wall: '#2b3242', floor: '#3e322a', trim: '#1d222e', accent: '#5c6f91' },
    { wall: '#383430', floor: '#4b3b2d', trim: '#231f1c', accent: '#9e7f63' },
  ],
  bedroom_modern: [
    { wall: '#2f2d3d', floor: '#44352c', trim: '#201e2b', accent: '#7d6c96' },
    { wall: '#293538', floor: '#3d3129', trim: '#1d2528', accent: '#5d848a' },
  ],
  cafe_corner: [
    { wall: '#3d332d', floor: '#2f2622', trim: '#241d19', accent: '#b58458' },
    { wall: '#363c35', floor: '#3d2f24', trim: '#1f241e', accent: '#c29563' },
  ],
  bathroom_tile: [
    { wall: '#2d3f4a', floor: '#38464f', trim: '#1e2b33', accent: '#76b5c5' },
  ],
  office_desk: [
    { wall: '#27303b', floor: '#2b2d34', trim: '#1a2028', accent: '#587291' },
  ],
  bar_lounge: [
    { wall: '#2b232a', floor: '#241d1a', trim: '#191318', accent: '#a86f4c' },
  ],
};

/**
 * Generates a deterministic, bounded `RoomRecipe` for a given `locationId` and
 * room template, preserving a clear central stage zone for actors.
 */
export function generateRoomRecipe(params: {
  locationId: string;
  templateId?: RoomTemplateId;
  label?: string;
  seed?: number;
  wallTint?: string;
  floorTint?: string;
}): RoomRecipe {
  const templateId = params.templateId ?? 'apartment_living';
  const seed = params.seed ?? hashLocationSeed(`${templateId}:${params.locationId}`);
  const rng = createSeededRng(seed);
  const palette = pick(rng, PALETTES[templateId]);

  const width = Number((5.2 + rng() * 1.4).toFixed(2));
  const depth = Number((4.8 + rng() * 1.2).toFixed(2));
  const height = Number((2.85 + rng() * 0.45).toFixed(2));
  const halfW = width / 2;
  const halfD = depth / 2;
  const backZ = -halfD;

  const openings: RoomOpeningSpec[] = [
    {
      id: 'window_main',
      kind: 'window',
      wall: 'back',
      offset: Number(((rng() - 0.5) * (width * 0.35)).toFixed(2)),
      width: 1.5,
      height: 1.25,
      bottomY: 0.95,
    },
    {
      id: 'door_side',
      kind: 'door',
      wall: rng() > 0.5 ? 'left' : 'right',
      offset: Number((halfD * 0.32).toFixed(2)),
      width: 0.92,
      height: 2.08,
      bottomY: 0,
    },
  ];

  const furniture: RoomFurniturePlacement[] = [];
  const slots: Record<string, [number, number, number]> = {};
  const anchors: Record<string, { position: [number, number, number]; rotationY: number }> = {
    center: { position: [0, 0, 0.45], rotationY: 0 },
    left_stage: { position: [-0.6, 0, 0.45], rotationY: Math.PI * 0.5 },
    right_stage: { position: [0.6, 0, 0.45], rotationY: -Math.PI * 0.5 },
  };

  // Helper that clamps furniture placement cleanly inside walls
  const addFurniture = (item: RoomFurniturePlacement): void => {
    const pad = 0.08;
    const minX = -halfW + item.width / 2 + pad;
    const maxX = halfW - item.width / 2 - pad;
    const minZ = -halfD + item.depth / 2 + pad;
    const maxZ = halfD - item.depth / 2 - pad;
    const x = THREE.MathUtils.clamp(item.position[0], minX, maxX);
    const z = THREE.MathUtils.clamp(item.position[2], minZ, maxZ);
    furniture.push({ ...item, position: [Number(x.toFixed(3)), item.position[1], Number(z.toFixed(3))] });
  };

  const addSurfaceSlot = (slotName: string, x: number, topY: number, z: number): void => {
    slots[slotName] = [Number(x.toFixed(3)), Number(topY.toFixed(3)), Number(z.toFixed(3))];
  };

  if (templateId === 'apartment_living') {
    const sofaZ = backZ + 0.62;
    addFurniture({
      id: 'sofa',
      slotName: 'slot_seating_main',
      kind: 'sofa',
      width: 2.05,
      height: 0.82,
      depth: 0.85,
      position: [0, 0, sofaZ],
      rotationY: 0,
      color: palette.accent,
    });
    addFurniture({
      id: 'coffee_table',
      slotName: 'slot_table_center',
      kind: 'table',
      width: 1.15,
      height: 0.42,
      depth: 0.62,
      position: [0, 0, sofaZ + 0.95],
      rotationY: 0,
      color: '#614b3c',
    });
    addSurfaceSlot('table_center', 0, 0.42, sofaZ + 0.95);
    addFurniture({
      id: 'rug',
      slotName: 'decor_rug',
      kind: 'rug',
      width: 2.6,
      height: 0.02,
      depth: 1.75,
      position: [0, 0, sofaZ + 0.72],
      rotationY: 0,
      color: '#3f3439',
    });
    const shelfSide = rng() > 0.5 ? -1 : 1;
    addFurniture({
      id: 'bookshelf',
      slotName: 'decor_bookshelf',
      kind: 'bookshelf',
      width: 0.9,
      height: 1.85,
      depth: 0.34,
      position: [shelfSide * (halfW - 0.55), 0, backZ + 0.25],
      rotationY: 0,
      color: '#47362b',
    });
    addFurniture({
      id: 'plant',
      slotName: 'decor_plant',
      kind: 'plant',
      width: 0.42,
      height: 0.95,
      depth: 0.42,
      position: [-shelfSide * (halfW - 0.52), 0, backZ + 0.45],
      rotationY: 0,
      color: '#3d6e4c',
    });
    anchors.sofa_1 = { position: [-0.45, 0, sofaZ + 0.55], rotationY: 0.08 };
  } else if (templateId === 'bedroom_modern') {
    const bedZ = backZ + 1.12;
    addFurniture({
      id: 'bed',
      slotName: 'slot_bed_center',
      kind: 'bed',
      width: 1.85,
      height: 0.52,
      depth: 2.02,
      position: [0, 0, bedZ],
      rotationY: 0,
      color: '#c7c2d6',
    });
    addSurfaceSlot('bed_center', 0, 0.52, bedZ);
    addFurniture({
      id: 'nightstand',
      slotName: 'slot_table_nightstand',
      kind: 'table',
      width: 0.5,
      height: 0.56,
      depth: 0.45,
      position: [-1.28, 0, backZ + 0.38],
      rotationY: 0,
      color: '#4a3d33',
    });
    addSurfaceSlot('nightstand_left', -1.28, 0.56, backZ + 0.38);
    addFurniture({
      id: 'lamp',
      slotName: 'decor_lamp',
      kind: 'lamp',
      width: 0.3,
      height: 0.46,
      depth: 0.3,
      position: [-1.28, 0.56, backZ + 0.38],
      rotationY: 0,
      color: '#f2c17e',
    });
    anchors.bed_center = { position: [0, 0, bedZ + 0.25], rotationY: 0 };
  } else if (templateId === 'cafe_corner') {
    const tx = Number(((rng() - 0.5) * 0.4).toFixed(2));
    const tz = backZ + 1.25;
    addFurniture({
      id: 'cafe_table',
      slotName: 'slot_table_center',
      kind: 'cafe_table',
      width: 0.85,
      height: 0.72,
      depth: 0.85,
      position: [tx, 0, tz],
      rotationY: 0,
      color: '#6b4d38',
    });
    addSurfaceSlot('table_center', tx, 0.72, tz);
    addFurniture({
      id: 'plant',
      slotName: 'decor_plant',
      kind: 'plant',
      width: 0.44,
      height: 1.05,
      depth: 0.44,
      position: [halfW - 0.55, 0, backZ + 0.45],
      rotationY: 0,
      color: '#3d6e4c',
    });
    anchors.booth_1 = { position: [tx - 0.75, 0, tz], rotationY: Math.PI * 0.4 };
  } else if (templateId === 'office_desk') {
    const deskZ = backZ + 0.85;
    addFurniture({
      id: 'desk',
      slotName: 'slot_desk_main',
      kind: 'desk',
      width: 1.55,
      height: 0.75,
      depth: 0.75,
      position: [0, 0, deskZ],
      rotationY: 0,
      color: '#4e5563',
    });
    addSurfaceSlot('table_center', 0, 0.75, deskZ);
    addFurniture({
      id: 'bookshelf',
      slotName: 'decor_bookshelf',
      kind: 'bookshelf',
      width: 1.1,
      height: 1.9,
      depth: 0.36,
      position: [-halfW + 0.75, 0, backZ + 0.28],
      rotationY: 0,
      color: '#3a3430',
    });
  } else if (templateId === 'bathroom_tile') {
    addFurniture({
      id: 'tub',
      slotName: 'slot_tub_center',
      kind: 'tub',
      width: 1.65,
      height: 0.56,
      depth: 0.82,
      position: [-0.85, 0, backZ + 0.6],
      rotationY: 0,
      color: '#d8e3e8',
    });
    addFurniture({
      id: 'vanity',
      slotName: 'slot_vanity',
      kind: 'vanity',
      width: 1.0,
      height: 0.82,
      depth: 0.52,
      position: [1.35, 0, backZ + 0.42],
      rotationY: 0,
      color: '#5c6e78',
    });
    addSurfaceSlot('vanity', 1.35, 0.82, backZ + 0.42);
  } else {
    // bar_lounge
    const barZ = backZ + 0.9;
    addFurniture({
      id: 'bar_counter',
      slotName: 'slot_counter_bar',
      kind: 'bar',
      width: 2.6,
      height: 1.02,
      depth: 0.62,
      position: [0, 0, barZ],
      rotationY: 0,
      color: '#473026',
    });
    addSurfaceSlot('table_center', 0, 1.02, barZ);
  }

  return {
    locationId: params.locationId,
    label: params.label ?? templateId.replace(/_/g, ' '),
    templateId,
    seed,
    width,
    depth,
    height,
    wallColor: params.wallTint ?? palette.wall,
    floorColor: params.floorTint ?? palette.floor,
    trimColor: palette.trim,
    accentColor: palette.accent,
    openings,
    furniture,
    slots,
    anchors,
  };
}

function buildFurnitureMesh(item: RoomFurniturePlacement): THREE.Mesh {
  let geo: THREE.BufferGeometry;
  if (item.kind === 'lamp') {
    geo = new THREE.CylinderGeometry(item.width * 0.32, item.width * 0.5, item.height, 14);
  } else if (item.kind === 'plant') {
    geo = new THREE.CylinderGeometry(item.width * 0.45, item.width * 0.28, item.height, 10);
  } else {
    geo = new THREE.BoxGeometry(item.width, item.height, item.depth);
  }

  const mat = new THREE.MeshStandardMaterial({
    color: item.color,
    roughness: item.kind === 'tub' ? 0.28 : 0.78,
    metalness: item.kind === 'desk' ? 0.18 : 0.05,
    ...(item.kind === 'lamp' ? { emissive: item.color, emissiveIntensity: 0.55 } : {}),
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = item.slotName;
  mesh.position.set(item.position[0], item.position[1] + item.height / 2, item.position[2]);
  mesh.rotation.y = item.rotationY;
  mesh.castShadow = item.kind !== 'rug';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Mounts a procedural `RoomRecipe` into a `MountedRoom` compatible with
 * `RoomTemplateLoader`, `ObjectInteractionEngine` support surfaces, and
 * `CollisionPhysicsEngine` static obstacle AABBs.
 */
export function buildProceduralRoom(recipe: RoomRecipe): MountedRoom {
  const root = new THREE.Group();
  root.name = `room_proc_${recipe.locationId}`;

  const wallMat = new THREE.MeshStandardMaterial({
    color: recipe.wallColor,
    roughness: 0.88,
    metalness: 0.02,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: recipe.floorColor,
    roughness: 0.72,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: recipe.trimColor,
    roughness: 0.55,
    metalness: 0.12,
  });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(recipe.width, recipe.depth), floorMat);
  floor.name = 'room_floor';
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(recipe.width, recipe.height, 0.12), wallMat);
  backWall.name = 'room_back_wall';
  backWall.position.set(0, recipe.height / 2, -recipe.depth / 2);
  backWall.receiveShadow = true;
  root.add(backWall);

  const sideGeo = new THREE.BoxGeometry(0.12, recipe.height, recipe.depth);
  const leftWall = new THREE.Mesh(sideGeo, wallMat);
  leftWall.name = 'room_left_wall';
  leftWall.position.set(-recipe.width / 2, recipe.height / 2, 0);
  leftWall.receiveShadow = true;
  root.add(leftWall);

  const rightWall = new THREE.Mesh(sideGeo, wallMat);
  rightWall.name = 'room_right_wall';
  rightWall.position.set(recipe.width / 2, recipe.height / 2, 0);
  rightWall.receiveShadow = true;
  root.add(rightWall);

  const baseboard = new THREE.Mesh(new THREE.BoxGeometry(recipe.width, 0.14, 0.16), trimMat);
  baseboard.name = 'room_baseboard';
  baseboard.position.set(0, 0.07, -recipe.depth / 2 + 0.02);
  root.add(baseboard);

  // Wall openings (windows / doors)
  for (const op of recipe.openings) {
    const isWindow = op.kind === 'window';
    const opMat = new THREE.MeshStandardMaterial({
      color: isWindow ? '#5c7fa3' : '#2e241d',
      roughness: isWindow ? 0.18 : 0.72,
      metalness: isWindow ? 0.25 : 0.05,
      ...(isWindow ? { emissive: '#284566', emissiveIntensity: 0.45 } : {}),
    });
    const opMesh = new THREE.Mesh(new THREE.BoxGeometry(op.width, op.height, 0.04), opMat);
    opMesh.name = `opening_${op.id}`;
    const y = op.bottomY + op.height / 2;
    if (op.wall === 'back') {
      opMesh.position.set(op.offset, y, -recipe.depth / 2 + 0.07);
    } else if (op.wall === 'left') {
      opMesh.rotation.y = Math.PI / 2;
      opMesh.position.set(-recipe.width / 2 + 0.07, y, op.offset);
    } else {
      opMesh.rotation.y = -Math.PI / 2;
      opMesh.position.set(recipe.width / 2 - 0.07, y, op.offset);
    }
    root.add(opMesh);
  }

  for (const item of recipe.furniture) {
    root.add(buildFurnitureMesh(item));
  }

  const propsGroup = new THREE.Group();
  propsGroup.name = `room_props_patch_${recipe.locationId}`;
  root.add(propsGroup);

  const patchNodes = new Map<string, THREE.Object3D>();
  const specSlots: Record<string, THREE.Vector3> = {};
  for (const [k, v] of Object.entries(recipe.slots)) {
    specSlots[k] = new THREE.Vector3(v[0], v[1], v[2]);
  }
  const specAnchors: Record<string, RoomAnchor> = {};
  for (const [k, v] of Object.entries(recipe.anchors)) {
    specAnchors[k] = {
      id: k,
      position: new THREE.Vector3(v.position[0], v.position[1], v.position[2]),
      rotationY: v.rotationY,
    };
  }

  const spec: RoomTemplateSpec = {
    id: recipe.templateId,
    label: recipe.label,
    width: recipe.width,
    depth: recipe.depth,
    height: recipe.height,
    defaultWallTint: recipe.wallColor,
    defaultFloorTint: recipe.floorColor,
    accentColor: recipe.accentColor,
    slots: specSlots,
    anchors: specAnchors,
  };

  const applyPropsPatch = (ops: PropsPatchOp[]): void => {
    for (const op of ops) {
      if (op.op === 'remove') {
        const node = patchNodes.get(op.propId);
        if (node) {
          propsGroup.remove(node);
          disposeObject3D(node);
          patchNodes.delete(op.propId);
        }
        continue;
      }
      if (op.op === 'move') {
        const node = patchNodes.get(op.propId);
        if (node) {
          if (op.position) node.position.set(...op.position);
          if (typeof op.rotationY === 'number') node.rotation.y = op.rotationY;
        }
        continue;
      }
      const prev = patchNodes.get(op.propId);
      if (prev) {
        propsGroup.remove(prev);
        disposeObject3D(prev);
      }
      const isClothes = op.kind === 'clothes_pile' || op.kind === 'shoes_pair';
      const propMesh = new THREE.Mesh(
        new THREE.BoxGeometry(isClothes ? 0.34 : 0.16, isClothes ? 0.08 : 0.18, isClothes ? 0.28 : 0.16),
        new THREE.MeshStandardMaterial({ color: op.color ?? '#a8b0bf', roughness: 0.72 }),
      );
      propMesh.name = `patch_${op.propId}`;
      if (op.position) {
        propMesh.position.set(...op.position);
      } else if (op.slot && specSlots[op.slot]) {
        const s = specSlots[op.slot];
        propMesh.position.set(s.x, s.y + (isClothes ? 0.04 : 0.09), s.z);
      }
      if (typeof op.rotationY === 'number') propMesh.rotation.y = op.rotationY;
      propsGroup.add(propMesh);
      patchNodes.set(op.propId, propMesh);
    }
  };

  return {
    id: recipe.templateId,
    root,
    spec,
    propsGroup,
    getAnchor: (name: string) => specAnchors[name] ?? specAnchors.center ?? null,
    applyPropsPatch,
    dispose: () => {
      root.parent?.remove(root);
      disposeObject3D(root);
    },
  };
}
