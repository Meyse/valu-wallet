// Skip on Create a Valu@ address (mockup v2, Max 2026-12-16): Creating records the offer; Home then
// shows "Create your Valu ID" until the profile has an ID record. A save of the look keeps it.
import RNFS from 'react-native-fs';
import {readProfileLook, resetProfileLookCache, saveProfileLook, setValuIdOffer, writeValuId} from '../profileLook';
import {VALU_ID_OFFER_ROW, VALU_ID_ROW, valuIdRowOfLook} from '../../credentials/valuIdRow';

const HASH = 'ab12cd34ef56';

describe('Valu ID offer after Skip', () => {
  beforeEach(async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    await AsyncStorage.clear();
    resetProfileLookCache();
    RNFS.DocumentDirectoryPath = '/docs';
    RNFS.exists.mockResolvedValue(false);
  });

  it('no record: no row', async () => {
    expect(valuIdRowOfLook(await readProfileLook(HASH))).toBeNull();
  });

  it('the offer shows the "Create your Valu ID" row, stays through a save of the look, and goes once an ID is claimed', async () => {
    await setValuIdOffer(HASH);
    let look = await readProfileLook(HASH);
    expect(valuIdRowOfLook(look)).toBe(VALU_ID_OFFER_ROW);
    expect(VALU_ID_OFFER_ROW).toMatchObject({state: VALU_ID_ROW.OFFER, title: 'Create your Valu ID'});
    await saveProfileLook(HASH, {name: 'Bob', icon: {emoji: '🚀', color: '#5DB9BA'}, photo: null});
    resetProfileLookCache();
    look = await readProfileLook(HASH);
    expect(look.idOffer).toBe(true);
    expect(look.name).toBe('Bob');
    await writeValuId(HASH, {fqn: 'bob_4821.valuid@', label: 'bob_4821', identityAddress: 'iX', network: 'VRSCTEST', status: 'claiming', claimedAt: Date.now()});
    resetProfileLookCache();
    expect(valuIdRowOfLook(await readProfileLook(HASH)).state).toBe(VALU_ID_ROW.REGISTERING);
  });

  it('a failed read of the stored look fails the save, so the offer is not dropped (Codex review)', async () => {
    await setValuIdOffer(HASH);
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const getItem = AsyncStorage.getItem;
    AsyncStorage.getItem = jest.fn().mockRejectedValueOnce(new Error('disk')).mockImplementation((...a) => getItem(...a));
    try {
      await expect(saveProfileLook(HASH, {name: 'Bob', icon: null, photo: null})).rejects.toThrow('disk');
    } finally {
      AsyncStorage.getItem = getItem;
    }
    resetProfileLookCache();
    expect((await readProfileLook(HASH)).idOffer).toBe(true);
  });
});
