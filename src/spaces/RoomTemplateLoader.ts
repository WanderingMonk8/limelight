import * as THREE from 'three';
import type { LightingPreset, PropsPatchOp, RoomTemplateId } from '../director/schemas';
import { disposeObject3D } from '../stage/dispose';

export interface RoomAnchor {
  id: string;
  position: THREE.Vector3;
  rotationY: number;
}

export interface RoomTemplateSpec {
  id: RoomTemplateId;
  label: string;
  width: number;
  depth: number;
  height: number;
  defaultWallTint: string;
  defaultFloorTint: string;
  accentColor: string;
  slots: Record<string, THREE.Vector3>;
  anchors: Record<string, RoomAnchor>;
}

export interface MountedRoom {
  id: RoomTemplateId;
  root: THREE.Group;
  spec: RoomTemplateSpec;
  propsGroup: THREE.Group;
  getAnchor(name: string): RoomAnchor | null;
  applyPropsPatch(ops: PropsPatchOp[]): void;
  dispose(): void;
}

export const ROOM_TEMPLATES: Record<RoomTemplateId, RoomTemplateSpec> = {
  apartment_living: {
    id: 'apartment_living',
    label: 'Apartment Living Room',
    width: 6.2,
    depth: 5.4,
    height: 3.1,
    defaultWallTint: '#2b3242',
    defaultFloorTint: '#3e322a',
    accentColor: '#5c6f91',
    slots: {
      seating_main: new THREE.Vector3(0, 0, -1.65),
      table_center: new THREE.Vector3(0, 0, -0.55),
      corner_accent: new THREE.Vector3(-2.3, 0, -1.9),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(0, 0, 0.25), rotationY: 0 },
      sofa_1: { id: 'sofa_1', position: new THREE.Vector3(-0.45, 0, -1.25), rotationY: 0.12 },
      window_1: { id: 'window_1', position: new THREE.Vector3(1.6, 0, -1.1), rotationY: -0.6 },
    },
  },
  bedroom_modern: {
    id: 'bedroom_modern',
    label: 'Modern Bedroom',
    width: 5.6,
    depth: 5.0,
    height: 2.95,
    defaultWallTint: '#2f2d3d',
    defaultFloorTint: '#44352c',
    accentColor: '#7d6c96',
    slots: {
      bed_center: new THREE.Vector3(0, 0, -1.35),
      nightstand_left: new THREE.Vector3(-1.35, 0, -1.85),
      corner_accent: new THREE.Vector3(2.0, 0, -1.6),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(0, 0, 0.55), rotationY: 0 },
      bed_center: { id: 'bed_center', position: new THREE.Vector3(0, 0, -1.1), rotationY: 0 },
    },
  },
  cafe_corner: {
    id: 'cafe_corner',
    label: 'Café Corner',
    width: 6.0,
    depth: 5.2,
    height: 3.2,
    defaultWallTint: '#3d332d',
    defaultFloorTint: '#2f2622',
    accentColor: '#b58458',
    slots: {
      table_center: new THREE.Vector3(0.15, 0, -0.75),
      seating_main: new THREE.Vector3(-0.8, 0, -1.5),
      corner_accent: new THREE.Vector3(2.2, 0, -1.8),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(-0.1, 0, 0.2), rotationY: 0 },
      booth_1: { id: 'booth_1', position: new THREE.Vector3(-0.65, 0, -1.2), rotationY: 0.35 },
    },
  },
  bathroom_tile: {
    id: 'bathroom_tile',
    label: 'Tiled Bathroom',
    width: 4.8,
    depth: 4.4,
    height: 2.85,
    defaultWallTint: '#2d3f4a',
    defaultFloorTint: '#38464f',
    accentColor: '#76b5c5',
    slots: {
      tub_center: new THREE.Vector3(-0.8, 0, -1.4),
      vanity: new THREE.Vector3(1.5, 0, -1.5),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(0, 0, 0.35), rotationY: 0 },
      tub_side: { id: 'tub_side', position: new THREE.Vector3(-0.3, 0, -0.7), rotationY: -0.4 },
    },
  },
  office_desk: {
    id: 'office_desk',
    label: 'Office Desk',
    width: 5.8,
    depth: 5.0,
    height: 3.0,
    defaultWallTint: '#27303b',
    defaultFloorTint: '#2b2d34',
    accentColor: '#587291',
    slots: {
      desk_main: new THREE.Vector3(0, 0, -1.4),
      corner_accent: new THREE.Vector3(-2.1, 0, -1.7),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(0, 0, 0.3), rotationY: 0 },
    },
  },
  bar_lounge: {
    id: 'bar_lounge',
    label: 'Bar Lounge',
    width: 6.4,
    depth: 5.6,
    height: 3.3,
    defaultWallTint: '#221d2b',
    defaultFloorTint: '#1f1b24',
    accentColor: '#a65d7a',
    slots: {
      bar_counter: new THREE.Vector3(0, 0, -1.6),
      table_center: new THREE.Vector3(1.4, 0, -0.4),
    },
    anchors: {
      center: { id: 'center', position: new THREE.Vector3(0, 0, 0.35), rotationY: 0 },
    },
  },
};

