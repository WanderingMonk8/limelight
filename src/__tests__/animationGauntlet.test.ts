import { describe, expect, it } from 'vitest';
import { runScenarioSimulation } from '../gauntlet/metrics';
import { GAUNTLET_SCENARIOS } from '../gauntlet/scenarios';

describe('Animation Gauntlet (13 scenarios, zero-audio, zero-LLM)', () => {
  it('runs every scenario and prints full millimeter/degree diagnostics', () => {
    const reports = GAUNTLET_SCENARIOS.map((s) => runScenarioSimulation(s));

    const rows = reports.map((r) => ({
      id: r.id,
      actions: r.detectedInteractions.join('+'),
      rootMm: r.finalRootDistMm,
      contact: `${r.primaryContactLabel}=${r.primaryContactGapMm ?? '-'}mm`,
      headJerkDeg: r.maxSettleHeadJerkDeg,
      floorErrMm: r.maxFloorErrorMm,
      badKnee: r.hasNegativeKnee,
      midActive: r.activeAtMidpoint,
      endActive: r.activeAtEnd,
    }));
    console.table(rows);

    for (const r of reports) {
      // Universal invariants across EVERY animation scenario
      expect(r.hasNegativeKnee).toBe(false);
      expect(r.maxSettleHeadJerkDeg).toBeLessThan(8);
    }

    const linger = reports.find((r) => r.id === 'linger_and_release')!;
    expect(linger.activeAtMidpoint).toBe(true);
    expect(linger.activeAtEnd).toBe(false);
  });
});
