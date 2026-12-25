import { describe, expect, it } from 'vitest';
import { inferSpatialActionFromText } from '../interaction/SpatialChoreographyEngine';
import { SPATIAL_SCENARIOS, runSpatialScenario } from '../gauntlet/suites/spatialInteractions';

describe('Suite 3: Spatial Multi-Character Choreography Gauntlet', () => {
  it('infers all spatial actions accurately from natural RP text', () => {
    expect(inferSpatialActionFromText('She waves at him across the room.')).toBe('wave_at');
    expect(inferSpatialActionFromText('He looks back at her thoughtfully.')).toBe('look_at');
    expect(inferSpatialActionFromText('She turns away from him.')).toBe('turn_away');
    expect(inferSpatialActionFromText('He walks toward her calmly.')).toBe('walk_toward');
    expect(inferSpatialActionFromText('She turns and walks away.')).toBe('walk_away');
    expect(inferSpatialActionFromText('The rain falls quietly outside.')).toBeNull();
  });

  it('runs all 7 spatial scenarios and verifies choreography invariants', () => {
    const reports = SPATIAL_SCENARIOS.map((s) => runSpatialScenario(s));

    const rows = reports.map((r) => ({
      id: r.id,
      action: r.action,
      inferred: r.inferredAction ?? 'null',
      facingErrDeg: r.facingErrorDeg,
      distMm: r.finalDistMm,
      steppingEnd: r.isSteppingAtEnd,
      yawJerkDeg: r.maxYawJerkDeg,
      headJerkDeg: r.maxHeadJerkDeg,
      badKnee: r.hasBadKnee,
      headYawDeg: r.totalHeadYawDeg,
      headPitchDeg: r.totalHeadPitchDeg,
      handUpM: r.rightHandAboveShoulderM,
      elbowDeg: r.rightElbowBendDeg,
    }));
    console.table(rows);

    for (const r of reports) {
      expect(r.inferredAction).toBe(r.action);
      expect(r.hasBadKnee).toBe(false);
      expect(r.maxYawJerkDeg).toBeLessThan(15);
      expect(r.maxHeadJerkDeg).toBeLessThan(15);
    }

    const waveAcross = reports.find((r) => r.id === 'wave_across_room')!;
    expect(waveAcross.facingErrorDeg).toBeLessThan(10);
    expect(waveAcross.rightHandAboveShoulderM).toBeGreaterThan(0.1);
    expect(waveAcross.rightElbowBendDeg).toBeGreaterThan(20);

    const waveSide = reports.find((r) => r.id === 'wave_from_side')!;
    expect(waveSide.facingErrorDeg).toBeLessThan(10);
    expect(waveSide.rightHandAboveShoulderM).toBeGreaterThan(0.1);
    expect(waveSide.rightElbowBendDeg).toBeGreaterThan(20);

    const lookBehind = reports.find((r) => r.id === 'look_at_behind')!;
    expect(Math.abs(lookBehind.totalHeadYawDeg)).toBeLessThanOrEqual(56);
    expect(Math.abs(lookBehind.totalHeadPitchDeg)).toBeLessThanOrEqual(21);
    // Body rotated to bring partner within natural neck/head viewing range
    expect(lookBehind.facingErrorDeg).toBeLessThan(60);

    const turnAway = reports.find((r) => r.id === 'turn_away')!;
    expect(turnAway.facingErrorDeg).toBeGreaterThan(140);
    expect(turnAway.isSteppingAtEnd).toBe(false);

    const walkClose = reports.find((r) => r.id === 'walk_toward_already_close')!;
    expect(walkClose.isSteppingAtEnd).toBe(false);
    expect(walkClose.finalDistMm).toBe(650);

    const walkFar = reports.find((r) => r.id === 'walk_toward_far')!;
    expect(walkFar.isSteppingAtEnd).toBe(false);
    expect(walkFar.finalDistMm).toBeGreaterThanOrEqual(700);
    expect(walkFar.finalDistMm).toBeLessThanOrEqual(800);
    expect(walkFar.facingErrorDeg).toBeLessThan(10);

    const walkAway = reports.find((r) => r.id === 'walk_away')!;
    expect(walkAway.isSteppingAtEnd).toBe(false);
    expect(walkAway.finalDistMm).toBeGreaterThanOrEqual(2150);
    expect(walkAway.finalDistMm).toBeLessThanOrEqual(2250);
    expect(walkAway.facingErrorDeg).toBeGreaterThan(140);
  });
});
