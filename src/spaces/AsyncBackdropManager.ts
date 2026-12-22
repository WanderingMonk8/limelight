export interface BackdropAssetRecord {
  locationId: string;
  assetId: string;
  mode: '2d' | 'skybox360';
  dataUrl: string;
  createdAt: number;
}

/**
 * Generates strict empty-environment prompts for Mode A AI backdrops
 * (PRD Section 3.3: no people, eye-level horizon).
 */
export function buildBackdropPrompt(
  description: string,
  mode: '2d' | 'skybox360',
): string {
  const framing =
    mode === 'skybox360'
      ? '360 equirectangular panoramic environment, seamless horizontal wrap'
      : 'wide establishing background plate';
  return `${description.trim()}, ${framing}, empty environment, no people, no characters, eye-level horizon, clean natural lighting`;
}

/**
 * Caches Mode A AI backdrops keyed by `locationId` (`limelight_backdrop_*`)
 * so playback never blocks waiting on Image-Gen.
 */
export class AsyncBackdropManager {
  private readonly cache = new Map<string, BackdropAssetRecord>();
  private readonly inflight = new Map<string, Promise<BackdropAssetRecord | null>>();

  getCached(locationId: string): BackdropAssetRecord | null {
    return this.cache.get(locationId) ?? null;
  }

  hasPending(locationId: string): boolean {
    return this.inflight.has(locationId);
  }

  put(record: BackdropAssetRecord): void {
    this.cache.set(record.locationId, record);
  }

  /**
   * Starts non-blocking backdrop generation if not already cached or in flight.
   * Calls `onReady` when complete so the live stage can cross-fade it in.
   */
  requestBackdrop(params: {
    locationId: string;
    description: string;
    mode: '2d' | 'skybox360';
    generateFn?: (prompt: string) => Promise<string | null>;
    onReady?: (record: BackdropAssetRecord) => void;
  }): BackdropAssetRecord | null {
    const existing = this.cache.get(params.locationId);
    if (existing) return existing;

    if (!params.generateFn || this.inflight.has(params.locationId)) {
      return null;
    }

    const prompt = buildBackdropPrompt(params.description, params.mode);
    const task = params
      .generateFn(prompt)
      .then((dataUrl) => {
        if (!dataUrl) return null;
        const record: BackdropAssetRecord = {
          locationId: params.locationId,
          assetId: `limelight_backdrop_${params.locationId}`,
          mode: params.mode,
          dataUrl,
          createdAt: Date.now(),
        };
        this.cache.set(params.locationId, record);
        params.onReady?.(record);
        return record;
      })
      .finally(() => {
        this.inflight.delete(params.locationId);
      });

    this.inflight.set(params.locationId, task);
    return null;
  }

  clear(): void {
    this.cache.clear();
  }
}
