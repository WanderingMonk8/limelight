import type { ShadingStyle } from '../stage/toonShading';
import {
  GRAPHICS_PRESETS,
  type CameraControlMode,
  type CameraFramingPreset,
  type GraphicsPresetId,
  type LlmConnectionOption,
  type PlaybackTriggerMode,
  type SavedCameraAngle,
  type StagePerformanceStats,
  type WidgetDisplayMode,
} from '../types/stage';

export interface PlaybackWidgetCallbacks {
  onPlayPause: () => void;
  onReloadLastMessage?: () => void;
  onSeek: (ratio: number) => void;
  onToggleAudio: () => void;
  onToggleDisplayMode: () => void;
  onResumeAutoCamera: () => void;
  onSelectCameraPreset: (preset: CameraFramingPreset) => void;
  onSelectSavedAngle: (id: string) => void;
  onSaveAngle: () => void;
  onTogglePinCamera: () => void;
  onRedirect: () => void;
  onEditCast?: () => void;
  onCreateCharacter?: () => void;
  onUploadGlb: (file: File) => void;
  onSnapshot: () => void;
  onTogglePrivacy: () => void;
  onSelectGraphicsPreset: (preset: GraphicsPresetId) => void;
  onSelectPlaybackTrigger?: (mode: PlaybackTriggerMode) => void;
  onSelectShadingStyle?: (style: ShadingStyle) => void;
  onSelectMessageLlm?: (connectionId: string) => void;
  onSelectImageLlm?: (connectionId: string) => void;
  onImportVrma?: (actionName: string, file: File) => void;
  onSetMotionSidecarUrl?: (url: string) => void;
  onToggleHud: () => void;
  onSelectScene?: (index: number) => void;
}

const CAMERA_PRESET_LABELS: Array<[CameraFramingPreset, string]> = [
  ['wide', 'Wide'],
  ['medium_two_shot', 'Medium'],
  ['closeup', 'Close-up'],
  ['over_shoulder', 'OTS'],
  ['low_angle', 'Low'],
  ['high_angle', 'High'],
];

/**
 * Slim, minimal playback widget (PRD Section 4):
 * - Resting state: centered Play Scene button (+ chapter pills only on multi-scene).
 * - Active slim bottom bar (5 controls, auto-hides after 1.5s).
 * - Contextual top pill visible only in Free Movement (`Auto Camera: Paused · Resume`).
 * - Overflow (`⋯`) menu for Camera, Scene & Cast, Graphics, and Performance HUD.
 */
export class PlaybackWidget {
  readonly root: HTMLDivElement;
  readonly stageHost: HTMLDivElement;

  private readonly dockedParent: HTMLElement;
  private readonly dockedPlaceholder: HTMLDivElement;
  private readonly dragBar: HTMLDivElement;
  private readonly resizeHandle: HTMLDivElement;
  private readonly callbacks: PlaybackWidgetCallbacks;
  private readonly restOverlay: HTMLDivElement;
  private readonly chaptersEl: HTMLDivElement;
  private readonly cameraPill: HTMLButtonElement;
  private readonly bottomBar: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly reloadBtn: HTMLButtonElement;
  private readonly progressFill: HTMLDivElement;
  private readonly progressTrack: HTMLDivElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly expandBtn: HTMLButtonElement;
  private readonly overflowBtn: HTMLButtonElement;
  private readonly menu: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly fadeEl: HTMLDivElement;
  private readonly fileInput: HTMLInputElement;

  private autoHideTimer: number | null = null;
  private menuOpen = false;
  private hudVisible = false;
  private isPlaying = false;
  private isEnded = false;
  private keepClothed = false;
  private cameraPinned = false;
  private displayMode: WidgetDisplayMode = 'docked';
  private activeGraphicsPreset: GraphicsPresetId = 'balanced';
  private activePlaybackTrigger: PlaybackTriggerMode = 'manual';
  private activeShadingStyle: ShadingStyle = 'pbr';
  private llmConnections: LlmConnectionOption[] = [];
  private activeMessageLlmId = '';
  private activeImageLlmId = '';
  private motionClips: string[] = [];
  private motionSidecarUrl = '';
  private activeCameraPreset: CameraFramingPreset | null = 'medium_two_shot';
  private savedAngles: SavedCameraAngle[] = [];

