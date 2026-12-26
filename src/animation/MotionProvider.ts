/**
 * Pluggable motion providers for Limelight's Hybrid Motion Architecture (Tier 2):
 * - `LibraryMotionProvider`: Offline IndexedDB clip & metadata cache + registered URLs
 *   (covers user-imported `.vrma`/`.glb`/`.bvh` clips, pinned favorites, and cached API/GPU outputs)
 * - `SidecarTextToMotionProvider`: Optional HTTP text-to-motion endpoint (local GPU sidecars like
 *   `kimodo.cpp` / NVIDIA Kimodo / Tencent HY-Motion, remote GPU notebooks like Kaggle/Colab/RunPod,
 *   or cloud APIs with optional Bearer API key)
 * - `HybridMotionProvider`: Library-first with in-flight deduplication, cache-first persistence,
 *   and metadata provenance tracking.
 */

export type MotionClipSource =
  | 'builtin'
  | 'user_import'
  | 'local_gpu'
  | 'remote_gpu'
  | 'cloud_api';

export type MotionClipFormat = 'vrma' | 'glb' | 'bvh';

export interface MotionClipMetadata {
  key: string;
  actionName: string;
  source: MotionClipSource;
  format: MotionClipFormat;
  providerId: string;
  prompt?: string;
  durationSec?: number;
  byteLength: number;
  createdAt: number;
  lastUsedAt: number;
  pinned: boolean;
  tags?: string[];
  licenseNote?: string;
}

export interface MotionCacheStats {
  totalCount: number;
  pinnedCount: number;
  unpinnedCount: number;
  totalBytes: number;
}

export interface MotionProviderRequest {
  actionName: string;
  prompt: string;
  durationSec?: number;
  format?: MotionClipFormat;
  cacheKey?: string;
  signal?: AbortSignal;
}

export interface MotionProvider {
  readonly id: string;
  resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null>;
}

const DB_NAME = 'limelight_vrma_v1';
const DB_VERSION = 2;
const STORE_CLIPS = 'clips';
const STORE_META = 'meta';

export function normalizeActionKey(actionName: string): string {
  return actionName.trim().toLowerCase();
}

/**
 * Deterministic cache key for prompt-based motion generation so repeated beats
 * and scene replays hit IndexedDB without issuing redundant API/GPU calls.
 */
export function buildPromptCacheKey(
  providerId: string,
  prompt: string,
  durationSec?: number,
  format: MotionClipFormat = 'vrma',
): string {
  const normPrompt = prompt.trim().toLowerCase().replace(/\s+/g, ' ');
  const durBucket = typeof durationSec === 'number' && Number.isFinite(durationSec)
    ? durationSec.toFixed(1)
    : 'auto';
  return `${providerId.trim().toLowerCase()}:${format}:${durBucket}:${normPrompt}`;
}

export function detectMotionFormatFromName(filename: string): MotionClipFormat {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith('.bvh')) return 'bvh';
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) return 'glb';
  return 'vrma';
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openClipDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CLIPS)) {
        db.createObjectStore(STORE_CLIPS);
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open VRMA IndexedDB'));
  });
}

export class LibraryMotionProvider implements MotionProvider {
  readonly id = 'library';
  private readonly memCache = new Map<string, ArrayBuffer>();
  private readonly metaCache = new Map<string, MotionClipMetadata>();
  private readonly urls = new Map<string, string>();

  registerUrl(actionName: string, url: string): void {
    this.urls.set(normalizeActionKey(actionName), url);
  }

