import type { ShadingStyle } from '../stage/toonShading';
import type {
  GraphicsPresetId,
  LumiverseStorageAdapter,
  PlaybackTriggerMode,
} from '../types/stage';

export interface LimelightSettings {
  graphicsPreset: GraphicsPresetId;
  playbackTrigger: PlaybackTriggerMode;
  shadingStyle: ShadingStyle;
  messageLlmConnectionId: string;
  imageLlmConnectionId: string;
  motionSidecarUrl: string;
  idleUnloadMinutes: number;
  keepClothed: boolean;
  /** Number of recent messages to direct as a continuous short film (1 = single message, max 20). */
  shortFilmLookbackMessages: number;
  /** Include user messages when building a multi-message short-film cutscene. */
  shortFilmIncludeUserMessages: boolean;
}

export const DEFAULT_LIMELIGHT_SETTINGS: LimelightSettings = {
  graphicsPreset: 'balanced',
  playbackTrigger: 'manual',
  shadingStyle: 'pbr',
  messageLlmConnectionId: '',
  imageLlmConnectionId: '',
  motionSidecarUrl: '',
  idleUnloadMinutes: 10,
  keepClothed: false,
  shortFilmLookbackMessages: 1,
  shortFilmIncludeUserMessages: true,
};

const SETTINGS_KEY = 'settings';

export async function loadLimelightSettings(
  storage?: LumiverseStorageAdapter,
): Promise<LimelightSettings> {
  if (!storage) return { ...DEFAULT_LIMELIGHT_SETTINGS };
  try {
    const saved = await storage.get<Partial<LimelightSettings>>(SETTINGS_KEY);
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_LIMELIGHT_SETTINGS };
    }
    return {
      graphicsPreset: saved.graphicsPreset ?? DEFAULT_LIMELIGHT_SETTINGS.graphicsPreset,
      playbackTrigger: saved.playbackTrigger ?? DEFAULT_LIMELIGHT_SETTINGS.playbackTrigger,
      shadingStyle: saved.shadingStyle === 'toon' ? 'toon' : 'pbr',
      messageLlmConnectionId:
        typeof saved.messageLlmConnectionId === 'string' ? saved.messageLlmConnectionId : '',
      imageLlmConnectionId:
        typeof saved.imageLlmConnectionId === 'string' ? saved.imageLlmConnectionId : '',
      motionSidecarUrl:
        typeof saved.motionSidecarUrl === 'string' ? saved.motionSidecarUrl : '',
      idleUnloadMinutes:
        typeof saved.idleUnloadMinutes === 'number' && Number.isFinite(saved.idleUnloadMinutes)
          ? Math.max(0, saved.idleUnloadMinutes)
          : DEFAULT_LIMELIGHT_SETTINGS.idleUnloadMinutes,
      keepClothed:
        typeof saved.keepClothed === 'boolean'
          ? saved.keepClothed
          : DEFAULT_LIMELIGHT_SETTINGS.keepClothed,
      shortFilmLookbackMessages:
        typeof saved.shortFilmLookbackMessages === 'number' &&
        Number.isFinite(saved.shortFilmLookbackMessages)
          ? Math.max(1, Math.min(20, Math.round(saved.shortFilmLookbackMessages)))
          : DEFAULT_LIMELIGHT_SETTINGS.shortFilmLookbackMessages,
      shortFilmIncludeUserMessages:
        typeof saved.shortFilmIncludeUserMessages === 'boolean'
          ? saved.shortFilmIncludeUserMessages
          : DEFAULT_LIMELIGHT_SETTINGS.shortFilmIncludeUserMessages,
    };
  } catch {
    return { ...DEFAULT_LIMELIGHT_SETTINGS };
  }
}

export async function saveLimelightSettings(
  storage: LumiverseStorageAdapter | undefined,
  settings: LimelightSettings,
): Promise<void> {
  if (!storage) return;
  try {
    await storage.set(SETTINGS_KEY, settings);
  } catch {
    // Ignore storage write errors in restricted environments
  }
}
