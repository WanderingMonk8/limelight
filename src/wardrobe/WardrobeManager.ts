import type { PropsPatchOp } from '../director/schemas';
import type { ActorRig, WardrobeSlot } from '../types/actor';

export type FabricFinish = 'cotton' | 'denim' | 'silk' | 'leather' | 'nylon';

export interface FabricFinishParams {
  roughness: number;
  metalness: number;
  sheen?: number;
}

export const FABRIC_FINISHES: Record<FabricFinish, FabricFinishParams> = {
  cotton: { roughness: 0.86, metalness: 0.0, sheen: 0.2 },
  denim: { roughness: 0.9, metalness: 0.02, sheen: 0.1 },
  silk: { roughness: 0.34, metalness: 0.08, sheen: 0.85 },
  leather: { roughness: 0.42, metalness: 0.12, sheen: 0.35 },
  nylon: { roughness: 0.52, metalness: 0.05, sheen: 0.45 },
};

export interface GarmentConfig {
  slot: WardrobeSlot;
  primaryColor: string;
  accentColor?: string;
  finish: FabricFinish;
  visible: boolean;
  /** Used for `legwear` sheer/opaque slider in [0.2, 1.0]. */
  opacity?: number;
  /** Used for `shoes` heel height grounding & ankle arch. */
  heelHeightMeters?: number;
  footPitchDeg?: number;
}

export interface UndressStepResult {
  slot: WardrobeSlot;
  hiddenNow: boolean;
  dissolveAlpha: number;
  dropPropOp: PropsPatchOp | null;
}

/**
 * Manages modular mix-and-match wardrobe layering rules, 2-channel tinting,
 * fabric finishes, legwear opacity, shoe heel grounding, and v1.0 timed
 * occlusion-dissolve undressing.
 */
export class WardrobeManager {
  private readonly layers = new Map<WardrobeSlot, GarmentConfig>();

  constructor(initial?: Partial<Record<WardrobeSlot, GarmentConfig>>) {
    const defaults: Record<WardrobeSlot, GarmentConfig> = {
      outerwear: { slot: 'outerwear', primaryColor: '#3a4a66', finish: 'denim', visible: true },
      top: { slot: 'top', primaryColor: '#6d83a8', finish: 'cotton', visible: true },
      bottom: { slot: 'bottom', primaryColor: '#252c3b', finish: 'denim', visible: true },
      full_body: { slot: 'full_body', primaryColor: '#7a3e54', finish: 'silk', visible: false },
      underwear: { slot: 'underwear', primaryColor: '#2c2c34', finish: 'cotton', visible: true },
      legwear: { slot: 'legwear', primaryColor: '#1f1f24', finish: 'nylon', visible: true, opacity: 0.65 },
      shoes: {
        slot: 'shoes',
        primaryColor: '#181a20',
        finish: 'leather',
        visible: true,
        heelHeightMeters: 0,
        footPitchDeg: 0,
      },
    };

    for (const [slot, cfg] of Object.entries(defaults) as Array<[WardrobeSlot, GarmentConfig]>) {
      this.layers.set(slot, { ...cfg, ...initial?.[slot] });
    }
  }

  getConfig(slot: WardrobeSlot): GarmentConfig {
    return { ...this.layers.get(slot)! };
  }

  getVisibleLayers(): Record<WardrobeSlot, boolean> {
    const out = {} as Record<WardrobeSlot, boolean>;
    for (const [slot, cfg] of this.layers.entries()) {
      out[slot] = cfg.visible;
    }
    return out;
  }

  setGarment(slot: WardrobeSlot, patch: Partial<GarmentConfig>): void {
    const current = this.layers.get(slot)!;
    const next: GarmentConfig = {
      ...current,
      ...patch,
      slot,
    };

    if (slot === 'legwear' && typeof next.opacity === 'number') {
      next.opacity = Math.max(0.2, Math.min(1.0, next.opacity));
    }

    this.layers.set(slot, next);

    // Layering rule: full_body automatically hides top & bottom while active
    if (slot === 'full_body' && next.visible) {
      this.layers.get('top')!.visible = false;
      this.layers.get('bottom')!.visible = false;
    }
    // Layering rule: enabling top/bottom hides full_body
    if ((slot === 'top' || slot === 'bottom') && next.visible) {
      this.layers.get('full_body')!.visible = false;
    }
  }

