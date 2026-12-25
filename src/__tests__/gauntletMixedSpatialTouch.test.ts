import { describe, expect, it } from 'vitest';
import {
  MIXED_SPATIAL_TOUCH_SCENARIOS,
  runMixedSpatialTouchScenario,
} from '../gauntlet/suites/mixedSpatialTouch';

describe('Mixed Suite B: Spatial + Physical Touch Gauntlet', () => {
  it('runs all 5 multi-phase Spatial+Touch scenarios and verifies cross-engine invariants', () => {
    const reports = MIXED_SPATIAL_TOUCH_SCENARIOS.map((s) => runMixedSpatialTouchScenario(s));

    const rows = reports.map((r) => ({
      id: r.id,
      phases: r.phases.join(' → '),
      finalDistMm: r.finalDistMm,
      contactGapMm: r.contactGapMm ?? 'n/a',
      steppingAtEnd: r.steppingAtEnd,
      maxYawJerkDeg: r.maxYawJerkDeg,
      peakYawPhase: r.peakYawJerkPhase,
      maxHeadJerkDeg: r.maxHeadJerkDeg,
      maxHeadNeckJerkDeg: r.maxHeadNeckJerkDeg,
      peakHeadPhase: r.peakHeadJerkPhase,
      hasBadKnee: r.hasBadKnee,
      activeEnd: r.activeContactAtEnd,
    }));
    console.table(rows);

    const issues = reports.flatMap((r) =>
      r.transitionIssues.map((msg) => `[${r.id}] ${msg}`),
    );
    if (issues.length > 0) {
      console.log('Cross-engine transition issues / gaps:');
      for (const issue of issues) {
        console.log(`  - ${issue}`);
      }
    }

    for (const r of reports) {
      expect(r.hasBadKnee, `${r.id}: hasBadKnee`).toBe(false);
      expect(r.steppingAtEnd, `${r.id}: steppingAtEnd`).toBe(false);
      expect(r.maxYawJerkDeg, `${r.id}: maxYawJerkDeg (${r.peakYawJerkPhase})`).toBeLessThan(10);
      expect(r.maxHeadJerkDeg, `${r.id}: maxHeadJerkDeg (${r.peakHeadJerkPhase})`).toBeLessThan(15);
    }

    const releaseTurnAway = reports.find((r) => r.id === 'kiss_then_release_turn_away')!;
    expect(releaseTurnAway.activeContactAtEnd).toBe(false);
    expect(releaseTurnAway.finalDistMm).toBeGreaterThanOrEqual(2150);
  });
});
