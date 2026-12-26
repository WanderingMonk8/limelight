import { describe, expect, it } from 'vitest';
import {
  CHARACTER_BODY_SLIDERS,
  applySliderValuesToMorphs,
  scanCardForCharacters,
} from '../quickcast/CardScanner';

describe('CardScanner & Skyrim-style sliders', () => {
  it('scans card metadata and user persona into pre-populated AutoCast candidates', () => {
    const results = scanCardForCharacters({
      cardName: 'Elena Vance',
      description: 'A tall athletic woman, 178 cm, with a calm demeanor.',
      avatarUrl: 'https://example.com/elena.png',
      userName: 'Ken',
      userDescription: 'An average man.',
    });

    expect(results).toHaveLength(2);
    expect(results[0].actorId).toBe('elena_vance');
    expect(results[0].avatarUrl).toBe('https://example.com/elena.png');
    expect(results[0].profile.heightMeters).toBeCloseTo(1.78, 2);
    expect(results[0].profile.baseMesh).toBe('fem_base');

    expect(results[1].actorId).toBe('user');
    expect(results[1].isUserPersona).toBe(true);
    expect(results[1].profile.baseMesh).toBe('masc_base');
  });

  it('merges and clamps body slider values cleanly', () => {
    expect(CHARACTER_BODY_SLIDERS.length).toBeGreaterThanOrEqual(6);
    const merged = applySliderValuesToMorphs(
      { hip_width: 0.1 },
      { shoulder_width: 5, waist_width: -3, chest_size: 1.25 },
    );
    expect(merged.hip_width).toBeCloseTo(0.1, 3);
    expect(merged.shoulder_width).toBe(1);
    expect(merged.waist_width).toBe(-1);
    expect(merged.chest_size).toBeCloseTo(1.25, 3);
  });
});
