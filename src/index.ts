export { LimelightController, type LimelightControllerOptions } from './LimelightController';
export { setup, activate, type LimelightActivationOptions } from './frontend';
export { StageRenderer, type StageRendererOptions } from './stage/StageRenderer';
export { applyShadingStyle, getToonGradientMap, type ShadingStyle } from './stage/toonShading';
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
  applyBodyProportionsToActor,
  resetBodyProportions,
} from './actors/BodyProportions';
export {
  BODY_MORPH_KEYS,
  BODY_PRESETS,
  bakeBodyMorphsOnCPU,
  type BodyMorphKey,
  type BodyMorphWeights,
  type BodyPresetDefinition,
  type BakeBodyMorphsResult,
} from './actors/BodyMorphBaker';
export {
  ExpressionMixer,
  BASE_EXPRESSION_RECIPES,
  MICRO_EXPRESSION_RECIPES,
  evaluateMicroEnvelope,
} from './animation/ExpressionMixer';
export { ProceduralPoseController } from './animation/ProceduralPoseController';
export { CutsceneRunner, type CutsceneRunnerCallbacks } from './director/CutsceneRunner';
export {
  buildDirectorPrompt,
  extractJsonFromLlmResponse,
  directMessageToBeatSheet,
  runParallelDirectorAndVoice,
  buildFallbackBeatSheet,
  type DecisionLlmFn,
  type DirectMessageParams,
} from './director/DirectorService';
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
export {
  AsyncBackdropManager,
  buildBackdropPrompt,
  type BackdropAssetRecord,
} from './spaces/AsyncBackdropManager';
export {
  AutoCastProfileSchema,
  SkinComplexionSchema,
  AnimePaletteSchema,
  ModularPicksSchema,
  inferAutoCastFromDescription,
  type AutoCastProfile,
  type AnimePalette,
  type ModularPicks,
  type BaseMeshId,
  type FaceMode,
  type SkinComplexion,
  type SkinUndertone,
} from './quickcast/AutoCast';
export {
  buildFaceNormalizePrompt,
  renderProceduralFaceDataUrl,
  compositePortraitFaceToDataUrl,
  synthesizeAnimeSkinTextureDataUrl,
  synthesizeAnimeIrisTextureDataUrl,
  type FaceAlignment,
  type ProceduralFaceOptions,
} from './quickcast/FaceCompositor';
export {
  WardrobeManager,
  FABRIC_FINISHES,
  type FabricFinish,
  type FabricFinishParams,
  type GarmentConfig,
  type UndressStepResult,
} from './wardrobe/WardrobeManager';
export {
  samplePaletteFromImageUrl,
  applyPaletteToActor,
} from './quickcast/PaletteSampler';
export {
  ReferenceGallery,
  createDefaultOverlayTransform,
  type ReferenceImageEntry,
  type ReferenceImageSource,
  type OverlayTransformState,
} from './quickcast/ReferenceGallery';
export { ReferenceOverlay } from './ui/ReferenceOverlay';
export {
  CharacterCreateModal,
  slugifyActorId,
  suggestNameFromFile,
  type CharacterCreateResult,
  type CharacterCreateModalOptions,
  type ExistingCastChoice,
} from './ui/CharacterCreateModal';
export {
  ConfirmCastModal,
  type ConfirmCastModalCallbacks,
  type CastMemberOption,
} from './ui/ConfirmCastModal';
export {
  PairedInteractionController,
  solveTwoBoneIK,
  computePostureAdaptation,
  evaluateProximityMorph,
  type ContactSocketName,
  type PostureAdaptationResult,
  type TwoBoneIKResult,
} from './interaction/PairedInteractionController';
export {
  WaterStreakEmitter,
  computeWetnessMaterialParams,
  applyWetnessToActor,
  createWaterSurfacePlane,
  type LiquidType,
  type WetnessParams,
} from './effects/WaterAndWetnessSystem';
export { IdleUnloadGuard } from './stage/IdleUnloadGuard';
export { PlaybackWidget, type PlaybackWidgetCallbacks } from './ui/PlaybackWidget';
export { ModelStore, type StoredCharacterMeta } from './utils/modelStore';
export { LocalStorageAdapter } from './utils/storage';
export {
  DEFAULT_LIMELIGHT_SETTINGS,
  loadLimelightSettings,
  saveLimelightSettings,
  type LimelightSettings,
} from './utils/settings';
export * from './types';
