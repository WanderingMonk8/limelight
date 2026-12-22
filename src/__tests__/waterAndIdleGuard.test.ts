import { describe, expect, it, vi } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import {
  applyWetnessToActor,
  computeWetnessMaterialParams,
  createWaterSurfacePlane,
  WaterStreakEmitter,
} from '../effects/WaterAndWetnessSystem';
import { IdleUnloadGuard } from '../stage/IdleUnloadGuard';

describe('WaterAndWetnessSystem & IdleUnloadGuard', () => {
  it('reduces roughness and boosts clearcoat as wetness/oil increase', () => {
    const dry = computeWetnessMaterialParams({ wetness: 0, soapiness: 0, liquidType: 'water' });
    const wet = computeWetnessMaterialParams({ wetness: 1, soapiness: 0.4, liquidType: 'water' });
    const oil = computeWetnessMaterialParams({ wetness: 1, soapiness: 0, liquidType: 'oil' });

    expect(wet.roughness).toBeLessThan(dry.roughness);
    expect(wet.clearcoat).toBeGreaterThan(dry.clearcoat);
    expect(oil.clearcoat).toBeGreaterThanOrEqual(wet.clearcoat);
    expect(wet.fabricDarkenFactor).toBeLessThan(1);

    const actor = createPlaceholderActor({ actorId: 'wet_test' });
    applyWetnessToActor(actor, { wetness: 0.85, soapiness: 0.2, liquidType: 'soapy' });
    actor.dispose();
  });

  it('creates and disposes single-draw-call InstancedMesh streaks and water surface plane', () => {
    const emitter = new WaterStreakEmitter({ count: 40 });
    expect(emitter.mesh.count).toBe(40);
    emitter.update(0.1);
    emitter.dispose();

    const surface = createWaterSurfacePlane(1.5, 0.8, 0.4);
    expect(surface.position.y).toBeCloseTo(0.4, 4);
  });

  it('arms, cancels, and fires IdleUnloadGuard after timeout', () => {
    vi.useFakeTimers();
    const onUnload = vi.fn();
    const guard = new IdleUnloadGuard(5000, onUnload);

    guard.arm();
    expect(guard.isArmed()).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(onUnload).not.toHaveBeenCalled();

    // Reset countdown
    guard.arm();
    vi.advanceTimersByTime(3000);
    expect(onUnload).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2100);
    expect(onUnload).toHaveBeenCalledTimes(1);

    guard.dispose();
    vi.useRealTimers();
  });
});
