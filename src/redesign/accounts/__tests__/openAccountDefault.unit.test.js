// Round 2, point 7: the user made an account in the old wallet UI, came back with "New wallet UI"
// with that account open, locked, and unlocked with Face ID: the app opened another account. The
// new UI takes over the open account and saves it as the default (last open) account, with the
// same save a switch uses (saveGeneralSettings({defaultAccount})).
// Real storage and store.
jest.setTimeout(60000);

import {P1, hashOf, seedAccounts, signInAs, store} from '../../../tests/helpers/accountFixtures';
import {signOut} from '../../../actions/actionCreators';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {SETTINGS_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {saveGeneralSettings} from '../../../actions/actions/WalletSettings';
import {rememberOpenAccount} from '../accountActions';

const storedDefault = async () =>
  JSON.parse(await SecureStorage.getItem(SETTINGS_STORAGE_INTERNAL_KEY)).generalWalletSettings.defaultAccount;
const stateDefault = () => store.getState().settings.generalWalletSettings.defaultAccount;

describe('The new UI saves the account it takes over as the default account', () => {
  beforeEach(async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1, biometry: true},
      {name: 'Made in old UI', password: P1, biometry: false},
    ]);
    // The default is still the account of the last unlock, not the one made in the old UI.
    store.dispatch(await saveGeneralSettings({defaultAccount: hashOf('Main wallet')}));
    await signInAs('Made in old UI', P1);
  });

  it('saves the open account, in the store and in storage', async () => {
    expect(stateDefault()).toBe(hashOf('Main wallet'));
    await rememberOpenAccount();
    expect(stateDefault()).toBe(hashOf('Made in old UI'));
    expect(await storedDefault()).toBe(hashOf('Made in old UI'));
  });

  it('writes nothing when the open account is the default already', async () => {
    await rememberOpenAccount();
    const write = jest.spyOn(SecureStorage, 'setItem');
    await rememberOpenAccount();
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });

  it('writes nothing when the wallet is locked', async () => {
    store.dispatch(signOut());
    await rememberOpenAccount();
    expect(await storedDefault()).toBe(hashOf('Main wallet'));
  });

  it('a failed save is not an error: the next unlock opens the account it did before', async () => {
    const write = jest.spyOn(SecureStorage, 'setItem').mockRejectedValue(new Error('write failed'));
    await expect(rememberOpenAccount()).resolves.toBeUndefined();
    write.mockRestore();
    expect(stateDefault()).toBe(hashOf('Main wallet'));
  });
});
