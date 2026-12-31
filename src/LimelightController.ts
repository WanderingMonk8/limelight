import * as THREE from 'three';
import limelightCss from './ui/styles.css?inline';
import { loadAndNormalizeGLB } from './actors/ActorNormalizer';
import { applyBodyProportionsToActor } from './actors/BodyProportions';
import { createPlaceholderActor } from './actors/ProceduralPlaceholderActor';
import {
  BodyPostureController,
  inferBodyPostureFromText,
} from './animation/BodyPostureController';
import { ExpressionMixer } from './animation/ExpressionMixer';
import { MotionPlayer } from './animation/MotionPlayer';
import { HybridMotionProvider } from './animation/MotionProvider';
import {
  ProceduralPoseController,
  inferActionSequenceFromBeat,
} from './animation/ProceduralPoseController';
import { CustomVoiceBridge } from './bridge/CustomVoiceBridge';
import { EventBus } from './bridge/EventBus';
import { StageStateStore, type StageStateSnapshot } from './continuity/StageStateStore';
import { CutsceneRunner } from './director/CutsceneRunner';
import {
  buildFallbackBeatSheet,
  directMessageToBeatSheet,
  type DecisionLlmFn,
} from './director/DirectorService';
import type { DirectorBeatSheet, SceneDirective } from './director/schemas';
import { applyWetnessToActor } from './effects/WaterAndWetnessSystem';
import {
  CollisionPhysicsEngine,
  type StaticBoxCollider,
} from './interaction/CollisionPhysicsEngine';
import {
  ContactInteractionEngine,
  inferContactInteractionsFromText,
  inferContactReleaseFromText,
} from './interaction/ContactInteractionEngine';
import {
  ObjectInteractionEngine,
  inferObjectActionFromText,
  type ObjectActionId,
  type SceneObject,
  type SceneObjectKind,
  type SupportSurface,
} from './interaction/ObjectInteractionEngine';
import { PairedInteractionController } from './interaction/PairedInteractionController';
import {
  SpatialChoreographyEngine,
  inferSpatialActionFromText,
} from './interaction/SpatialChoreographyEngine';
import { LocationRegistry } from './spaces/LocationRegistry';
import {
  buildProceduralRoom,
  generateRoomRecipe,
} from './spaces/ProceduralRoomGenerator';
import { type MountedRoom } from './spaces/RoomTemplateLoader';
import { inferAutoCastFromDescription, type AutoCastProfile } from './quickcast/AutoCast';
import { scanCardForCharacters } from './quickcast/CardScanner';
import {
  applyFaceSculptToActor,
  countFaceSculptMorphs,
} from './quickcast/FaceSculptPresets';
import { applySkinDetailsToActor } from './quickcast/SkinDetailsCompositor';
import {
  applyHairStyleToActor,
  listAvailableHairStyles,
} from './quickcast/HairStyleSwitcher';
import {
  analyzeReferencesWithVisionLlm,
  type VisionLlmFn,
} from './quickcast/VisionProfileAnalyzer';
import { applyPaletteToActor, samplePaletteFromImageUrl } from './quickcast/PaletteSampler';
import { ReferenceGallery } from './quickcast/ReferenceGallery';
import { CameraController } from './stage/CameraController';
import { IdleUnloadGuard } from './stage/IdleUnloadGuard';
import { StageRenderer } from './stage/StageRenderer';
import { enhanceActorPortraitMaterials } from './stage/RealisticPortraitEnhancer';
import { applyShadingStyle, type ShadingStyle } from './stage/toonShading';
import { CharacterCreateModal } from './ui/CharacterCreateModal';
import { ConfirmCastModal } from './ui/ConfirmCastModal';
import { ReferenceOverlay } from './ui/ReferenceOverlay';
import { WardrobeManager } from './wardrobe/WardrobeManager';
import type { ActorRig, NormalizeActorOptions } from './types/actor';
import type { CustomVoicePlaybackSegment } from './types/events';
import type {
  GraphicsPresetId,
  LlmConnectionOption,
  LumiverseSpindleContext,
  LumiverseStorageAdapter,
  PlaybackTriggerMode,
  WidgetDisplayMode,
} from './types/stage';
import { PlaybackWidget } from './ui/PlaybackWidget';
import {
  DEFAULT_LIMELIGHT_SETTINGS,
  loadLimelightSettings,
  saveLimelightSettings,
  type LimelightSettings,
} from './utils/settings';
import { ModelStore } from './utils/modelStore';
import { LocalStorageAdapter } from './utils/storage';

export interface LimelightControllerOptions {
  container: HTMLElement;
  context?: LumiverseSpindleContext;
  preset?: GraphicsPresetId;
  chatId?: string;
}

const DEMO_BEAT_SHEET: DirectorBeatSheet = {
  messageId: 'demo-msg-1',
  swipeId: '0',
  scenes: [
    {
      sceneId: 'scene_cafe',
      title: 'Café Corner',
      locationMode: 'new_location',
      locationId: 'loc_cafe_corner',
      locationName: 'Corner Café',
      templateId: 'cafe_corner',
      lighting: 'sunset',
      beats: [
        {
          beatId: 'b1',
          kind: 'narration',
          text: 'Late sunlight spills across the café table as she glances up.',
          durationMs: 1600,
          camera: { framing: 'wide', motion: 'slow_dolly_in', targetActorId: 'primary' },
          actors: [{ actorId: 'primary', anchor: 'center', emotion: 'guarded' }],
          micros: [{ actorId: 'primary', type: 'flash_surprise', delayMs: 400, intensity: 0.75 }],
          propsPatch: [
            { op: 'add', propId: 'coffee_cup', slot: 'table_center', kind: 'cup', color: '#e6dfd3' },
          ],
          undress: [],
        },
        {
          beatId: 'b2',
          kind: 'dialogue',
          segmentIndex: 1,
          speaker: 'primary',
          text: 'I did not think you would actually come back tonight.',
          durationMs: 3200,
          camera: { framing: 'medium_two_shot', motion: 'slow_orbit', targetActorId: 'primary' },
          actors: [{ actorId: 'primary', emotion: 'guarded' }],
          micros: [{ actorId: 'primary', type: 'tight_smile', delayMs: 1200, intensity: 0.7 }],
          propsPatch: [],
          undress: [],
        },
      ],
    },
    {
      sceneId: 'scene_apt',
      title: 'Apartment',
      locationMode: 'new_location',
      locationId: 'loc_apartment',
      locationName: 'Her Apartment',
      templateId: 'apartment_living',
      lighting: 'warm_lamp',
      beats: [
        {
          beatId: 'b3',
          kind: 'dialogue',
          segmentIndex: 2,
          speaker: 'primary',
          text: 'Wait... before you say anything, just let me explain.',
          durationMs: 3400,
          camera: { framing: 'closeup', motion: 'slow_dolly_in', targetActorId: 'primary' },
          actors: [{ actorId: 'primary', anchor: 'center', emotion: 'vulnerable' }],
          micros: [{ actorId: 'primary', type: 'lip_bite', delayMs: 900, intensity: 0.8 }],
          propsPatch: [],
          undress: [],
        },
      ],
    },
  ],
};

/**
 * Top-level runtime controller connecting:
 * - EventBus & CustomVoiceBridge (`custom_voice:*` / `limelight:*`)
 * - On-demand StageRenderer (Three.js)
 * - CameraController (`camera-controls` 3-tier hierarchy)
 * - Phase 2: StageStateStore, LocationRegistry, RoomTemplateLoader, ExpressionMixer, CutsceneRunner
 * - ActorRig roster (Tier 2 `.glb` normalizer + placeholder rig)
 * - Slim PlaybackWidget UI
 */
export class LimelightController {
  readonly bus: EventBus;
  readonly voiceBridge: CustomVoiceBridge;
  readonly storage: LumiverseStorageAdapter;
  readonly modelStore: ModelStore;
  readonly stateStore: StageStateStore;
  locationRegistry: LocationRegistry;
  readonly expressionMixer: ExpressionMixer;
  readonly motionPlayer: MotionPlayer;
  readonly motionProvider: HybridMotionProvider;
  readonly poseController: ProceduralPoseController;
  readonly cutsceneRunner: CutsceneRunner;
  readonly pairedInteraction: PairedInteractionController;
  readonly contactEngine: ContactInteractionEngine;
  readonly collisionEngine: CollisionPhysicsEngine;
  readonly spatialEngine: SpatialChoreographyEngine;
  readonly objectEngine: ObjectInteractionEngine;
  private readonly postureControllers = new Map<string, BodyPostureController>();
  private activeSceneObject: SceneObject | null = null;
  readonly idleGuard: IdleUnloadGuard;
  readonly referenceGallery: ReferenceGallery;
  readonly referenceOverlay: ReferenceOverlay;
  readonly wardrobeManager: WardrobeManager;
  readonly widget: PlaybackWidget;
  readonly stage: StageRenderer;
  readonly cameraController: CameraController;

  private readonly actors = new Map<string, ActorRig>();
  private mountedRoom: MountedRoom | null = null;
  private activeLocationId: string | null = null;
  private currentStageState: StageStateSnapshot | null = null;

  private activeActorId: string | null = null;
  private hasStarterPlaceholder = false;
  private chatId: string;
  private userActorId: string | null = null;
  private activeSpeakerId: string | null = null;
  private currentRms = 0;

  private playbackStatus: 'idle' | 'playing' | 'paused' | 'ended' = 'idle';
  private playbackMessageId: string | null = null;
  private playbackDurationMs = 0;
  private playbackElapsedMs = 0;
  private pendingDialogueSegmentIndices: number[] = [];
  private waitingForDialogueSegment = false;
  private waitingForVoicePlan = false;
  private voicePlanReceivedForMessage: string | null = null;
  private voiceAudioActive = false;
  private pendingSceneEnd = false;
  private pendingSceneEndTimer: number | null = null;
  private voicePlanWaitTimer: number | null = null;
  private customVoiceDetected = false;
  private unsubVoiceModeQuery: (() => void) | null = null;
  private keepClothed = false;
  private playbackWakeHeld = false;
  private settings: LimelightSettings = { ...DEFAULT_LIMELIGHT_SETTINGS };
  private availableLlmConnections: LlmConnectionOption[] = [];
  private decisionLlm: DecisionLlmFn | null = null;
  private visionLlm: VisionLlmFn | null = null;
  private pendingMessage: { messageId: string; swipeId?: string; text: string; castNames?: string[] } | null = null;
  private castModal: ConfirmCastModal | null = null;
  private createModal: CharacterCreateModal | null = null;
  private readonly castProfiles = new Map<string, AutoCastProfile>();
  private readonly cachedBeatSheets = new Map<string, DirectorBeatSheet>();
  private readonly blinkStates = new Map<string, { nextBlinkAt: number; blinkStartAt: number; lastWeight: number }>();
  private lastLookAtUpdateAt = 0;
  private readonly tmpLookAtPos = new THREE.Vector3();
  private lastCastProfile: AutoCastProfile | null = null;
  private readonly context?: LumiverseSpindleContext;
  private readonly debugLogs: string[] = [];

  private resolveActorByVoiceSpeaker(
    speakerIdOrVoice?: string | null,
    speakerName?: string | null,
  ): ActorRig | null {
    const rawCandidates = [speakerName, speakerIdOrVoice].filter(
      (s): s is string => typeof s === 'string' && s.trim().length > 0,
    );
    for (const raw of rawCandidates) {
      // Exact actorId match first
      const exact = this.actors.get(raw);
      if (exact) return exact;

      // Normalize `unconfigured:elena` -> `elena`
      const cleaned = raw.replace(/^(unconfigured|ghost|cast):/i, '').trim().toLowerCase();
      if (!cleaned || cleaned === 'narrator') continue;
      for (const actor of this.actors.values()) {
        const aid = actor.actorId.toLowerCase();
        const dname = actor.displayName.toLowerCase();
        const firstWord = dname.split(/\s+/)[0] ?? '';
        if (aid === cleaned || dname === cleaned || firstWord === cleaned || dname.includes(cleaned) || cleaned.includes(aid)) {
          return actor;
        }
      }
    }
    return null;
  }

  private resetAllLipSync(): void {
    this.currentRms = 0;
    this.expressionMixer.setLipSyncRms(0);
    for (const actor of this.actors.values()) {
      actor.setLipSync(0);
    }
  }

