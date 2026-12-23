import type { LumiverseStorageAdapter } from '../types/stage';

export type ReferenceImageSource = 'card_avatar' | 'persona_avatar' | 'upload';

export interface ReferenceImageEntry {
  id: string;
  assetId: string;
  actorId: string;
  label: string;
  source: ReferenceImageSource;
  url: string;
  isPrimary: boolean;
  isObjectUrl?: boolean;
  createdAt: number;
}

export interface OverlayTransformState {
  translateX: number;
  translateY: number;
  scale: number;
  rotateDeg: number;
  flipX: boolean;
  flipY: boolean;
  opacity: number;
}

export function createDefaultOverlayTransform(): OverlayTransformState {
  return {
    translateX: 0,
    translateY: 0,
    scale: 1,
    rotateDeg: 0,
    flipX: false,
    flipY: false,
    opacity: 0.4,
  };
}

/**
 * Manages persisted per-character reference galleries keyed by `actorId`
 * (`limelight_ref_{actorId}_{index}`) plus per-image `ReferenceOverlay` transform memory.
 */
export class ReferenceGallery {
  private readonly byActor = new Map<string, ReferenceImageEntry[]>();
  private readonly transforms = new Map<string, OverlayTransformState>();
  private readonly storage?: LumiverseStorageAdapter;
  private readonly storageKey = 'reference_galleries';
  private nextIndex = 1;

  constructor(storage?: LumiverseStorageAdapter) {
    this.storage = storage;
  }

  async hydrate(): Promise<void> {
    if (!this.storage) return;
    const saved = await this.storage.get<Record<string, ReferenceImageEntry[]>>(this.storageKey);
    if (!saved || typeof saved !== 'object') return;
    for (const [actorId, list] of Object.entries(saved)) {
      if (Array.isArray(list)) {
        // Skip stale blob URLs from previous browser sessions
        this.byActor.set(
          actorId,
          list.filter((e) => !e.isObjectUrl),
        );
      }
    }
  }

  list(actorId: string): ReferenceImageEntry[] {
    return (this.byActor.get(actorId) ?? []).map((e) => ({ ...e }));
  }

  getAllActorIds(): string[] {
    return Array.from(this.byActor.keys());
  }

  /**
   * Sets or updates the character's primary reference (card avatar or active persona avatar).
   */
  setPrimaryAvatar(
    actorId: string,
    url: string,
    source: 'card_avatar' | 'persona_avatar' = 'card_avatar',
    label = source === 'persona_avatar' ? 'Persona Avatar' : 'Card Avatar',
  ): ReferenceImageEntry {
    const list = this.byActor.get(actorId) ?? [];
    const existingIdx = list.findIndex((e) => e.isPrimary);
    const entry: ReferenceImageEntry = {
      id: existingIdx >= 0 ? list[existingIdx].id : `ref_${actorId}_primary`,
      assetId: `limelight_ref_${actorId}_0`,
      actorId,
      label,
      source,
      url,
      isPrimary: true,
      createdAt: Date.now(),
    };
    if (existingIdx >= 0) {
      list[existingIdx] = entry;
    } else {
      list.unshift(entry);
    }
    this.byActor.set(actorId, list);
    void this.persist();
    return { ...entry };
  }

  /**
   * Attaches an additional reference image (full-body, 3/4 profile, outfit sheet, hair back-view).
   */
  addReference(
    actorId: string,
    params: { url: string; label?: string; isObjectUrl?: boolean },
  ): ReferenceImageEntry {
    const list = this.byActor.get(actorId) ?? [];
    const idx = this.nextIndex++;
    const entry: ReferenceImageEntry = {
      id: `ref_${actorId}_${Date.now()}_${idx}`,
      assetId: `limelight_ref_${actorId}_${idx}`,
      actorId,
      label: params.label?.trim() || `Reference ${list.length + 1}`,
      source: 'upload',
      url: params.url,
      isPrimary: list.length === 0,
      isObjectUrl: params.isObjectUrl,
      createdAt: Date.now(),
    };
    list.push(entry);
    this.byActor.set(actorId, list);
    void this.persist();
    return { ...entry };
  }

  removeReference(actorId: string, refId: string): boolean {
    const list = this.byActor.get(actorId);
    if (!list) return false;
    const idx = list.findIndex((e) => e.id === refId);
    if (idx < 0) return false;
    const [removed] = list.splice(idx, 1);
    if (removed?.isObjectUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      URL.revokeObjectURL(removed.url);
    }
    this.transforms.delete(refId);
    this.byActor.set(actorId, list);
    void this.persist();
    return true;
  }

  getOverlayTransform(refId: string): OverlayTransformState {
    const found = this.transforms.get(refId);
    return found ? { ...found } : createDefaultOverlayTransform();
  }

  setOverlayTransform(refId: string, state: Partial<OverlayTransformState>): OverlayTransformState {
    const current = this.getOverlayTransform(refId);
    const next: OverlayTransformState = {
      ...current,
      ...state,
      scale: Math.max(0.2, Math.min(5, state.scale ?? current.scale)),
      opacity: Math.max(0.1, Math.min(1.0, state.opacity ?? current.opacity)),
    };
    this.transforms.set(refId, next);
    return { ...next };
  }

  resetOverlayTransform(refId: string): OverlayTransformState {
    const reset = createDefaultOverlayTransform();
    this.transforms.set(refId, reset);
    return { ...reset };
  }

  /**
   * Clears in-memory references for the current chat without deleting persisted data.
   */
  clearMemory(): void {
    this.revokeObjectUrls();
    this.byActor.clear();
    this.transforms.clear();
  }

  /**
   * Revokes any temporary object URLs held by the gallery (call on modal/app teardown).
   */
  revokeObjectUrls(): void {
    if (typeof URL === 'undefined' || !URL.revokeObjectURL) return;
    for (const list of this.byActor.values()) {
      for (const entry of list) {
        if (entry.isObjectUrl) {
          URL.revokeObjectURL(entry.url);
        }
      }
    }
  }

  private async persist(): Promise<void> {
    if (!this.storage) return;
    const serialized: Record<string, ReferenceImageEntry[]> = {};
    for (const [actorId, list] of this.byActor.entries()) {
      // Do not persist ephemeral blob object URLs
      const persistent = list.filter((e) => !e.isObjectUrl);
      if (persistent.length > 0) serialized[actorId] = persistent;
    }
    await this.storage.set(this.storageKey, serialized);
  }
}
