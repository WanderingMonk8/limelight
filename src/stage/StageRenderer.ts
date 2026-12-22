import * as THREE from 'three';
import type { LightingPreset } from '../director/schemas';
import { LIGHTING_PRESETS } from '../spaces/RoomTemplateLoader';
import {
  GRAPHICS_PRESETS,
  type GraphicsPresetConfig,
  type GraphicsPresetId,
  type StagePerformanceStats,
} from '../types/stage';
import { disposeObject3D, disposeRenderTarget } from './dispose';

export interface StageRendererOptions {
  container: HTMLElement;
  preset?: GraphicsPresetId;
  onUpdate?: (deltaSec: number, elapsedSec: number) => boolean | void;
  onStats?: (stats: StagePerformanceStats) => void;
}

/**
 * On-demand Three.js WebGL 2 stage renderer.
 * Sleeps immediately when idle so stationary scenes consume zero GPU cycles.
 */
export class StageRenderer {
  readonly container: HTMLElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly actorsRoot: THREE.Group;
  readonly propsRoot: THREE.Group;
  readonly shadowFloor: THREE.Mesh;

  private presetConfig: GraphicsPresetConfig;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly floorGrid: THREE.GridHelper;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  private rafId: number | null = null;
  private isSleeping = true;
  private disposed = false;
  private activeRequests = 0;
  private lastTimestamp = 0;
  private elapsedSec = 0;
  private fpsSamples: number[] = [];
  private lastStatsEmit = 0;
  private resizeObserver: ResizeObserver | null = null;

  private readonly onUpdate?: (deltaSec: number, elapsedSec: number) => boolean | void;
  private readonly onStats?: (stats: StagePerformanceStats) => void;

  constructor(options: StageRendererOptions) {
    this.container = options.container;
    this.onUpdate = options.onUpdate;
    this.onStats = options.onStats;
    this.presetConfig = GRAPHICS_PRESETS[options.preset ?? 'balanced'];

    const width = Math.max(1, options.container.clientWidth || 800);
    const height = Math.max(1, options.container.clientHeight || 450);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#131722');
    this.scene.fog = new THREE.Fog('#131722', 8, 24);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 100);
    this.camera.position.set(0, 1.45, 3.6);

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.presetConfig.antialias !== 'off',
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Enables crisp PNG snapshots on demand
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.renderer.domElement.className = 'limelight-canvas';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    options.container.appendChild(this.renderer.domElement);

    // Anime-friendly lighting rig (balanced hemisphere for clean MToon skin tones, soft key + subtle rim)
    this.hemiLight = new THREE.HemisphereLight('#e8f0ff', '#4e4a5e', 1.15);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff8ee', 1.45);
    this.keyLight.position.set(2.4, 4.2, 3.6);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 14;
    this.keyLight.shadow.camera.left = -2.6;
    this.keyLight.shadow.camera.right = 2.6;
    this.keyLight.shadow.camera.top = 2.8;
    this.keyLight.shadow.camera.bottom = -2.4;
    this.keyLight.shadow.bias = -0.00025;
    this.keyLight.shadow.normalBias = 0.035;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight('#c4d8ff', 0.55);
    this.fillLight.position.set(-3.0, 2.2, 2.4);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#e2d4ff', 0.65);
    this.rimLight.position.set(-1.5, 3.0, -3.5);
    this.scene.add(this.rimLight);

