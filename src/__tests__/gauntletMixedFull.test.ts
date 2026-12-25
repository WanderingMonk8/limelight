import { describe, expect, it } from 'vitest';
import {
  MIXED_FULL_SCENES,
  runMixedFullScene,
  runMixedFullSuite,
} from '../gauntlet/suites/mixedFullSequence';

describe('Mixed Suite D: Full Multi-Channel Choreography', () => {
  it('runs all 4 multi-beat scenes across all 4 engines and prints summary table', () => {
    const results = runMixedFullSuite();

    const tableRows = results.map((r) => ({
      scene: r.id,
      beatCount: r.beatCount,
      finalDistMm: r.finalDistMm,
      floorErrorMm: r.floorErrorMm,
      maxHeadJerkDeg: r.maxHeadJerkDeg,
      maxJointJerkDeg: r.maxJointJerkDeg,
      hasBadKnee: r.hasBadKnee,
      allBeatsCompleted: r.allBeatsCompleted,
      ballMovedM: r.ballMovedM,
    }));

    // eslint-disable-next-line no-console
    console.table(tableRows);

    const glitches = results.flatMap((r) => r.handoffGlitches);
    if (glitches.length > 0) {
      // eslint-disable-next-line no-console
      console.warn('[Mixed Suite D] Cross-engine handoff glitches:\n' + glitches.join('\n'));
    } else {
      // eslint-disable-next-line no-console
      console.info('[Mixed Suite D] No cross-engine handoff glitches above diagnostic thresholds.');
    }

    expect(results).toHaveLength(MIXED_FULL_SCENES.length);

    for (const r of results) {
      expect(r.allBeatsCompleted, `${r.id}: allBeatsCompleted`).toBe(true);
      expect(r.hasBadKnee, `${r.id}: hasBadKnee`).toBe(false);
      expect(r.floorErrorMm, `${r.id}: floorErrorMm`).toBeLessThan(40);
      expect(r.maxHeadJerkDeg, `${r.id}: maxHeadJerkDeg`).toBeLessThan(20);
    }
  });

  it('verifies playful_date moves the ball and romantic_reunion releases cleanly', () => {
    const reunion = runMixedFullScene(MIXED_FULL_SCENES.find((s) => s.id === 'romantic_reunion')!);
    expect(reunion.beatTraces.find((b) => b.beatId === 'linger')?.activeContactCount).toBeGreaterThan(0);
    expect(reunion.beatTraces.find((b) => b.beatId === 'contextual_release')?.activeContactCount).toBe(0);

    const playful = runMixedFullScene(MIXED_FULL_SCENES.find((s) => s.id === 'playful_date')!);
    expect(playful.ballMovedM).toBeGreaterThan(0.1);
  });
});