  async saveClip(
    actionName: string,
    data: ArrayBuffer,
    meta: Partial<Omit<MotionClipMetadata, 'key' | 'byteLength'>> = {},
  ): Promise<MotionClipMetadata> {
    const key = normalizeActionKey(actionName);
    const copy = data.slice(0);
    const now = Date.now();
    const existing = this.metaCache.get(key);
    const record: MotionClipMetadata = {
      key,
      actionName: meta.actionName ?? actionName.trim(),
      source: meta.source ?? existing?.source ?? 'user_import',
      format: meta.format ?? existing?.format ?? 'vrma',
      providerId: meta.providerId ?? existing?.providerId ?? this.id,
      prompt: meta.prompt ?? existing?.prompt,
      durationSec: meta.durationSec ?? existing?.durationSec,
      byteLength: copy.byteLength,
      createdAt: meta.createdAt ?? existing?.createdAt ?? now,
      lastUsedAt: meta.lastUsedAt ?? now,
      pinned: meta.pinned ?? existing?.pinned ?? false,
      tags: meta.tags ?? existing?.tags,
      licenseNote: meta.licenseNote ?? existing?.licenseNote,
    };

    this.memCache.set(key, copy);
    this.metaCache.set(key, record);

    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([STORE_CLIPS, STORE_META], 'readwrite');
          tx.objectStore(STORE_CLIPS).put(copy, key);
          tx.objectStore(STORE_META).put(record, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Failed to save motion clip'));
        });
      } catch {
        // Fall back to in-memory cache cleanly
      }
    }
    return { ...record };
  }

  async importFile(
    actionName: string,
    file: File,
    meta: Partial<Omit<MotionClipMetadata, 'key' | 'byteLength' | 'format'>> = {},
  ): Promise<MotionClipMetadata> {
    const data = await file.arrayBuffer();
    const format = detectMotionFormatFromName(file.name);
    return this.saveClip(actionName, data, {
      ...meta,
      source: meta.source ?? 'user_import',
      format,
      pinned: meta.pinned ?? true,
    });
  }

  async getMetadata(actionName: string): Promise<MotionClipMetadata | null> {
    const key = normalizeActionKey(actionName);
    const cached = this.metaCache.get(key);
    if (cached) return { ...cached };
    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        const stored = await new Promise<MotionClipMetadata | null>((resolve, reject) => {
          const tx = db.transaction(STORE_META, 'readonly');
          const r = tx.objectStore(STORE_META).get(key);
          r.onsuccess = () => resolve((r.result as MotionClipMetadata | undefined) ?? null);
          r.onerror = () => reject(r.error ?? new Error('Failed to read motion metadata'));
        });
        if (stored) {
          this.metaCache.set(key, stored);
          return { ...stored };
        }
      } catch {
        // Ignore IDB errors
      }
    }
    return null;
  }

  async listMetadata(): Promise<MotionClipMetadata[]> {
    const keys = await this.listSavedKeys();
    const out: MotionClipMetadata[] = [];
    for (const key of keys) {
      const meta = await this.getMetadata(key);
      if (meta) out.push(meta);
    }
    return out.sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  }

  async getCacheStats(): Promise<MotionCacheStats> {
    const list = await this.listMetadata();
    let pinnedCount = 0;
    let totalBytes = 0;
    for (const item of list) {
      if (item.pinned) pinnedCount += 1;
      totalBytes += item.byteLength;
    }
    return {
      totalCount: list.length,
      pinnedCount,
      unpinnedCount: list.length - pinnedCount,
      totalBytes,
    };
  }

  async pinClip(actionName: string, pinned: boolean): Promise<boolean> {
    const key = normalizeActionKey(actionName);
    const existing = await this.getMetadata(key);
    if (!existing) return false;
    const updated: MotionClipMetadata = { ...existing, pinned };
    this.metaCache.set(key, updated);
    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_META, 'readwrite');
          tx.objectStore(STORE_META).put(updated, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Failed to update pin state'));
        });
      } catch {
        // Keep in-memory state
      }
    }
    return true;
  }

  async deleteClip(actionName: string): Promise<void> {
    const key = normalizeActionKey(actionName);
    this.memCache.delete(key);
    this.metaCache.delete(key);
    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction([STORE_CLIPS, STORE_META], 'readwrite');
          tx.objectStore(STORE_CLIPS).delete(key);
          tx.objectStore(STORE_META).delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Failed to delete motion clip'));
        });
      } catch {
        // Ignore IDB errors
      }
    }
  }

  /** Evicts all unpinned cached clips while preserving promoted/pinned User Library clips. */
  async clearUnpinned(): Promise<number> {
    const list = await this.listMetadata();
    let removed = 0;
    for (const item of list) {
      if (!item.pinned) {
        await this.deleteClip(item.key);
        removed += 1;
      }
    }
    return removed;
  }

  async listSavedKeys(): Promise<string[]> {
    const keys = new Set<string>(this.memCache.keys());
    for (const k of this.urls.keys()) keys.add(k);
    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        const dbKeys = await new Promise<string[]>((resolve, reject) => {
          const tx = db.transaction(STORE_CLIPS, 'readonly');
          const req = tx.objectStore(STORE_CLIPS).getAllKeys();
          req.onsuccess = () => resolve((req.result as string[]) ?? []);
          req.onerror = () => reject(req.error ?? new Error('Failed to list VRMA keys'));
        });
        for (const k of dbKeys) keys.add(String(k));
      } catch {
        // Ignore IDB errors
      }
    }
    return Array.from(keys).sort();
  }

  private touchLastUsed(key: string): void {
    const meta = this.metaCache.get(key);
    if (meta) {
      meta.lastUsedAt = Date.now();
    }
  }

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    const key = normalizeActionKey(req.cacheKey ?? req.actionName);
    const mem = this.memCache.get(key);
    if (mem) {
      this.touchLastUsed(key);
      return mem.slice(0);
    }

    if (hasIndexedDb()) {
      try {
        const db = await openClipDb();
        const stored = await new Promise<ArrayBuffer | null>((resolve, reject) => {
          const tx = db.transaction(STORE_CLIPS, 'readonly');
          const r = tx.objectStore(STORE_CLIPS).get(key);
          r.onsuccess = () => resolve((r.result as ArrayBuffer | undefined) ?? null);
          r.onerror = () => reject(r.error ?? new Error('Failed to read VRMA clip'));
        });
        if (stored && stored.byteLength > 0) {
          this.memCache.set(key, stored.slice(0));
          this.touchLastUsed(key);
          return stored.slice(0);
        }
      } catch {
        // Try URL fallback
      }
    }

    const url = this.urls.get(key);
    if (url && typeof fetch === 'function') {
      try {
        const res = await fetch(url, { signal: req.signal });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 0) {
            await this.saveClip(key, buf, {
              source: 'user_import',
              format: detectMotionFormatFromName(url),
            });
            return buf.slice(0);
          }
        }
      } catch {
        // Offline or aborted
      }
    }
    return null;
  }
}

