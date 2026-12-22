import type { LumiverseStorageAdapter } from '../types/stage';

const STORAGE_PREFIX = 'limelight:';

/**
 * LocalStorage-backed fallback adapter for standalone mode or when the host
 * does not supply `ctx.storage`.
 */
export class LocalStorageAdapter implements LumiverseStorageAdapter {
  get<T>(key: string): T | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
      if (!raw) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  set<T>(key: string, value: T): void {
    try {
      window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch {
      // Ignore quota or privacy-mode storage errors.
    }
  }

  remove(key: string): void {
    try {
      window.localStorage.removeItem(STORAGE_PREFIX + key);
    } catch {
      // Ignore storage errors.
    }
  }
}