export interface LightingColors {
  background: string;
  keyColor: string;
  keyIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
}

export const LIGHTING_PRESETS: Record<LightingPreset, LightingColors> = {
  day: {
    background: '#1c2436',
    keyColor: '#fff5e6',
    keyIntensity: 2.0,
    hemiSky: '#d4e4ff',
    hemiGround: '#3d3430',
    hemiIntensity: 0.95,
  },
  sunset: {
    background: '#2a1d28',
    keyColor: '#ffb37a',
    keyIntensity: 2.1,
    hemiSky: '#f7a58d',
    hemiGround: '#31202e',
    hemiIntensity: 0.78,
  },
  night: {
    background: '#0d111a',
    keyColor: '#8faee8',
    keyIntensity: 1.05,
    hemiSky: '#3b4e7a',
    hemiGround: '#16141f',
    hemiIntensity: 0.55,
  },
  warm_lamp: {
    background: '#1a1518',
    keyColor: '#ffd194',
    keyIntensity: 1.7,
    hemiSky: '#9a7c68',
    hemiGround: '#241b1a',
    hemiIntensity: 0.65,
  },
  cool_office: {
    background: '#141b26',
    keyColor: '#e4f0ff',
    keyIntensity: 1.85,
    hemiSky: '#b7cde8',
    hemiGround: '#252a33',
    hemiIntensity: 0.85,
  },
  rainy: {
    background: '#121924',
    keyColor: '#9fb8d6',
    keyIntensity: 1.25,
    hemiSky: '#6a82a3',
    hemiGround: '#1d222b',
    hemiIntensity: 0.72,
  },
};

