import { describe, expect, it } from 'vitest';
import {
  buildProceduralRoom,
  generateRoomRecipe,
  hashLocationSeed,
} from '../spaces/ProceduralRoomGenerator';

describe('ProceduralRoomGenerator', () => {
  it('generates deterministic recipes per locationId and keeps furniture within walls', () => {
    const a1 = generateRoomRecipe({ locationId: 'loc_rainy_cafe', templateId: 'cafe_corner' });
    const a2 = generateRoomRecipe({ locationId: 'loc_rainy_cafe', templateId: 'cafe_corner' });
    const other = generateRoomRecipe({ locationId: 'loc_other_cafe', templateId: 'cafe_corner' });

    expect(a1).toEqual(a2);
    expect(hashLocationSeed('loc_rainy_cafe')).not.toBe(hashLocationSeed('loc_other_cafe'));
    expect(other.seed).not.toBe(a1.seed);

    for (const item of a1.furniture) {
      expect(Math.abs(item.position[0]) + item.width / 2).toBeLessThanOrEqual(a1.width / 2 + 0.01);
      expect(Math.abs(item.position[2]) + item.depth / 2).toBeLessThanOrEqual(a1.depth / 2 + 0.01);
    }
  });

  it('builds a MountedRoom with slot furniture, openings, propsPatch, and clean dispose', () => {
    const recipe = generateRoomRecipe({
      locationId: 'loc_apt_42',
      templateId: 'apartment_living',
    });
    const room = buildProceduralRoom(recipe);

    expect(room.root.getObjectByName('room_floor')).toBeTruthy();
    expect(room.root.getObjectByName('slot_table_center')).toBeTruthy();
    expect(room.root.getObjectByName('opening_window_main')).toBeTruthy();
    expect(room.getAnchor('center')).toBeTruthy();

    room.applyPropsPatch([
      { op: 'add', propId: 'mug', slot: 'table_center', kind: 'cup', color: '#e6dfd3' },
    ]);
    expect(room.propsGroup.getObjectByName('patch_mug')).toBeTruthy();

    room.applyPropsPatch([{ op: 'move', propId: 'mug', position: [0.2, 0.5, -0.4] }]);
    expect(room.propsGroup.getObjectByName('patch_mug')?.position.x).toBeCloseTo(0.2, 4);

    room.applyPropsPatch([{ op: 'remove', propId: 'mug' }]);
    expect(room.propsGroup.getObjectByName('patch_mug')).toBeUndefined();

    room.dispose();
  });
});