  constructor(container: HTMLElement, callbacks: PlaybackWidgetCallbacks) {
    this.dockedParent = container;
    this.callbacks = callbacks;

    this.dockedPlaceholder = document.createElement('div');
    this.dockedPlaceholder.className = 'limelight-popout-placeholder';
    this.dockedPlaceholder.style.cssText =
      'display:none;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;height:100%;min-height:180px;border-radius:10px;border:1px dashed rgba(255,255,255,0.2);background:rgba(15,19,30,0.45);color:#cbd5e1;font-size:13px;text-align:center;padding:16px;box-sizing:border-box;';
    const phText = document.createElement('div');
    phText.textContent = 'Limelight is popped out';
    const dockBtn = document.createElement('button');
    dockBtn.type = 'button';
    dockBtn.className = 'limelight-chip is-active';
    dockBtn.textContent = 'Dock Back Here';
    dockBtn.addEventListener('click', () => this.callbacks.onToggleDisplayMode());
    this.dockedPlaceholder.append(phText, dockBtn);
    container.appendChild(this.dockedPlaceholder);

    this.root = document.createElement('div');
    this.root.className = 'limelight-root';

    this.stageHost = document.createElement('div');
    this.stageHost.className = 'limelight-stage-host';
    this.root.appendChild(this.stageHost);

    // Fade overlay
    this.fadeEl = document.createElement('div');
    this.fadeEl.className = 'limelight-fade';
    this.root.appendChild(this.fadeEl);

    // Draggable title bar (visible only in floating mode so camera drag stays decoupled)
    this.dragBar = document.createElement('div');
    this.dragBar.className = 'limelight-drag-bar';
    this.dragBar.style.cssText =
      'display:none;position:absolute;top:0;left:0;right:0;height:32px;padding:0 10px;align-items:center;justify-content:space-between;gap:8px;background:rgba(15,19,30,0.92);border-bottom:1px solid rgba(255,255,255,0.16);color:#eef1f7;font-size:12px;font-weight:600;cursor:grab;z-index:50;touch-action:none;user-select:none;box-sizing:border-box;';
    const dragTitle = document.createElement('span');
    dragTitle.textContent = '⋮⋮  Limelight (Drag to move)';
    const dragActions = document.createElement('div');
    dragActions.className = 'limelight-drag-actions';
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'limelight-drag-action-btn';
    fsBtn.textContent = 'Fullscreen';
    fsBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    fsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onToggleDisplayMode();
    });
    const dockNowBtn = document.createElement('button');
    dockNowBtn.type = 'button';
    dockNowBtn.className = 'limelight-drag-action-btn';
    dockNowBtn.textContent = 'Dock';
    dockNowBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    dockNowBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setDisplayMode('docked');
    });
    dragActions.append(fsBtn, dockNowBtn);
    this.dragBar.append(dragTitle, dragActions);
    this.installWindowDrag(this.dragBar);
    this.root.appendChild(this.dragBar);

    // Corner resize handle (visible only in floating mode)
    this.resizeHandle = document.createElement('div');
    this.resizeHandle.className = 'limelight-resize-handle';
    this.resizeHandle.title = 'Drag to resize';
    this.resizeHandle.textContent = '◢';
    this.resizeHandle.style.cssText =
      'display:none;position:absolute;right:2px;bottom:2px;width:22px;height:22px;align-items:flex-end;justify-content:flex-end;color:#e2e8f0;font-size:13px;line-height:1;cursor:nwse-resize;z-index:55;touch-action:none;user-select:none;padding:2px;box-sizing:border-box;';
    this.installWindowResize(this.resizeHandle);
    this.root.appendChild(this.resizeHandle);

    // Resting Play Scene overlay
    this.restOverlay = document.createElement('div');
    this.restOverlay.className = 'limelight-rest-overlay';
    const heroBtn = document.createElement('button');
    heroBtn.type = 'button';
    heroBtn.className = 'limelight-play-hero';
    heroBtn.innerHTML = '<span>▶</span><span>Play Scene</span>';
    heroBtn.addEventListener('click', () => this.callbacks.onPlayPause());
    this.restOverlay.appendChild(heroBtn);
    this.root.appendChild(this.restOverlay);

    // Top bar (chapter pills + Free Movement pill)
    const topBar = document.createElement('div');
    topBar.className = 'limelight-top-bar';

    this.chaptersEl = document.createElement('div');
    this.chaptersEl.className = 'limelight-chapters';
    topBar.appendChild(this.chaptersEl);

    this.cameraPill = document.createElement('button');
    this.cameraPill.type = 'button';
    this.cameraPill.className = 'limelight-camera-pill is-hidden';
    this.cameraPill.innerHTML = 'Auto Camera: Paused · <strong>Resume</strong>';
    this.cameraPill.addEventListener('click', () => this.callbacks.onResumeAutoCamera());
    topBar.appendChild(this.cameraPill);

    this.root.appendChild(topBar);

    // Optional Performance HUD
    this.hud = document.createElement('div');
    this.hud.className = 'limelight-hud is-hidden';
    this.root.appendChild(this.hud);

    // Hidden GLB / VRM file picker
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.glb,.gltf,.vrm';
    this.fileInput.style.display = 'none';
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      if (file) {
        this.callbacks.onUploadGlb(file);
        this.fileInput.value = '';
      }
    });
    this.root.appendChild(this.fileInput);

    // Slim 5-control bottom bar
    this.bottomBar = document.createElement('div');
    this.bottomBar.className = 'limelight-bottom-bar';

    this.playBtn = this.makeIconBtn('▶', 'Play / Pause');
    this.playBtn.addEventListener('click', () => this.callbacks.onPlayPause());

    this.reloadBtn = this.makeIconBtn('⟳', 'Reload last message & run full pipeline');
    this.reloadBtn.addEventListener('click', () => this.callbacks.onReloadLastMessage?.());

    const progressWrap = document.createElement('div');
    progressWrap.className = 'limelight-progress-wrap';
    this.progressTrack = document.createElement('div');
    this.progressTrack.className = 'limelight-progress-track';
    this.progressFill = document.createElement('div');
    this.progressFill.className = 'limelight-progress-fill';
    this.progressTrack.appendChild(this.progressFill);
    progressWrap.appendChild(this.progressTrack);
    progressWrap.addEventListener('click', (e) => {
      const rect = this.progressTrack.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      this.callbacks.onSeek(ratio);
    });

    this.audioBtn = this.makeIconBtn('🔊', 'Toggle Audio / Silent');
    this.audioBtn.addEventListener('click', () => this.callbacks.onToggleAudio());

    this.expandBtn = this.makeIconBtn('⤢', 'Expand / Pop-out');
    this.expandBtn.addEventListener('click', () => this.callbacks.onToggleDisplayMode());

    this.overflowBtn = this.makeIconBtn('⋯', 'More options');
    this.overflowBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setMenuOpen(!this.menuOpen);
    });

    this.bottomBar.append(
      this.playBtn,
      this.reloadBtn,
      progressWrap,
      this.audioBtn,
      this.expandBtn,
      this.overflowBtn,
    );
    this.root.appendChild(this.bottomBar);

    // Overflow menu
    this.menu = document.createElement('div');
    this.menu.className = 'limelight-menu is-hidden';
    this.menu.addEventListener('click', (e) => e.stopPropagation());
    this.root.appendChild(this.menu);
    this.renderMenu();

    // Pointer activity wakes auto-hidden bottom bar
    const revealBar = () => this.revealBottomBar();
    this.root.addEventListener('pointermove', revealBar);
    this.root.addEventListener('pointerdown', revealBar);
    this.root.addEventListener('click', () => {
      if (this.menuOpen) this.setMenuOpen(false);
    });

    // Drag & drop `.glb` directly onto the stage
    this.root.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.root.classList.add('is-dragover');
    });
    this.root.addEventListener('dragleave', () => {
      this.root.classList.remove('is-dragover');
    });
    this.root.addEventListener('drop', (e) => {
      e.preventDefault();
      this.root.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file && /\.vrma$/i.test(file.name) && this.callbacks.onImportVrma) {
        const actionName = file.name.replace(/\.vrma$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'custom';
        this.callbacks.onImportVrma(actionName, file);
      } else if (file && /\.(glb|gltf|vrm)$/i.test(file.name)) {
        this.callbacks.onUploadGlb(file);
      }
    });

    container.appendChild(this.root);
  }

  setPlaybackState(status: 'idle' | 'playing' | 'paused' | 'ended', progressRatio = 0): void {
    this.isPlaying = status === 'playing';
    this.isEnded = status === 'ended';

    this.restOverlay.classList.toggle('is-hidden', status === 'playing' || status === 'paused');
    this.playBtn.textContent = this.isPlaying ? '⏸' : this.isEnded ? '↻' : '▶';
    this.playBtn.title = this.isPlaying ? 'Pause' : this.isEnded ? 'Replay' : 'Play';
    this.progressFill.style.width = `${Math.max(0, Math.min(100, progressRatio * 100))}%`;

    if (this.isPlaying) {
      this.scheduleAutoHide();
    } else {
      this.clearAutoHide();
      this.bottomBar.classList.remove('is-autohidden');
    }
  }

  setProgressTicks(ratios: number[]): void {
    this.progressTrack.querySelectorAll('.limelight-progress-tick').forEach((n) => n.remove());
    for (const r of ratios) {
      if (r <= 0 || r >= 1) continue;
      const tick = document.createElement('span');
      tick.className = 'limelight-progress-tick';
      tick.style.left = `${r * 100}%`;
      this.progressTrack.appendChild(tick);
    }
  }

  setChapters(labels: string[], activeIndex: number): void {
    this.chaptersEl.innerHTML = '';
    if (labels.length <= 1) return; // Shown *only* on multi-scene messages
    labels.forEach((label, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `limelight-chip${idx === activeIndex ? ' is-active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => this.callbacks.onSelectScene?.(idx));
      this.chaptersEl.appendChild(btn);
    });
  }

  setMuted(muted: boolean): void {
    this.audioBtn.textContent = muted ? '🔇' : '🔊';
    this.audioBtn.classList.toggle('is-active', muted);
  }

  setDisplayMode(mode: WidgetDisplayMode): void {
    this.displayMode = mode;
    this.root.classList.toggle('is-floating', mode === 'floating');
    this.root.classList.toggle('is-fullscreen', mode === 'fullscreen');
    this.expandBtn.textContent = mode === 'fullscreen' ? '⤡' : mode === 'floating' ? '⛶' : '⤢';
    this.expandBtn.title = `Display mode: ${mode}`;

    const isFloating = mode === 'floating';
    this.dragBar.style.display = isFloating ? 'flex' : 'none';
    this.resizeHandle.style.display = isFloating ? 'flex' : 'none';

    // Reparent to document.body when popped out so drawer transforms/overflow never clip it
    if (mode === 'docked') {
      this.root.style.left = '';
      this.root.style.top = '';
      this.root.style.right = '';
      this.root.style.bottom = '';
      this.root.style.width = '';
      this.root.style.height = '';
      this.dockedPlaceholder.style.display = 'none';
      if (this.root.parentElement !== this.dockedParent) {
        this.dockedParent.appendChild(this.root);
      }
    } else if (typeof document !== 'undefined') {
      if (mode === 'fullscreen') {
        this.root.style.left = '';
        this.root.style.top = '';
        this.root.style.right = '';
        this.root.style.bottom = '';
        this.root.style.width = '';
        this.root.style.height = '';
      }
      this.dockedPlaceholder.style.display = 'flex';
      if (this.root.parentElement !== document.body) {
        document.body.appendChild(this.root);
      }
    }
  }

  private installWindowDrag(handle: HTMLElement): void {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (this.displayMode !== 'floating' || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      dragging = true;
      const rect = this.root.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      this.root.style.left = `${origLeft}px`;
      this.root.style.top = `${origTop}px`;
      this.root.style.right = 'auto';
      this.root.style.bottom = 'auto';
      handle.setPointerCapture?.(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      e.stopPropagation();
      const maxLeft = Math.max(0, window.innerWidth - 120);
      const maxTop = Math.max(0, window.innerHeight - 40);
      const nextLeft = Math.max(0, Math.min(maxLeft, origLeft + (e.clientX - startX)));
      const nextTop = Math.max(0, Math.min(maxTop, origTop + (e.clientY - startY)));
      this.root.style.left = `${nextLeft}px`;
      this.root.style.top = `${nextTop}px`;
    });

    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      e.stopPropagation();
      dragging = false;
      handle.releasePointerCapture?.(e.pointerId);
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }

  private installWindowResize(handle: HTMLElement): void {
    let resizing = false;
    let startX = 0;
    let startY = 0;
    let origWidth = 0;
    let origHeight = 0;

    handle.addEventListener('pointerdown', (e) => {
      if (this.displayMode !== 'floating' || e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      resizing = true;
      const rect = this.root.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origWidth = rect.width;
      origHeight = rect.height;
      this.root.style.left = `${rect.left}px`;
      this.root.style.top = `${rect.top}px`;
      this.root.style.right = 'auto';
      this.root.style.bottom = 'auto';
      handle.setPointerCapture?.(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
      if (!resizing) return;
      e.stopPropagation();
      const maxW = Math.max(320, window.innerWidth - 16);
      const maxH = Math.max(220, window.innerHeight - 16);
      const nextW = Math.max(320, Math.min(maxW, origWidth + (e.clientX - startX)));
      const nextH = Math.max(220, Math.min(maxH, origHeight + (e.clientY - startY)));
      this.root.style.width = `${nextW}px`;
      this.root.style.height = `${nextH}px`;
    });

    const endResize = (e: PointerEvent) => {
      if (!resizing) return;
      e.stopPropagation();
      resizing = false;
      handle.releasePointerCapture?.(e.pointerId);
    };
    handle.addEventListener('pointerup', endResize);
    handle.addEventListener('pointercancel', endResize);
  }

  getDisplayMode(): WidgetDisplayMode {
    return this.displayMode;
  }

  setCameraState(
    mode: CameraControlMode,
    preset: CameraFramingPreset | null,
    pinned: boolean,
    savedAngles?: SavedCameraAngle[],
  ): void {
    this.cameraPill.classList.toggle('is-hidden', mode !== 'free');
    this.activeCameraPreset = preset;
    this.cameraPinned = pinned;
    if (savedAngles) this.savedAngles = savedAngles;
    if (this.menuOpen) this.renderMenu();
  }

  setGraphicsPreset(preset: GraphicsPresetId): void {
    this.activeGraphicsPreset = preset;
    if (this.menuOpen) this.renderMenu();
  }

  setPlaybackTrigger(mode: PlaybackTriggerMode): void {
    this.activePlaybackTrigger = mode;
    if (this.menuOpen) this.renderMenu();
  }

  setShadingStyle(style: ShadingStyle): void {
    this.activeShadingStyle = style;
    if (this.menuOpen) this.renderMenu();
  }

  setLlmConnections(
    options: LlmConnectionOption[],
    selected?: { messageLlmConnectionId?: string; imageLlmConnectionId?: string },
  ): void {
    this.llmConnections = [...options];
    if (selected?.messageLlmConnectionId !== undefined) {
      this.activeMessageLlmId = selected.messageLlmConnectionId;
    }
    if (selected?.imageLlmConnectionId !== undefined) {
      this.activeImageLlmId = selected.imageLlmConnectionId;
    }
    if (this.menuOpen) this.renderMenu();
  }

  setPrivacyKeepClothed(keepClothed: boolean): void {
    this.keepClothed = keepClothed;
    if (this.menuOpen) this.renderMenu();
  }

  setHudVisible(visible: boolean): void {
    this.hudVisible = visible;
    this.hud.classList.toggle('is-hidden', !visible);
    if (this.menuOpen) this.renderMenu();
  }

  isHudVisible(): boolean {
    return this.hudVisible;
  }

  updateStats(stats: StagePerformanceStats): void {
    if (!this.hudVisible) return;
    const stateLabel = stats.isSleeping ? 'SLEEP (0 GPU)' : `${stats.fps} fps`;
    this.hud.textContent = [
      `State: ${stateLabel} · ${stats.preset.toUpperCase()}`,
      `Calls: ${stats.drawCalls} · Tris: ${stats.triangles.toLocaleString()}`,
      `Geos: ${stats.geometries} · Tex: ${stats.textures}`,
    ].join('\n');
  }

  setFadeBlack(black: boolean): void {
    this.fadeEl.classList.toggle('is-black', black);
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen = open;
    this.menu.classList.toggle('is-hidden', !open);
    this.overflowBtn.classList.toggle('is-active', open);
    if (open) {
      this.clearAutoHide();
      this.bottomBar.classList.remove('is-autohidden');
      this.renderMenu();
    } else if (this.isPlaying) {
      this.scheduleAutoHide();
    }
  }

  private revealBottomBar(): void {
    this.bottomBar.classList.remove('is-autohidden');
    if (this.isPlaying && !this.menuOpen) {
      this.scheduleAutoHide();
    }
  }

  private scheduleAutoHide(): void {
    this.clearAutoHide();
    this.autoHideTimer = window.setTimeout(() => {
      if (this.isPlaying && !this.menuOpen) {
        this.bottomBar.classList.add('is-autohidden');
      }
    }, 1500);
  }

  private clearAutoHide(): void {
    if (this.autoHideTimer !== null) {
      window.clearTimeout(this.autoHideTimer);
      this.autoHideTimer = null;
    }
  }

  private makeIconBtn(label: string, title: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'limelight-icon-btn';
    btn.textContent = label;
    btn.title = title;
    return btn;
  }

  setMotionLibraryState(clips: string[], sidecarUrl?: string): void {
    this.motionClips = [...clips];
    if (sidecarUrl !== undefined) this.motionSidecarUrl = sidecarUrl;
    if (this.menuOpen) this.renderMenu();
  }

  private renderMenu(): void {
    this.menu.innerHTML = '';

    // Camera section
    const camSec = this.makeMenuSection('Camera');
    const camGrid = document.createElement('div');
    camGrid.className = 'limelight-menu-grid';
    for (const [preset, label] of CAMERA_PRESET_LABELS) {
      const btn = this.makeMenuItem(label, this.activeCameraPreset === preset);
      btn.addEventListener('click', () => this.callbacks.onSelectCameraPreset(preset));
      camGrid.appendChild(btn);
    }
    camSec.appendChild(camGrid);

    const pinBtn = this.makeMenuItem(`Pin Camera`, this.cameraPinned, this.cameraPinned ? 'Pinned' : 'Off');
    pinBtn.addEventListener('click', () => this.callbacks.onTogglePinCamera());
    camSec.appendChild(pinBtn);

    const saveBtn = this.makeMenuItem('Save Current Angle', false, '+');
    saveBtn.addEventListener('click', () => this.callbacks.onSaveAngle());
    camSec.appendChild(saveBtn);

    for (const angle of this.savedAngles) {
      const angleBtn = this.makeMenuItem(`Saved: ${angle.label}`, false, '↗');
      angleBtn.addEventListener('click', () => this.callbacks.onSelectSavedAngle(angle.id));
      camSec.appendChild(angleBtn);
    }
    this.menu.appendChild(camSec);

    // Scene & Cast section
    const sceneSec = this.makeMenuSection('Scene & Cast');
    if (this.callbacks.onCreateCharacter) {
      const addCharBtn = this.makeMenuItem('+ New Character', false, '👤');
      addCharBtn.addEventListener('click', () => {
        this.setMenuOpen(false);
        this.callbacks.onCreateCharacter?.();
      });
      sceneSec.appendChild(addCharBtn);
    }
    if (this.callbacks.onEditCast) {
      const castBtn = this.makeMenuItem('Edit Cast (Quick Cast)', false, '🎭');
      castBtn.addEventListener('click', () => {
        this.setMenuOpen(false);
        this.callbacks.onEditCast?.();
      });
      sceneSec.appendChild(castBtn);
    }
    const uploadBtn = this.makeMenuItem('Load Custom .glb / .vrm', false, '📂');
    uploadBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.fileInput.click();
    });
    const redirectBtn = this.makeMenuItem('Re-direct Scene', false, '↻');
    redirectBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onRedirect();
    });
    const snapBtn = this.makeMenuItem('Snapshot (PNG)', false, '📷');
    snapBtn.addEventListener('click', () => {
      this.setMenuOpen(false);
      this.callbacks.onSnapshot();
    });
    const privacyBtn = this.makeMenuItem(
      'Privacy / Keep Clothed',
      this.keepClothed,
      this.keepClothed ? 'On' : 'Off',
    );
    privacyBtn.addEventListener('click', () => this.callbacks.onTogglePrivacy());
    sceneSec.append(uploadBtn, redirectBtn, snapBtn, privacyBtn);
    this.menu.appendChild(sceneSec);

    // Graphics & Advanced section
    const gfxSec = this.makeMenuSection('Graphics & Advanced');
    const gfxGrid = document.createElement('div');
    gfxGrid.className = 'limelight-menu-grid';
    (Object.keys(GRAPHICS_PRESETS) as GraphicsPresetId[]).forEach((presetId) => {
      const btn = this.makeMenuItem(
        GRAPHICS_PRESETS[presetId].label.split(' ')[0],
        this.activeGraphicsPreset === presetId,
      );
      btn.addEventListener('click', () => this.callbacks.onSelectGraphicsPreset(presetId));
      gfxGrid.appendChild(btn);
    });
    gfxSec.appendChild(gfxGrid);

    const hudBtn = this.makeMenuItem(
      'Performance HUD',
      this.hudVisible,
      this.hudVisible ? 'On' : 'Off',
    );
    hudBtn.addEventListener('click', () => this.callbacks.onToggleHud());
    gfxSec.appendChild(hudBtn);

    if (this.callbacks.onSelectPlaybackTrigger) {
      const trigTitle = document.createElement('div');
      trigTitle.className = 'limelight-menu-title';
      trigTitle.style.marginTop = '8px';
      trigTitle.textContent = 'Playback Trigger';
      gfxSec.appendChild(trigTitle);

      const trigGrid = document.createElement('div');
      trigGrid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px;';
      const modes: Array<[PlaybackTriggerMode, string]> = [
        ['manual', 'Manual'],
        ['auto', 'Auto'],
        ['snapshot', 'Snap'],
      ];
      for (const [m, label] of modes) {
        const btn = this.makeMenuItem(label, this.activePlaybackTrigger === m);
        btn.style.justifyContent = 'center';
        btn.addEventListener('click', () => this.callbacks.onSelectPlaybackTrigger?.(m));
        trigGrid.appendChild(btn);
      }
      gfxSec.appendChild(trigGrid);
    }

    if (this.callbacks.onSelectShadingStyle) {
      const shadeTitle = document.createElement('div');
      shadeTitle.className = 'limelight-menu-title';
      shadeTitle.style.marginTop = '8px';
      shadeTitle.textContent = 'Shading Style';
      gfxSec.appendChild(shadeTitle);

      const shadeGrid = document.createElement('div');
      shadeGrid.className = 'limelight-menu-grid';
      const styles: Array<[ShadingStyle, string]> = [
        ['pbr', 'PBR'],
        ['toon', 'Anime Toon'],
      ];
      for (const [st, label] of styles) {
        const btn = this.makeMenuItem(label, this.activeShadingStyle === st);
        btn.style.justifyContent = 'center';
        btn.addEventListener('click', () => this.callbacks.onSelectShadingStyle?.(st));
        shadeGrid.appendChild(btn);
      }
      gfxSec.appendChild(shadeGrid);
    }

    if (this.callbacks.onSelectMessageLlm || this.callbacks.onSelectImageLlm) {
      const llmSec = this.makeMenuSection('LLM Connections');
      const makeConnSelect = (
        label: string,
        selectedId: string,
        visionOnlyHint: boolean,
        onChange: (id: string) => void,
      ) => {
        const wrap = document.createElement('label');
        wrap.style.cssText = 'display:block;margin-bottom:6px;';
        const txt = document.createElement('span');
        txt.style.cssText = 'display:block;font-size:10px;color:#9aa6be;margin-bottom:2px;';
        txt.textContent = label;
        const sel = document.createElement('select');
        sel.style.cssText =
          'width:100%;padding:5px 6px;border-radius:6px;border:1px solid rgba(255,255,255,0.14);background:#0f1320;color:#eef1f7;font-size:11px;';
        sel.addEventListener('click', (e) => e.stopPropagation());
        sel.addEventListener('pointerdown', (e) => e.stopPropagation());

        const defOpt = document.createElement('option');
        defOpt.value = '';
        defOpt.textContent = 'Host Default (Auto)';
        defOpt.selected = selectedId === '';
        sel.appendChild(defOpt);

        for (const conn of this.llmConnections) {
          const o = document.createElement('option');
          o.value = conn.id;
          const badge = visionOnlyHint && conn.supportsVision ? ' [Vision]' : '';
          o.textContent = `${conn.label}${badge}`;
          o.selected = conn.id === selectedId;
          sel.appendChild(o);
        }

        if (selectedId && !this.llmConnections.some((c) => c.id === selectedId)) {
          const custom = document.createElement('option');
          custom.value = selectedId;
          custom.textContent = selectedId;
          custom.selected = true;
          sel.appendChild(custom);
        }

        sel.addEventListener('change', () => onChange(sel.value));
        wrap.append(txt, sel);
        return wrap;
      };

      if (this.callbacks.onSelectMessageLlm) {
        llmSec.appendChild(
          makeConnSelect('Message Parsing LLM', this.activeMessageLlmId, false, (id) => {
            this.activeMessageLlmId = id;
            this.callbacks.onSelectMessageLlm?.(id);
          }),
        );
      }
      if (this.callbacks.onSelectImageLlm) {
        llmSec.appendChild(
          makeConnSelect('Image / Reference LLM', this.activeImageLlmId, true, (id) => {
            this.activeImageLlmId = id;
            this.callbacks.onSelectImageLlm?.(id);
          }),
        );
      }
      this.menu.appendChild(llmSec);
    }

    if (this.callbacks.onImportVrma || this.callbacks.onSetMotionSidecarUrl) {
      const motionSec = this.makeMenuSection('Motion (.vrma & Sidecar)');
      const countInfo = document.createElement('div');
      countInfo.style.fontSize = '11px';
      countInfo.style.opacity = '0.78';
      countInfo.style.padding = '2px 8px 6px';
      countInfo.textContent =
        this.motionClips.length > 0
          ? `Clips (${this.motionClips.length}): ${this.motionClips.slice(0, 6).join(', ')}${this.motionClips.length > 6 ? '…' : ''}`
          : 'No .vrma clips loaded yet (drop a .vrma file onto stage or import below).';
      motionSec.appendChild(countInfo);

      if (this.callbacks.onImportVrma) {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.gap = '4px';
        row.style.padding = '0 8px 6px';

        const actionInput = document.createElement('input');
        actionInput.type = 'text';
        actionInput.placeholder = 'action (e.g. wave)';
        actionInput.style.flex = '1';
        actionInput.style.minWidth = '0';
        actionInput.style.padding = '3px 6px';
        actionInput.style.fontSize = '11px';
        actionInput.style.borderRadius = '4px';
        actionInput.style.border = '1px solid rgba(255,255,255,0.2)';
        actionInput.style.background = 'rgba(0,0,0,0.35)';
        actionInput.style.color = '#fff';

        const vrmaInput = document.createElement('input');
        vrmaInput.type = 'file';
        vrmaInput.accept = '.vrma';
        vrmaInput.style.display = 'none';
        vrmaInput.addEventListener('change', () => {
          const f = vrmaInput.files?.[0];
          if (f) {
            const name =
              actionInput.value.trim() ||
              f.name.replace(/\.vrma$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() ||
              'custom';
            this.callbacks.onImportVrma?.(name, f);
            vrmaInput.value = '';
          }
        });

        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'limelight-menu-item';
        importBtn.style.width = 'auto';
        importBtn.style.padding = '3px 8px';
        importBtn.textContent = 'Import .vrma';
        importBtn.addEventListener('click', () => vrmaInput.click());

        row.append(actionInput, importBtn, vrmaInput);
        motionSec.appendChild(row);
      }

      if (this.callbacks.onSetMotionSidecarUrl) {
        const label = document.createElement('div');
        label.style.fontSize = '11px';
        label.style.opacity = '0.78';
        label.style.padding = '2px 8px';
        label.textContent = 'Text-to-Motion Sidecar URL';
        motionSec.appendChild(label);

        const urlInput = document.createElement('input');
        urlInput.type = 'text';
        urlInput.value = this.motionSidecarUrl;
        urlInput.placeholder = 'http://127.0.0.1:8787/generate';
        urlInput.style.width = 'calc(100% - 16px)';
        urlInput.style.margin = '2px 8px 6px';
        urlInput.style.padding = '3px 6px';
        urlInput.style.fontSize = '11px';
        urlInput.style.borderRadius = '4px';
        urlInput.style.border = '1px solid rgba(255,255,255,0.2)';
        urlInput.style.background = 'rgba(0,0,0,0.35)';
        urlInput.style.color = '#fff';
        const commitUrl = () => {
          this.motionSidecarUrl = urlInput.value.trim();
          this.callbacks.onSetMotionSidecarUrl?.(this.motionSidecarUrl);
        };
        urlInput.addEventListener('change', commitUrl);
        urlInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            commitUrl();
            urlInput.blur();
          }
        });
        motionSec.appendChild(urlInput);
      }

      this.menu.appendChild(motionSec);
    }

    this.menu.appendChild(gfxSec);
  }

  private makeMenuSection(title: string): HTMLDivElement {
    const sec = document.createElement('div');
    sec.className = 'limelight-menu-section';
    const heading = document.createElement('div');
    heading.className = 'limelight-menu-title';
    heading.textContent = title;
    sec.appendChild(heading);
    return sec;
  }

  private makeMenuItem(label: string, active: boolean, badge?: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `limelight-menu-item${active ? ' is-active' : ''}`;
    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);
    if (badge) {
      const b = document.createElement('span');
      b.style.opacity = '0.7';
      b.textContent = badge;
      btn.appendChild(b);
    }
    return btn;
  }

  dispose(): void {
    this.clearAutoHide();
    this.dockedPlaceholder.remove();
    this.root.remove();
  }
}
