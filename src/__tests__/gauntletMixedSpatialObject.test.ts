import { describe, expect, it } from 'vitest';
import { runAllMixedSpatialObjectScenarios } from '../gauntlet/suites/mixedSpatialObject';

describe('Mixed Suite C: Spatial + Posture + Object Gauntlet', () => {
  it('runs all 4 multi-phase scenarios with grounded feet, valid knees, and smooth joints', () => {
    const reports = runAllMixedSpatialObjectScenarios();

    const rows = reports.map((r) => ({
      id: r.id,
      phases: r.phases.join(' -> '),
      gripOrStrikeGapMm: r.gripOrStrikeGapMm,
      ballMovedM: r.ballMovedM,
      floorErrorMm: r.floorErrorMm,
      maxJointJerkDeg: r.maxJointJerkDeg,
      hasBadKnee: r.hasBadKnee,
      heldAtEnd: r.heldAtEnd,
    }));
    console.table(rows);

    expect(reports).toHaveLength(4);

    for (const r of reports) {
      expect(r.hasBadKnee, `${r.id} has backward knee`).toBe(false);
      expect(r.floorErrorMm, `${r.id} floorErrorMm=${r.floorErrorMm}`).toBeLessThan(35);
      expect(r.maxJointJerkDeg, `${r.id} maxJointJerkDeg=${r.maxJointJerkDeg}`).toBeLessThan(22);
    }

    const kick = reports.find((r) => r.id === 'walk_toward_kick_ball')!;
    expect(kick.ballMovedM).toBeGreaterThan(1.0);
  });
});