  private updateAllActorsBlinkingAndLookAt(elapsedSec: number): void {
    const list = Array.from(this.actors.values());
    const updateLookAtNow = list.length >= 2 && elapsedSec - this.lastLookAtUpdateAt >= 0.1;
    if (updateLookAtNow) {
      this.lastLookAtUpdateAt = elapsedSec;
    }

    for (let i = 0; i < list.length; i += 1) {
      const actor = list[i];
      // Independent natural blinking per character (only push blendshape when changed!)
      let state = this.blinkStates.get(actor.actorId);
      if (!state) {
        state = { nextBlinkAt: elapsedSec + 1.2 + Math.random() * 2.8, blinkStartAt: -10, lastWeight: 0 };
        this.blinkStates.set(actor.actorId, state);
      }
      if (elapsedSec >= state.nextBlinkAt) {
        state.blinkStartAt = elapsedSec;
        state.nextBlinkAt = elapsedSec + 2.6 + Math.random() * 2.8;
      }
      const blinkAge = elapsedSec - state.blinkStartAt;
      let blinkWeight = 0;
      if (blinkAge >= 0 && blinkAge < 0.16) {
        blinkWeight = Math.sin((blinkAge / 0.16) * Math.PI);
      }
      if (blinkWeight > 0.01 || state.lastWeight > 0.01) {
        state.lastWeight = blinkWeight;
        actor.setBlendshape('eyeBlinkLeft', blinkWeight);
        actor.setBlendshape('eyeBlinkRight', blinkWeight);
      }

      // Throttled (10 Hz) natural eye-level & height-aware lookAt (taller looks down, shorter looks up — never leans back)
      if (updateLookAtNow) {
        const partner = list[(i + 1) % list.length];
        const ownPos = actor.root.position;
        const dx = partner.root.position.x - ownPos.x;
        const dz = partner.root.position.z - ownPos.z;
        const dist = Math.hypot(dx, dz);
        const fwdX = Math.sin(actor.root.rotation.y);
        const fwdZ = Math.cos(actor.root.rotation.y);
        const dot = dist > 0.01 ? (fwdX * dx + fwdZ * dz) / dist : 0;

        // Height-aware head pitch only (keeps Spine/Chest upright — never leans back)
        const ownEyeY = ownPos.y + actor.heightMeters * 0.9;
        const partnerEyeY = partner.root.position.y + partner.heightMeters * 0.9;
        if (actor.setLookAtTarget) {
          if (dist >= 0.45 && dot > 0.2) {
            this.tmpLookAtPos.set(partner.root.position.x, partnerEyeY, partner.root.position.z);
            actor.setLookAtTarget(this.tmpLookAtPos);
          } else {
            this.tmpLookAtPos.set(ownPos.x + fwdX * 1.5, ownEyeY, ownPos.z + fwdZ * 1.5);
            actor.setLookAtTarget(this.tmpLookAtPos);
          }
        }
        // Subtle natural head pitch so a taller model lowers her head gently & shorter lifts slightly
        // (Three-VRM normalized bone space after rotateVRM0: NEGATIVE X = look down, POSITIVE X = look up).
        // Skip while ContactInteractionEngine owns the head/neck channel (`kiss` / `forehead_touch`)
        // to prevent 10 Hz lookAt from fighting the contact posture and causing head shaking.
        const headBone = actor.bones.Head;
        if (headBone && !this.contactEngine.isControllingHead() && dist >= 0.35 && dot > 0.2) {
          const dy = partnerEyeY - ownEyeY;
          const desiredPitch = Math.max(-0.32, Math.min(0.22, Math.atan2(dy, dist)));
          headBone.quaternion.slerp(
            new THREE.Quaternion().setFromEuler(new THREE.Euler(desiredPitch, 0, 0)),
            0.25,
          );
        }
      }
    }
  }

  private logAction(category: string, message: string): void {
    const ts = new Date().toISOString().slice(11, 23);
    const line = `[${ts}] [${category}] ${message}`;
    this.debugLogs.push(line);
    if (this.debugLogs.length > 200) {
      this.debugLogs.splice(0, this.debugLogs.length - 200);
    }
    if (typeof window !== 'undefined') {
      (window as unknown as { __limelightLogs?: string[] }).__limelightLogs = this.debugLogs;
    }
    if (typeof console !== 'undefined' && typeof console.debug === 'function') {
      console.debug(`[Limelight] ${line}`);
    }
  }

  getDebugLogs(): string[] {
    return [...this.debugLogs];
  }

  private readonly displayModeOrder: WidgetDisplayMode[] = ['docked', 'floating', 'fullscreen'];

  constructor(options: LimelightControllerOptions) {
    if (typeof document !== 'undefined') {
      let style = document.getElementById('limelight-inline-styles') as HTMLStyleElement | null;
      if (!style) {
        style = document.createElement('style');
        style.id = 'limelight-inline-styles';
        document.head.appendChild(style);
      }
      // Always refresh CSS so extension updates apply immediately without stale styles
      style.textContent = limelightCss;
    }

    this.chatId = options.chatId?.trim() || 'default';
    this.context = options.context;
    this.bus = new EventBus(options.context?.events);
    this.storage = options.context?.storage ?? new LocalStorageAdapter();
    this.modelStore = new ModelStore();
    this.stateStore = new StageStateStore(this.storage);
    this.locationRegistry = new LocationRegistry(this.chatId, this.storage);
    this.expressionMixer = new ExpressionMixer();
    this.motionPlayer = new MotionPlayer();
    this.motionProvider = new HybridMotionProvider();
    this.poseController = new ProceduralPoseController();
    this.pairedInteraction = new PairedInteractionController();
    this.contactEngine = new ContactInteractionEngine();
    this.collisionEngine = new CollisionPhysicsEngine();
    this.spatialEngine = new SpatialChoreographyEngine();
    this.objectEngine = new ObjectInteractionEngine();
    this.wardrobeManager = new WardrobeManager();
    // Default 10-minute idle VRAM guard; protects local LLM memory when stage is unused
    this.idleGuard = new IdleUnloadGuard(10 * 60 * 1000, () => {
      if (this.mountedRoom) {
        this.stage.propsRoot.remove(this.mountedRoom.root);
        this.mountedRoom.dispose();
        this.mountedRoom = null;
      }
      this.stage.forceSleep();
    });

    void this.stateStore.hydrate();
    void this.locationRegistry.hydrate();

    this.widget = new PlaybackWidget(options.container, {
      onPlayPause: () => this.togglePlayPause(),
      onReloadLastMessage: () => {
        void this.reloadLastMessage();
      },
      onSeek: (ratio) => this.seek(ratio),
      onToggleAudio: () => this.toggleAudio(),
      onToggleDisplayMode: () => this.cycleDisplayMode(),
      onResumeAutoCamera: () => this.resumeAutoCamera(),
      onSelectCameraPreset: (preset) => {
        this.cameraController.applyPresetOverride(
          preset,
          this.getActiveActor(),
          this.getSecondaryActor(),
          true,
        );
      },
      onSelectSavedAngle: (id) => {
        this.cameraController.applySavedAngle(id, true);
      },
      onSaveAngle: () => {
        void this.saveCurrentCameraAngle();
      },
      onTogglePinCamera: () => {
        this.cameraController.setPinned(!this.cameraController.isPinned());
      },
      onRedirect: () => {
        this.bus.emit('limelight:redirect-requested', { messageId: this.playbackMessageId });
      },
      onEditCast: () => this.openCastEditor(),
      onCreateCharacter: () => this.openCharacterCreateModal(null),
      onUploadGlb: (file) => {
        this.openCharacterCreateModal(file);
      },
      onSnapshot: () => this.takeSnapshot(true),
      onTogglePrivacy: () => this.togglePrivacy(),
      onSelectGraphicsPreset: (preset) => {
        this.stage.applyPreset(preset);
        this.widget.setGraphicsPreset(preset);
        this.settings.graphicsPreset = preset;
        void saveLimelightSettings(this.storage, this.settings);
      },
      onSelectPlaybackTrigger: (mode) => {
        this.setPlaybackTrigger(mode);
      },
      onSelectShadingStyle: (style) => {
        this.setShadingStyle(style);
      },
      onSelectMessageLlm: (id) => {
        this.setMessageLlmConnection(id);
      },
      onSelectImageLlm: (id) => {
        this.setImageLlmConnection(id);
      },
      onImportVrma: (actionName, file) => {
        void this.importVrmaClip(actionName, file);
      },
      onSetMotionSidecarUrl: (url) => {
        this.setMotionSidecarEndpoint(url);
      },
      onToggleHud: () => {
        const next = !this.widget.isHudVisible();
        this.widget.setHudVisible(next);
        if (next) this.widget.updateStats(this.stage.getStats());
      },
      onSelectScene: (index) => {
        this.cutsceneRunner.jumpToScene(index);
      },
    });

    this.referenceGallery = new ReferenceGallery(this.storage);
    void this.referenceGallery.hydrate();
    this.referenceOverlay = new ReferenceOverlay(this.widget.stageHost, this.referenceGallery);

    this.stage = new StageRenderer({
      container: this.widget.stageHost,
      preset: options.preset ?? 'balanced',
      onUpdate: (deltaSec, elapsedSec) => this.onFrameUpdate(deltaSec, elapsedSec),
      onStats: (stats) => this.widget.updateStats(stats),
    });

    this.cameraController = new CameraController({
      camera: this.stage.camera,
      domElement: this.stage.renderer.domElement,
      storage: this.storage,
      onWake: () => this.stage.wake(),
      onSleep: () => this.stage.sleep(),
      onModeChange: (mode, preset, pinned) => {
        this.widget.setCameraState(mode, preset, pinned, this.cameraController.getSavedAngles());
        this.bus.emit('limelight:camera-mode', { mode, preset, pinned });
      },
    });

    this.cutsceneRunner = new CutsceneRunner({
      onFadeBlack: (black) => this.widget.setFadeBlack(black),
      onSceneEnter: (scene, sceneIndex) => {
        this.enterScene(scene, sceneIndex);
      },
      onBeatEnter: (beat) => {
        this.enterBeat(beat);
      },
      onProgress: (elapsedMs, totalMs, sceneIndex) => {
        this.playbackElapsedMs = elapsedMs;
        this.playbackDurationMs = totalMs;
        const ratio = totalMs > 0 ? elapsedMs / totalMs : 0;
        this.widget.setPlaybackState(this.playbackStatus, ratio);
        const sheet = this.cutsceneRunner.getSheet();
        if (sheet && sheet.scenes.length > 1) {
          this.widget.setChapters(
            sheet.scenes.map((s) => s.title),
            sceneIndex,
          );
        }
      },
      onComplete: () => {
        // Release any remaining gated dialogue segments so custom_voice never hangs
        if (this.playbackMessageId && this.pendingDialogueSegmentIndices.length > 0) {
          for (const idx of this.pendingDialogueSegmentIndices) {
            this.voiceBridge.playSegment(this.playbackMessageId, idx);
          }
          this.pendingDialogueSegmentIndices = [];
        }
        this.waitingForDialogueSegment = false;
        if (this.currentStageState) {
          this.stateStore.set(this.currentStageState);
        }
        // Hold off showing "Play Scene" overlay until custom_voice finishes audible playback
        if (this.voiceAudioActive) {
          this.pendingSceneEnd = true;
          if (this.pendingSceneEndTimer !== null) globalThis.clearTimeout(this.pendingSceneEndTimer);
          this.pendingSceneEndTimer = globalThis.setTimeout(() => {
            if (this.pendingSceneEnd) {
              this.pendingSceneEnd = false;
              this.voiceAudioActive = false;
              this.resetAllLipSync();
              this.widget.setFadeBlack(false);
              this.setPlaybackStatus('ended');
            }
          }, 12000) as unknown as number;
          return;
        }
        this.resetAllLipSync();
        this.resetTier3Engines();
        this.widget.setFadeBlack(false);
        this.setPlaybackStatus('ended');
      },
    });

    this.voiceBridge = new CustomVoiceBridge(this.bus, {
      onCastUpdated: () => {
        this.customVoiceDetected = true;
      },
      onPlaybackPlan: (plan) => {
        this.customVoiceDetected = true;
        this.voiceAudioActive = true;
        this.pendingSceneEnd = false;
        if (this.voicePlanWaitTimer !== null) {
          globalThis.clearTimeout(this.voicePlanWaitTimer);
          this.voicePlanWaitTimer = null;
        }
        this.playbackMessageId = plan.messageId;
        this.pendingDialogueSegmentIndices = plan.segments
          .filter((s) => !s.isNarrator)
          .map((s) => s.index);
        if (!this.cutsceneRunner.getSheet()) {
          const total = plan.segments.reduce((sum, s) => sum + Math.max(400, s.estimatedDurationMs), 0);
          this.playbackDurationMs = total;
          this.playbackElapsedMs = 0;
        }
        this.logAction(
          'voice',
          `playback-plan msg=${plan.messageId} segments=${plan.segments.length} dialogue=${this.pendingDialogueSegmentIndices.length}`,
        );
        // If the active beat sheet has zero dialogue beats (e.g. REST message fetch returned empty),
        // rebuild a properly paced dialogue-with-action-pauses beat sheet directly from `plan.segments`
        // so speeches NEVER play back-to-back with 0ms gaps.
        const activeSheet = this.cutsceneRunner.getSheet();
        const sheetHasDialogue = Boolean(
          activeSheet?.scenes.some((s) => s.beats.some((b) => b.kind === 'dialogue')),
        );
        const dialogueSegments = plan.segments.filter((s) => !s.isNarrator);
        if (!sheetHasDialogue && dialogueSegments.length > 0) {
          const primaryId = this.activeActorId ?? 'primary';
          const rebuiltBeats: SceneDirective['beats'] = [];
          dialogueSegments.forEach((seg, idx) => {
            if (idx > 0) {
              rebuiltBeats.push({
                beatId: `plan_pause_${idx}`,
                kind: 'narration',
                text: 'She pauses, gathering her thoughts before speaking again.',
                durationMs: 1350,
                camera: {
                  framing: idx % 2 === 1 ? 'wide' : 'medium_two_shot',
                  motion: 'slow_dolly_in',
                  targetActorId: primaryId,
                },
                actors: [{ actorId: primaryId }],
                micros: [],
                propsPatch: [],
                undress: [],
              });
            }
            rebuiltBeats.push({
              beatId: `plan_dlg_${idx}`,
              kind: 'dialogue',
              segmentIndex: seg.index,
              speaker: primaryId,
              text: seg.text,
              durationMs: Math.max(800, seg.estimatedDurationMs),
              camera: {
                framing: idx % 2 === 0 ? 'medium_two_shot' : 'closeup',
                motion: 'slow_orbit',
                targetActorId: primaryId,
              },
              actors: [{ actorId: primaryId, emotion: 'warm_smile' }],
              micros: [],
              propsPatch: [],
              undress: [],
            });
          });
          const pacedSheet: DirectorBeatSheet = {
            messageId: plan.messageId,
            swipeId: activeSheet?.swipeId ?? '0',
            scenes: [
              {
                sceneId: `scene_${plan.messageId}`,
                title: 'Scene',
                locationMode: this.activeLocationId ? 'continue' : 'revisit',
                locationId: this.activeLocationId ?? 'loc_apartment',
                templateId: 'apartment_living',
                lighting: 'warm_lamp',
                beats: rebuiltBeats,
              },
            ],
          };
          this.cutsceneRunner.load(pacedSheet);
          this.widget.setProgressTicks(this.cutsceneRunner.getBeatTickRatios());
          this.widget.setFadeBlack(false);
          this.waitingForVoicePlan = false;
          this.waitingForDialogueSegment = false;
          this.voicePlanReceivedForMessage = plan.messageId;
          this.setPlaybackStatus('playing');
          this.cutsceneRunner.start(0);
          return;
        }
        // Start (or restart from beat 0 if the cutscene started early before custom_voice was detected)
        // right when TTS audio is synthesized and ready to play.
        const isFirstPlanForMessage = this.voicePlanReceivedForMessage !== plan.messageId;
        this.voicePlanReceivedForMessage = plan.messageId;
        if (this.waitingForVoicePlan || (isFirstPlanForMessage && this.playbackMessageId === plan.messageId)) {
          this.waitingForVoicePlan = false;
          this.waitingForDialogueSegment = false;
          this.setPlaybackStatus('playing');
          this.cutsceneRunner.start(0);
          return;
        }
        // If we already entered a dialogue beat before the plan arrived, release it now.
        if (this.pendingDialogueSegmentIndices.length > 0) {
          if (this.playbackStatus !== 'playing') {
            for (const idx of this.pendingDialogueSegmentIndices) {
              this.voiceBridge.playSegment(plan.messageId, idx);
            }
            this.pendingDialogueSegmentIndices = [];
            this.waitingForDialogueSegment = false;
          } else if (this.waitingForDialogueSegment) {
            const nextIdx = this.pendingDialogueSegmentIndices.shift()!;
            this.waitingForDialogueSegment = false;
            this.voiceBridge.playSegment(plan.messageId, nextIdx);
          }
        }
      },
      onSegmentStart: (seg) => {
        const matched = this.resolveActorByVoiceSpeaker(seg.speakerId ?? seg.speaker, seg.speakerName);
        if (matched) {
          if (this.activeActorId !== matched.actorId) {
            this.resetAllLipSync();
          }
          this.activeActorId = matched.actorId;
          this.activeSpeakerId = matched.actorId;
          this.poseController.ensureBound(matched);
          const other = Array.from(this.actors.values()).find((a) => a !== matched) ?? null;
          this.logAction(
            'voice',
            `segment-start idx=${seg.index} speakerName=${seg.speakerName ?? 'none'} speakerId=${seg.speakerId ?? 'none'} voice=${seg.speaker} -> actor=${matched.actorId} dur=${seg.durationMs}ms`,
          );
          this.cameraController.applyAutoShot('closeup', 'slow_orbit', matched, other, true);
        } else {
          this.logAction(
            'voice',
            `segment-start idx=${seg.index} UNMATCHED speakerName=${seg.speakerName ?? 'none'} speakerId=${seg.speakerId ?? 'none'} voice=${seg.speaker}`,
          );
          this.activeSpeakerId = seg.speaker;
        }
        this.cutsceneRunner.updateDialogueDuration(seg.index, seg.durationMs);
        if (seg.emotion) {
          this.expressionMixer.setBaseEmotion(seg.emotion);
        }
      },
      onAudioFrame: (frame) => {
        this.currentRms = frame.rms;
        this.expressionMixer.setLipSyncRms(frame.rms);
        const speakerRig =
          this.resolveActorByVoiceSpeaker(frame.speaker, null) ??
          this.actors.get(frame.speaker) ??
          this.getActiveActor();
        for (const actor of this.actors.values()) {
          actor.setLipSync(actor === speakerRig ? frame.rms : 0);
        }
      },
      onPlaybackEnd: () => {
        this.voiceAudioActive = false;
        if (this.pendingSceneEndTimer !== null) {
          globalThis.clearTimeout(this.pendingSceneEndTimer);
          this.pendingSceneEndTimer = null;
        }
        this.resetAllLipSync();
        if (this.pendingSceneEnd || !this.cutsceneRunner.getSheet()) {
          this.pendingSceneEnd = false;
          this.widget.setFadeBlack(false);
          this.setPlaybackStatus('ended');
        }
      },
    });

    // Mount starter placeholder actor & initial room view
    const starter = createPlaceholderActor({
      actorId: 'primary',
      displayName: 'Aria (Placeholder)',
      heightMeters: 1.7,
    });
    this.registerActor(starter);
    this.hasStarterPlaceholder = true;
    this.enterScene(DEMO_BEAT_SHEET.scenes[0], 0);
    this.cameraController.applyFraming('medium_two_shot', starter, null, false, true);
    this.stage.renderOnce();

    this.widget.setChapters(
      DEMO_BEAT_SHEET.scenes.map((s) => s.title),
      0,
    );
    this.widget.setGraphicsPreset(this.stage.getPreset().id);
    this.widget.setCameraState(
      this.cameraController.getMode(),
      this.cameraController.getActivePreset(),
      this.cameraController.isPinned(),
      this.cameraController.getSavedAngles(),
    );

    void this.hydrateSettings();
    void this.hydrateStoredCast();
    void this.hydrateStoredReferences();
    void this.hydrateMotionLibrary();
    if (options.context?.listLlmConnections) {
      void Promise.resolve(options.context.listLlmConnections()).then((list) => {
        this.setAvailableLlmConnections(list);
      });
    }
    this.unsubVoiceModeQuery = this.bus.on('limelight:voice-mode-query', () => {
      this.customVoiceDetected = true;
      this.emitVoiceMode();
    });
    // Broadcast immediately on mount in case custom_voice loaded before Limelight
    this.emitVoiceMode();
    this.bus.emit('limelight:stage-ready', { preset: this.stage.getPreset().id });
  }

