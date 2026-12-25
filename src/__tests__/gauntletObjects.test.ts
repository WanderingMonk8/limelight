import { describe, expect, it } from 'vitest';
import { inferObjectActionFromText } from '../interaction/ObjectInteractionEngine';
import {
  OBJECT_MANIPULATION_SCENARIOS,
  runObjectManipulationScenario,
} from '../gauntlet/suites/objectManipulation';

describe('Animation Gauntlet — Suite 1: Object Manipulation', () => {
  it('infers all 5 object actions from natural language text', () => {
    expect(inferObjectActionFromText('She picks up the cup from the counter.')).toBe('pick_up_cup');
    expect(inferObjectActionFromText('He takes a sip from his mug.')).toBe('drink_cup');
    expect(inferObjectActionFromText('She places the cup down on the table.')).toBe('place_cup');
    expect(inferObjectActionFromText('Maya kicks the ball across the room.')).toBe('kick_ball');
    expect(inferObjectActionFromText('Elena reaches for the book.')).toBe('reach_object');
  });

  it('runs all Suite 1 scenarios and enforces anatomical realism', () => {
    const reports = OBJECT_MANIPULATION_SCENARIOS.map((s) => runObjectManipulationScenario(s));

    const rows = reports.map((r) => ({
      id: r.id,
      action: r.detectedAction,
      gapMm: r.gripOrStrikeGapMm,
      ballMovedM: r.ballMovedMeters,
      liftedM: r.liftedMeters,
      jerkDeg: r.maxJointJerkDeg,
      floorErrMm: r.maxFloorErrorMm,
      badKnee: r.hasBadKnee,
      heldEnd: r.heldAtEnd,
    }));
    console.table(rows);

    for (const r of reports) {
      expect(r.hasBadKnee).toBe(false);
      expect(r.maxFloorErrorMm).toBeLessThan(25);
      expect(r.maxJointJerkDeg).toBeLessThan(20);
    }

    const pickUp = reports.find((r) => r.id === 'pick_up_cup')!;
    expect(pickUp.heldAtEnd).toBe(true);
    expect(pickUp.liftedMeters).toBeGreaterThan(0.05);
    expect(pickUp.gripOrStrikeGapMm).toBeLessThan(90);

    const drink = reports.find((r) => r.id === 'drink_cup')!;
    expect(drink.heldAtEnd).toBe(true);
    expect(drink.gripOrStrikeGapMm).toBeLessThan(120);

    const place = reports.find((r) => r.id === 'place_cup')!;
    expect(place.heldAtEnd).toBe(false);
    expect(place.gripOrStrikeGapMm).toBeLessThan(90);

    const kick = reports.find((r) => r.id === 'kick_ball')!;
    expect(kick.ballMovedMeters).toBeGreaterThan(0.5);

    const reach = reports.find((r) => r.id === 'reach_object')!;
    expect(reach.gripOrStrikeGapMm).toBeLessThan(90);
  });
});
