/**
 * Zero-dependency IndexedDB store for persisting uploaded `.vrm` / `.glb` model binaries,
 * character roster metadata, and per-character reference images — strictly scoped per `chatId`
 * so every chat maintains its own independent cast across refreshes & extension reinstalls.
 */

export interface StoredCharacterMeta {
  /** Composite IndexedDB key (`${chatId}::${actorId}`). Auto-computed on save if omitted. */
  recordKey?: string;
  chatId?: string;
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

export interface StoredReferenceMeta {
  id: string;
  chatId?: string;
  actorId: string;
  assetId: string;
  label: string;
  source: 'card_avatar' | 'persona_avatar' | 'upload';
  isPrimary: boolean;
  dataUrl: string;
  createdAt: number;
}

const DB_NAME = 'limelight_models_v1';
const DB_VERSION = 3;
const STORE_META = 'roster';
const STORE_BIN = 'binaries';
const STORE_REFS = 'references';

function scopeKey(chatId: string, actorId: string): string {
  return `${chatId || 'default'}::${actorId}`;
}

function normalizeChatId(chatId?: string | null): string {
  return chatId && chatId.trim() ? chatId.trim() : 'default';
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'recordKey' });
      } else if (req.transaction) {
        // Migrate v1/v2 roster store keyed by `actorId` to `recordKey`
        const oldStore = req.transaction.objectStore(STORE_META);
        if (oldStore.keyPath !== 'recordKey') {
          db.deleteObjectStore(STORE_META);
          db.createObjectStore(STORE_META, { keyPath: 'recordKey' });
        }
      }
      if (!db.objectStoreNames.contains(STORE_BIN)) {
        db.createObjectStore(STORE_BIN);
      }
      if (!db.objectStoreNames.contains(STORE_REFS)) {
        db.createObjectStore(STORE_REFS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export class ModelStore {
  private readonly memMeta = new Map<string, StoredCharacterMeta>();
  private readonly memBin = new Map<string, ArrayBuffer>();
  private readonly memRefs = new Map<string, StoredReferenceMeta>();

  async listCharacters(chatId = 'default'): Promise<StoredCharacterMeta[]> {
    const cid = normalizeChatId(chatId);
    if (!hasIndexedDb()) {
      return Array.from(this.memMeta.values())
        .filter((m) => normalizeChatId(m.chatId) === cid)
        .map((m) => ({ ...m }));
    }
    try {
      const db = await openDb();
      const all = await new Promise<StoredCharacterMeta[]>((resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAll();
        req.onsuccess = () => resolve((req.result as StoredCharacterMeta[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Failed to list roster'));
      });
      return all.filter((m) => normalizeChatId(m.chatId) === cid);
    } catch {
      return [];
    }
  }

  async saveCharacter(
    meta: StoredCharacterMeta,
    binary?: ArrayBuffer | null,
    chatId = meta.chatId ?? 'default',
  ): Promise<void> {
    const cid = normalizeChatId(chatId);
    const key = scopeKey(cid, meta.actorId);
    const record: StoredCharacterMeta = {
      ...meta,
      chatId: cid,
      recordKey: key,
      updatedAt: Date.now(),
    };

    if (!hasIndexedDb()) {
      this.memMeta.set(key, { ...record });
      if (binary) this.memBin.set(key, binary.slice(0));
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const stores = binary ? [STORE_META, STORE_BIN] : [STORE_META];
        const tx = db.transaction(stores, 'readwrite');
        tx.objectStore(STORE_META).put(record);
        if (binary) {
          tx.objectStore(STORE_BIN).put(binary, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save character'));
      });
    } catch {
      // Ignore quota / restricted-context IndexedDB errors cleanly
    }
  }

  async getBinary(actorId: string, chatId = 'default'): Promise<ArrayBuffer | null> {
    const key = scopeKey(normalizeChatId(chatId), actorId);
    if (!hasIndexedDb()) {
      return this.memBin.get(key) ?? null;
    }
    try {
      const db = await openDb();
      return await new Promise<ArrayBuffer | null>((resolve, reject) => {
        const tx = db.transaction(STORE_BIN, 'readonly');
        const req = tx.objectStore(STORE_BIN).get(key);
        req.onsuccess = () => resolve((req.result as ArrayBuffer | undefined) ?? null);
        req.onerror = () => reject(req.error ?? new Error('Failed to read binary'));
      });
    } catch {
      return null;
    }
  }

  async deleteCharacter(actorId: string, chatId = 'default'): Promise<void> {
    const key = scopeKey(normalizeChatId(chatId), actorId);
    if (!hasIndexedDb()) {
      this.memMeta.delete(key);
      this.memBin.delete(key);
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_META, STORE_BIN], 'readwrite');
        tx.objectStore(STORE_META).delete(key);
        tx.objectStore(STORE_BIN).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete character'));
      });
    } catch {
      // Ignore storage errors cleanly
    }
  }

  /**
   * Ensures only one character in the given chat's persisted roster is marked `isUser: true`.
   */
  async setUserCharacter(actorId: string, chatId = 'default'): Promise<void> {
    const cid = normalizeChatId(chatId);
    const all = await this.listCharacters(cid);
    for (const entry of all) {
      const nextIsUser = entry.actorId === actorId;
      if (entry.isUser !== nextIsUser) {
        await this.saveCharacter({ ...entry, isUser: nextIsUser }, null, cid);
      }
    }
  }

  async listReferences(chatId = 'default'): Promise<StoredReferenceMeta[]> {
    const cid = normalizeChatId(chatId);
    if (!hasIndexedDb()) {
      return Array.from(this.memRefs.values())
        .filter((r) => normalizeChatId(r.chatId) === cid)
        .map((r) => ({ ...r }));
    }
    try {
      const db = await openDb();
      const all = await new Promise<StoredReferenceMeta[]>((resolve, reject) => {
        const tx = db.transaction(STORE_REFS, 'readonly');
        const req = tx.objectStore(STORE_REFS).getAll();
        req.onsuccess = () => resolve((req.result as StoredReferenceMeta[]) ?? []);
        req.onerror = () => reject(req.error ?? new Error('Failed to list references'));
      });
      return all.filter((r) => normalizeChatId(r.chatId) === cid);
    } catch {
      return [];
    }
  }

  async saveReference(meta: StoredReferenceMeta, chatId = meta.chatId ?? 'default'): Promise<void> {
    const cid = normalizeChatId(chatId);
    const record: StoredReferenceMeta = { ...meta, chatId: cid };
    if (!hasIndexedDb()) {
      this.memRefs.set(record.id, record);
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_REFS, 'readwrite');
        tx.objectStore(STORE_REFS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save reference'));
      });
    } catch {
      // Ignore storage errors cleanly
    }
  }

  async deleteReference(refId: string): Promise<void> {
    if (!hasIndexedDb()) {
      this.memRefs.delete(refId);
      return;
    }
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_REFS, 'readwrite');
        tx.objectStore(STORE_REFS).delete(refId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to delete reference'));
      });
    } catch {
      // Ignore storage errors cleanly
    }
  }

  async deleteReferencesForActor(actorId: string, chatId = 'default'): Promise<void> {
    const all = await this.listReferences(chatId);
    for (const ref of all) {
      if (ref.actorId === actorId) {
        await this.deleteReference(ref.id);
      }
    }
  }
}
