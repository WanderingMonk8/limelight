export type GraphicsPresetId = 'lite' | 'balanced' | 'high' | 'ultra';

export type ShadowMode = 'off' | 'static' | 'soft';
export type AntialiasMode = 'off' | 'msaa' | 'smaa';
export type BackdropMode = '2d' | 'skybox360';
export type WaterQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsPresetConfig {
  id: GraphicsPresetId;
  label: string;
  pixelRatioMax: number;
  fpsCap: number;
  shadowMode: ShadowMode;
  shadowMapSize: number;
  antialias: AntialiasMode;
  backdropMode: BackdropMode;
  secondaryPhysics: boolean;
  waterQuality: WaterQuality;
}

export const GRAPHICS_PRESETS: Record<GraphicsPresetId, GraphicsPresetConfig> = {
  lite: {
    id: 'lite',
    label: 'Lite (Mobile)',
    pixelRatioMax: 1.0,
    fpsCap: 30,
    shadowMode: 'off',
    shadowMapSize: 0,
    antialias: 'off',
    backdropMode: '2d',
    secondaryPhysics: false,
    waterQuality: 'low',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    pixelRatioMax: 1.5,
    fpsCap: 30,
    shadowMode: 'soft',
    shadowMapSize: 1024,
    antialias: 'msaa',
    backdropMode: 'skybox360',
    secondaryPhysics: false,
    waterQuality: 'medium',
  },
  high: {
    id: 'high',
    label: 'High (Desktop)',
    pixelRatioMax: 2.0,
    fpsCap: 60,
    shadowMode: 'soft',
    shadowMapSize: 1024,
    antialias: 'msaa',
    backdropMode: 'skybox360',
    secondaryPhysics: true,
    waterQuality: 'high',
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    pixelRatioMax: 2.0,
    fpsCap: 0, // Uncapped (vsync)
    shadowMode: 'soft',
    shadowMapSize: 2048,
    antialias: 'smaa',
    backdropMode: 'skybox360',
    secondaryPhysics: true,
    waterQuality: 'ultra',
  },
};

export type CameraControlMode = 'auto' | 'preset' | 'free';

export type CameraFramingPreset =
  | 'wide'
  | 'medium_two_shot'
  | 'closeup'
  | 'over_shoulder'
  | 'low_angle'
  | 'high_angle';

export type CameraMotionPreset =
  | 'none'
  | 'slow_dolly_in'
  | 'slow_orbit'
  | 'truck_pan'
  | 'handheld_subtle';

export interface SavedCameraAngle {
  id: string;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
  fov?: number;
}

export interface StageBounds {
  minY: number;
  maxY: number;
  radius: number;
}

export interface StagePerformanceStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  isSleeping: boolean;
  preset: GraphicsPresetId;
}

export type WidgetDisplayMode = 'docked' | 'floating' | 'fullscreen';

export type PlaybackTriggerMode = 'manual' | 'auto' | 'snapshot';

/**
 * Abstract host adapter so Limelight works inside Lumiverse Spindle
 * and standalone in the dev harness.
 */
export interface LumiverseStorageAdapter {
  get<T>(key: string): Promise<T | null> | T | null;
  set<T>(key: string, value: T): Promise<void> | void;
  remove(key: string): Promise<void> | void;
}

export interface LumiverseEventBusLike {
  on(event: string, handler: (payload: unknown) => void): (() => void) | void;
  off?(event: string, handler: (payload: unknown) => void): void;
  emit(event: string, payload?: unknown): void;
}

export interface LumiverseTtsLike {
  speak?(text: string, opts?: { voiceId?: string; emotion?: string }): Promise<void>;
  stop?(): void;
}

export interface LlmConnectionOption {
  id: string;
  label: string;
  supportsVision?: boolean;
}

export interface LumiverseSpindleContext {
  events: LumiverseEventBusLike;
  storage?: LumiverseStorageAdapter;
  tts?: LumiverseTtsLike;
  listLlmConnections?: () => Promise<LlmConnectionOption[]> | LlmConnectionOption[];
}