    // Shadow-catcher floor at y = 0 (PRD Section 3.3 Mode A)
    const floorGeo = new THREE.PlaneGeometry(24, 24);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.35 });
    this.shadowFloor = new THREE.Mesh(floorGeo, floorMat);
    this.shadowFloor.name = 'limelight_shadow_floor';
    this.shadowFloor.rotation.x = -Math.PI / 2;
    this.shadowFloor.position.y = 0;
    this.shadowFloor.receiveShadow = true;
    this.scene.add(this.shadowFloor);

    // Subtle spatial grounding grid for empty stage
    this.floorGrid = new THREE.GridHelper(12, 24, '#36415c', '#202738');
    this.floorGrid.position.y = 0.001;
    this.scene.add(this.floorGrid);

    this.propsRoot = new THREE.Group();
    this.propsRoot.name = 'limelight_props_root';
    this.scene.add(this.propsRoot);

    this.actorsRoot = new THREE.Group();
    this.actorsRoot.name = 'limelight_actors_root';
    this.scene.add(this.actorsRoot);

    this.applyPreset(this.presetConfig.id);
    this.setSize(width, height);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width: w, height: h } = entry.contentRect;
          if (w > 0 && h > 0) {
            this.setSize(w, h);
          }
        }
      });
      this.resizeObserver.observe(options.container);
    }

    // Initial single frame so the resting state shows a rendered stage
    this.renderOnce();
  }

  getPreset(): GraphicsPresetConfig {
    return this.presetConfig;
  }

  getStats(): StagePerformanceStats {
    const avgFps =
      this.fpsSamples.length > 0
        ? this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length
        : 0;
    return {
      fps: this.isSleeping ? 0 : Math.round(avgFps),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      isSleeping: this.isSleeping,
      preset: this.presetConfig.id,
    };
  }

  applyPreset(presetId: GraphicsPresetId): void {
    const cfg = GRAPHICS_PRESETS[presetId];
    this.presetConfig = cfg;

    const dpr = Math.min(window.devicePixelRatio || 1, cfg.pixelRatioMax);
    this.renderer.setPixelRatio(dpr);

    if (cfg.shadowMode === 'off') {
      this.renderer.shadowMap.enabled = false;
      this.keyLight.castShadow = false;
      this.shadowFloor.visible = false;
    } else {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type =
        cfg.shadowMode === 'soft' ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap;
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
      this.shadowFloor.visible = true;
    }

    this.renderOnce();
    this.emitStats(true);
  }

  setGridVisible(visible: boolean): void {
    this.floorGrid.visible = visible;
    this.renderOnce();
  }

  /**
   * Applies a named lighting preset (day, sunset, night, warm_lamp, cool_office, rainy).
   */
  setLighting(preset: LightingPreset): void {
    const cfg = LIGHTING_PRESETS[preset] ?? LIGHTING_PRESETS.day;
    this.scene.background = new THREE.Color(cfg.background);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(cfg.background);
    }
    this.keyLight.color.set(cfg.keyColor);
    this.keyLight.intensity = cfg.keyIntensity;
    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.renderOnce();
  }

  setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.renderOnce();
  }

  /**
   * Requests a single immediate render without keeping the animation loop awake.
   */
  renderOnce(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Wakes the on-demand render loop. Call `sleep()` when the activity finishes.
   */
  wake(): void {
    if (this.disposed) return;
    this.activeRequests += 1;
    if (!this.isSleeping) return;
    this.isSleeping = false;
    this.lastTimestamp = performance.now();
    this.emitStats(true);
    this.scheduleFrame();
  }

  /**
   * Releases a wake request; puts the renderer back to sleep when count hits zero.
   */
  sleep(): void {
    if (this.activeRequests > 0) {
      this.activeRequests -= 1;
    }
    if (this.activeRequests === 0) {
      this.forceSleep();
    }
  }

  /**
   * Immediately halts the render loop regardless of pending wake requests.
   */
  forceSleep(): void {
    this.activeRequests = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (!this.isSleeping) {
      this.isSleeping = true;
      this.fpsSamples.length = 0;
      this.emitStats(true);
    }
  }

  /**
   * Clears and explicitly disposes all children under `group`.
   */
  clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      disposeObject3D(child);
    }
    this.renderOnce();
  }

  /**
   * Captures a PNG data URL snapshot of the current rendered stage.
   */
  captureSnapshot(): { dataUrl: string; width: number; height: number } {
    this.renderOnce();
    const canvas = this.renderer.domElement;
    return {
      dataUrl: canvas.toDataURL('image/png'),
      width: canvas.width,
      height: canvas.height,
    };
  }

  /**
   * Replaces the stage environment map, disposing any previous PMREM render target.
   */
  setEnvironmentTarget(target: THREE.WebGLRenderTarget | null): void {
    disposeRenderTarget(this.envTarget);
    this.envTarget = target;
    this.scene.environment = target ? target.texture : null;
    this.renderOnce();
  }

  private scheduleFrame(): void {
    if (this.isSleeping || this.disposed) return;
    this.rafId = window.requestAnimationFrame((ts) => this.tick(ts));
  }

  private tick(timestamp: number): void {
    if (this.isSleeping || this.disposed) return;

    const minFrameMs = this.presetConfig.fpsCap > 0 ? 1000 / this.presetConfig.fpsCap : 0;
    const rawDeltaMs = timestamp - this.lastTimestamp;

    if (minFrameMs > 0 && rawDeltaMs < minFrameMs - 1) {
      this.scheduleFrame();
      return;
    }

    const deltaSec = Math.min(0.1, Math.max(0.001, rawDeltaMs / 1000));
    this.lastTimestamp = timestamp;
    this.elapsedSec += deltaSec;

    if (deltaSec > 0) {
      this.fpsSamples.push(1 / deltaSec);
      if (this.fpsSamples.length > 20) this.fpsSamples.shift();
    }

    const keepAlive = this.onUpdate?.(deltaSec, this.elapsedSec);
    this.renderer.render(this.scene, this.camera);
    this.emitStats(false);

    if (keepAlive === false && this.activeRequests === 0) {
      this.forceSleep();
      return;
    }

    this.scheduleFrame();
  }

  private emitStats(force: boolean): void {
    if (!this.onStats) return;
    const now = performance.now();
    if (!force && now - this.lastStatsEmit < 400) return;
    this.lastStatsEmit = now;
    this.onStats(this.getStats());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.forceSleep();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;

    disposeRenderTarget(this.envTarget);
    this.envTarget = null;
    this.clearGroup(this.actorsRoot);
    this.clearGroup(this.propsRoot);
    disposeObject3D(this.shadowFloor);
    disposeObject3D(this.floorGrid);

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
