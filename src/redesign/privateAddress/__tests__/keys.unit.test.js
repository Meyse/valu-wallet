// The private seed of a profile: saved and loaded by the step, and brought back by each way to recover. Real: the storage
// and its encryption, the profile records, the creation of a profile from words, the key derivation of the wallet, the
// cloud file and the card record. Faked: only the native Sapling calls (one seed text gives one key, another text another
// key), the network and the light wallet.
import {ECPair, networks} from '@bitgo/utxo-lib';
import createHash from 'create-hash';
import {SaplingPaymentAddress} from 'verus-typescript-primitives';

const sha = text => createHash('sha256').update(text).digest();
const mockTools = {
  // 169 bytes that depend on the exact text of the seed.
  deriveSaplingSpendingKey: jest.fn(async seed => ({extsk: Buffer.concat(Array(6).fill(sha(seed))).subarray(0, 169).toString('hex')})),
  deriveShieldedAddress: async extsk => new SaplingPaymentAddress({d: sha(`d${extsk}`).subarray(0, 11), pkD: sha(`p${extsk}`)}).toAddressString(),
  deriveViewingKey: async () => 'viewing key',
};
jest.mock('react-native-verus', () => ({
  get Tools() {
    return mockTools;
  },
}));
jest.mock('react-native-randombytes', () => ({randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length))}));
const mockOpened = jest.fn();
jest.mock('../../../actions/actionDispatchers', () => ({initializeAccountData: (...a) => mockOpened(...a)}));
const mockSync = jest.fn(async () => {});
jest.mock('../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager', () => ({initDlightWallet: (...a) => mockSync(...a), closeDlightWallet: jest.fn()}));
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({refreshActiveChainLifecycles: jest.fn(), clearChainLifecycle: jest.fn()}));

import {setUserCoins} from '../../../actions/actions/coins/Coins';
import {authenticateAccount} from '../../../actions/actions/UserData';
import {setAccounts, setCoinList, signIntoAuthenticatedAccount, signOut} from '../../../actions/actionCreators';
import {hashAccountId} from '../../../utils/crypto/hash';
import {requestPrivKey, requestSeeds} from '../../../utils/auth/authBox';
import {backupLosesPrivateKey, newBackupId, openCloudBackup, listCloudBackups, saveCloudBackup} from '../../../utils/cloudBackup/cloudBackup';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {decryptkey} from '../../../utils/seedCrypt';
import {setKdfBackend} from '../../../utils/crypto/kdf';
import {createProfileFromSeed} from '../../../utils/profile/createProfileFromSeed';
import {buildWalletBackupOrdinal, walletBackupOrdinalToMnemonic} from '../../../utils/walletBackup/walletBackup';
import {seedAccounts, store, userNamed} from '../../../tests/helpers/accountFixtures';
import {createWallet} from '../../onboarding/createWallet';
import {secretHasShieldedSeed} from '../../logic/recoverySecret';
import {addPrivateSeed, loadedPrivateAddress, ownPrivateAddress} from '../keys';

const TESTNET = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const MAINNET = 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV';
const PASSWORD = 'fixture password';
// The BIP39 test vectors (public, no funds).
const WORDS = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic avoid letter advice cage absurd amount doctor acoustic bless';
const WORDS_12 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const WIF = ECPair.fromPrivateKeyBuffer(Buffer.alloc(32, 9), networks.verus).toWIF();

jest.setTimeout(30000);
// The profile opens as an unlock does it: every key from the stored, encrypted seeds.
const unlock = async (account, password) => {
  store.dispatch(await authenticateAccount(account, password));
  // As the saga of the app does it (sagas/coins.js), which no test starts.
  store.dispatch({type: 'SET_USER_COINS_COMPLETE', payload: {...setUserCoins(store.getState().coins.activeCoinList, account.id).payload, status: {}, allSubWallets: {}}});
  store.dispatch(signIntoAuthenticatedAccount());
};
beforeEach(async () => {
  jest.clearAllMocks();
  mockOpened.mockImplementation(unlock);
  await seedAccounts([]);
  store.dispatch(signOut());
  store.dispatch(setAccounts([]));
  store.dispatch(setCoinList([]));
});
const account = () => store.getState().authentication.activeAccount;
// A profile without a private seed: testnet profiles, and mainnet ones of older app versions.
const profile = (seed, {name = 'Profile 1', testProfile = true} = {}) =>
  createProfileFromSeed({profileName: name, password: PASSWORD, seed, accounts: store.getState().authentication.accounts, activeCoinList: store.getState().coins.activeCoinList, dispatch: store.dispatch, testProfile});