  private emitVoiceMode(forceActive?: boolean): void {
    const active = forceActive ?? this.settings.playbackTrigger === 'auto';
    this.bus.emit('limelight:voice-mode', {
      active,
      skipNarrator: true,
      manualSegmentAdvance: true,
      disableAutoSfx: true,
    });
  }

  getUserCharacterId(): string | null {
    return this.userActorId;
  }

  getUserCharacter(): ActorRig | null {
    return this.userActorId ? this.actors.get(this.userActorId) ?? null : null;
  }

  getChatId(): string {
    return this.chatId;
  }

  /**
   * Switches the active chat context: disposes current scene actors, swaps the
   * scoped LocationRegistry & ReferenceGallery, and hydrates only the target chat's cast.
   */
  async switchChat(nextChatId: string): Promise<void> {
    const normalized = nextChatId?.trim() || 'default';
    if (normalized === this.chatId) return;

    // Close any open modals & stop playback
    this.createModal?.dispose();
    this.createModal = null;
    this.castModal?.dispose();
    this.castModal = null;
    this.clearVoicePlanWait();
    this.cutsceneRunner.stop();
    this.voiceBridge.stopSimulation();
    this.pairedInteraction.stop();
    this.resetTier3Engines(true);
    this.collisionEngine.dispose();

    // Clear live actors from the stage
    for (const actor of this.actors.values()) {
      this.stage.actorsRoot.remove(actor.root);
      actor.dispose();
    }
    this.actors.clear();
    this.castProfiles.clear();
    this.lastCastProfile = null;
    this.activeActorId = null;
    this.hasStarterPlaceholder = false;
    this.userActorId = null;
    this.pendingMessage = null;
    this.referenceGallery.clearMemory();

    this.chatId = normalized;
    this.locationRegistry = new LocationRegistry(this.chatId, this.storage);
    await this.locationRegistry.hydrate();

    const loaded = await this.hydrateStoredCast();
    await this.hydrateStoredReferences();

    // If this chat has no saved cast yet, show a clean starter placeholder
    if (!loaded) {
      const starter = createPlaceholderActor({
        actorId: 'primary',
        displayName: 'Aria (Placeholder)',
        heightMeters: 1.7,
      });
      this.registerActor(starter);
      this.hasStarterPlaceholder = true;
      this.cameraController.applyFraming('medium_two_shot', starter, null, false, true);
    }

    this.stage.renderOnce();
  }

  setUserCharacter(actorId: string): void {
    if (!this.actors.has(actorId)) return;
    this.userActorId = actorId;
    void this.modelStore.setUserCharacter(actorId, this.chatId);
  }

  private removeStarterPlaceholder(): void {
    const starterPlaceholder = this.actors.get('primary');
    if (starterPlaceholder && this.hasStarterPlaceholder) {
      this.stage.actorsRoot.remove(starterPlaceholder.root);
      starterPlaceholder.dispose();
      this.actors.delete('primary');
      if (this.activeActorId === 'primary') {
        this.activeActorId = null;
      }
    }
    this.hasStarterPlaceholder = false;
  }

  private async hydrateStoredCast(): Promise<boolean> {
    const targetChatId = this.chatId;
    const saved = await this.modelStore.listCharacters(targetChatId);
    if (targetChatId !== this.chatId || saved.length === 0) return false;

    // Remove the temporary starter placeholder once persisted cast members load
    this.removeStarterPlaceholder();

    for (const meta of saved) {
      if (targetChatId !== this.chatId) return false;
      if (meta.isUser) {
        this.userActorId = meta.actorId;
      }
      if (meta.hasBinary) {
        const buffer = await this.modelStore.getBinary(meta.actorId, targetChatId);
        if (buffer && targetChatId === this.chatId) {
          try {
            const rig = await this.loadActorFromGLB(buffer, {
              actorId: meta.actorId,
              displayName: meta.displayName,
              heightMeters: meta.heightMeters,
            });
            this.activeActorId = rig.actorId;
            continue;
          } catch {
            // Fall through cleanly to placeholder if binary is corrupted
          }
        }
      }
      if (targetChatId === this.chatId) {
        const placeholder = createPlaceholderActor({
          actorId: meta.actorId,
          displayName: meta.displayName,
          heightMeters: meta.heightMeters,
          outfitColor: meta.outfitColor,
        });
        this.registerActor(placeholder);
      }
    }

    this.arrangeCastPositions();
    this.cameraController.applyFraming(
      this.actors.size > 1 ? 'wide' : 'medium_two_shot',
      this.getActiveActor(),
      this.getSecondaryActor(),
      false,
      true,
    );
    this.stage.renderOnce();
    return true;
  }

