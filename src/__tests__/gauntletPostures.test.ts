import { describe, expect, it } from 'vitest';
import {
  ALL_BODY_POSTURES,
  inferBodyPostureFromText,
} from '../animation/BodyPostureController';
import {
  BODY_POSITION_SCENARIOS,
  runBodyPositionScenario,
} from '../gauntlet/suites/bodyPositions';

describe('Suite 2: Body Positions Gauntlet', () => {
  it('infers all 7 canonical body postures from natural language text', () => {
    expect(inferBodyPostureFromText('She stands upright by the window.')).toBe('standing');
    expect(inferBodyPostureFromText('He crouches low behind the crate.')).toBe('crouching');
    expect(inferBodyPostureFromText('She drops to her knees on the wooden floor.')).toBe('kneeling');
    expect(inferBodyPostureFromText('He is seated quietly on the bench.')).toBe('sitting');
    expect(inferBodyPostureFromText('He lies face-down on the mat.')).toBe('prone');
    expect(inferBodyPostureFromText('She lies on her back staring at the ceiling.')).toBe('supine');
    expect(inferBodyPostureFromText('He rolls onto his side and curls up.')).toBe('side_lying');
    expect(inferBodyPostureFromText('She waves hello warmly.')).toBeNull();
  });

  it('covers all 7 postures and 3 transitions with grounded contact, valid knees, and smooth motion', () => {
    const reports = BODY_POSITION_SCENARIOS.map((s) => runBodyPositionScenario(s));

    const rows = reports.map((r) => ({
      id: r.id,
      path: r.startPosture === r.targetPosture ? r.targetPosture : `${r.startPosture}->${r.targetPosture}`,
      lowestSupportYmm: r.lowestSupportYmm,
      floorErrorMm: r.floorErrorMm,
      maxJointJerkDeg: r.maxJointJerkDeg,
      hasBadKnee: r.hasBadKnee,
      fluidTransition: r.fluidTransition,
    }));
    console.table(rows);

    // Ensure all 7 canonical postures are covered
    for (const posture of ALL_BODY_POSTURES) {
      expect(reports.some((r) => r.targetPosture === posture)).toBe(true);
    }

    for (const r of reports) {
      expect(r.hasBadKnee, `${r.id} has backward knee`).toBe(false);
      expect(r.floorErrorMm, `${r.id} floor error ${r.floorErrorMm}mm > 25mm`).toBeLessThanOrEqual(25);
      expect(r.maxJointJerkDeg, `${r.id} peak joint delta ${r.maxJointJerkDeg} deg >= 15`).toBeLessThan(15);
      expect(r.fluidTransition, `${r.id} transition not fluid`).toBe(true);
    }
  });
});
