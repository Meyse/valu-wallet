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