  private async hydrateStoredReferences(): Promise<void> {
    const targetChatId = this.chatId;
    const refs = await this.modelStore.listReferences(targetChatId);
    if (targetChatId !== this.chatId) return;
    for (const ref of refs) {
      this.referenceGallery.addReference(ref.actorId, {
        url: ref.dataUrl,
        label: ref.label,
        isObjectUrl: false,
      });
    }
  }

  private async hydrateMotionLibrary(): Promise<void> {
    const keys = await this.motionProvider.library.listSavedKeys();
    for (const key of keys) {
      const buf = await this.motionProvider.library.resolveClip({ actionName: key, prompt: key });
      if (buf) {
        try {
          await this.motionPlayer.loadAndRegister(key, buf);
        } catch {
          // Skip invalid or corrupted clip
        }
      }
    }
    this.widget.setMotionLibraryState(this.motionPlayer.listClips(), this.settings.motionSidecarUrl);
  }

  /**
   * Imports a `.vrma` motion-capture clip into the persistent IndexedDB library
   * and registers it immediately under `actionName` (e.g. `wave`, `walk`, `hug`).
   */
  async importVrmaClip(actionName: string, file: File): Promise<void> {
    const key = actionName.trim().toLowerCase();
    const buf = await file.arrayBuffer();
    await this.motionProvider.library.saveClip(key, buf);
    await this.motionPlayer.loadAndRegister(key, buf.slice(0));
    this.widget.setMotionLibraryState(this.motionPlayer.listClips(), this.settings.motionSidecarUrl);
    this.logAction('motion', `imported .vrma clip "${key}" (${buf.byteLength} bytes)`);
  }

  /** Configures an optional local/remote text-to-motion sidecar endpoint (Kimodo / Hunyuan / Uthana). */
  setMotionSidecarEndpoint(url: string): void {
    const trimmed = url.trim();
    this.settings.motionSidecarUrl = trimmed;
    this.motionProvider.sidecar.setEndpoint(trimmed);
    this.widget.setMotionLibraryState(this.motionPlayer.listClips(), trimmed);
    void saveLimelightSettings(this.storage, this.settings);
  }

  private async prefetchMissingMotionsForSheet(sheet: DirectorBeatSheet): Promise<void> {
    if (!this.motionProvider.sidecar.getEndpoint()) return;
    const seen = new Set<string>();
    const jobs: Array<Promise<void>> = [];
    for (const scene of sheet.scenes) {
      for (const beat of scene.beats) {
        const actions = inferActionSequenceFromBeat(beat.text ?? '', beat.actors[0]?.emotion);
        for (const action of actions) {
          if (action === 'neutral' || seen.has(action) || this.motionPlayer.hasClip(action)) continue;
          seen.add(action);
          jobs.push(
            this.motionProvider
              .resolveClip({
                actionName: action,
                prompt: beat.text || action,
                durationSec: Math.max(1.5, beat.durationMs / 1000),
              })
              .then(async (buf) => {
                if (buf) {
                  await this.motionPlayer.loadAndRegister(action, buf);
                  this.logAction('motion', `sidecar generated .vrma for "${action}"`);
                }
              })
              .catch(() => undefined),
          );
        }
      }
    }
    if (jobs.length > 0) {
      await Promise.allSettled(jobs);
    }
  }

  private async hydrateSettings(): Promise<void> {
    const loaded = await loadLimelightSettings(this.storage);
    this.settings = loaded;
    this.keepClothed = loaded.keepClothed;
    this.stage.applyPreset(loaded.graphicsPreset);
    this.widget.setGraphicsPreset(loaded.graphicsPreset);
    this.widget.setPlaybackTrigger(loaded.playbackTrigger);
    this.widget.setShadingStyle(loaded.shadingStyle);
    this.widget.setLlmConnections(this.availableLlmConnections, {
      messageLlmConnectionId: loaded.messageLlmConnectionId,
      imageLlmConnectionId: loaded.imageLlmConnectionId,
    });
    this.motionProvider.sidecar.setEndpoint(loaded.motionSidecarUrl);
    this.widget.setMotionLibraryState(this.motionPlayer.listClips(), loaded.motionSidecarUrl);
    this.widget.setPrivacyKeepClothed(loaded.keepClothed);
    this.idleGuard.setTimeoutMs(loaded.idleUnloadMinutes * 60 * 1000);
    this.emitVoiceMode();
    for (const actor of this.actors.values()) {
      applyShadingStyle(actor.root, loaded.shadingStyle);
    }
    this.stage.renderOnce();
  }

  setShadingStyle(style: ShadingStyle): void {
    this.settings.shadingStyle = style;
    this.widget.setShadingStyle(style);
    for (const actor of this.actors.values()) {
      applyShadingStyle(actor.root, style);
      if (style === 'pbr' && !actor.isNativeVrm) {
        enhanceActorPortraitMaterials(actor.root);
      }
    }
    this.stage.renderOnce();
    void saveLimelightSettings(this.storage, this.settings);
  }

  getShadingStyle(): ShadingStyle {
    return this.settings.shadingStyle;
  }

  setAvailableLlmConnections(options: LlmConnectionOption[]): void {
    this.availableLlmConnections = [...options];
    this.widget.setLlmConnections(this.availableLlmConnections, {
      messageLlmConnectionId: this.settings.messageLlmConnectionId,
      imageLlmConnectionId: this.settings.imageLlmConnectionId,
    });
  }

  setMessageLlmConnection(connectionId: string): void {
    this.settings.messageLlmConnectionId = connectionId;
    this.widget.setLlmConnections(this.availableLlmConnections, {
      messageLlmConnectionId: connectionId,
    });
    void saveLimelightSettings(this.storage, this.settings);
  }

  setImageLlmConnection(connectionId: string): void {
    this.settings.imageLlmConnectionId = connectionId;
    this.widget.setLlmConnections(this.availableLlmConnections, {
      imageLlmConnectionId: connectionId,
    });
    void saveLimelightSettings(this.storage, this.settings);
  }

  getSelectedLlmConnections(): {
    messageLlmConnectionId: string;
    imageLlmConnectionId: string;
  } {
    return {
      messageLlmConnectionId: this.settings.messageLlmConnectionId,
      imageLlmConnectionId: this.settings.imageLlmConnectionId,
    };
  }

  setPlaybackTrigger(mode: PlaybackTriggerMode): void {
    this.settings.playbackTrigger = mode;
    this.widget.setPlaybackTrigger(mode);
    this.emitVoiceMode();
    void saveLimelightSettings(this.storage, this.settings);
  }

  getPlaybackTrigger(): PlaybackTriggerMode {
    return this.settings.playbackTrigger;
  }

  setDecisionLlm(fn: DecisionLlmFn | null): void {
    this.decisionLlm = fn;
  }

  setVisionLlm(fn: VisionLlmFn | null): void {
    this.visionLlm = fn;
  }

  /**
   * Handles an incoming chat message from Lumiverse (`CHARACTER_MESSAGE_RENDERED` / `GENERATION_ENDED`).
   * Respects `playbackTrigger` (`manual` / `auto` / `snapshot`).
   */
  async handleIncomingMessage(
    msg: {
      messageId: string;
      swipeId?: string;
      text: string;
      castNames?: string[];
    },
    options: { forceFullPipeline?: boolean } = {},
  ): Promise<void> {
    if (!msg.messageId) return;
    this.logAction(
      'msg',
      `incoming id=${msg.messageId} trigger=${this.settings.playbackTrigger} force=${Boolean(options.forceFullPipeline)} textLen=${msg.text.length}`,
    );
    this.pendingMessage = msg;
    this.playbackMessageId = msg.messageId;

    if (!options.forceFullPipeline && this.settings.playbackTrigger === 'manual') {
      return;
    }

    if (options.forceFullPipeline) {
      this.cachedBeatSheets.delete(msg.messageId);
      this.voicePlanReceivedForMessage = null;
    }

    const sheet = await this.directMessageOrFallback(msg);
    if (!options.forceFullPipeline && this.settings.playbackTrigger === 'snapshot') {
      if (sheet.scenes[0]) {
        this.enterScene(sheet.scenes[0], 0);
        if (sheet.scenes[0].beats[0]) this.enterBeat(sheet.scenes[0].beats[0]);
      }
      this.stage.renderOnce();
      // Hold still frame in viewport only — never auto-download a PNG file
      this.takeSnapshot(false);
      return;
    }

    this.playBeatSheet(sheet, undefined, {
      triggerVoice: true,
      preferSavedAudio: false,
    });
  }

  getPendingMessage(): { messageId: string; swipeId?: string; text: string; castNames?: string[] } | null {
    return this.pendingMessage;
  }

  clearMessageCache(messageId?: string): void {
    if (messageId) {
      this.cachedBeatSheets.delete(messageId);
    } else {
      this.cachedBeatSheets.clear();
    }
  }

  private async directMessageOrFallback(msg: {
    messageId: string;
    swipeId?: string;
    text: string;
    castNames?: string[];
  }): Promise<DirectorBeatSheet> {
    if (this.decisionLlm) {
      try {
        return await directMessageToBeatSheet({
          messageId: msg.messageId,
          swipeId: msg.swipeId ?? '0',
          messageText: msg.text,
          castNames: msg.castNames ?? Array.from(this.actors.keys()),
          locationIndex: this.locationRegistry.listIndex(),
          previousStageState: this.currentStageState,
          decisionLlm: this.decisionLlm,
        });
      } catch {
        // Fall through cleanly to deterministic beat-sheet builder
      }
    }
    return buildFallbackBeatSheet({
      messageId: msg.messageId,
      swipeId: msg.swipeId ?? '0',
      messageText: msg.text,
      previousLocationId: this.activeLocationId,
      primaryActorId: this.activeActorId ?? 'primary',
      castActors: Array.from(this.actors.values()).map((a) => ({
        actorId: a.actorId,
        displayName: a.displayName,
      })),
    });
  }

  registerActor(actor: ActorRig): void {
    if (this.hasStarterPlaceholder) {
      this.removeStarterPlaceholder();
    }
    const existing = this.actors.get(actor.actorId);
    if (existing) {
      this.stage.actorsRoot.remove(existing.root);
      existing.dispose();
    }
    this.actors.set(actor.actorId, actor);
    this.stage.actorsRoot.add(actor.root);
    if (!actor.isNativeVrm) {
      if (this.settings.shadingStyle === 'pbr') {
        enhanceActorPortraitMaterials(actor.root);
      }
      applyShadingStyle(actor.root, this.settings.shadingStyle);
    }
    if (!this.activeActorId || this.activeActorId === actor.actorId || actor.actorId === 'primary') {
      this.activeActorId = actor.actorId;
      this.poseController.bind(actor);
    }
    this.arrangeCastPositions();
    this.stage.renderOnce();
    this.bus.emit('limelight:actor-loaded', {
      actorId: actor.actorId,
      source: actor.source,
      heightMeters: actor.heightMeters,
    });
  }

  removeActor(actorId: string): boolean {
    if (this.actors.size <= 1) return false;
    const existing = this.actors.get(actorId);
    if (!existing) return false;
    this.stage.actorsRoot.remove(existing.root);
    existing.dispose();
    this.actors.delete(actorId);
    this.motionPlayer.removeActor(actorId);
    this.castProfiles.delete(actorId);
    void this.modelStore.deleteCharacter(actorId, this.chatId);
    void this.modelStore.deleteReferencesForActor(actorId, this.chatId);
    if (this.userActorId === actorId) {
      this.userActorId = null;
    }
    if (this.activeActorId === actorId) {
      const next = this.actors.keys().next().value ?? null;
      this.activeActorId = next;
      if (next) {
        const nextRig = this.actors.get(next);
        if (nextRig) this.poseController.bind(nextRig);
      }
    }
    this.arrangeCastPositions();
    this.stage.renderOnce();
    return true;
  }

  /**
   * Automatically spaces multiple characters side-by-side so newly added cast
   * members never stack on top of each other.
   */
  arrangeCastPositions(): void {
    const list = Array.from(this.actors.values());
    if (list.length === 0) return;
    if (list.length === 1) {
      list[0].root.position.x = 0;
      list[0].root.position.z = 0;
      list[0].root.rotation.y = 0;
      return;
    }
    if (list.length === 2) {
      // Natural open conversation staging: facing each other (~62° inward) while staying readable to camera
      list[0].root.position.x = -0.62;
      list[0].root.position.z = 0;
      list[0].root.rotation.y = 1.08;
      list[1].root.position.x = 0.62;
      list[1].root.position.z = 0;
      list[1].root.rotation.y = -1.08;
      return;
    }
    // 3+ actors arranged in a gentle semicircle facing the center of the group
    const radius = Math.max(0.95, list.length * 0.34);
    list.forEach((rig, idx) => {
      const t = list.length === 1 ? 0 : idx / (list.length - 1);
      const angle = (t - 0.5) * Math.PI * 0.72;
      const x = Math.sin(angle) * radius;
      const z = (1 - Math.cos(angle)) * radius * 0.45;
      rig.root.position.x = x;
      rig.root.position.z = z;
      rig.root.rotation.y = Math.atan2(-x, -z);
    });
  }

