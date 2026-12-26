import type {
  LightingPreset,
  LocationResolutionMode,
  RoomTemplateId,
} from '../director/schemas';
import type { LumiverseStorageAdapter } from '../types/stage';
import type { RoomRecipe } from './ProceduralRoomGenerator';

export interface LocationSlotProp {
  slot: string;
  kind: string;
  color?: string;
}

export interface LocationManifest {
  locationId: string;
  name: string;
  aliases: string[];
  summary: string;
  mode: 'room_template' | 'backdrop';
  templateId?: RoomTemplateId;
  backdropAssetId?: string;
  wallTint?: string;
  floorTint?: string;
  /** Persisted procedural 3D room recipe reused identically across revisits in this chat. */
  recipe?: RoomRecipe;
  defaultLighting: LightingPreset;
  slotProps: LocationSlotProp[];
  savedCameraAngleIds: string[];
  createdAt: number;
}

export interface LocationResolutionResult {
  action: LocationResolutionMode;
  manifest: LocationManifest;
  needsReload: boolean;
}

/**
 * Compact location index sent to the Director LLM on every turn.
 */
export interface LocationIndexEntry {
  locationId: string;
  name: string;
  aliases: string[];
  summary: string;
}

/**
 * Persistent per-chat Location Registry with 3-state resolution:
 * - `continue`: same space as previous turn (zero reload).
 * - `revisit`: matches an existing `locationId` (reloads saved manifest).
 * - `new_location`: unseen space (registers and saves a new manifest).
 */
export class LocationRegistry {
  private readonly locations = new Map<string, LocationManifest>();
  private readonly storage?: LumiverseStorageAdapter;
  private readonly chatId: string;

  constructor(chatId = 'default', storage?: LumiverseStorageAdapter) {
    this.chatId = chatId;
    this.storage = storage;
  }

  private get storageKey(): string {
    return `locations:${this.chatId}`;
  }

  async hydrate(): Promise<void> {
    if (!this.storage) return;
    const list = await this.storage.get<LocationManifest[]>(this.storageKey);
    if (!Array.isArray(list)) return;
    this.locations.clear();
    for (const item of list) {
      this.locations.set(item.locationId, item);
    }
  }

  get(locationId: string): LocationManifest | null {
    const found = this.locations.get(locationId);
    return found ? structuredClone(found) : null;
  }

  listIndex(): LocationIndexEntry[] {
    return Array.from(this.locations.values()).map((loc) => ({
      locationId: loc.locationId,
      name: loc.name,
      aliases: [...loc.aliases],
      summary: loc.summary,
    }));
  }

  save(manifest: LocationManifest): void {
    this.locations.set(manifest.locationId, structuredClone(manifest));
    void this.persist();
  }

  /** Attaches and persists a generated `RoomRecipe` so future revisits reuse the exact room. */
  saveRecipe(locationId: string, recipe: RoomRecipe): void {
    const existing = this.locations.get(locationId);
    if (!existing) return;
    existing.recipe = structuredClone(recipe);
    void this.persist();
  }

  /**
   * Resolves a scene directive against the previous active `locationId` and registry.
   */
  resolve(params: {
    requestedMode: LocationResolutionMode;
    locationId: string;
    previousLocationId: string | null;
    name?: string;
    templateId?: RoomTemplateId;
    lighting?: LightingPreset;
    wallTint?: string;
    floorTint?: string;
  }): LocationResolutionResult {
    const { requestedMode, locationId, previousLocationId } = params;

    // 1. Continue in the same live space (zero reload)
    if (
      previousLocationId &&
      locationId === previousLocationId &&
      this.locations.has(locationId) &&
      requestedMode !== 'new_location'
    ) {
      return {
        action: 'continue',
        manifest: this.get(locationId)!,
        needsReload: false,
      };
    }

    // 2. Revisit an existing saved location
    const existing = this.locations.get(locationId);
    if (existing) {
      return {
        action: 'revisit',
        manifest: existing,
        needsReload: locationId !== previousLocationId,
      };
    }

    // 3. New location — create and persist manifest
    const created: LocationManifest = {
      locationId,
      name: params.name ?? locationId.replace(/_/g, ' '),
      aliases: [],
      summary: params.templateId ? `3D room template (${params.templateId})` : 'Backdrop space',
      mode: params.templateId ? 'room_template' : 'backdrop',
      templateId: params.templateId ?? 'apartment_living',
      wallTint: params.wallTint,
      floorTint: params.floorTint,
      defaultLighting: params.lighting ?? 'day',
      slotProps: [],
      savedCameraAngleIds: [],
      createdAt: Date.now(),
    };
    this.save(created);
    return {
      action: 'new_location',
      manifest: created,
      needsReload: true,
    };
  }

  private async persist(): Promise<void> {
    if (!this.storage) return;
    await this.storage.set(this.storageKey, Array.from(this.locations.values()));
  }
}
