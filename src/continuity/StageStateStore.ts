import type { LightingPreset, PropsPatchOp } from '../director/schemas';
import type { WardrobeSlot } from '../types/actor';
import type { LumiverseStorageAdapter } from '../types/stage';

export interface ActorStageState {
  actorId: string;
  outfit: string;
  visibleLayers: Record<WardrobeSlot, boolean>;
  wetness: number;
  soapiness: number;
  anchor: string | null;
  endPose: string | null;
  endExpression: string;
  heldProp: string | null;
  pinned: boolean;
}

export interface FixturePropsState {
  running?: boolean;
  filled?: boolean;
  steam?: boolean;
  bubbles?: boolean;
}

export interface StageStateSnapshot {
  messageId: string;
  swipeId: string;
  locationId: string | null;
  lighting: LightingPreset;
  propsState: Record<string, FixturePropsState>;
  propsPatch: PropsPatchOp[];
  actors: Record<string, ActorStageState>;
  updatedAt: number;
}

export function createDefaultVisibleLayers(): Record<WardrobeSlot, boolean> {
  return {
    outerwear: true,
    top: true,
    bottom: true,
    full_body: false,
    underwear: true,
    legwear: true,
    shoes: true,
  };
}

export function createDefaultActorState(actorId: string): ActorStageState {
  return {
    actorId,
    outfit: 'default',
    visibleLayers: createDefaultVisibleLayers(),
    wetness: 0,
    soapiness: 0,
    anchor: null,
    endPose: 'idle',
    endExpression: 'neutral',
    heldProp: null,
    pinned: false,
  };
}

function makeBranchKey(messageId: string, swipeId: string): string {
  return `${messageId}::${swipeId}`;
}

/**
 * Per-branch continuity cache keyed by `(messageId, swipeId)`.
 * Tracks location, lighting, fixture states, incremental `propsPatch` deltas,
 * and per-actor wardrobe/wetness/anchor/pose/expression state across turns and swipes.
 */
export class StageStateStore {
  private readonly cache = new Map<string, StageStateSnapshot>();
  private readonly storage?: LumiverseStorageAdapter;
  private readonly storageKey = 'stage_state_cache';

  constructor(storage?: LumiverseStorageAdapter) {
    this.storage = storage;
  }

  async hydrate(): Promise<void> {
    if (!this.storage) return;
    const saved = await this.storage.get<Record<string, StageStateSnapshot>>(this.storageKey);
    if (!saved || typeof saved !== 'object') return;
    for (const [k, v] of Object.entries(saved)) {
      this.cache.set(k, v);
    }
  }

  get(messageId: string, swipeId = '0'): StageStateSnapshot | null {
    const snap = this.cache.get(makeBranchKey(messageId, swipeId));
    return snap ? structuredClone(snap) : null;
  }

  set(snapshot: StageStateSnapshot): void {
    const key = makeBranchKey(snapshot.messageId, snapshot.swipeId);
    this.cache.set(key, {
      ...structuredClone(snapshot),
      updatedAt: Date.now(),
    });
    void this.persist();
  }

  createOrClone(
    messageId: string,
    swipeId: string,
    previous?: StageStateSnapshot | null,
  ): StageStateSnapshot {
    if (previous) {
      return {
        ...structuredClone(previous),
        messageId,
        swipeId,
        updatedAt: Date.now(),
      };
    }
    return {
      messageId,
      swipeId,
      locationId: null,
      lighting: 'day',
      propsState: {},
      propsPatch: [],
      actors: {},
      updatedAt: Date.now(),
    };
  }

  /**
   * Applies incremental `propsPatch` deltas to a snapshot without mutating the base LocationManifest.
   */
  applyPropsPatch(snapshot: StageStateSnapshot, ops: PropsPatchOp[]): StageStateSnapshot {
    const next = structuredClone(snapshot);
    for (const op of ops) {
      if (op.op === 'remove') {
        next.propsPatch = next.propsPatch.filter((p) => p.propId !== op.propId);
      } else if (op.op === 'move') {
        const existing = next.propsPatch.find((p) => p.propId === op.propId);
        if (existing) {
          existing.slot = op.slot ?? existing.slot;
          existing.position = op.position ?? existing.position;
          existing.rotationY = op.rotationY ?? existing.rotationY;
        } else {
          next.propsPatch.push(structuredClone(op));
        }
      } else {
        // add (replace if same propId exists)
        const idx = next.propsPatch.findIndex((p) => p.propId === op.propId);
        if (idx >= 0) next.propsPatch[idx] = structuredClone(op);
        else next.propsPatch.push(structuredClone(op));
      }
    }
    next.updatedAt = Date.now();
    return next;
  }

  updateActor(
    snapshot: StageStateSnapshot,
    actorId: string,
    patch: Partial<ActorStageState>,
  ): StageStateSnapshot {
    const next = structuredClone(snapshot);
    const current = next.actors[actorId] ?? createDefaultActorState(actorId);
    next.actors[actorId] = {
      ...current,
      ...patch,
      actorId,
    };
    next.updatedAt = Date.now();
    return next;
  }

  private async persist(): Promise<void> {
    if (!this.storage) return;
    const obj: Record<string, StageStateSnapshot> = {};
    for (const [k, v] of this.cache.entries()) {
      obj[k] = v;
    }
    await this.storage.set(this.storageKey, obj);
  }
}