// "I have a profile" with this secret, as the onboarding makes it (OnboardingContext, Creating.js).
const recover = async (secret, name) => {
  await createWallet({path: 'import', profileName: name, secret, password: PASSWORD, seedHasZ: secretHasShieldedSeed(secret), testProfile: true, useBiometrics: false, cloudBackupId: null}, {getState: store.getState, dispatch: store.dispatch});
  expect(account().id).toBe(name);
  return ownPrivateAddress(TESTNET);
};

it.each([['testnet', TESTNET, 'VRSCTEST', true], ['mainnet', MAINNET, 'VRSC', false]])('saves the seed once and loads the key into the open profile (%s)', async (network, systemID, coin, testProfile) => {
  await profile(WORDS, {testProfile});
  const before = await ownPrivateAddress(systemID);
  expect(before).toMatchObject({loaded: false, fromWords: true, saved: false});
  expect(loadedPrivateAddress(systemID)).toBeNull();
  await expect(requestPrivKey(coin, 'dlight_private')).rejects.toThrow();

  await addPrivateSeed(systemID);
  expect(loadedPrivateAddress(systemID)).toBe(before.address);
  expect(await requestPrivKey(coin, 'dlight_private')).toHaveLength(338);
  // The same text as the main seed: that is what each recovery starts from.
  expect(await requestSeeds()).toMatchObject({electrum: WORDS, dlight_private: WORDS});
  expect(JSON.stringify(await userNamed('Profile 1'))).not.toContain('letter advice');
  await new Promise(r => setTimeout(r, 0));
  expect(mockSync.mock.calls.map(([c]) => c.id)).toEqual([coin]);

  const stored = (await userNamed('Profile 1')).encryptedKeys;
  await addPrivateSeed(systemID);
  expect((await userNamed('Profile 1')).encryptedKeys).toEqual(stored);

  // After a lock and an unlock: the same address.
  await unlock(await userNamed('Profile 1'), PASSWORD);
  expect(await ownPrivateAddress(systemID)).toEqual({address: before.address, loaded: true, fromWords: true, saved: true});
});

it('goes on with a seed that was saved but not loaded', async () => {
  await profile(WORDS);
  const {addEncryptedKey} = require('../../../actions/actions/UserData');
  store.dispatch(await addEncryptedKey(hashAccountId('Profile 1'), 'dlight_private', WORDS, PASSWORD));
  expect(await ownPrivateAddress(TESTNET)).toMatchObject({loaded: false, saved: true, fromWords: true});
  await addPrivateSeed(TESTNET);
  expect(await ownPrivateAddress(TESTNET)).toMatchObject({loaded: true});
});

it('saves nothing when the password changes at the same time: one password still opens the whole profile', async () => {
  await profile(WORDS);
  const {resetUserPwd} = require('../../../utils/asyncStore/authDataStorage');
  const {accountHash} = account();
  // Both start with the old password; the change is first in the queue of the storage.
  const change = resetUserPwd(accountHash, 'a new password', PASSWORD);
  await expect(addPrivateSeed(TESTNET)).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  await change;
  const {encryptedKeys} = await userNamed('Profile 1');
  expect(decryptkey('a new password', encryptedKeys.electrum)).toBe(WORDS);
  expect(encryptedKeys.dlight_private ?? null).toBeNull();
  // The next try, after an unlock with the new password.
  await unlock(await userNamed('Profile 1'), 'a new password');
  await addPrivateSeed(TESTNET);
  expect(decryptkey('a new password', (await userNamed('Profile 1')).encryptedKeys.dlight_private)).toBe(WORDS);
});

it('goes on when the seed was written but the app was not told', async () => {
  await profile(WORDS);
  const write = SecureStorage.setItem;
  const spy = jest.spyOn(SecureStorage, 'setItem').mockImplementationOnce(async (...a) => {
    await write.apply(SecureStorage, a);
    throw new Error('no answer');
  });
  await expect(addPrivateSeed(TESTNET)).rejects.toThrow('no answer');
  spy.mockRestore();
  await addPrivateSeed(TESTNET);
  expect(await ownPrivateAddress(TESTNET)).toMatchObject({loaded: true, saved: true});
});