  /**
   * Computes shoe heel root Y offset and ankle pitch angle (radians).
   */
  getHeelAdjustment(): { rootOffsetY: number; footPitchRad: number } {
    const shoes = this.layers.get('shoes');
    if (!shoes || !shoes.visible) {
      return { rootOffsetY: 0, footPitchRad: 0 };
    }
    const offset = Math.max(0, Math.min(0.16, shoes.heelHeightMeters ?? 0));
    const pitchDeg = Math.max(0, Math.min(45, shoes.footPitchDeg ?? 0));
    return {
      rootOffsetY: offset,
      footPitchRad: (pitchDeg * Math.PI) / 180,
    };
  }

  /**
   * Applies visibility, 2-channel tinting, fabric finish, legwear opacity,
   * shoe heel grounding, and anatomical sub-mesh occlusion to `actor`.
   */
  applyToActor(actor: ActorRig, opts?: { keepClothedPrivacy?: boolean }): void {
    const privacy = opts?.keepClothedPrivacy ?? false;

    for (const [slot, cfg] of this.layers.entries()) {
      const effectiveVisible =
        privacy && (slot === 'underwear' || slot === 'top' || slot === 'bottom')
          ? true
          : cfg.visible;
      actor.setWardrobeSlotVisible(slot, effectiveVisible);

      const finish = FABRIC_FINISHES[cfg.finish] ?? FABRIC_FINISHES.cotton;
      const meshes = actor.wardrobeMeshes.get(slot);
      if (meshes) {
        for (const obj of meshes) {
          const mesh = obj as { material?: unknown };
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (!m || typeof m !== 'object') continue;
            const mat = m as {
              color?: { set: (hex: string) => void };
              roughness?: number;
              metalness?: number;
              opacity?: number;
              transparent?: boolean;
            };
            mat.color?.set(cfg.primaryColor);
            if (typeof mat.roughness === 'number') mat.roughness = finish.roughness;
            if (typeof mat.metalness === 'number') mat.metalness = finish.metalness;
            if (slot === 'legwear' && typeof cfg.opacity === 'number') {
              mat.transparent = cfg.opacity < 0.99;
              mat.opacity = cfg.opacity;
            }
          }
        }
      }
    }

    // Anatomical sub-mesh occlusion when covered by clothing
    const covered =
      privacy ||
      this.layers.get('full_body')!.visible ||
      (this.layers.get('top')!.visible && this.layers.get('bottom')!.visible) ||
      this.layers.get('underwear')!.visible;
    for (const mesh of actor.anatomicalMeshes) {
      mesh.visible = !covered;
    }

    // Heel height grounding
    const { rootOffsetY, footPitchRad } = this.getHeelAdjustment();
    actor.model.position.y = rootOffsetY;
    if (actor.bones.LeftFoot) actor.bones.LeftFoot.rotation.x = footPitchRad;
    if (actor.bones.RightFoot) actor.bones.RightFoot.rotation.x = footPitchRad;
  }

  /**
   * Evaluates v1.0 animated undressing progress (`clipProgress` in [0, 1]).
   * Dissolves/hides the garment at the `0.70–0.80` arm-occlusion peak and emits
   * an optional `clothes_pile` / `shoes_pair` `propsPatch` drop prop.
   */
  evaluateUndressProgress(
    actorId: string,
    slot: WardrobeSlot,
    clipProgress: number,
    options?: { dropProp?: boolean; dropPosition?: [number, number, number] },
  ): UndressStepResult {
    const p = Math.max(0, Math.min(1, clipProgress));
    const dissolveStart = 0.7;
    const dissolveEnd = 0.8;

    let dissolveAlpha = 1;
    let hiddenNow = false;
    let dropPropOp: PropsPatchOp | null = null;

    if (p >= dissolveEnd) {
      dissolveAlpha = 0;
      hiddenNow = true;
      this.setGarment(slot, { visible: false });
      if (options?.dropProp !== false) {
        const cfg = this.layers.get(slot);
        dropPropOp = {
          op: 'add',
          propId: `dropped_${actorId}_${slot}`,
          kind: slot === 'shoes' ? 'shoes_pair' : 'clothes_pile',
          color: cfg?.primaryColor ?? '#60749c',
          position: options?.dropPosition ?? [0.35, 0.04, 0.2],
        };
      }
    } else if (p > dissolveStart) {
      dissolveAlpha = 1 - (p - dissolveStart) / (dissolveEnd - dissolveStart);
    }

    return { slot, hiddenNow, dissolveAlpha, dropPropOp };
  }
}
