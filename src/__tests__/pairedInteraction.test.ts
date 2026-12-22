import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPlaceholderActor } from '../actors/ProceduralPlaceholderActor';
import {
  computePostureAdaptation,
  evaluateProximityMorph,
  PairedInteractionController,
  solveTwoBoneIK,
} from '../interaction/PairedInteractionController';

describe('PairedInteractionController & Procedural Posture Adaptation', () => {
  it('solves analytic 2-Bone IK within valid angle bounds', () => {
    const full = solveTwoBoneIK(0.42, 0.42, 0.84);
    expect(full.lowerBendRad).toBeLessThan(0.2);

    const bent = solveTwoBoneIK(0.42, 0.42, 0.72);
    expect(bent.lowerBendRad).toBeGreaterThan(0.5);
    expect(bent.upperAngleRad).toBeGreaterThan(0.2);
  });

  it('preserves true heightMeters and distributes pitch + overflow hip drop / tiptoes', () => {
    const sameHeight = computePostureAdaptation(1.7, 1.7, 'mouth_contact');
    expect(sameHeight.heightDeltaMeters).toBeCloseTo(0, 4);
    expect(sameHeight.tallerHipDropMeters).toBe(0);

    // 30 cm height gap during standing kiss
    const gap = computePostureAdaptation(1.9, 1.6, 'mouth_contact');
    expect(gap.tallerSpinePitchRad).toBeGreaterThan(0);
    expect(gap.shorterSpinePitchRad).toBeLessThan(0);
    expect(gap.tallerSpinePitchRad).toBeLessThanOrEqual((28 * Math.PI) / 180 + 0.001);

    const a = createPlaceholderActor({ actorId: 'tall', heightMeters: 1.9 });
    const b = createPlaceholderActor({ actorId: 'short', heightMeters: 1.6 });

    const ctrl = new PairedInteractionController();
    ctrl.start({
      actorA: a,
      actorB: b,
      anchorPosition: new THREE.Vector3(0, 0, 0),
      socket: 'mouth_contact',
      pace: 1.25,
    });

    // True heights must remain untouched (no artificial scaling)
    expect(a.heightMeters).toBe(1.9);
    expect(b.heightMeters).toBe(1.6);
    expect(a.bones.Spine?.rotation.x).toBeGreaterThan(0);
    expect(b.bones.Spine?.rotation.x).toBeLessThan(0);

    ctrl.update(0.5);
    expect(ctrl.getClockSec()).toBeCloseTo(0.625, 4);

    expect(evaluateProximityMorph(0.5, 0.4)).toBe(0);
    expect(evaluateProximityMorph(0.01, 0.4, 0.02)).toBe(1);

    ctrl.stop();
    a.dispose();
    b.dispose();
  });
});