  openCharacterCreateModal(file: File | null = null): void {
    if (this.createModal) {
      this.createModal.dispose();
      this.createModal = null;
    }
    const existingCast = Array.from(this.actors.values())
      .filter((a) => !(this.hasStarterPlaceholder && a.actorId === 'primary'))
      .map((a) => ({
        actorId: a.actorId,
        displayName: a.displayName,
      }));

    this.createModal = new CharacterCreateModal(this.widget.root, {
      file,
      existingCast,
      onScanCard: () => {
        const ctxAny = this.context as Record<string, unknown> | undefined;
        const charObj = ctxAny?.character as Record<string, unknown> | undefined;
        const personaObj = ctxAny?.persona as Record<string, unknown> | undefined;
        return scanCardForCharacters({
          cardName:
            typeof charObj?.name === 'string'
              ? charObj.name
              : this.pendingMessage?.castNames?.[0],
          description:
            typeof charObj?.description === 'string'
              ? charObj.description
              : this.pendingMessage?.text,
          personality: typeof charObj?.personality === 'string' ? charObj.personality : undefined,
          scenario: typeof charObj?.scenario === 'string' ? charObj.scenario : undefined,
          avatarUrl: typeof charObj?.avatar === 'string' ? charObj.avatar : undefined,
          userName: typeof personaObj?.name === 'string' ? personaObj.name : undefined,
          userDescription:
            typeof personaObj?.description === 'string' ? personaObj.description : undefined,
          userAvatarUrl: typeof personaObj?.avatar === 'string' ? personaObj.avatar : undefined,
        });
      },
      onCancel: () => {
        this.createModal = null;
      },
      onSubmit: (res) => {
        this.createModal = null;
        const attachReference = (actorId: string) => {
          if (!res.referenceImageFile) return;
          const url = URL.createObjectURL(res.referenceImageFile);
          this.referenceGallery.addReference(actorId, {
            url,
            label: res.referenceImageFile.name,
            isObjectUrl: true,
          });
        };
        if (res.file) {
          const uploadedFile = res.file;
          void uploadedFile.arrayBuffer().then(async (buffer) => {
            const rig = await this.loadActorFromGLB(buffer.slice(0), {
              actorId: res.actorId,
              displayName: res.displayName,
              heightMeters: res.heightMeters,
            });
            if (res.bodyMorphs && Object.keys(res.bodyMorphs).length > 0) {
              applyBodyProportionsToActor(rig, res.bodyMorphs, res.heightMeters);
            }
            attachReference(rig.actorId);
            if (res.isUser) {
              this.userActorId = rig.actorId;
              await this.modelStore.setUserCharacter(rig.actorId, this.chatId);
            }
            await this.modelStore.saveCharacter(
              {
                chatId: this.chatId,
                actorId: rig.actorId,
                displayName: rig.displayName,
                heightMeters: res.heightMeters,
                isUser: res.isUser || this.userActorId === rig.actorId,
                source: 'custom_glb',
                fileName: uploadedFile.name,
                hasBinary: true,
                updatedAt: Date.now(),
              },
              buffer,
              this.chatId,
            );
            this.activeActorId = rig.actorId;
            this.poseController.bind(rig);
            this.cameraController.applyFraming(
              this.actors.size > 1 ? 'wide' : 'medium_two_shot',
              this.getActiveActor(),
              this.getSecondaryActor(),
              true,
              true,
            );
          });
        } else {
          // Create a named placeholder actor without requiring a file
          const paletteColors = ['#4a628a', '#8a4a62', '#4a8a6d', '#7a624a', '#624a8a'];
          const color = paletteColors[this.actors.size % paletteColors.length];
          const placeholder = createPlaceholderActor({
            actorId: res.actorId,
            displayName: res.displayName,
            heightMeters: res.heightMeters,
            outfitColor: color,
          });
          this.registerActor(placeholder);
          if (res.bodyMorphs && Object.keys(res.bodyMorphs).length > 0) {
            applyBodyProportionsToActor(placeholder, res.bodyMorphs, res.heightMeters);
          }
          attachReference(placeholder.actorId);
          if (res.isUser) {
            this.userActorId = placeholder.actorId;
            void this.modelStore.setUserCharacter(placeholder.actorId, this.chatId);
          }
          void this.modelStore.saveCharacter(
            {
              chatId: this.chatId,
              actorId: placeholder.actorId,
              displayName: res.displayName,
              heightMeters: res.heightMeters,
              isUser: res.isUser || this.userActorId === placeholder.actorId,
              source: 'placeholder',
              hasBinary: false,
              outfitColor: color,
              updatedAt: Date.now(),
            },
            null,
            this.chatId,
          );
          this.activeActorId = placeholder.actorId;
          this.poseController.bind(placeholder);
          this.cameraController.applyFraming(
            this.actors.size > 1 ? 'wide' : 'medium_two_shot',
            this.getActiveActor(),
            this.getSecondaryActor(),
            true,
            true,
          );
        }
      },
    });
  }

  getActiveActor(): ActorRig | null {
    if (this.activeActorId && this.actors.has(this.activeActorId)) {
      return this.actors.get(this.activeActorId) ?? null;
    }
    return this.actors.values().next().value ?? null;
  }

  getSecondaryActor(): ActorRig | null {
    const active = this.getActiveActor();
    for (const actor of this.actors.values()) {
      if (actor !== active) return actor;
    }
    return null;
  }

  async loadActorFromGLB(
    source: string | File | ArrayBuffer,
    options: NormalizeActorOptions,
  ): Promise<ActorRig> {
    const rig = await loadAndNormalizeGLB(source, options);
    this.registerActor(rig);
    this.cameraController.applyFraming('medium_two_shot', rig, null, true, true);
    return rig;
  }

  private clearVoicePlanWait(): void {
    if (this.voicePlanWaitTimer !== null) {
      globalThis.clearTimeout(this.voicePlanWaitTimer);
      this.voicePlanWaitTimer = null;
    }
    this.waitingForVoicePlan = false;
  }

  /**
   * Plays a directed multi-scene beat sheet, optionally paired with simulated `custom_voice` segments.
   * In live mode (`triggerVoice !== false`) when `custom_voice` is detected, waits for
   * `custom_voice:playback-plan` before starting the cutscene so action beats and speech stay synced
   * (even when TTS synthesis takes 10–25 seconds).
   */
  playBeatSheet(
    sheet: DirectorBeatSheet,
    demoSegments?: CustomVoicePlaybackSegment[],
    options: { triggerVoice?: boolean; preferSavedAudio?: boolean } = {},
  ): void {
    this.clearVoicePlanWait();
    this.voiceAudioActive = false;
    this.pendingSceneEnd = false;
    if (this.pendingSceneEndTimer !== null) {
      globalThis.clearTimeout(this.pendingSceneEndTimer);
      this.pendingSceneEndTimer = null;
    }
    this.playbackMessageId = sheet.messageId;
    this.voicePlanReceivedForMessage = null;
    this.pendingDialogueSegmentIndices = [];
    this.waitingForDialogueSegment = false;
    if (options.triggerVoice !== false) {
      this.emitVoiceMode();
    }
    const prev = this.stateStore.get(sheet.messageId, sheet.swipeId);
    this.currentStageState = this.stateStore.createOrClone(sheet.messageId, sheet.swipeId, prev);

    this.cutsceneRunner.load(sheet);
    this.cachedBeatSheets.set(sheet.messageId, structuredClone(sheet));
    if (this.cachedBeatSheets.size > 20) {
      const oldest = this.cachedBeatSheets.keys().next().value;
      if (oldest !== undefined) this.cachedBeatSheets.delete(oldest);
    }
    this.widget.setProgressTicks(this.cutsceneRunner.getBeatTickRatios());
    this.widget.setChapters(
      sheet.scenes.map((s) => s.title),
      0,
    );

    if (demoSegments && demoSegments.length > 0) {
      this.setPlaybackStatus('playing');
      this.cutsceneRunner.start(0);
      this.voiceBridge.simulatePlayback(sheet.messageId, demoSegments);
    } else if (options.triggerVoice !== false) {
      this.setPlaybackStatus('playing');
      if (this.customVoiceDetected || this.settings.playbackTrigger === 'auto') {
        // Hold starting the visual timeline until custom_voice finishes synthesizing its plan
        this.logAction('voice', `holding cutscene start until playback-plan arrives for msg=${sheet.messageId}`);
        this.waitingForVoicePlan = true;
        this.voicePlanWaitTimer = globalThis.setTimeout(() => {
          if (this.waitingForVoicePlan) {
            this.logAction('voice', `playback-plan timeout (35s); starting visual cutscene for msg=${sheet.messageId}`);
            this.waitingForVoicePlan = false;
            this.voicePlanWaitTimer = null;
            this.cutsceneRunner.start(0);
          }
        }, 35000) as unknown as number;
      } else {
        this.logAction('voice', `starting cutscene immediately for msg=${sheet.messageId}`);
        this.cutsceneRunner.start(0);
      }
      this.voiceBridge.playMessage(sheet.messageId, {
        skipNarrator: true,
        manualSegmentAdvance: true,
        preferSavedAudio: options.preferSavedAudio ?? true,
      });
      // Generate any missing `.vrma` clips in parallel with `custom_voice` TTS synthesis
      void this.prefetchMissingMotionsForSheet(sheet);
    } else {
      this.setPlaybackStatus('playing');
      this.cutsceneRunner.start(0);
    }
  }

  /**
   * Reloads the last message and replicates the full new-message playback pipeline
   * from scratch (delegating to the host bridge when available so it works even after
   * a page refresh when `pendingMessage` is null).
   */
  async reloadLastMessage(): Promise<void> {
    this.clearVoicePlanWait();
    this.cutsceneRunner.stop();
    this.resetTier3Engines(true);
    this.voiceBridge.stopSimulation();
    this.resetAllLipSync();
    this.voicePlanReceivedForMessage = null;

    if (this.pendingMessage) {
      this.cachedBeatSheets.delete(this.pendingMessage.messageId);
    }

    this.logAction('reload', `emitting limelight:reload-last-message (pending=${this.pendingMessage?.messageId ?? 'none'})`);
    this.bus.emit('limelight:reload-last-message', {
      messageId: this.pendingMessage?.messageId ?? this.playbackMessageId ?? null,
    });
  }

  togglePlayPause(): void {
    if (this.playbackStatus === 'playing') {
      this.clearVoicePlanWait();
      this.cutsceneRunner.pause();
      this.resetTier3Engines();
      this.voiceBridge.stopSimulation();
      this.resetAllLipSync();
      this.setPlaybackStatus('paused');
    } else if (this.pendingMessage) {
      const msg = this.pendingMessage;
      const cached = this.cachedBeatSheets.get(msg.messageId);
      if (cached) {
        this.playBeatSheet(structuredClone(cached), undefined, { triggerVoice: true });
      } else {
        void this.directMessageOrFallback(msg).then((sheet) => {
          this.playBeatSheet(sheet, undefined, { triggerVoice: true });
        });
      }
    } else {
      this.playBeatSheet(structuredClone(DEMO_BEAT_SHEET), [
        {
          index: 0,
          speaker: 'narrator',
          text: 'Late sunlight spills across the café table as she glances up.',
          isNarrator: true,
          estimatedDurationMs: 0,
        },
        {
          index: 1,
          speaker: 'primary',
          text: 'I did not think you would actually come back tonight.',
          isNarrator: false,
          emotion: 'guarded',
          estimatedDurationMs: 3200,
        },
        {
          index: 2,
          speaker: 'primary',
          text: 'Wait... before you say anything, just let me explain.',
          isNarrator: false,
          emotion: 'vulnerable',
          estimatedDurationMs: 3400,
        },
      ]);
    }
  }

  seek(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    this.playbackElapsedMs = clamped * this.playbackDurationMs;
    this.widget.setPlaybackState(this.playbackStatus, clamped);
  }

  toggleAudio(): void {
    const next = !this.voiceBridge.isMuted();
    this.voiceBridge.setMuted(next);
    this.widget.setMuted(next);
  }