it('a lock during the write, then an unlock with the old profile list: the next try loads the saved seed', async () => {
  await profile(WORDS);
  const old = store.getState().authentication.accounts.find(a => a.accountHash === account().accountHash);
  const write = SecureStorage.setItem;
  const spy = jest.spyOn(SecureStorage, 'setItem').mockImplementationOnce(async (...a) => {
    await write.apply(SecureStorage, a);
    store.dispatch(signOut());
  });
  await expect(addPrivateSeed(TESTNET)).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  spy.mockRestore();
  const {dlight_private: saved} = (await userNamed('Profile 1')).encryptedKeys;
  expect(decryptkey(PASSWORD, saved)).toBe(WORDS);
  // The worst case: the list in the app does not have it, so the step is offered again.
  store.dispatch(setAccounts([old]));
  await unlock(old, PASSWORD);
  expect(await ownPrivateAddress(TESTNET)).toMatchObject({loaded: false, saved: false, fromWords: true});
  await addPrivateSeed(TESTNET);
  expect(await ownPrivateAddress(TESTNET)).toMatchObject({loaded: true, saved: true, fromWords: true});
  expect((await userNamed('Profile 1')).encryptedKeys.dlight_private).toBe(saved);
});

it('saves nothing when the key cannot be made', async () => {
  await profile(WORDS);
  mockTools.deriveSaplingSpendingKey.mockRejectedValueOnce(new Error('native'));
  await expect(addPrivateSeed(TESTNET)).rejects.toThrow('native');
  expect((await userNamed('Profile 1')).encryptedKeys.dlight_private ?? null).toBeNull();
});

it.each([['12 words', WORDS_12], ['a private key', WIF], ['24 words with two spaces, which nobody types back', WORDS.replace(' ', '  ')]])('makes none from %s', async (name, seed) => {
  await profile(seed);
  expect(await ownPrivateAddress(TESTNET)).toEqual({address: null, loaded: false, fromWords: false, saved: false});
  await expect(addPrivateSeed(TESTNET)).rejects.toThrow();
  expect((await userNamed('Profile 1')).encryptedKeys.dlight_private ?? null).toBeNull();
});

describe('the 24 words bring the same address back', () => {
  let address;
  let cloud;
  let card;
  // One backup of each kind before the step, and one after it.
  const backUp = async () => {
    const seeds = await requestSeeds();
    // The screens refuse a backup that loses the private key: this one does not.
    expect(backupLosesPrivateKey(seeds)).toBe(false);
    await saveCloudBackup({store: cloud, seed: seeds.electrum, password: PASSWORD, backupId: await newBackupId()});
    card.push(await buildWalletBackupOrdinal({mnemonic: seeds.electrum, password: PASSWORD, kdfIters: 1}));
  };
  beforeEach(async () => {
    setKdfBackend(require('../../../tests/helpers/nodeKdfBackend'));
    const files = new Map();
    cloud = {kind: 'icloud', list: async () => [...files.keys()], read: async n => files.get(n), write: async (n, t) => files.set(n, t), remove: async n => files.delete(n)};
    card = [];
    await profile(WORDS);
    await backUp();
    await addPrivateSeed(TESTNET);
    ({address} = await ownPrivateAddress(TESTNET));
    await backUp();
  });

  it('typed, from a cloud backup and from a card, made before and after the step', async () => {
    expect(await recover(WORDS, 'Typed')).toEqual({address, loaded: true, fromWords: true, saved: true});
    const {backups} = await listCloudBackups(cloud);
    expect(backups.flatMap(b => b.files)).toHaveLength(2);
    for (const [i, backup] of backups.entries()) {
      const {seed} = await openCloudBackup(backup, PASSWORD);
      expect((await recover(seed, `Cloud ${i}`)).address).toBe(address);
    }
    for (const [i, ordinal] of card.entries()) {
      expect((await recover(walletBackupOrdinalToMnemonic({walletBackupOrdinal: ordinal, password: PASSWORD}), `Card ${i}`)).address).toBe(address);
    }
    // Other words, another address: the check above can fail.
    expect((await recover(`${'abandon '.repeat(23)}art`, 'Other')).address).not.toBe(address);
  });
});
