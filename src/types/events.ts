/**
 * Event contracts for Limelight (`limelight:*`) and `WanderingMonk8/custom_voice` (`custom_voice:*`).
 */

export interface CustomVoiceCastMember {
  actorId: string;
  name: string;
  aliases: string[];
  voiceId?: string;
}

export interface CustomVoicePlaybackSegment {
  index: number;
  speaker: string;
  speakerId?: string;
  speakerName?: string;
  text: string;
  isNarrator: boolean;
  emotion?: string;
  estimatedDurationMs: number;
}

export interface CustomVoicePlayMessagePayload {
  messageId: string;
  skipNarrator: boolean;
  manualSegmentAdvance: boolean;
  disableAutoSfx?: boolean;
  preferSavedAudio?: boolean;
}

export interface CustomVoicePlaySfxPayload {
  cueId: string;
  prompt?: string;
  volume?: number;
  pitchRate?: number;
  pan?: number;
}

export interface CustomVoiceSetAmbiencePayload {
  locationId: string;
  mood?: string;
  volume?: number;
  fadeMs?: number;
}

export interface CustomVoicePlaySegmentPayload {
  messageId: string;
  index: number;
}

export interface CustomVoiceCastUpdatedPayload {
  chatId: string;
  cast: CustomVoiceCastMember[];
}

export interface CustomVoicePlaybackPlanPayload {
  messageId: string;
  segments: CustomVoicePlaybackSegment[];
}

export interface CustomVoiceSegmentStartPayload {
  messageId: string;
  index: number;
  speaker: string;
  speakerId?: string;
  speakerName?: string;
  emotion?: string;
  durationMs: number;
}

export interface CustomVoiceAudioFramePayload {
  speaker: string;
  /** Normalized root-mean-square amplitude in [0, 1]. */
  rms: number;
}

export interface CustomVoicePlaybackEndPayload {
  messageId: string;
  reason?: 'completed' | 'stopped' | 'error';
}

export interface LimelightStageReadyPayload {
  preset: GraphicsPresetId;
}

export interface LimelightPlaybackStatePayload {
  messageId: string | null;
  status: 'idle' | 'playing' | 'paused' | 'ended';
  currentTimeMs: number;
  durationMs: number;
  sceneIndex: number;
  sceneCount: number;
}

export interface LimelightActorLoadedPayload {
  actorId: string;
  source: 'custom_glb' | 'quick_cast' | 'placeholder';
  heightMeters: number;
}

export interface LimelightCameraModePayload {
  mode: CameraControlMode;
  preset: CameraFramingPreset | null;
  pinned: boolean;
}

export interface LimelightVoiceModePayload {
  active: boolean;
  skipNarrator: boolean;
  manualSegmentAdvance: boolean;
  disableAutoSfx?: boolean;
}

export interface LimelightEvents {
  // Outgoing to custom_voice
  'custom_voice:play-message': CustomVoicePlayMessagePayload;
  'custom_voice:play-segment': CustomVoicePlaySegmentPayload;
  'custom_voice:play-sfx': CustomVoicePlaySfxPayload;
  'custom_voice:set-ambience': CustomVoiceSetAmbiencePayload;
  'limelight:voice-mode': LimelightVoiceModePayload;

  // Incoming from custom_voice
  'custom_voice:cast-updated': CustomVoiceCastUpdatedPayload;
  'custom_voice:playback-plan': CustomVoicePlaybackPlanPayload;
  'custom_voice:segment-start': CustomVoiceSegmentStartPayload;
  'custom_voice:audio-frame': CustomVoiceAudioFramePayload;
  'custom_voice:playback-end': CustomVoicePlaybackEndPayload;
  'limelight:voice-mode-query': Record<string, never>;

  // Limelight internal / public events
  'limelight:stage-ready': LimelightStageReadyPayload;
  'limelight:playback-state': LimelightPlaybackStatePayload;
  'limelight:actor-loaded': LimelightActorLoadedPayload;
  'limelight:camera-mode': LimelightCameraModePayload;
  'limelight:redirect-requested': { messageId: string | null };
  'limelight:reload-last-message': { messageId: string | null };
  'limelight:privacy-toggled': { keepClothed: boolean };
  'limelight:snapshot-taken': { dataUrl: string; width: number; height: number };
}

import type { CameraControlMode, CameraFramingPreset, GraphicsPresetId } from './stage';
