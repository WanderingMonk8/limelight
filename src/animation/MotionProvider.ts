/**
 * Pluggable motion providers for Limelight's Hybrid Motion Architecture:
 * - `LibraryMotionProvider`: Offline IndexedDB `.vrma` cache + registered URLs
 * - `SidecarTextToMotionProvider`: Optional HTTP text-to-motion sidecar (e.g. `kimodo.cpp`,
 *   NVIDIA Kimodo, Tencent Hunyuan Motion 1.0, or Uthana adapter) returning `.vrma` binaries
 * - `HybridMotionProvider`: Library-first with optional parallel sidecar fallback + automatic caching
 */

export interface MotionProviderRequest {
  actionName: string;
  prompt: string;
  durationSec?: number;
  signal?: AbortSignal;
}

export interface MotionProvider {
  readonly id: string;
  resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null>;
}

const DB_NAME = 'limelight_vrma_v1';
const DB_VERSION = 1;
const STORE_CLIPS = 'clips';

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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open VRMA IndexedDB'));
  });
}

export class LibraryMotionProvider implements MotionProvider {
  readonly id = 'library';
  private readonly memCache = new Map<string, ArrayBuffer>();
  private readonly urls = new Map<string, string>();

  registerUrl(actionName: string, url: string): void {
    this.urls.set(actionName.trim().toLowerCase(), url);
  }

  async saveClip(actionName: string, data: ArrayBuffer): Promise<void> {
    const key = actionName.trim().toLowerCase();
    const copy = data.slice(0);
    this.memCache.set(key, copy);
    if (!hasIndexedDb()) return;
    try {
      const db = await openClipDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_CLIPS, 'readwrite');
        tx.objectStore(STORE_CLIPS).put(copy, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to save VRMA clip'));
      });
    } catch {
      // Fall back to in-memory cache cleanly
    }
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

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    const key = req.actionName.trim().toLowerCase();
    const mem = this.memCache.get(key);
    if (mem) return mem.slice(0);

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
            await this.saveClip(key, buf);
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

export class SidecarTextToMotionProvider implements MotionProvider {
  readonly id = 'sidecar';
  private endpointUrl: string;

  constructor(endpointUrl = '') {
    this.endpointUrl = endpointUrl.trim();
  }

  setEndpoint(url: string): void {
    this.endpointUrl = url.trim();
  }

  getEndpoint(): string {
    return this.endpointUrl;
  }

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    if (!this.endpointUrl || typeof fetch !== 'function') return null;
    try {
      const res = await fetch(this.endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionName: req.actionName,
          prompt: req.prompt,
          durationSec: req.durationSec ?? 3.0,
          format: 'vrma',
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

  constructor(
    library = new LibraryMotionProvider(),
    sidecar = new SidecarTextToMotionProvider(),
  ) {
    this.library = library;
    this.sidecar = sidecar;
  }

  async resolveClip(req: MotionProviderRequest): Promise<ArrayBuffer | null> {
    const local = await this.library.resolveClip(req);
    if (local) return local;

    if (!this.sidecar.getEndpoint()) return null;
    const generated = await this.sidecar.resolveClip(req);
    if (generated) {
      await this.library.saveClip(req.actionName, generated);
      return generated;
    }
    return null;
  }
}
