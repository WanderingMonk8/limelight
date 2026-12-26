import { describe, expect, it } from 'vitest';
import { StageStateStore } from '../continuity/StageStateStore';
import { LocationRegistry } from '../spaces/LocationRegistry';
import { buildRoomTemplate } from '../spaces/RoomTemplateLoader';

describe('StageStateStore & LocationRegistry', () => {
  it('stores isolated snapshots per (messageId, swipeId) branch and applies propsPatch deltas', () => {
    const store = new StageStateStore();
    const base = store.createOrClone('msg-1', '0');
    const updated = store.applyPropsPatch(base, [
      { op: 'add', propId: 'cup_1', slot: 'table_center', kind: 'cup' },
      { op: 'add', propId: 'jacket_pile', kind: 'clothes_pile', position: [0.3, 0, 0.2] },
    ]);
    const withActor = store.updateActor(updated, 'aria', { wetness: 0.65, endExpression: 'guarded' });

    store.set(withActor);
    store.set(store.createOrClone('msg-1', '1', store.applyPropsPatch(base, [])));

    const swipe0 = store.get('msg-1', '0');
    const swipe1 = store.get('msg-1', '1');
    expect(swipe0?.propsPatch).toHaveLength(2);
    expect(swipe0?.actors.aria.wetness).toBeCloseTo(0.65);
    expect(swipe1?.propsPatch).toHaveLength(0);

    const moved = store.applyPropsPatch(swipe0!, [
      { op: 'move', propId: 'cup_1', position: [0.5, 0.72, -0.4] },
      { op: 'remove', propId: 'jacket_pile' },
    ]);
    expect(moved.propsPatch).toHaveLength(1);
    expect(moved.propsPatch[0].position).toEqual([0.5, 0.72, -0.4]);
  });

  it('resolves locations using 3-state continue / revisit / new_location logic', () => {
    const registry = new LocationRegistry('chat-test');

    const first = registry.resolve({
      requestedMode: 'new_location',
      locationId: 'loc_apt',
      previousLocationId: null,
      name: 'Apartment',
      templateId: 'apartment_living',
    });
    expect(first.action).toBe('new_location');
    expect(first.needsReload).toBe(true);

    const same = registry.resolve({
      requestedMode: 'continue',
      locationId: 'loc_apt',
      previousLocationId: 'loc_apt',
    });
    expect(same.action).toBe('continue');
    expect(same.needsReload).toBe(false);

    const other = registry.resolve({
      requestedMode: 'new_location',
      locationId: 'loc_cafe',
      previousLocationId: 'loc_apt',
      templateId: 'cafe_corner',
    });
    expect(other.action).toBe('new_location');

    const revisit = registry.resolve({
      requestedMode: 'revisit',
      locationId: 'loc_apt',
      previousLocationId: 'loc_cafe',
    });
    expect(revisit.action).toBe('revisit');
    expect(revisit.needsReload).toBe(true);
    expect(registry.listIndex()).toHaveLength(2);
  });

  it('mounts and disposes Mode B 3D room templates cleanly', () => {
    const room = buildRoomTemplate('cafe_corner');
    expect(room.getAnchor('center')).not.toBeNull();
    room.applyPropsPatch([{ op: 'add', propId: 'mug_1', slot: 'table_center', kind: 'cup' }]);
    expect(room.propsGroup.children).toHaveLength(1);
    room.applyPropsPatch([{ op: 'remove', propId: 'mug_1' }]);
    expect(room.propsGroup.children).toHaveLength(0);
    room.dispose();
  });

  it('persists and reuses a generated RoomRecipe across revisits and hydration within the same chat', async () => {
    const { generateRoomRecipe } = await import('../spaces/ProceduralRoomGenerator');
    const store = new Map<string, unknown>();
    const storage = {
      get: <T>(k: string) => (store.has(k) ? (store.get(k) as T) : null),
      set: (k: string, v: unknown) => {
        store.set(k, v);
      },
      remove: (k: string) => {
        store.delete(k);
      },
    };
    const reg1 = new LocationRegistry('chat-reuse', storage);

    const created = reg1.resolve({
      requestedMode: 'new_location',
      locationId: 'loc_rainy_cafe',
      previousLocationId: null,
      name: 'Rainy Café',
      templateId: 'cafe_corner',
    });
    const recipe = generateRoomRecipe({
      locationId: 'loc_rainy_cafe',
      templateId: 'cafe_corner',
      label: 'Rainy Café',
    });
    reg1.saveRecipe('loc_rainy_cafe', recipe);

    // Simulate reload / second session in the same chat
    const reg2 = new LocationRegistry('chat-reuse', storage);
    await reg2.hydrate();
    const revisited = reg2.resolve({
      requestedMode: 'revisit',
      locationId: 'loc_rainy_cafe',
      previousLocationId: 'loc_other',
    });

    expect(created.action).toBe('new_location');
    expect(revisited.action).toBe('revisit');
    expect(revisited.manifest.recipe).toEqual(recipe);
  });
});
