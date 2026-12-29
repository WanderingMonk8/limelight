import type { ActorRig } from '../types/actor';

export interface HairStyleOption {
  id: string;
  label: string;
  meshName?: string;
}

const HAIR_LABELS: Record<string, string> = {
  none: 'Bald',
  Afro01: 'Afro',
  Bob01: 'Bob (Classic)',
  Bob02: 'Bob (Layered)',
  Braid01: 'Braid',
  Long01: 'Long',
  Ponytail01: 'Ponytail',
  Short01: 'Short (Crop)',
  Short02: 'Short (Textured)',
  Short03: 'Short (Sweep)',
  Short04: 'Short (Spiky)',
};

function isEmbeddedHairMesh(name: string): boolean {
  return /^hair_/i.test(name);
}

function hairIdFromMeshName(name: string): string {
  return name.replace(/^hair_/i, '');
}

/**
 * Lists all embedded toggleable `hair_*` meshes available on an ActorRig,
 * always starting with `Bald` (`none`).
 */
export function listAvailableHairStyles(actor: ActorRig): HairStyleOption[] {
  const seen = new Set<string>();
  const options: HairStyleOption[] = [{ id: 'none', label: 'Bald' }];

  actor.model.traverse((node) => {
    const mesh = node as { isMesh?: boolean; name?: string };
    if (!mesh.isMesh || !mesh.name || !isEmbeddedHairMesh(mesh.name)) return;
    const id = hairIdFromMeshName(mesh.name);
    if (seen.has(id)) return;
    seen.add(id);
    options.push({
      id,
      label: HAIR_LABELS[id] ?? id.replace(/_/g, ' '),
      meshName: mesh.name,
    });
  });

  // Sort alphabetically after Bald
  const [bald, ...rest] = options;
  rest.sort((a, b) => a.label.localeCompare(b.label));
  return [bald, ...rest];
}

/**
 * Shows only the selected embedded `hair_<id>` mesh (or hides all for `'none'` / `'bald'`).
 * Returns the number of hair meshes updated.
 */
export function applyHairStyleToActor(actor: ActorRig, styleId: string): number {
  const target = (styleId || 'none').replace(/^hair_/i, '').toLowerCase();
  const showNone = target === 'none' || target === 'bald' || target === '';
  let count = 0;

  actor.model.traverse((node) => {
    const mesh = node as { isMesh?: boolean; name?: string; visible?: boolean };
    if (!mesh.isMesh || !mesh.name || !isEmbeddedHairMesh(mesh.name)) return;
    const id = hairIdFromMeshName(mesh.name).toLowerCase();
    mesh.visible = !showNone && id === target;
    count++;
  });

  return count;
}
