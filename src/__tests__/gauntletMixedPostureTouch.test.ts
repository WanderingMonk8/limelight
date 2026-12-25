import { describe, expect, it } from 'vitest';
import {
  MIXED_CONTACT_GAP_WARN_MM,
  MIXED_MAX_FLOOR_ERROR_MM,
  MIXED_MAX_HEAD_JERK_DEG,
  MIXED_POSTURE_TOUCH_SCENARIOS,
  runMixedPostureTouchSuite,
} from '../gauntlet/suites/mixedPostureTouch';

describe('Mixed Suite A: Posture + Physical Touch', () => {
  it('runs all 6 mixed posture+touch scenarios, checks invariants, and logs cross-engine conflicts', () => {
    expect(MIXED_POSTURE_TOUCH_SCENARIOS).toHaveLength(6);

    const results = runMixedPostureTouchSuite();

    console.table(
      results.map((r) => ({
        id: r.id,
        postures: r.postures,
        contact: r.contact,
        contactGapMm: r.contactGapMm,
        floorErrorMm: r.floorErrorMm,
        maxHeadJerkDeg: r.maxHeadJerkDeg,
        hasBadKnee: r.hasBadKnee,
        fluidPass: r.fluidPass,
        gapStatus: r.contactGapMm > MIXED_CONTACT_GAP_WARN_MM ? `>${MIXED_CONTACT_GAP_WARN_MM}mm` : 'ok',
      })),
    );

    const conflictLines = results.flatMap((r) =>
      r.conflicts.map((c) => `  - [${r.id}] ${c}`),
    );
    if (conflictLines.length > 0) {
      console.log(
        `\n[Mixed Suite A] Detected cross-engine conflicts / >${MIXED_CONTACT_GAP_WARN_MM}mm gaps (${conflictLines.length}):\n` +
          conflictLines.join('\n'),
      );
    } else {
      console.log('\n[Mixed Suite A] No cross-engine conflicts or >100mm gaps detected.');
    }

    for (const r of results) {
      expect(r.hasBadKnee, `${r.id}: backward knee hyper-extension detected`).toBe(false);
      expect(
        r.maxHeadJerkDeg,
        `${r.id}: head jerk ${r.maxHeadJerkDeg}deg >= ${MIXED_MAX_HEAD_JERK_DEG}deg`,
      ).toBeLessThan(MIXED_MAX_HEAD_JERK_DEG);
      expect(
        r.floorErrorMm,
        `${r.id}: floor error ${r.floorErrorMm}mm >= ${MIXED_MAX_FLOOR_ERROR_MM}mm`,
      ).toBeLessThan(MIXED_MAX_FLOOR_ERROR_MM);
    }
  });
});