export interface SidecarProviderOptions {
  endpointUrl?: string;
  apiKey?: string;
  providerId?: string;
  source?: Extract<MotionClipSource, 'local_gpu' | 'remote_gpu' | 'cloud_api'>;
}

export class SidecarTextToMotionProvider implements MotionProvider {
  readonly id: string;
  readonly source: Extract<MotionClipSource, 'local_gpu' | 'remote_gpu' | 'cloud_api'>;
  private endpointUrl: string;
  private apiKey: string;

  constructor(endpointUrlOrOptions: string | SidecarProviderOptions = '') {
    if (typeof endpointUrlOrOptions === 'string') {
      this.id = 'sidecar';
      this.source = 'local_gpu';
      this.endpointUrl = endpointUrlOrOptions.trim();
      this.apiKey = '';
    } else {
      this.id = endpointUrlOrOptions.providerId?.trim() || 'sidecar';
      this.source = endpointUrlOrOptions.source ?? 'local_gpu';
      this.endpointUrl = endpointUrlOrOptions.endpointUrl?.trim() ?? '';
      this.apiKey = endpointUrlOrOptions.apiKey?.trim() ?? '';
    }
  }

  setEndpoint(url: string): void {
    this.endpointUrl = url.trim();
  }

  getEndpoint(): string {
    return this.endpointUrl;
  }

  setApiKey(apiKey: string): void {
    this.apiKey = apiKey.trim();
  }

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    if (!this.endpointUrl || typeof fetch !== 'function') return null;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.apiKey) {
        headers.Authorization = `Bearer ${this.apiKey}`;
      }
      const res = await fetch(this.endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          actionName: req.actionName,
          prompt: req.prompt,
          durationSec: req.durationSec ?? 3.0,
          format: req.format ?? 'vrma',
        }),
        signal: req.signal,
      });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      return buf.byteLength > 0 ? buf : null;
    } catch {
      return null;
    }
  }
}

export class HybridMotionProvider implements MotionProvider {
  readonly id = 'hybrid';
  readonly library: LibraryMotionProvider;
  readonly sidecar: SidecarTextToMotionProvider;
  private readonly inFlight = new Map<string, Promise<ArrayBuffer | null>>();

  constructor(
    library = new LibraryMotionProvider(),
    sidecar = new SidecarTextToMotionProvider(),
  ) {
    this.library = library;
    this.sidecar = sidecar;
  }

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    const cacheKey = normalizeActionKey(req.cacheKey ?? req.actionName);
    const local = await this.library.resolveClip({ ...req, cacheKey });
    if (local) return local;

    if (!this.sidecar.getEndpoint()) return null;

    // Deduplicate concurrent requests for the same normalized key
    const existing = this.inFlight.get(cacheKey);
    if (existing) return existing;

    const pending = (async () => {
      try {
        const generated = await this.sidecar.resolveClip(req);
        if (generated) {
          await this.library.saveClip(cacheKey, generated, {
            actionName: req.actionName,
            source: this.sidecar.source,
            format: req.format ?? 'vrma',
            providerId: this.sidecar.id,
            prompt: req.prompt,
            durationSec: req.durationSec,
            pinned: false,
          });
          return generated;
        }
        return null;
      } finally {
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, pending);
    return pending;
  }
}
