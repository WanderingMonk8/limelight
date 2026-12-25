import { describe, expect, it } from 'vitest';
import {
  ANATOMICAL_MAX_FLOOR_ERROR_MM,
  ANATOMICAL_MAX_HEAD_JERK_DEG,
  CONTACT_GAP_PRIORITY_THRESHOLD_MM,
  EXPANDED_TOUCH_SCENARIOS,
  runExpandedTouchSuite,
} from '../gauntlet/suites/expandedTouch';

describe('Suite 4: Expanded Multi-Position Physical Touch', () => {
  it('runs all 16 touch scenarios, checks anatomical invariants, and flags >80mm gaps', () => {
    expect(EXPANDED_TOUCH_SCENARIOS.length).toBeGreaterThanOrEqual(12);

    const results = runExpandedTouchSuite();
    console.table(
      results.map((r) => ({
        id: r.id,
        heights: r.heightPair,
        actions: r.detectedInteractions.join('+'),
        targetAnchor: r.targetAnchor,
        contactGapMm: r.contactGapMm,
        finalRootDistMm: r.finalRootDistMm,
        maxHeadJerkDeg: r.maxHeadJerkDeg,
        maxFloorErrorMm: r.maxFloorErrorMm,
        hasBadKnee: r.hasBadKnee,
        anatomicalPass: r.anatomicalPass,
        priorityGap: r.contactGapMm > CONTACT_GAP_PRIORITY_THRESHOLD_MM ? '>80mm' : 'ok',
      })),
    );

    const highGapScenarios = [...results]
      .filter((r) => r.contactGapMm > CONTACT_GAP_PRIORITY_THRESHOLD_MM)
      .sort((a, b) => b.contactGapMm - a.contactGapMm);

    if (highGapScenarios.length > 0) {
      console.log(
        `\n[Suite 4] Scenarios with contactGapMm > ${CONTACT_GAP_PRIORITY_THRESHOLD_MM}mm (${highGapScenarios.length}/${results.length}):\n` +
          highGapScenarios
            .map(
              (r) =>
                `  - ${r.id} (${r.heightPair}, anchor=${r.targetAnchor}): ${r.contactGapMm}mm (rootDist=${r.finalRootDistMm}mm)`,
            )
            .join('\n'),
      );
    } else {
      console.log(
        `\n[Suite 4] All ${results.length} scenarios achieved contactGapMm <= ${CONTACT_GAP_PRIORITY_THRESHOLD_MM}mm.`,
      );
    }

    for (const r of results) {
      expect(r.hasBadKnee, `${r.id}: knee hyper-extension detected`).toBe(false);
      expect(
        r.maxHeadJerkDeg,
        `${r.id}: head jerk ${r.maxHeadJerkDeg}deg >= ${ANATOMICAL_MAX_HEAD_JERK_DEG}deg`,
      ).toBeLessThan(ANATOMICAL_MAX_HEAD_JERK_DEG);
      expect(
        r.maxFloorErrorMm,
        `${r.id}: floor error ${r.maxFloorErrorMm}mm >= ${ANATOMICAL_MAX_FLOOR_ERROR_MM}mm`,
      ).toBeLessThan(ANATOMICAL_MAX_FLOOR_ERROR_MM);
      expect(r.anatomicalPass, `${r.id}: anatomicalPass should be true`).toBe(true);
    }
  });
});
