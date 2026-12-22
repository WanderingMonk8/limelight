export { LimelightController, type LimelightControllerOptions } from './LimelightController';
export { StageRenderer, type StageRendererOptions } from './stage/StageRenderer';
export { CameraController, type CameraControllerOptions } from './stage/CameraController';
export { disposeObject3D, disposeRenderTarget } from './stage/dispose';
export { EventBus } from './bridge/EventBus';
export { CustomVoiceBridge, type CustomVoiceBridgeCallbacks } from './bridge/CustomVoiceBridge';
export {
  loadAndNormalizeGLB,
  normalizeActorModel,
  resolveCanonicalBoneName,
  resolveCanonicalBlendshapeName,
  detectWardrobeSlot,
} from './actors/ActorNormalizer';
export { createPlaceholderActor, type PlaceholderActorOptions } from './actors/ProceduralPlaceholderActor';
export {
  ExpressionMixer,
  BASE_EXPRESSION_RECIPES,
  MICRO_EXPRESSION_RECIPES,
  evaluateMicroEnvelope,
} from './animation/ExpressionMixer';
export { CutsceneRunner, type CutsceneRunnerCallbacks } from './director/CutsceneRunner';
export * from './director/schemas';
export {
  StageStateStore,
  createDefaultActorState,
  createDefaultVisibleLayers,
  type StageStateSnapshot,
  type ActorStageState,
  type FixturePropsState,
} from './continuity/StageStateStore';
export {
  LocationRegistry,
  type LocationManifest,
  type LocationResolutionResult,
  type LocationIndexEntry,
} from './spaces/LocationRegistry';
export {
  buildRoomTemplate,
  ROOM_TEMPLATES,
  LIGHTING_PRESETS,
  type MountedRoom,
  type RoomTemplateSpec,
  type RoomAnchor,
} from './spaces/RoomTemplateLoader';
export { PlaybackWidget, type PlaybackWidgetCallbacks } from './ui/PlaybackWidget';
export { LocalStorageAdapter } from './utils/storage';
export * from './types';
