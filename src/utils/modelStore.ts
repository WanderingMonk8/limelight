/**
 * Zero-dependency IndexedDB store for persisting uploaded `.vrm` / `.glb` model binaries
 * and character roster metadata across page refreshes AND extension reinstalls/updates.
 */

export interface StoredCharacterMeta {
  actorId: string;
  displayName: string;
  heightMeters: number;
  isUser: boolean;
  source: 'custom_glb' | 'quick_cast' | 'placeholder';
  fileName?: string;
  hasBinary: boolean;
  outfitColor?: string;
  updatedAt: number;
}

const DB_NAME = 'limelight_models_v1';
const DB_VERSION = 1;
const STORE_META = 'roster';
const STORE_BIN = 'binaries';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'actorId' });
      }
      if (!db.objectStoreNames.contains(STORE_BIN)) {
        db.createObjectStore(STORE_BIN);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export class ModelStore {
  private readonly memMeta = new Map<string, StoredCharacterMeta>();
  private readonly memBin = new Map<string, ArrayBuffer>();

  async listCharacters(): Promise<StoredCharacterMeta[]> {
    if (!hasIndexedDb()) {
      return Array.from(this.memMeta.values()).map((m) => ({ ...m }));
    }
    try {
      const db = await openDb();
      return await new Promise<StoredCharacterMeta[]>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => resolve((req.result as StoredCharacterMeta[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Failed to list roster'));
      });
    } catch {
      return [];
    }
  }

  async saveCharacter(meta: StoredCharacterMeta, binary?: ArrayBuffer | null): Promise<void> {
    if (!hasIndexedDb()) {
      this.memMeta.set(meta.actorId, { ...meta });
      if (binary) this.memBin.set(meta.actorId, binary.slice(0));
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const stores = binary ? [STORE_META, STORE_BIN] : [STORE_META];
        const tx = db.transaction(stores, 'readwrite');
        tx.objectStore(STORE_META).put({ ...meta, updatedAt: Date.now() });
        if (binary) {
          tx.objectStore(STORE_BIN).put(binary, meta.actorId);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save character'));
      });
    } catch {
      // Ignore quota / restricted-context IndexedDB errors cleanly
    }
  }

  async getBinary(actorId: string): Promise<ArrayBuffer | null> {
    if (!hasIndexedDb()) {
      return this.memBin.get(actorId) ?? null;
    }
    try {
      const db = await openDb();
      return await new Promise<ArrayBuffer | null>((resolve, reject) => {
        const tx = db.transaction(STORE_BIN, 'readonly');
        const req = tx.objectStore(STORE_BIN).get(actorId);
        req.onsuccess = () => resolve((req.result as ArrayBuffer | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read binary'));
      });
    } catch {
      return null;
    }
  }

  async deleteCharacter(actorId: string): Promise<void> {
    if (!hasIndexedDb()) {
      this.memMeta.delete(actorId);
      this.memBin.delete(actorId);
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_META, STORE_BIN], 'readwrite');
        tx.objectStore(STORE_META).delete(actorId);
        tx.objectStore(STORE_BIN).delete(actorId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete character'));
      });
    } catch {
      // Ignore storage errors cleanly
    }
  }

  /**
   * Ensures only one character in the persisted roster is marked `isUser: true`.
   */
  async setUserCharacter(actorId: string): Promise<void> {
    const all = await this.listCharacters();
    for (const entry of all) {
      const nextIsUser = entry.actorId === actorId;
      if (entry.isUser !== nextIsUser) {
        await this.saveCharacter({ ...entry, isUser: nextIsUser });
      }
    }
  }
}
