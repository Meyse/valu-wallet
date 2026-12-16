// "Lock your wallet" (option B) at Creating: the phone lock secret is used exactly where the typed
// password is (createProfileFromSeed, the session password), the record says deviceLock, and no
// Face ID entry is written. The password path is unchanged. Add profile in a phone lock session
// makes a phone lock account with the same secret.
// Real storage and store; the account loader (network, chains) is mocked at its module.
jest.setTimeout(60000);

jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));
jest.mock('../../../utils/keychain/biometrics', () => ({
  ...jest.requireActual('../../../utils/keychain/biometrics'),
  storeBiometricPassword: jest.fn(async () => {}),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  installMemoryFiles,
  installMemoryKeychain,
  seedAccounts,
  signInAs,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {setAccounts, signOut} from '../../../actions/actionCreators';
import {updateUsers} from '../../../utils/asyncStore/authDataStorage';
import {decryptkey} from '../../../utils/seedCrypt';
import {storeBiometricPassword} from '../../../utils/keychain/biometrics';
import {initializeAccountData} from '../../../actions/actionDispatchers';
import {createWallet} from '../createWallet';
import {hashAccountId} from '../../../utils/crypto/hash';

const SECRET = Buffer.alloc(32, 1).toString('base64');
const PHRASE = 'fixture recovery phrase for the device lock test only';

const run = changes => ({
  mode: 'onboarding',
  path: 'import',
  profileName: 'Main wallet',
  secret: PHRASE,
  password: SECRET,
  seedHasZ: false,
  testProfile: true,
  useBiometrics: false,
  cloudBackupId: null,
  ...changes,
});

const fresh = async () => {
  await AsyncStorage.clear();
  installMemoryKeychain();
  installMemoryFiles();
  store.dispatch(signOut());
  store.dispatch(setAccounts([]));
};

describe('Creating with the phone lock', () => {
  beforeEach(async () => {
    await fresh();
    storeBiometricPassword.mockClear();
    initializeAccountData.mockClear();
  });

  it('B path: the secret encrypts the wallet and opens the session; the record says deviceLock; no Face ID entry', async () => {
    await createWallet(run({deviceLock: true, useBiometrics: true}), {getState: store.getState, dispatch: store.dispatch});
    const [user] = await storedUsers();
    expect(user.deviceLock).toBe(true);
    expect(user.biometry).toBe(false);
    expect(decryptkey(SECRET, user.encryptedKeys.electrum)).toBe(PHRASE);
    expect(JSON.stringify(user)).not.toContain(SECRET);
    expect(storeBiometricPassword).not.toHaveBeenCalled();
    expect(initializeAccountData).toHaveBeenCalledWith(expect.objectContaining({deviceLock: true}), SECRET);
  });

  it('after Restore from backup the new wallet becomes the default before onboarding ends', async () => {
    // The phone holds a wallet it can no longer open (its secret is gone), and it is the default.
    await seedAccounts([{name: 'Old wallet', password: SECRET}]);
    await updateUsers(users => users.map(user => ({...user, deviceLock: true})));
    store.dispatch(signOut());
    store.dispatch(setAccounts(await storedUsers()));
    const {saveGeneralSettings} = require('../../../actions/actions/WalletSettings');
    store.dispatch(await saveGeneralSettings({defaultAccount: hashAccountId('Old wallet')}));
    const NEW = Buffer.alloc(32, 7).toString('base64');
    await createWallet(run({password: NEW, deviceLock: true}), {getState: store.getState, dispatch: store.dispatch});
    // Stored, not only in the store: a cold start opens the restored wallet.
    const {loadSettings} = require('../../../utils/asyncStore/settingsStorage');
    expect((await loadSettings()).generalWalletSettings.defaultAccount).toBe(hashAccountId('Main wallet'));
  });

  it('the default is written before the profile: a sign-in that fails after the save still opens the new wallet next time', async () => {
    await seedAccounts([{name: 'Old wallet', password: SECRET}]);
    store.dispatch(signOut());
    store.dispatch(setAccounts(await storedUsers()));
    initializeAccountData.mockRejectedValueOnce(new Error('network down'));
    await expect(
      createWallet(run({password: Buffer.alloc(32, 8).toString('base64'), deviceLock: true}), {
        getState: store.getState,
        dispatch: store.dispatch,
      }),
    ).rejects.toThrow('network down');
    expect((await storedUsers()).map(u => u.id)).toContain('Main wallet');
    const {loadSettings} = require('../../../utils/asyncStore/settingsStorage');
    expect((await loadSettings()).generalWalletSettings.defaultAccount).toBe(hashAccountId('Main wallet'));
  });

  it('password path: unchanged (no deviceLock, the Face ID entry holds the typed password)', async () => {
    await createWallet(run({password: 'typed fixture password', useBiometrics: true}), {
      getState: store.getState,
      dispatch: store.dispatch,
    });
    const [user] = await storedUsers();
    expect(Object.prototype.hasOwnProperty.call(user, 'deviceLock')).toBe(false);
    expect(decryptkey('typed fixture password', user.encryptedKeys.electrum)).toBe(PHRASE);
    expect(storeBiometricPassword).toHaveBeenCalledWith('valu.accounts.shared', 'typed fixture password', {vaultHandle: null});
  });

  it('Add profile in a phone lock session: the new account uses the session secret and is a phone lock account', async () => {
    await seedAccounts([{name: 'Main wallet', password: SECRET}]);
    await updateUsers(users => users.map(user => ({...user, deviceLock: true})));
    await signInAs('Main wallet', SECRET);
    await createWallet(
      run({mode: 'add', profileName: 'Trading', password: 'ignored', deviceLock: false}),
      {getState: store.getState, dispatch: store.dispatch},
      {closeOpenAccount: jest.fn(async () => {})},
    );
    const trading = (await storedUsers()).find(u => u.id === 'Trading');
    expect(trading.deviceLock).toBe(true);
    expect(decryptkey(SECRET, trading.encryptedKeys.electrum)).toBe(PHRASE);
    expect(storeBiometricPassword).not.toHaveBeenCalled();
  });
});
