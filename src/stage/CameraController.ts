import CameraControls from 'camera-controls';
import * as THREE from 'three';
import type { ActorRig } from '../types/actor';
import type {
  CameraControlMode,
  CameraFramingPreset,
  CameraMotionPreset,
  LumiverseStorageAdapter,
  SavedCameraAngle,
  StageBounds,
} from '../types/stage';

CameraControls.install({ THREE });

const SAVED_ANGLES_KEY = 'saved_camera_angles';
const DEFAULT_BOUNDS: StageBounds = { minY: 0.08, maxY: 5.5, radius: 9.0 };

export interface CameraControllerOptions {
  camera: THREE.PerspectiveCamera;
  domElement: HTMLElement;
  onWake: () => void;
  onSleep: () => void;
  onModeChange?: (mode: CameraControlMode, preset: CameraFramingPreset | null, pinned: boolean) => void;
  storage?: LumiverseStorageAdapter;
  bounds?: Partial<StageBounds>;
}

/**
 * Wraps `yomotsu/camera-controls` with:
 * 1. `wake` / `sleep` hooks directly driving StageRenderer's on-demand loop.
 * 2. Bone-relative framing presets (`Head` / `Chest` tracking).
 * 3. 3-tier override hierarchy: Auto-Directed -> Preset Override -> Free Movement.
 * 4. Pin Camera & Save Angle persistence.
 */
export class CameraController {
  readonly controls: CameraControls;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly bounds: StageBounds;
  private readonly storage?: LumiverseStorageAdapter;
  private readonly onModeChange?: (
    mode: CameraControlMode,
    preset: CameraFramingPreset | null,
    pinned: boolean,
  ) => void;

  private mode: CameraControlMode = 'auto';
  private activePreset: CameraFramingPreset | null = 'medium_two_shot';
  private activeMotion: CameraMotionPreset = 'none';
  private pinned = false;
  private motionElapsed = 0;
  private controlsAwake = false;
  private suppressingControlStart = false;
  private savedAngles: SavedCameraAngle[] = [];

  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(options: CameraControllerOptions) {
    this.camera = options.camera;
    this.bounds = { ...DEFAULT_BOUNDS, ...options.bounds };
    this.storage = options.storage;
    this.onModeChange = options.onModeChange;

    this.controls = new CameraControls(options.camera, options.domElement);
    this.controls.dampingFactor = 0.08;
    this.controls.draggingDampingFactor = 0.14;
    this.controls.minDistance = 0.35;
    // Cap zoom-out strictly inside room walls so camera can never clip behind walls
    this.controls.maxDistance = Math.min(2.45, this.bounds.radius);
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02; // Keep camera above floor (y > 0)

    this.controls.addEventListener('wake', () => {
      if (!this.controlsAwake) {
        this.controlsAwake = true;
        options.onWake();
      }
    });

    this.controls.addEventListener('sleep', () => {
      if (this.controlsAwake) {
        this.controlsAwake = false;
        options.onSleep();
      }
    });

    // User drag/pan/zoom immediately yields to Free Movement (Priority 3)
    this.controls.addEventListener('controlstart', () => {
      if (this.suppressingControlStart) return;
      if (this.mode !== 'free') {
        this.mode = 'free';
        this.activeMotion = 'none';
        this.notifyModeChange();
      }
    });

    void this.loadSavedAngles();
  }

  getMode(): CameraControlMode {
    return this.mode;
  }

  getActivePreset(): CameraFramingPreset | null {
    return this.activePreset;
  }

  isPinned(): boolean {
    return this.pinned;
  }

  setPinned(pinned: boolean): void {
    this.pinned = pinned;
    this.notifyModeChange();
  }

  getSavedAngles(): SavedCameraAngle[] {
    return [...this.savedAngles];
  }

  /**
   * Returns from Free Movement / Preset Override back to Auto-Directed mode.
   */
  resumeAuto(): void {
    this.mode = 'auto';
    this.pinned = false;
    this.notifyModeChange();
  }

  /**
   * Applies a preset framing override (Priority 2). Ignored by Director auto-cuts
   * until `resumeAuto()` is called or the user drags into Free Movement.
   */
  applyPresetOverride(
    preset: CameraFramingPreset,
    primaryActor: ActorRig | null,
    secondaryActor?: ActorRig | null,
    smooth = true,
  ): void {
    this.mode = 'preset';
    this.activePreset = preset;
    this.activeMotion = 'none';
    this.applyFraming(preset, primaryActor, secondaryActor, smooth, true);
    this.notifyModeChange();
  }

  /**
   * Applies an auto-directed shot (Priority 1). Silently ignored if user is in
   * `preset` or `free` mode (or if camera is pinned).
   */
  applyAutoShot(
    preset: CameraFramingPreset,
    motion: CameraMotionPreset,
    primaryActor: ActorRig | null,
    secondaryActor?: ActorRig | null,
    smooth = true,
  ): boolean {
    if (this.mode !== 'auto' || this.pinned) return false;
    this.activePreset = preset;
    this.activeMotion = motion;
    this.motionElapsed = 0;
    this.applyFraming(preset, primaryActor, secondaryActor, smooth, true);
    this.notifyModeChange();
    return true;
  }

