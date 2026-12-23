import { describe, expect, it } from 'vitest';
import { slugifyActorId, suggestNameFromFile } from '../ui/CharacterCreateModal';

describe('CharacterCreateModal helpers', () => {
  it('generates clean, collision-free actorId slugs from character names', () => {
    const existing = new Set(['aria', 'aria_2']);
    expect(slugifyActorId('Marcus Vance', existing)).toBe('marcus_vance');
    expect(slugifyActorId('Aria', existing)).toBe('aria_3');
    expect(slugifyActorId('   ', existing)).toBe('character');
  });

  it('suggests readable character names from dropped .vrm/.glb filenames', () => {
    const fakeVrm = { name: 'sakura_casual_v2.vrm' } as File;
    const fakeGlb = { name: 'elena-formal.glb' } as File;
    expect(suggestNameFromFile(fakeVrm)).toBe('sakura casual v2');
    expect(suggestNameFromFile(fakeGlb)).toBe('elena formal');
    expect(suggestNameFromFile(null)).toBe('');
  });
});
