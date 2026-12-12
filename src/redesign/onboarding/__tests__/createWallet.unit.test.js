// Review finding 1 (onboarding two routes): startup can fail before it loads the accounts, so the
// store can show no accounts while one is on the phone. A creation with the name of that account
// must be refused without a change to any record of it. Only storage is real-or-mocked here
// (AsyncStorage mock from debug/setupJest.js, SecureStorage on top of it).
import AsyncStorage from '@react-native-async-storage/async-storage';
import {storeUser} from '../../../utils/asyncStore/authDataStorage';
import {hashAccountId} from '../../../utils/crypto/hash';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {recordNeedsBackup, rememberCloudBackupId, markBackedUp, readBackup} from '../../state/backupState';
import {createWallet} from '../createWallet';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';

// The BIP39 test vector (public, holds no funds).
const PHRASE_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ' +
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';

const NAME = 'Main wallet';
const backupKey = name => `valu.redesign.backup.${hashAccountId(name)}`;
const welcomeKey = name => `valu.redesign.welcome.${hashAccountId(name)}`;

// The store after a startup that failed before fetchUsers: no accounts.
const staleStore = () => ({
  getState: () => ({authentication: {accounts: []}, coins: {activeCoinList: []}}),
  dispatch: jest.fn(),
});

const run = changes => ({
  path: 'import',
  profileName: NAME,
  secret: PHRASE_24,
  password: 'fixture password',
  seedHasZ: true,
  testProfile: true,
  useBiometrics: false,
  cloudBackupId: null,
  ...changes,
});

describe('createWallet with a stale account list', () => {
  let before;
  let welcomeBefore;

  beforeEach(async () => {
    await AsyncStorage.clear();
    // Account A is on the phone, backed up to the cloud file "file-A".
    await storeUser({userName: NAME, password: 'original password', seeds: {electrum: 'original seed'}}, []);
    const hash = hashAccountId(NAME);
    await recordNeedsBackup(hash);
    await rememberCloudBackupId(hash, 'file-A');
    await markBackedUp(hash, 'cloud');
    await AsyncStorage.setItem(welcomeKey(NAME), JSON.stringify({kind: 'created', at: 1, dismissed: true}));
    before = await AsyncStorage.getItem(backupKey(NAME));
    welcomeBefore = await AsyncStorage.getItem(welcomeKey(NAME));
  });

  it.each([
    ['a cloud restore with another file id', {cloudBackupId: 'file-B'}],
    ['a phrase import', {}],
    ['a new wallet', {path: 'create', secret: null}],
  ])('refuses %s as a duplicate and leaves the records of the account as they were', async (_, changes) => {
    await expect(createWallet(run(changes), staleStore())).rejects.toMatchObject({code: 'DUPLICATE_ACCOUNT'});

    expect(await AsyncStorage.getItem(backupKey(NAME))).toBe(before);
    expect(await AsyncStorage.getItem(welcomeKey(NAME))).toBe(welcomeBefore);
  });
});

describe('createWallet cloud restore order', () => {
  beforeEach(() => AsyncStorage.clear());
  afterEach(() => jest.restoreAllMocks());

  it('writes no cloud file id when the profile is not saved', async () => {
    // The profile write fails (as when the app stops before it): no account has this name.
    jest.spyOn(SecureStorage, 'setItem').mockRejectedValue(new Error('disk full'));
    const restore = run({profileName: 'Restored', cloudBackupId: 'file-B'});

    await expect(createWallet(restore, staleStore())).rejects.toThrow('disk full');

    expect(await readBackup(hashAccountId('Restored'))).toBeNull();
  });
});

// Re-review finding 1: the stored account list can be damaged (an object where the list must be).
// A creation must stop there. It must not read the damage as "no accounts" and then write a new
// list with only the new wallet: that drops the encrypted recovery phrases of the accounts in it.
describe('createWallet with a damaged account list', () => {
  beforeEach(() => AsyncStorage.clear());

  it.each([
    ['a cloud restore', {profileName: 'Restored', cloudBackupId: 'file-B'}],
    ['a new wallet', {profileName: 'New wallet', path: 'create', secret: null}],
  ])('refuses %s and leaves the stored value as it was', async (_, changes) => {
    const damaged = JSON.stringify({
      users: {0: {id: 'Old account', accountHash: hashAccountId('Old account'), encryptedKeys: {electrum: 'ciphertext'}}},
    });
    await SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, damaged);

    await expect(createWallet(run(changes), staleStore())).rejects.toThrow('Invalid user storage');

    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(damaged);
    expect(await readBackup(hashAccountId(changes.profileName))).toBeNull();
  });
});

// Re-review finding 2: another creation saves an account with the same name after the name check
// of this attempt. This attempt is then refused as a duplicate, and it must not write its cloud
// file id onto the account of the other creation.
describe('createWallet that loses to another creation with the same name', () => {
  beforeEach(() => AsyncStorage.clear());
  afterEach(() => jest.restoreAllMocks());

  it('leaves the backup record of the other account as it was', async () => {
    const hash = hashAccountId(NAME);
    // The storage mock's own delete (removeItem is itself a mock: spyOn changes that same mock).
    const removeItem = AsyncStorage.removeItem.getMockImplementation?.() ?? AsyncStorage.removeItem.bind(AsyncStorage);
    // At the delete of this name's backup record (other records, such as its issuer names, pass).
    let raced = false;
    jest.spyOn(AsyncStorage, 'removeItem').mockImplementation(async key => {
      await removeItem(key);
      if (raced || key !== `valu.redesign.backup.${hash}`) return;
      raced = true;
      // The other creation finishes here: its account, restored from the cloud file "file-A".
      await storeUser({userName: NAME, password: 'other password', seeds: {electrum: 'other seed'}}, []);
      await recordNeedsBackup(hash);
      await rememberCloudBackupId(hash, 'file-A');
      await markBackedUp(hash, 'cloud');
    });

    await expect(
      createWallet(run({cloudBackupId: 'file-B'}), staleStore()),
    ).rejects.toMatchObject({code: 'DUPLICATE_ACCOUNT'});

    expect((await readBackup(hash)).cloudBackupId).toBe('file-A');
  });
});