  /**
   * Computes camera position & look-at target relative to the actor's Head/Chest bones.
   */
  applyFraming(
    preset: CameraFramingPreset,
    primaryActor: ActorRig | null,
    secondaryActor?: ActorRig | null,
    smooth = true,
    internal = false,
  ): void {
    const height = primaryActor?.heightMeters ?? 1.7;
    const headPos = this.getBoneWorldPos(primaryActor, 'Head', 0, height * 0.9, 0, this.tmpVecA);
    const chestPos = this.getBoneWorldPos(primaryActor, 'Chest', 0, height * 0.72, 0, this.tmpVecB);

    if (primaryActor && !secondaryActor) {
      primaryActor.root.getWorldDirection(this.tmpForward);
      if (this.tmpForward.lengthSq() < 0.0001) {
        this.tmpForward.set(0, 0, 1);
      } else {
        this.tmpForward.y = 0;
        // Never let the camera swing behind the z=0 plane into the room's back wall
        this.tmpForward.z = Math.max(0.55, this.tmpForward.z);
        this.tmpForward.normalize();
      }
    } else if (primaryActor && secondaryActor) {
      // In multi-character scenes (actors facing each other at ±60°–90°), keep the camera
      // on the open front (+Z) side with a subtle bias toward the speaker so it never swings
      // behind a wall, sofa, or the partner's back.
      primaryActor.root.getWorldDirection(this.tmpForward);
      this.tmpForward.y = 0;
      this.tmpForward.x *= 0.38;
      this.tmpForward.z = Math.max(0.85, Math.abs(this.tmpForward.z));
      this.tmpForward.normalize();
    } else {
      this.tmpForward.set(0, 0, 1);
    }

    this.tmpRight.crossVectors(this.tmpUp, this.tmpForward).normalize();

    const pos = this.tmpVecC;
    const target = new THREE.Vector3();

    switch (preset) {
      case 'wide': {
        target.set(chestPos.x, height * 0.55, chestPos.z);
        pos
          .copy(target)
          .addScaledVector(this.tmpForward, height * 2.1)
          .addScaledVector(this.tmpRight, height * 0.45);
        pos.y = Math.max(this.bounds.minY, height * 0.92);
        break;
      }
      case 'medium_two_shot': {
        if (secondaryActor) {
          const otherChest = this.getBoneWorldPos(
            secondaryActor,
            'Chest',
            0,
            secondaryActor.heightMeters * 0.72,
            0,
            new THREE.Vector3(),
          );
          target.copy(chestPos).add(otherChest).multiplyScalar(0.5);
          target.y += 0.08;
        } else {
          target.copy(chestPos).add(headPos).multiplyScalar(0.5);
        }
        pos
          .copy(target)
          .addScaledVector(this.tmpForward, height * 1.32)
          .addScaledVector(this.tmpRight, height * 0.25);
        pos.y = Math.max(this.bounds.minY, target.y + 0.06);
        break;
      }
      case 'closeup': {
        target.copy(headPos);
        pos
          .copy(headPos)
          .addScaledVector(this.tmpForward, height * 0.55)
          .addScaledVector(this.tmpRight, height * 0.08);
        pos.y = Math.max(this.bounds.minY, headPos.y + 0.02);
        break;
      }
      case 'over_shoulder': {
        target.copy(headPos);
        pos
          .copy(headPos)
          .addScaledVector(this.tmpForward, height * 0.95)
          .addScaledVector(this.tmpRight, -height * 0.42);
        pos.y = Math.max(this.bounds.minY, headPos.y + 0.04);
        break;
      }
      case 'low_angle': {
        target.copy(headPos).lerp(chestPos, 0.35);
        pos
          .copy(target)
          .addScaledVector(this.tmpForward, height * 1.15)
          .addScaledVector(this.tmpRight, height * 0.2);
        pos.y = Math.max(this.bounds.minY, height * 0.42);
        break;
      }
      case 'high_angle': {
        target.copy(chestPos);
        pos
          .copy(target)
          .addScaledVector(this.tmpForward, height * 1.35)
          .addScaledVector(this.tmpRight, height * 0.3);
        pos.y = Math.min(this.bounds.maxY, height * 1.52);
        break;
      }
    }

    // Keep camera inside open front half of the room (never behind back wall / furniture)
    pos.x = Math.max(-2.1, Math.min(2.1, pos.x));
    pos.z = Math.max(0.45, pos.z);
    this.clampPositionToBounds(pos);

    if (internal) this.suppressingControlStart = true;
    void this.controls.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, smooth);
    if (internal) this.suppressingControlStart = false;
  }

  /**
   * Saves the current camera pose as a named reusable angle.
   */
  async saveCurrentAngle(label: string): Promise<SavedCameraAngle> {
    const pos = this.controls.getPosition(new THREE.Vector3());
    const target = this.controls.getTarget(new THREE.Vector3());
    const angle: SavedCameraAngle = {
      id: `angle_${Date.now()}`,
      label: label.trim() || `Angle ${this.savedAngles.length + 1}`,
      position: [Number(pos.x.toFixed(3)), Number(pos.y.toFixed(3)), Number(pos.z.toFixed(3))],
      target: [
        Number(target.x.toFixed(3)),
        Number(target.y.toFixed(3)),
        Number(target.z.toFixed(3)),
      ],
      fov: this.camera.fov,
    };
    this.savedAngles.push(angle);
    await this.persistSavedAngles();
    return angle;
  }

  applySavedAngle(id: string, smooth = true): boolean {
    const angle = this.savedAngles.find((a) => a.id === id);
    if (!angle) return false;
    this.mode = 'preset';
    this.activePreset = null;
    this.activeMotion = 'none';
    if (typeof angle.fov === 'number') {
      this.camera.fov = angle.fov;
      this.camera.updateProjectionMatrix();
    }
    this.suppressingControlStart = true;
    void this.controls.setLookAt(
      angle.position[0],
      angle.position[1],
      angle.position[2],
      angle.target[0],
      angle.target[1],
      angle.target[2],
      smooth,
    );
    this.suppressingControlStart = false;
    this.notifyModeChange();
    return true;
  }

  async deleteSavedAngle(id: string): Promise<void> {
    this.savedAngles = this.savedAngles.filter((a) => a.id !== id);
    await this.persistSavedAngles();
  }

  /**
   * Updates camera damping & active auto-motion presets.
   * Returns `true` if the camera is still moving and needs another frame.
   */
  update(deltaSec: number): boolean {
    if (this.mode === 'auto' && !this.pinned && this.activeMotion !== 'none') {
      this.motionElapsed += deltaSec;
      switch (this.activeMotion) {
        case 'slow_dolly_in':
          void this.controls.dolly(deltaSec * 0.06, false);
          break;
        case 'slow_orbit': {
          // Gentle bounded pendulum drift in front of the characters (never orbits behind walls/props)
          const az = this.controls.azimuthAngle;
          const dir = Math.cos(this.motionElapsed * 0.45);
          if ((dir > 0 && az < 0.6) || (dir < 0 && az > -0.6)) {
            void this.controls.rotate(dir * deltaSec * 0.06, 0, false);
          }
          break;
        }
        case 'truck_pan':
          void this.controls.truck(deltaSec * 0.08, 0, false);
          break;
        case 'handheld_subtle': {
          const swayX = Math.sin(this.motionElapsed * 1.1) * 0.002;
          const swayY = Math.cos(this.motionElapsed * 0.85) * 0.0015;
          void this.controls.rotate(swayX, swayY, false);
          break;
        }
      }
    }

    const updated = this.controls.update(deltaSec);
    // Keep camera strictly inside room walls even during manual zoom-out / orbiting
    const pos = this.camera.position;
    pos.y = Math.max(this.bounds.minY, Math.min(2.35, pos.y));
    pos.x = Math.max(-2.1, Math.min(2.1, pos.x));
    pos.z = Math.max(0.35, Math.min(2.65, pos.z));
    return updated;
  }

  private clampPositionToBounds(pos: THREE.Vector3): void {
    pos.y = Math.min(this.bounds.maxY, Math.max(this.bounds.minY, pos.y));
    const distXZ = Math.hypot(pos.x, pos.z);
    if (distXZ > this.bounds.radius) {
      const s = this.bounds.radius / distXZ;
      pos.x *= s;
      pos.z *= s;
    }
  }

  private getBoneWorldPos(
    actor: ActorRig | null,
    boneName: 'Head' | 'Chest',
    fallbackX: number,
    fallbackY: number,
    fallbackZ: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const bone = actor?.bones[boneName];
    if (bone) {
      bone.getWorldPosition(out);
      return out;
    }
    if (actor) {
      actor.root.getWorldPosition(out);
      out.y += fallbackY;
      return out;
    }
    return out.set(fallbackX, fallbackY, fallbackZ);
  }

  private notifyModeChange(): void {
    this.onModeChange?.(this.mode, this.activePreset, this.pinned);
  }

  private async loadSavedAngles(): Promise<void> {
    if (!this.storage) return;
    const stored = await this.storage.get<SavedCameraAngle[]>(SAVED_ANGLES_KEY);
    if (Array.isArray(stored)) {
      this.savedAngles = stored;
    }
  }

  private async persistSavedAngles(): Promise<void> {
    if (!this.storage) return;
    await this.storage.set(SAVED_ANGLES_KEY, this.savedAngles);
  }

  dispose(): void {
    this.controls.dispose();
  }
}
