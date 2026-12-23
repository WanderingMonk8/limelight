import { describe, expect, it } from 'vitest';
import { ModelStore } from '../utils/modelStore';

describe('ModelStore (persistent cast & model binaries)', () => {
  it('saves, loads, deletes binaries and keeps only one designated user character', async () => {
    const store = new ModelStore();
    const fakeVrmA = new Uint8Array([1, 2, 3, 4]).buffer;
    const fakeVrmB = new Uint8Array([5, 6, 7, 8, 9]).buffer;

    await store.saveCharacter(
      {
        actorId: 'aria',
        displayName: 'Aria',
        heightMeters: 1.65,
        isUser: false,
        source: 'custom_glb',
        fileName: 'aria.vrm',
        hasBinary: true,
        updatedAt: Date.now(),
      },
      fakeVrmA,
    );

    await store.saveCharacter(
      {
        actorId: 'user',
        displayName: 'Alex',
        heightMeters: 1.8,
        isUser: true,
        source: 'custom_glb',
        fileName: 'alex.vrm',
        hasBinary: true,
        updatedAt: Date.now(),
      },
      fakeVrmB,
    );

    expect(await store.listCharacters()).toHaveLength(2);
    expect((await store.getBinary('aria'))?.byteLength).toBe(4);
    expect((await store.getBinary('user'))?.byteLength).toBe(5);

    // Switch designated user character to Aria -> only Aria should be isUser: true
    await store.setUserCharacter('aria');
    const listAfter = await store.listCharacters();
    expect(listAfter.find((c) => c.actorId === 'aria')?.isUser).toBe(true);
    expect(listAfter.find((c) => c.actorId === 'user')?.isUser).toBe(false);

    await store.deleteCharacter('user');
    expect(await store.listCharacters()).toHaveLength(1);
    expect(await store.getBinary('user')).toBeNull();
  });

  it('persists and deletes per-character reference images', async () => {
    const store = new ModelStore();
    await store.saveReference({
      id: 'ref_1',
      actorId: 'aria',
      assetId: 'limelight_ref_aria_1',
      label: 'front.png',
      source: 'upload',
      isPrimary: true,
      dataUrl: 'data:image/png;base64,AAA',
      createdAt: Date.now(),
    });
    await store.saveReference({
      id: 'ref_2',
      actorId: 'aria',
      assetId: 'limelight_ref_aria_2',
      label: 'side.png',
      source: 'upload',
      isPrimary: false,
      dataUrl: 'data:image/png;base64,BBB',
      createdAt: Date.now(),
    });
    await store.saveReference({
      id: 'ref_3',
      actorId: 'user',
      assetId: 'limelight_ref_user_1',
      label: 'user.png',
      source: 'upload',
      isPrimary: true,
      dataUrl: 'data:image/png;base64,CCC',
      createdAt: Date.now(),
    });

    expect(await store.listReferences()).toHaveLength(3);
    await store.deleteReferencesForActor('aria');
    const remaining = await store.listReferences();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].actorId).toBe('user');
  });

  it('isolates roster, binaries, user designation, and references per chatId', async () => {
    const store = new ModelStore();
    const binA = new Uint8Array([1, 2, 3]).buffer;
    const binB = new Uint8Array([9, 8, 7, 6, 5]).buffer;

    await store.saveCharacter(
      {
        actorId: 'aria',
        displayName: 'Aria (Tavern)',
        heightMeters: 1.62,
        isUser: false,
        source: 'custom_glb',
        fileName: 'aria_tavern.vrm',
        hasBinary: true,
        updatedAt: Date.now(),
      },
      binA,
      'chat_1',
    );
    await store.saveCharacter(
      {
        actorId: 'aria',
        displayName: 'Aria (Sci-Fi)',
        heightMeters: 1.72,
        isUser: false,
        source: 'custom_glb',
        fileName: 'aria_scifi.vrm',
        hasBinary: true,
        updatedAt: Date.now(),
      },
      binB,
      'chat_2',
    );

    await store.setUserCharacter('aria', 'chat_1');

    const chat1List = await store.listCharacters('chat_1');
    const chat2List = await store.listCharacters('chat_2');
    expect(chat1List).toHaveLength(1);
    expect(chat2List).toHaveLength(1);
    expect(chat1List[0].displayName).toBe('Aria (Tavern)');
    expect(chat2List[0].displayName).toBe('Aria (Sci-Fi)');
    expect(chat1List[0].isUser).toBe(true);
    expect(chat2List[0].isUser).toBe(false);
    expect((await store.getBinary('aria', 'chat_1'))?.byteLength).toBe(3);
    expect((await store.getBinary('aria', 'chat_2'))?.byteLength).toBe(5);

    await store.saveReference(
      {
        id: 'ref_c1',
        actorId: 'aria',
        assetId: 'asset_c1',
        label: 'tavern.png',
        source: 'upload',
        isPrimary: true,
        dataUrl: 'data:image/png;base64,ONE',
        createdAt: Date.now(),
      },
      'chat_1',
    );
    await store.saveReference(
      {
        id: 'ref_c2',
        actorId: 'aria',
        assetId: 'asset_c2',
        label: 'scifi.png',
        source: 'upload',
        isPrimary: true,
        dataUrl: 'data:image/png;base64,TWO',
        createdAt: Date.now(),
      },
      'chat_2',
    );

    expect(await store.listReferences('chat_1')).toHaveLength(1);
    expect(await store.listReferences('chat_2')).toHaveLength(1);
    expect((await store.listReferences('chat_1'))[0].label).toBe('tavern.png');
    expect((await store.listReferences('chat_2'))[0].label).toBe('scifi.png');

    await store.deleteReferencesForActor('aria', 'chat_1');
    expect(await store.listReferences('chat_1')).toHaveLength(0);
    expect(await store.listReferences('chat_2')).toHaveLength(1);

    await store.deleteCharacter('aria', 'chat_1');
    expect(await store.listCharacters('chat_1')).toHaveLength(0);
    expect(await store.getBinary('aria', 'chat_1')).toBeNull();
    expect(await store.listCharacters('chat_2')).toHaveLength(1);
    expect((await store.getBinary('aria', 'chat_2'))?.byteLength).toBe(5);
  });
});