function makeBoxProp(
  w: number,
  h: number,
  d: number,
  color: string,
  name: string,
  yOffset = 0,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.05 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.position.y = h / 2 + yOffset;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Mounts a procedural pre-authored 3D room template (Mode B) with walls, floor,
 * named prop slots, actor anchors, and incremental `propsPatch` support.
 */
export function buildRoomTemplate(
  templateId: RoomTemplateId,
  options?: { wallTint?: string; floorTint?: string },
): MountedRoom {
  const spec = ROOM_TEMPLATES[templateId];
  const root = new THREE.Group();
  root.name = `room_${templateId}`;

  const wallColor = options?.wallTint ?? spec.defaultWallTint;
  const floorColor = options?.floorTint ?? spec.defaultFloorTint;

  const wallMat = new THREE.MeshStandardMaterial({
    color: wallColor,
    roughness: 0.88,
    metalness: 0.02,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: floorColor,
    roughness: 0.72,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.55,
    metalness: 0.12,
  });

  // Floor
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(spec.width, spec.depth), floorMat);
  floor.name = 'room_floor';
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // Back wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(spec.width, spec.height, 0.12), wallMat);
  backWall.name = 'room_back_wall';
  backWall.position.set(0, spec.height / 2, -spec.depth / 2);
  backWall.receiveShadow = true;
  root.add(backWall);

  // Left & right side walls
  const sideGeo = new THREE.BoxGeometry(0.12, spec.height, spec.depth);
  const leftWall = new THREE.Mesh(sideGeo, wallMat);
  leftWall.name = 'room_left_wall';
  leftWall.position.set(-spec.width / 2, spec.height / 2, 0);
  leftWall.receiveShadow = true;
  root.add(leftWall);

  const rightWall = new THREE.Mesh(sideGeo, wallMat);
  rightWall.name = 'room_right_wall';
  rightWall.position.set(spec.width / 2, spec.height / 2, 0);
  rightWall.receiveShadow = true;
  root.add(rightWall);

  // Baseboard accent strip
  const baseboard = new THREE.Mesh(new THREE.BoxGeometry(spec.width, 0.14, 0.16), trimMat);
  baseboard.position.set(0, 0.07, -spec.depth / 2 + 0.02);
  root.add(baseboard);

  // Template-specific hero slot furniture (clean low-poly silhouettes)
  if (templateId === 'apartment_living') {
    const sofa = makeBoxProp(2.0, 0.45, 0.85, spec.accentColor, 'slot_seating_main');
    sofa.position.set(0, 0.225, -1.75);
    const sofaBack = makeBoxProp(2.0, 0.48, 0.18, spec.accentColor, 'slot_seating_main_back');
    sofaBack.position.set(0, 0.62, -2.08);
    const table = makeBoxProp(1.15, 0.36, 0.62, '#614b3c', 'slot_table_center');
    table.position.set(0, 0.18, -0.65);
    root.add(sofa, sofaBack, table);
  } else if (templateId === 'bedroom_modern') {
    const bed = makeBoxProp(1.85, 0.46, 2.05, '#c7c2d6', 'slot_bed_center');
    bed.position.set(0, 0.23, -1.35);
    const headboard = makeBoxProp(1.9, 0.92, 0.12, '#4a3f57', 'slot_bed_headboard');
    headboard.position.set(0, 0.46, -2.35);
    root.add(bed, headboard);
  } else if (templateId === 'cafe_corner') {
    const cafeTable = makeBoxProp(0.85, 0.72, 0.85, '#6b4d38', 'slot_table_center');
    cafeTable.position.set(0.2, 0.36, -0.8);
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.22, 0.18, 16),
      new THREE.MeshStandardMaterial({ color: '#f2c17e', emissive: '#a86f28', emissiveIntensity: 0.7 }),
    );
    lampShade.position.set(0.2, 2.15, -0.8);
    root.add(cafeTable, lampShade);
  } else if (templateId === 'bathroom_tile') {
    const tub = makeBoxProp(1.65, 0.56, 0.82, '#d8e3e8', 'slot_tub_center');
    tub.position.set(-0.8, 0.28, -1.45);
    const vanity = makeBoxProp(1.0, 0.82, 0.52, '#5c6e78', 'slot_vanity');
    vanity.position.set(1.45, 0.41, -1.55);
    root.add(tub, vanity);
  }

  // Group dedicated to dynamic `propsPatch` objects
  const propsGroup = new THREE.Group();
  propsGroup.name = `room_props_patch_${templateId}`;
  root.add(propsGroup);

  const patchNodes = new Map<string, THREE.Object3D>();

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

      // add (replace existing if present)
      const prev = patchNodes.get(op.propId);
      if (prev) {
        propsGroup.remove(prev);
        disposeObject3D(prev);
      }
      const isClothes = op.kind === 'clothes_pile' || op.kind === 'shoes_pair';
      const propMesh = makeBoxProp(
        isClothes ? 0.34 : 0.22,
        isClothes ? 0.08 : 0.22,
        isClothes ? 0.28 : 0.22,
        op.color ?? (isClothes ? '#60749c' : '#a8b0bf'),
        `patch_${op.propId}`,
      );
      if (op.position) {
        propMesh.position.set(...op.position);
      } else if (op.slot && spec.slots[op.slot]) {
        const s = spec.slots[op.slot];
        propMesh.position.set(s.x, propMesh.position.y, s.z);
      }
      if (typeof op.rotationY === 'number') {
        propMesh.rotation.y = op.rotationY;
      }
      propsGroup.add(propMesh);
      patchNodes.set(op.propId, propMesh);
    }
  };

  return {
    id: templateId,
    root,
    spec,
    propsGroup,
    getAnchor: (name: string) => spec.anchors[name] ?? spec.anchors.center ?? null,
    applyPropsPatch,
    dispose: () => {
      root.parent?.remove(root);
      disposeObject3D(root);
    },
  };
}