  cycleDisplayMode(): void {
    const current = this.widget.getDisplayMode();
    const nextIdx = (this.displayModeOrder.indexOf(current) + 1) % this.displayModeOrder.length;
    this.widget.setDisplayMode(this.displayModeOrder[nextIdx]);
    this.stage.setSize(this.widget.stageHost.clientWidth, this.widget.stageHost.clientHeight);
  }

  resumeAutoCamera(): void {
    this.cameraController.resumeAuto();
    this.cameraController.applyAutoShot('medium_two_shot', 'none', this.getActiveActor(), null, true);
  }

  async saveCurrentCameraAngle(): Promise<void> {
    const count = this.cameraController.getSavedAngles().length + 1;
    await this.cameraController.saveCurrentAngle(`Shot ${count}`);
    this.widget.setCameraState(
      this.cameraController.getMode(),
      this.cameraController.getActivePreset(),
      this.cameraController.isPinned(),
      this.cameraController.getSavedAngles(),
    );
  }

  openCastEditor(): void {
    if (this.castModal) {
      this.castModal.dispose();
      this.castModal = null;
    }

    const getOrCreateProfile = (actorId: string): AutoCastProfile => {
      const cached = this.castProfiles.get(actorId);
      if (cached) return structuredClone(cached);
      const rig = this.actors.get(actorId);
      const created = inferAutoCastFromDescription({
        actorId,
        description: rig?.displayName ?? 'A slender woman, 170 cm',
        isUserPersona: actorId === 'user',
      });
      this.castProfiles.set(actorId, created);
      return structuredClone(created);
    };

    const actor = this.getActiveActor();
    const initial = getOrCreateProfile(
      actor?.actorId ?? this.lastCastProfile?.actorId ?? 'primary',
    );
    const scanBaseline = structuredClone(initial);

    const castMembers = Array.from(this.actors.values()).map((a) => ({
      actorId: a.actorId,
      label: a.displayName,
      isUser: a.actorId === this.userActorId,
    }));

    this.castModal = new ConfirmCastModal(
      this.widget.root,
      initial,
      {
        onConfirm: (profile) => {
          this.lastCastProfile = profile;
          this.castProfiles.set(profile.actorId, structuredClone(profile));
          const active = this.actors.get(profile.actorId) ?? this.getActiveActor();
          if (active) {
            applyBodyProportionsToActor(active, profile.bodyMorphs, profile.heightMeters);
            if (profile.faceMorphs) applyFaceSculptToActor(active, profile.faceMorphs);
            applyHairStyleToActor(active, profile.hairAsset);
            if (profile.palette) applyPaletteToActor(active, profile.palette);
            if (profile.skinDetails) {
              applySkinDetailsToActor(active, profile.skinDetails, profile.palette);
            }
          }
          void this.storage.set(`cast:${profile.actorId}`, profile);
          this.stage.renderOnce();
        },
        onResetToScan: () => structuredClone(scanBaseline),
        onImportCustomGlb: () => {
          const input = this.widget.root.querySelector('input[type="file"]') as HTMLInputElement | null;
          input?.click();
        },
        onSelectCastMember: (actorId) => {
          this.activeActorId = actorId;
          return getOrCreateProfile(actorId);
        },
        onCreateCharacter: () => {
          this.openCharacterCreateModal(null);
        },
        onDeleteCharacter: (actorId) => {
          this.removeActor(actorId);
        },
        onSetUserCharacter: (actorId) => {
          this.setUserCharacter(actorId);
        },
        onGetReferences: (actorId) => this.referenceGallery.list(actorId),
        onAddReference: (actorId, file) => {
          const url = URL.createObjectURL(file);
          const entry = this.referenceGallery.addReference(actorId, {
            url,
            label: file.name,
            isObjectUrl: true,
          });
          // Persist reference image in IndexedDB as a Data URL so it survives refreshes & reinstalls
          if (typeof FileReader !== 'undefined') {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                void this.modelStore.saveReference(
                  {
                    id: entry.id,
                    chatId: this.chatId,
                    actorId,
                    assetId: entry.assetId,
                    label: entry.label,
                    source: 'upload',
                    isPrimary: entry.isPrimary,
                    dataUrl: reader.result,
                    createdAt: entry.createdAt,
                  },
                  this.chatId,
                );
              }
            };
            reader.readAsDataURL(file);
          }
          return entry;
        },
        onRemoveReference: (actorId, refId) => {
          this.referenceGallery.removeReference(actorId, refId);
          void this.modelStore.deleteReference(refId);
        },
        onToggleOverlay: (entry, visible) => {
          if (entry) {
            this.referenceOverlay.setReference(entry, visible);
          } else {
            this.referenceOverlay.setVisible(false);
          }
        },
        onRescanWithReferences: async (actorId, refs) => {
          const base = getOrCreateProfile(actorId);
          const urls = refs.map((r) => r.url).filter(Boolean);
          const primaryRef = refs[refs.length - 1] ?? refs[0];

          // Pick user-selected image/vision LLM connection (or first vision-capable connection)
          const visionConnId =
            this.settings.imageLlmConnectionId ||
            this.availableLlmConnections.find((c) => c.supportsVision)?.id;

          // 1. Try Vision LLM to populate EVERY customization option (body, face, hair, skin, palette)
          let nextProfile = base;
          let usedVision = false;
          let visionStatus = '';
          if (urls.length > 0) {
            const visionRes = await analyzeReferencesWithVisionLlm({
              baseProfile: base,
              imageUrls: urls,
              visionLlm: this.visionLlm,
              connectionId: visionConnId,
            });
            if (visionRes.usedVision) {
              nextProfile = visionRes.profile;
              usedVision = true;
              visionStatus = `Vision LLM applied ${visionRes.appliedFields} options`;
            } else {
              visionStatus = visionRes.error
                ? `Palette sampled (${visionRes.error})`
                : 'Palette sampled (no vision response)';
            }
          }

          // 2. Always fall back to pixel palette sampling if vision LLM is unavailable
          if (!usedVision && primaryRef?.url) {
            const sampled = await samplePaletteFromImageUrl(primaryRef.url, nextProfile.palette);
            nextProfile.palette = sampled;
            nextProfile.complexion.baseHex = sampled.skinHex;
            nextProfile.hairTint = sampled.hairBaseHex;
            nextProfile.eyeColor = sampled.irisPrimaryHex;
          }

          if (visionStatus) {
            this.castModal?.setRefScanStatus(visionStatus, usedVision);
          }

          this.castProfiles.set(actorId, structuredClone(nextProfile));
          const active = this.actors.get(actorId) ?? this.getActiveActor();
          if (active) {
            applyBodyProportionsToActor(active, nextProfile.bodyMorphs, nextProfile.heightMeters);
            if (nextProfile.faceMorphs) applyFaceSculptToActor(active, nextProfile.faceMorphs);
            applyHairStyleToActor(active, nextProfile.hairAsset);
            if (nextProfile.palette) applyPaletteToActor(active, nextProfile.palette);
            if (nextProfile.skinDetails) {
              applySkinDetailsToActor(active, nextProfile.skinDetails, nextProfile.palette);
            }
            this.stage.renderOnce();
          }
          void this.storage.set(`cast:${actorId}`, nextProfile);
          return nextProfile;
        },
        onGetWardrobeSlots: (actorId) => {
          const active = this.actors.get(actorId) ?? this.getActiveActor();
          if (!active) return [];
          return Array.from(active.wardrobeMeshes.keys()).map((slot) => {
            const cfg = this.wardrobeManager.getConfig(slot);
            return {
              slot,
              visible: cfg.visible,
              color: cfg.primaryColor,
              opacity: cfg.opacity,
            };
          });
        },
        onUpdateWardrobeSlot: (actorId, slot, patch) => {
          const active = this.actors.get(actorId) ?? this.getActiveActor();
          this.wardrobeManager.setGarment(slot, {
            ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
            ...(patch.color !== undefined ? { primaryColor: patch.color } : {}),
            ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
          });
          if (active) {
            this.wardrobeManager.applyToActor(active, { keepClothedPrivacy: this.keepClothed });
            this.stage.renderOnce();
          }
        },
        onGetFaceMorphCount: (actorId) => {
          const active = this.actors.get(actorId) ?? this.getActiveActor();
          return active ? countFaceSculptMorphs(active) : 0;
        },
        onGetHairStyles: (actorId) => {
          const active = this.actors.get(actorId) ?? this.getActiveActor();
          return active ? listAvailableHairStyles(active) : [{ id: 'none', label: 'Bald' }];
        },
        onChange: (profile, dressed) => {
          this.castProfiles.set(profile.actorId, structuredClone(profile));
          const active = this.actors.get(profile.actorId) ?? this.getActiveActor();
          if (active) {
            active.setWardrobeSlotVisible('top', dressed);
            active.setWardrobeSlotVisible('bottom', dressed);
            active.setWardrobeSlotVisible('outerwear', dressed);
            active.setWardrobeSlotVisible('underwear', true);
            applyBodyProportionsToActor(active, profile.bodyMorphs, profile.heightMeters);
            if (profile.faceMorphs) applyFaceSculptToActor(active, profile.faceMorphs);
            applyHairStyleToActor(active, profile.hairAsset);
            if (profile.palette) {
              applyPaletteToActor(active, profile.palette);
            }
            if (profile.skinDetails) {
              applySkinDetailsToActor(active, profile.skinDetails, profile.palette);
            }
            this.stage.renderOnce();
          }
        },
        onClose: () => {
          this.referenceOverlay.setVisible(false);
          this.castModal = null;
        },
      },
      castMembers,
    );
  }

  togglePrivacy(): void {
    this.keepClothed = !this.keepClothed;
    this.widget.setPrivacyKeepClothed(this.keepClothed);
    for (const actor of this.actors.values()) {
      actor.setWardrobeSlotVisible('underwear', true);
      if (this.keepClothed) {
        actor.setWardrobeSlotVisible('top', true);
        actor.setWardrobeSlotVisible('bottom', true);
      }
    }
    this.stage.renderOnce();
    this.settings.keepClothed = this.keepClothed;
    void saveLimelightSettings(this.storage, this.settings);
    this.bus.emit('limelight:privacy-toggled', { keepClothed: this.keepClothed });
  }

  takeSnapshot(download = false): { dataUrl: string; width: number; height: number } {
    const snap = this.stage.captureSnapshot();
    this.bus.emit('limelight:snapshot-taken', snap);

    if (download && typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = snap.dataUrl;
      a.download = `limelight-${Date.now()}.png`;
      a.click();
    }
    return snap;
  }

  private enterScene(scene: SceneDirective, _sceneIndex: number): void {
    const resolution = this.locationRegistry.resolve({
      requestedMode: scene.locationMode,
      locationId: scene.locationId,
      previousLocationId: this.activeLocationId,
      name: scene.locationName,
      templateId: scene.templateId,
      lighting: scene.lighting,
      wallTint: scene.wallTint,
      floorTint: scene.floorTint,
    });

    if (resolution.needsReload || !this.mountedRoom) {
      if (this.mountedRoom) {
        this.stage.propsRoot.remove(this.mountedRoom.root);
        this.mountedRoom.dispose();
        this.mountedRoom = null;
      }
      const templateId = resolution.manifest.templateId ?? 'apartment_living';
      let recipe = resolution.manifest.recipe;
      if (!recipe) {
        recipe = generateRoomRecipe({
          locationId: resolution.manifest.locationId,
          templateId,
          label: resolution.manifest.name,
          wallTint: resolution.manifest.wallTint,
          floorTint: resolution.manifest.floorTint,
        });
        this.locationRegistry.saveRecipe(resolution.manifest.locationId, recipe);
      }
      const room = buildProceduralRoom(recipe);
      this.stage.propsRoot.add(room.root);
      this.stage.setGridVisible(false);
      this.mountedRoom = room;
    }

    this.activeLocationId = resolution.manifest.locationId;
    this.stage.setLighting(scene.lighting);

    if (this.currentStageState) {
      this.currentStageState.locationId = resolution.manifest.locationId;
      this.currentStageState.lighting = scene.lighting;
    }

    this.stage.renderOnce();
  }

  private enterBeat(beat: SceneDirective['beats'][number]): void {
    // Resolve active speaker FIRST so poseController, lip-sync, and camera all target the same actor
    const preferredActorId =
      (beat.kind === 'dialogue' && beat.speaker && this.actors.has(beat.speaker) && beat.speaker) ||
      (beat.camera?.targetActorId && this.actors.has(beat.camera.targetActorId) && beat.camera.targetActorId) ||
      this.activeActorId;
    if (preferredActorId) {
      const targetRig = this.actors.get(preferredActorId);
      if (targetRig) {
        if (this.activeActorId !== preferredActorId) {
          this.resetAllLipSync();
        }
        this.activeActorId = targetRig.actorId;
        this.poseController.ensureBound(targetRig);
        // Set partner world position so step_forward walks toward the other character
        const other = Array.from(this.actors.values()).find((a) => a !== targetRig) ?? null;
        this.poseController.setStepTargetPosition(
          other ? { x: other.root.position.x, z: other.root.position.z } : null,
          0.56,
        );
      }
    }

    if (beat.camera) {
      const target =
        (preferredActorId && this.actors.get(preferredActorId)) || this.getActiveActor();
      const secondary =
        (beat.camera.secondaryActorId && this.actors.get(beat.camera.secondaryActorId)) ||
        Array.from(this.actors.values()).find((a) => a !== target) ||
        null;
      this.logAction(
        'cam',
        `framing=${beat.camera.framing} target=${target?.actorId ?? 'none'} secondary=${secondary?.actorId ?? 'none'}`,
      );
      this.cameraController.applyAutoShot(beat.camera.framing, beat.camera.motion, target, secondary, true);
    }

    // Apply actor anchors (preserve multi-character facing angles!) & sustained base emotion
    for (const actorState of beat.actors) {
      const rig = this.actors.get(actorState.actorId);
      if (rig && actorState.anchor && this.mountedRoom && this.actors.size === 1) {
        const anchor = this.mountedRoom.getAnchor(actorState.anchor);
        if (anchor) {
          rig.root.position.copy(anchor.position);
          rig.root.rotation.y = anchor.rotationY;
          if (rig === this.getActiveActor()) {
            this.poseController.setAnchorRootZ(anchor.position.z, anchor.position.x);
          }
        }
      }
      if (actorState.emotion) {
        this.expressionMixer.setBaseEmotion(actorState.emotion);
      }
      if (
        rig &&
        (typeof actorState.wetness === 'number' || typeof actorState.soapiness === 'number')
      ) {
        applyWetnessToActor(rig, {
          wetness: actorState.wetness ?? 0,
          soapiness: actorState.soapiness ?? 0,
          liquidType: 'water',
        });
      }
      if (this.currentStageState) {
        this.currentStageState = this.stateStore.updateActor(
          this.currentStageState,
          actorState.actorId,
          {
            anchor: actorState.anchor ?? null,
            endExpression: actorState.emotion ?? 'neutral',
            wetness: actorState.wetness ?? 0,
            soapiness: actorState.soapiness ?? 0,
          },
        );
      }
    }

    // Paired actor interaction cue (Procedural Posture Adaptation + 2-Bone IK)
    if (beat.interaction && this.mountedRoom) {
      const roleA = this.actors.get(beat.interaction.roleA);
      const roleB = this.actors.get(beat.interaction.roleB);
      const anchor = this.mountedRoom.getAnchor(beat.interaction.anchor);
      if (roleA && roleB && anchor) {
        this.pairedInteraction.start({
          actorA: roleA,
          actorB: roleB,
          anchorPosition: anchor.position,
          anchorRotationY: anchor.rotationY,
          pace: beat.interaction.pace,
        });
      }
    } else if (this.pairedInteraction.isActive()) {
      this.pairedInteraction.stop();
      this.resetTier3Engines();
    }

    // Schedule micro-expression impulses
    for (const micro of beat.micros) {
      this.cutsceneRunner.scheduleCue(micro.delayMs, () => {
        this.expressionMixer.triggerMicro(micro.type, {
          intensity: micro.intensity,
          attackMs: micro.attackMs,
          holdMs: micro.holdMs,
          decayMs: micro.decayMs,
        });
      });
    }

    // Apply incremental propsPatch deltas
    if (beat.propsPatch.length > 0) {
      this.mountedRoom?.applyPropsPatch(beat.propsPatch);
      if (this.currentStageState) {
        this.currentStageState = this.stateStore.applyPropsPatch(
          this.currentStageState,
          beat.propsPatch,
        );
      }
    }

    // Apply v1.0 animated undressing cues (occlusion hide + optional dropped clothes prop)
    for (const undress of beat.undress) {
      const rig = this.actors.get(undress.actorId) ?? this.getActiveActor();
      const res = this.wardrobeManager.evaluateUndressProgress(
        undress.actorId,
        undress.slot,
        0.85,
        { dropProp: undress.dropProp },
      );
      if (rig) {
        this.wardrobeManager.applyToActor(rig, { keepClothedPrivacy: this.keepClothed });
      }
      if (res.dropPropOp) {
        this.mountedRoom?.applyPropsPatch([res.dropPropOp]);
        if (this.currentStageState) {
          this.currentStageState = this.stateStore.applyPropsPatch(
            this.currentStageState,
            [res.dropPropOp],
          );
        }
      }
      if (this.currentStageState) {
        this.currentStageState = this.stateStore.updateActor(
          this.currentStageState,
          undress.actorId,
          { visibleLayers: this.wardrobeManager.getVisibleLayers() },
        );
      }
    }

    if (beat.kind === 'dialogue' && beat.speaker) {
      this.activeSpeakerId = beat.speaker;
      const speakerRig = this.actors.get(beat.speaker);
      if (speakerRig) {
        this.activeActorId = speakerRig.actorId;
        this.poseController.ensureBound(speakerRig);
      }
    } else if (beat.camera?.targetActorId && this.actors.has(beat.camera.targetActorId)) {
      const targetRig = this.actors.get(beat.camera.targetActorId);
      if (targetRig) {
        this.activeActorId = targetRig.actorId;
        this.poseController.ensureBound(targetRig);
      }
    }

    // Drive ordered multi-action sequence from the beat text & emotion
    const beatEmotion = beat.actors[0]?.emotion;
    const beatText = beat.text ?? '';
    const interactionIds = inferContactInteractionsFromText(beatText);
    const shouldRelease = inferContactReleaseFromText(beatText);
    if (interactionIds.length > 0) {
      this.contactEngine.setInteractions(interactionIds, beatText);
      const kissSuffix = interactionIds.includes('kiss')
        ? ` target=${this.contactEngine.getKissTarget()}`
        : '';
      this.logAction('contact', `interactions=[${interactionIds.join(',')}]${kissSuffix}`);
    } else if (shouldRelease) {
      this.contactEngine.setInteractions([]);
      this.logAction('contact', 'released lingering contact interactions');
    } else {
      // Keep lingering interactions (e.g. caress, hug, kiss) held across dialogue beats;
      // drop transient ones (e.g. handshake, pat_head, stretch_leg, kick).
      this.contactEngine.retainLingeringOnly();
    }
    const actions = inferActionSequenceFromBeat(beat.text ?? '', beatEmotion);
    this.logAction(
      'beat',
      `kind=${beat.kind} actions=[${actions.join(' -> ')}] emotion=${beatEmotion ?? 'none'} dur=${beat.durationMs}ms text=${JSON.stringify((beat.text ?? '').slice(0, 90))}`,
    );
    const activeRig = this.getActiveActor();
    const otherRig = activeRig
      ? Array.from(this.actors.values()).find((a) => a !== activeRig) ?? null
      : null;
    const distToOther =
      activeRig && otherRig
        ? Math.hypot(
            otherRig.root.position.x - activeRig.root.position.x,
            otherRig.root.position.z - activeRig.root.position.z,
          )
        : Infinity;
    const minContactDist = this.contactEngine.getMinSeparationDistance() ?? 0.56;
    const isAlreadyClose = distToOther <= Math.max(0.56, minContactDist + 0.08);
    // Filter out `step_forward` when already standing right in front of the partner
    const resolvedActions = actions.map((a) =>
      a === 'step_forward' && isAlreadyClose ? 'neutral' : a,
    );

    // Infer Tier 3 body posture, spatial choreography, and object interaction from beat text
    const inferredPosture = inferBodyPostureFromText(beatText);
    if (inferredPosture && activeRig) {
      this.getPostureController(activeRig.actorId).setPosture(inferredPosture);
      this.logAction('posture', `${activeRig.actorId} -> ${inferredPosture}`);
    }

    const inferredSpatial = inferSpatialActionFromText(beatText);
    if (inferredSpatial === 'walk_toward' && isAlreadyClose) {
      this.spatialEngine.setAction(null);
      this.logAction('spatial', 'skipped walk_toward (already within contact range)');
    } else if (inferredSpatial && activeRig && otherRig) {
      this.spatialEngine.setAction(inferredSpatial, {
        stopDist: Math.max(0.56, minContactDist + 0.08),
      });
      this.logAction('spatial', `${activeRig.actorId} -> ${inferredSpatial}`);
    } else if (interactionIds.length > 0) {
      this.spatialEngine.setAction(null);
    }

    const inferredObject = inferObjectActionFromText(beatText);
    if (inferredObject && activeRig) {
      const obj = this.ensureActiveObjectForAction(inferredObject, activeRig);
      this.objectEngine.setAction(inferredObject, obj.id);
      this.logAction('object', `${activeRig.actorId} -> ${inferredObject} (${obj.id})`);
    } else if (shouldRelease || (interactionIds.length > 0 && !this.activeSceneObject?.heldBy)) {
      this.objectEngine.setAction(null);
    }
    const playedClip = activeRig
      ? this.motionPlayer.play(activeRig, resolvedActions[0], {
          text: beat.text ?? '',
          emotion: beatEmotion,
          durationSec: Math.max(1.2, beat.durationMs / 1000),
        })
      : false;
    if (playedClip) {
      this.logAction(
        'motion',
        `playing clip "${this.motionPlayer.getActiveClipName(activeRig!.actorId)}" on ${activeRig?.actorId}`,
      );
    } else {
      this.poseController.setActionPose(resolvedActions[0]);
    }
    if (actions.length > 1) {
      const sliceMs = Math.max(450, Math.floor(Math.max(900, beat.durationMs) / actions.length));
      for (let i = 1; i < actions.length; i += 1) {
        const nextPose = actions[i];
        this.cutsceneRunner.scheduleCue(i * sliceMs, () => {
          this.logAction('pose', `sequence step ${i + 1}/${actions.length} -> ${nextPose}`);
          const rig = this.getActiveActor();
          if (
            !(
              rig &&
              this.motionPlayer.play(rig, nextPose, {
                text: beat.text ?? '',
                emotion: beatEmotion,
                durationSec: Math.max(1.0, sliceMs / 1000),
              })
            )
          ) {
            this.poseController.setActionPose(nextPose);
          }
        });
      }
    }

    // Release the matching dialogue segment in custom_voice (dialogue-only, synced with beats)
    if (beat.kind === 'dialogue' && this.playbackMessageId) {
      const requestedIdx = beat.segmentIndex;
      const queuePos =
        typeof requestedIdx === 'number'
          ? this.pendingDialogueSegmentIndices.indexOf(requestedIdx)
          : -1;
      if (queuePos >= 0) {
        const [segIdx] = this.pendingDialogueSegmentIndices.splice(queuePos, 1);
        this.waitingForDialogueSegment = false;
        this.voiceBridge.playSegment(this.playbackMessageId, segIdx);
      } else if (this.pendingDialogueSegmentIndices.length > 0) {
        const segIdx = this.pendingDialogueSegmentIndices.shift()!;
        this.waitingForDialogueSegment = false;
        this.voiceBridge.playSegment(this.playbackMessageId, segIdx);
      } else {
        this.waitingForDialogueSegment = true;
      }
    }
  }

  private setPlaybackStatus(status: 'idle' | 'playing' | 'paused' | 'ended'): void {
    this.playbackStatus = status;
    const ratio =
      this.playbackDurationMs > 0 ? Math.min(1, this.playbackElapsedMs / this.playbackDurationMs) : 0;
    this.widget.setPlaybackState(status, status === 'ended' ? 1 : ratio);

    if (status === 'playing' && !this.playbackWakeHeld) {
      this.idleGuard.cancel();
      this.playbackWakeHeld = true;
      this.stage.wake();
    } else if (status !== 'playing' && this.playbackWakeHeld) {
      this.playbackWakeHeld = false;
      this.stage.sleep();
      this.idleGuard.arm();
    }
    if (status !== 'playing') {
      this.widget.setFadeBlack(false);
    }

    const sheet = this.cutsceneRunner.getSheet();
    this.bus.emit('limelight:playback-state', {
      messageId: this.playbackMessageId,
      status,
      currentTimeMs: this.playbackElapsedMs,
      durationMs: this.playbackDurationMs,
      sceneIndex: this.cutsceneRunner.getSceneIndex(),
      sceneCount: sheet?.scenes.length ?? 1,
    });
  }

  private onFrameUpdate(deltaSec: number, elapsedSec: number): boolean {
    const cameraMoving = this.cameraController.update(deltaSec);

    if (this.playbackStatus === 'playing') {
      this.cutsceneRunner.tickProgress();

      const actor = this.getActiveActor();
      this.motionPlayer.update(deltaSec);
      this.expressionMixer.update(deltaSec, actor);
      this.pairedInteraction.update(deltaSec);
      this.updateAllActorsBlinkingAndLookAt(elapsedSec);

      const partner = actor
        ? Array.from(this.actors.values()).find((a) => a !== actor) ?? null
        : null;
      const hasClip = actor ? this.motionPlayer.isPlayingClip(actor.actorId) : false;
      const hasContact = Boolean(actor && this.contactEngine.getActiveInteraction());
      const hasObjectAction = Boolean(actor && this.activeSceneObject && this.objectEngine.getActiveAction());
      const hasObjectHeld = Boolean(
        actor && this.activeSceneObject && this.activeSceneObject.heldBy === actor.actorId,
      );
      const hasSpatial = Boolean(actor && partner && this.spatialEngine.getAction());
      const actorPostureCtrl = actor ? this.getPostureController(actor.actorId) : null;
      const actorPostureActive = Boolean(
        actorPostureCtrl &&
          (actorPostureCtrl.getPosture() !== 'standing' ||
            actorPostureCtrl.getTransitionPhase() !== 'idle'),
      );

      // Base idle/breathing/speaking gestures when neither a mocap clip nor a non-standing posture owns the rig
      if (actor) {
        this.poseController.ensureBound(actor);
        const isSpeaking =
          this.activeSpeakerId === actor.actorId || this.currentRms > 0.04;
        if (this.currentRms > 0.01) {
          actor.setLipSync(this.currentRms);
        }
        if (!hasClip && !actorPostureActive) {
          this.poseController.update(elapsedSec, isSpeaking, this.currentRms, deltaSec);
        }
      }

      // Channel 1: Body posture (staggered kneel/sit/crouch/prone transitions & support-polygon floor grounding)
      if (actor && actorPostureCtrl && !hasClip && actorPostureActive) {
        const skipArms =
          hasContact ||
          hasObjectAction ||
          hasObjectHeld ||
          (hasSpatial && this.spatialEngine.getAction() === 'wave_at');
        const skipTorsoHead = hasContact || hasObjectAction;
        actorPostureCtrl.update(actor, deltaSec, { skipArms, skipTorsoHead });
      }

      // Channel 2: Spatial multi-character choreography (wave_at, look_at, turn_away, walk_toward, walk_away)
      if (actor && partner && hasSpatial) {
        const spatialAction = this.spatialEngine.getAction();
        if (spatialAction === 'walk_toward' && hasContact) {
          const minDist = this.contactEngine.getMinSeparationDistance();
          const liveDist = Math.hypot(
            partner.root.position.x - actor.root.position.x,
            partner.root.position.z - actor.root.position.z,
          );
          if (minDist !== null && liveDist <= Math.max(0.56, minDist + 0.08)) {
            this.spatialEngine.setAction(null);
          }
        }
        if (this.spatialEngine.getAction()) {
          this.spatialEngine.update(actor, partner, elapsedSec, deltaSec, {
            skipArms: hasContact || hasObjectAction || hasObjectHeld,
          });
        }
      }

      // Channel 3: Object interaction (outer-surface grasp, drinking tilt, surface-snapped placement, ball kick)
      if (actor && this.activeSceneObject && (hasObjectAction || hasObjectHeld)) {
        this.objectEngine.update(actor, this.activeSceneObject, deltaSec, {
          surfaces: this.deriveSupportSurfaces(),
        });
      }

      // Channel 4: Generalized analytical 2-bone IK contact interaction engine
      if (actor && hasContact) {
        // When executing a solo leg action (stretch_leg / kick), clear any walk/step pose
        // so both legs don't swing off the floor simultaneously.
        if (this.contactEngine.isSoloLegAction()) {
          this.poseController.setActionPose('neutral');
        }
        // Prevent any built-in `step_forward` / `walk` clip from stepping in place during close contact
        const clipName = this.motionPlayer.getActiveClipName(actor.actorId);
        if (clipName === 'step_forward' || clipName === 'walk') {
          const minDist = this.contactEngine.getMinSeparationDistance();
          if (partner && minDist !== null) {
            const liveDist = Math.hypot(
              partner.root.position.x - actor.root.position.x,
              partner.root.position.z - actor.root.position.z,
            );
            if (liveDist <= Math.max(0.56, minDist + 0.08)) {
              this.motionPlayer.stop(actor.actorId);
            }
          }
        }
        this.contactEngine.update(actor, partner, elapsedSec, deltaSec);
      }

      const presetSpring = this.stage.getPreset().secondaryPhysics;
      const presetId = this.stage.getPreset().id;
      // Keep actors from walking through each other or clipping into room walls/furniture
      this.enforceActorBoundsAndSeparation();
      const actorList = Array.from(this.actors.values());
      const exemptPairs: Array<[string, string]> =
        actor && partner && hasContact ? [[actor.actorId, partner.actorId]] : [];
      const obstacles = this.deriveStaticObstacles();
      this.collisionEngine.step(actorList, deltaSec, {
        obstacles,
        exemptActorPairs: exemptPairs,
        separateActors: true,
        applyRecoil: true,
      });
      for (const rig of actorList) {
        const rigPostureCtrl = this.postureControllers.get(rig.actorId);
        const rigPostureActive = Boolean(
          rigPostureCtrl &&
            (rigPostureCtrl.getPosture() !== 'standing' ||
              rigPostureCtrl.getTransitionPhase() !== 'idle'),
        );
        // Mandatory last-step self-collision rule: no action or IK solver may push arms through torso
        ProceduralPoseController.enforceTorsoSelfCollision(rig, {
          allowFullBodyOrientation: rigPostureActive,
        });
        // Standing foot-clamp only when BodyPostureController does not own floor grounding
        if (!rigPostureActive) {
          this.enforceFloorContact(rig);
        }
        // Keep secondary spring-bone physics only on the active actor under `balanced` to avoid CPU spikes
        const enableSprings = presetSpring && (presetId === 'high' || presetId === 'ultra' || rig === actor);
        rig.update?.(deltaSec, enableSprings);
      }
    }

    return cameraMoving || this.playbackStatus === 'playing';
  }

  private enforceActorBoundsAndSeparation(): void {
    const list = Array.from(this.actors.values());
    const interactionDist = this.contactEngine.getMinSeparationDistance();
    const minBodyDist =
      interactionDist !== null ? Math.min(0.56, Math.max(0.16, interactionDist - 0.02)) : 0.56;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i].root.position;
        const b = list[j].root.position;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dz);
        if (dist < minBodyDist) {
          const overlap = (minBodyDist - dist) * 0.5;
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;
        }
      }
      // Clamp inside walkable room floor (away from back wall & sofa)
      const p = list[i].root.position;
      p.x = Math.max(-1.75, Math.min(1.75, p.x));
      p.z = Math.max(-0.55, Math.min(1.35, p.z));
    }
  }

  /**
   * Ensures at least one foot maintains floor contact when an actor is stationary,
   * preventing floating/mid-air double-leg poses during stretches, kicks, or IK blends.
   */
  private enforceFloorContact(rig: ActorRig): void {
    const leftFoot = rig.bones.LeftFoot;
    const rightFoot = rig.bones.RightFoot;
    if (!leftFoot && !rightFoot) return;
    rig.root.updateMatrixWorld(true);
    const scale = Math.max(0.7, Math.min(1.4, rig.heightMeters / 1.7));
    const groundFootY = 0.05 * scale;
    const pos = new THREE.Vector3();
    let lowestY = Infinity;
    if (leftFoot) {
      leftFoot.getWorldPosition(pos);
      lowestY = Math.min(lowestY, pos.y);
    }
    if (rightFoot) {
      rightFoot.getWorldPosition(pos);
      lowestY = Math.min(lowestY, pos.y);
    }
    if (!Number.isFinite(lowestY)) return;
    const deltaY = groundFootY - lowestY;
    // Gently shift root vertically so the lowest foot stays planted on the floor (clamped safely)
    if (Math.abs(deltaY) > 0.004) {
      rig.root.position.y = Math.max(-0.22, Math.min(0.18, rig.root.position.y + deltaY * 0.65));
    }
  }

  private getPostureController(actorId: string): BodyPostureController {
    let ctrl = this.postureControllers.get(actorId);
    if (!ctrl) {
      ctrl = new BodyPostureController({ initialPosture: 'standing' });
      this.postureControllers.set(actorId, ctrl);
    }
    return ctrl;
  }

  private resetTier3Engines(resetPostures = false): void {
    this.contactEngine.reset();
    this.collisionEngine.reset();
    this.spatialEngine.setAction(null);
    this.objectEngine.setAction(null);
    this.activeSceneObject = null;
    if (resetPostures) {
      this.postureControllers.clear();
    }
  }

  /** Derives static AABB obstacle colliders from room furniture props. */
  private deriveStaticObstacles(): StaticBoxCollider[] {
    if (!this.mountedRoom) return [];
    const obstacles: StaticBoxCollider[] = [];
    this.mountedRoom.root.updateMatrixWorld(true);
    for (const child of this.mountedRoom.root.children) {
      if (!/^slot_(table|desk|counter|vanity|bed|seating_main$)/.test(child.name)) continue;
      const box = new THREE.Box3().setFromObject(child);
      if (!box.isEmpty()) {
        obstacles.push({ id: child.name, box });
      }
    }
    return obstacles;
  }

  /**
   * Derives horizontal SupportSurface bounds from mounted room furniture so
   * ObjectInteractionEngine grounds released props on tabletops instead of floating.
   */
  private deriveSupportSurfaces(): SupportSurface[] {
    if (!this.mountedRoom) return [];
    const surfaces: SupportSurface[] = [];
    this.mountedRoom.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const child of this.mountedRoom.root.children) {
      if (!/^slot_(table|desk|counter|vanity|bed|seating_main$)/.test(child.name)) continue;
      box.setFromObject(child);
      if (!box.isEmpty()) {
        surfaces.push({
          id: child.name,
          minX: box.min.x,
          maxX: box.max.x,
          minZ: box.min.z,
          maxZ: box.max.z,
          topY: box.max.y,
        });
      }
    }
    return surfaces;
  }

  private ensureActiveObjectForAction(action: ObjectActionId, actor: ActorRig): SceneObject {
    const desiredKind: SceneObjectKind =
      action === 'kick_ball' ? 'ball' : action === 'reach_object' ? 'phone' : 'cup';
    if (this.activeSceneObject && this.activeSceneObject.kind === desiredKind) {
      return this.activeSceneObject;
    }
    const scale = Math.max(0.7, Math.min(1.4, actor.heightMeters / 1.7));
    const fwd = new THREE.Vector3(Math.sin(actor.root.rotation.y), 0, Math.cos(actor.root.rotation.y));
    const surfaces = this.deriveSupportSurfaces();
    const radius = desiredKind === 'ball' ? 0.11 : desiredKind === 'cup' ? 0.042 : 0.045;
    const halfHeight = desiredKind === 'cup' ? 0.055 : radius;
    const pos = actor.root.position.clone().addScaledVector(fwd, 0.42 * scale);
    if (desiredKind === 'ball') {
      pos.y = radius;
    } else if (surfaces.length > 0) {
      pos.y = surfaces[0].topY + halfHeight;
    } else {
      pos.y = 0.72 * scale + halfHeight;
    }
    const obj: SceneObject = {
      id: `runtime_${desiredKind}`,
      kind: desiredKind,
      position: pos,
      velocity: new THREE.Vector3(),
      radius,
      halfHeight,
      quaternion: new THREE.Quaternion(),
      heldBy: null,
    };
    this.activeSceneObject = obj;
    return obj;
  }

  dispose(): void {
    this.clearVoicePlanWait();
    this.emitVoiceMode(false);
    this.unsubVoiceModeQuery?.();
    this.unsubVoiceModeQuery = null;
    this.createModal?.dispose();
    this.castModal?.dispose();
    this.referenceOverlay.dispose();
    this.referenceGallery.revokeObjectUrls();
    this.idleGuard.dispose();
    this.pairedInteraction.stop();
    this.resetTier3Engines(true);
    this.collisionEngine.dispose();
    this.motionPlayer.dispose();
    this.cutsceneRunner.dispose();
    this.voiceBridge.dispose();
    if (this.mountedRoom) {
      this.mountedRoom.dispose();
      this.mountedRoom = null;
    }
    for (const actor of this.actors.values()) {
      actor.dispose();
    }
    this.actors.clear();
    this.cameraController.dispose();
    this.stage.dispose();
    this.widget.dispose();
    this.bus.dispose();
  }
}
