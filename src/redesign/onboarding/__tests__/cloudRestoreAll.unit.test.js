// Restore all (Max, 2026-12-09, option A): "From iCloud" gives back every wallet whose backup opens
// with the typed password. Real envelope (Node Argon2id backend), real account storage on the Jest
// storage mocks, the fake cloud store on an in-memory file system. The account loader (network,
// chains) is mocked at its module, as in the Add account tests.
import {setKdfBackend} from '../../../utils/crypto/kdf';
import {createFakeStore} from '../../../utils/cloudBackup/stores/fakeStore';
import {
  findLatestCloudBackup,
  openAllCloudBackups,
  saveCloudBackup,
} from '../../../utils/cloudBackup/cloudBackup';
import {storeUser} from '../../../utils/asyncStore/authDataStorage';
import {initializeAccountData} from '../../../actions/actionDispatchers';
import {CLOUD_ERROR} from '../../../utils/cloudBackup/cloudErrors';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {decryptkey} from '../../../utils/seedCrypt';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {P1, hashOf, seedAccounts, signInAs, store, storedUsers} from '../../../tests/helpers/accountFixtures';
import {setAccounts, signOut} from '../../../actions/actionCreators';
import {readBackup} from '../../state/backupState';
import {publicIdsForSecret} from '../../accounts/walletIdentity';
import {createWallet} from '../createWallet';
import {restoreMoreWallets, restoreSummary, restoredWalletName, splitRestoredWallets} from '../cloudRestore';
import {cloudCopy} from '../../cloud/useCloudStore';

jest.setTimeout(120000);

jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));
jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));

const nodeBackend = require('../../../tests/helpers/nodeKdfBackend');

// Fixture text seeds (not real wallets).
const W1 = 'fixture cloud restore seed one, not a wallet';
const W2 = 'fixture cloud restore seed two, not a wallet';
const W3 = 'fixture cloud restore seed three, not a wallet';
const BACKUP_PASSWORD = 'fixture backup password';
const APP_PASSWORD = 'fixture app password';
const id = c => c.repeat(32);

function memoryFs() {
  const files = new Map();
  const dirs = new Set();
  return {
    files,
    exists: async p => files.has(p) || dirs.has(p),
    mkdir: async p => dirs.add(p),
    readDir: async dir =>
      [...files.keys()].filter(p => p.startsWith(`${dir}/`)).map(p => ({name: p.slice(dir.length + 1), isFile: () => true})),
    readFile: async p => {
      if (!files.has(p)) throw new Error('ENOENT');
      return files.get(p);
    },
    writeFile: async (p, text) => files.set(p, text),
    moveFile: async (from, to) => {
      files.set(to, files.get(from));
      files.delete(from);
    },
    unlink: async p => files.delete(p),
  };
}

// files: [[seed, backupId, ISO date, password?]]
async function cloudWith(files) {
  const fs = memoryFs();
  const cloud = createFakeStore({fs, dir: '/cloud', kind: 'icloud'});
  for (const [seed, backupId, at, password = BACKUP_PASSWORD] of files) {
    await saveCloudBackup({store: cloud, seed, password, backupId, now: () => new Date(at)});
  }
  return {fs, cloud};
}

// ImportCloud and Creating as the app runs them, without the screens.
async function restoreFromCloud(cloud, {mode = 'onboarding', name = 'Restored', useBiometrics = false} = {}) {
  const found = await findLatestCloudBackup(cloud);
  const {wallets, unread} = await openAllCloudBackups(found, BACKUP_PASSWORD);
  const {main, more, onPhone} = await splitRestoredWallets(wallets, {mode});
  const extra = {kind: 'icloud', wallets: more.map(w => ({seed: w.seed, backupId: w.backupId})), onPhone, unread};
  const ctx = {getState: store.getState, dispatch: store.dispatch};
  await createWallet(
    {
      mode,
      path: 'import',
      profileName: name,
      secret: main.seed,
      password: APP_PASSWORD,
      seedHasZ: false,
      testProfile: true,
      useBiometrics,
      cloudBackupId: main.backupId,
    },
    ctx,
    {closeOpenAccount: async () => {}},
  );
  // Add account: the session of the new account, as after the real load (the loader is mocked).
  if (mode === 'add') await signInAs(name, P1);
  const result = await restoreMoreWallets(
    {mode, password: APP_PASSWORD, mainName: name, testProfile: true, wallets: extra.wallets},
    ctx,
  );
  return {main, extra, result, summary: restoreSummary(more.length || onPhone || unread ? extra : null, result)};
}

const seedIn = async (name, password = APP_PASSWORD) => {
  const user = (await storedUsers()).find(u => u.id === name);
  return user ? decryptkey(password, user.encryptedKeys.electrum) : undefined;
};

beforeAll(() => setKdfBackend(nodeBackend));
afterAll(() => setKdfBackend(null));

// The first wallet on the phone (onboarding): no accounts yet.
const emptyPhone = async () => {
  await seedAccounts([]);
  store.dispatch(signOut());
  store.dispatch(setAccounts([]));
};

describe('restore all wallets of one backup password', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gives back two wallets with the same password; the newest opens, the other is an account', async () => {
    await emptyPhone();
    initializeAccountData.mockClear();
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
    ]);

    const {main, extra, result, summary} = await restoreFromCloud(cloud);

    expect(main.seed).toBe(W2);
    // Only the wallet that opens is loaded.
    expect(initializeAccountData).toHaveBeenCalledTimes(1);
    expect(initializeAccountData.mock.calls[0][0].id).toBe('Restored');
    expect(result).toEqual({restored: 1, failed: 0, onPhone: 0});
    expect((await storedUsers()).map(u => u.id)).toEqual(['Restored', 'Restored 2']);
    expect(await seedIn('Restored')).toBe(W2);
    expect(await seedIn('Restored 2')).toBe(W1);
    // The extra account holds no plain seed and has its public id and its cloud file id.
    const second = (await storedUsers()).find(u => u.id === 'Restored 2');
    expect(JSON.stringify(second)).not.toContain(W1);
    expect(second.publicId).toBe((await publicIdsForSecret(W1))[0]);
    expect((await readBackup(hashOf('Restored 2'))).cloudBackupId).toBe(id('a'));
    expect((await readBackup(hashOf('Restored'))).cloudBackupId).toBe(id('b'));
    // Each seed left the list when its account was stored.
    expect(extra.wallets.every(w => w.seed === null)).toBe(true);
    expect(summary).toEqual({kind: 'icloud', restored: 2, failed: 0, onPhone: 0, unread: 0});
    expect(cloudCopy('icloud').restoredTitle(summary)).toBe('Your wallets are ready');
    expect(cloudCopy('icloud').restoredBody(summary)).toBe('2 wallets are restored. You can now receive and send funds.');
  });

  it('gives one account for two files of one wallet, with the newest file', async () => {
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W1, id('c'), '2026-12-07T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
    ]);

    const {wallets} = await openAllCloudBackups(await findLatestCloudBackup(cloud), BACKUP_PASSWORD);

    expect(wallets.map(w => [w.seed, w.backupId])).toEqual([
      [W1, id('c')],
      [W2, id('b')],
    ]);
  });

  it('skips a file made with another password and keeps the wallets that open', async () => {
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W3, id('d'), '2026-12-08T10:00:00Z', 'another password'],
    ]);

    const {wallets} = await openAllCloudBackups(await findLatestCloudBackup(cloud), BACKUP_PASSWORD);

    expect(wallets.map(w => w.seed)).toEqual([W1]);
  });

  it('does not add a wallet that is already on the phone', async () => {
    // Add account: "Main wallet" is open; "Old" holds W1, with its public id.
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    const users = await storedUsers();
    await storeUser({userName: 'Old', password: P1, seeds: {electrum: W1}, publicId: (await publicIdsForSecret(W1))[0]}, users);
    await signInAs('Main wallet', P1);
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-08T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
    ]);

    const {main, summary} = await restoreFromCloud(cloud, {mode: 'add', name: 'Trading'});

    // The newest wallet (W1) is on the phone: W2 is the one that opens.
    expect(main.seed).toBe(W2);
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Old', 'Trading']);
    expect(await seedIn('Trading', P1)).toBe(W2);
    expect(summary).toEqual({kind: 'icloud', restored: 1, failed: 0, onPhone: 1, unread: 0});
    expect(cloudCopy('icloud').restoredBody(summary)).toBe(
      '1 wallet is already on this phone. You can now receive and send funds.',
    );

    // Creating checks again before each write. ("Trading" is open now, as after the real load.)
    await signInAs('Trading', P1);
    const again = await restoreMoreWallets(
      {mode: 'add', mainName: 'Trading', testProfile: true, wallets: [{seed: W1, backupId: id('a')}]},
      {getState: store.getState, dispatch: store.dispatch},
    );
    expect(again).toEqual({restored: 0, failed: 0, onPhone: 1});
    expect((await storedUsers()).length).toBe(3);
  });

  it('keeps the wallets that stored when one fails, and leaves every file in the cloud', async () => {
    await emptyPhone();
    const {fs, cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-03T10:00:00Z'],
      [W3, id('c'), '2026-12-05T10:00:00Z'],
    ]);
    const filesBefore = [...fs.files.keys()].sort();
    // The account write of the first extra wallet (W2) fails once.
    const setItem = SecureStorage.setItem.bind(SecureStorage);
    let failed = false;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      if (!failed && key === USER_DATA_STORAGE_INTERNAL_KEY && value.includes('"Restored 2"')) {
        failed = true;
        throw new Error('disk full');
      }
      return setItem(key, value);
    });

    const {result, summary} = await restoreFromCloud(cloud);

    expect(result).toEqual({restored: 1, failed: 1, onPhone: 0});
    expect((await storedUsers()).map(u => u.id)).toEqual(['Restored', 'Restored 2']);
    expect(await seedIn('Restored')).toBe(W3);
    expect(await seedIn('Restored 2')).toBe(W1);
    expect([...fs.files.keys()].sort()).toEqual(filesBefore);
    expect(summary).toEqual({kind: 'icloud', restored: 2, failed: 1, onPhone: 0, unread: 0});
    expect(cloudCopy('icloud').restoredBody(summary)).toBe(
      '2 wallets are restored. 1 wallet did not restore. Its backup stays in iCloud. You can now receive and send funds.',
    );
  });

  it('one wallet: one account, no extra step and no summary (the flow as before)', async () => {
    await emptyPhone();
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W1, id('b'), '2026-12-02T10:00:00Z'],
    ]);

    const {main, extra, result, summary} = await restoreFromCloud(cloud);

    expect(main).toMatchObject({seed: W1, backupId: id('b')});
    expect(extra.wallets).toEqual([]);
    expect(result).toEqual({restored: 0, failed: 0, onPhone: 0});
    expect(summary).toBeNull();
    expect((await storedUsers()).map(u => u.id)).toEqual(['Restored']);
  });
});

describe('restore all: review fixes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('skips a file whose header id is not the id in its file name, and counts it as unread', async () => {
    const {fs, cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
    ]);
    // The file of W2 (header id b) is copied under the name of another id (c).
    fs.files.set('/cloud/valu-backup-' + id('c') + '.json', fs.files.get('/cloud/valu-backup-' + id('b') + '.json'));

    const found = await findLatestCloudBackup(cloud);
    expect(found.candidates.map(c => c.backupId).sort()).toEqual([id('a'), id('b')]);
    expect(found.unread).toBe(1);
    const {wallets, unread} = await openAllCloudBackups(found, BACKUP_PASSWORD);
    expect(wallets.map(w => [w.seed, w.backupId])).toEqual([
      [W2, id('b')],
      [W1, id('a')],
    ]);
    expect(unread).toBe(1);

    // The authenticated header is checked after the open, too: a candidate with another name id.
    const wrongName = {candidates: [{...found.candidates[0], backupId: id('c')}, found.candidates[1]]};
    const opened = await openAllCloudBackups(wrongName, BACKUP_PASSWORD);
    expect(opened.wallets.map(w => w.backupId)).toEqual([id('a')]);
    expect(opened.unread).toBe(1);
  });

  it('tells the user how many backups did not read when the restore goes on with others', async () => {
    await emptyPhone();
    const {fs, cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
    ]);
    // The file of W2 is listed but does not read (an iCloud file that is not downloaded).
    const readFile = fs.readFile;
    fs.readFile = async p => {
      if (p.includes(id('b'))) throw new Error('ENOENT');
      return readFile(p);
    };

    const {main, summary} = await restoreFromCloud(cloud);

    expect(main.seed).toBe(W1);
    expect(summary).toEqual({kind: 'icloud', restored: 1, failed: 0, onPhone: 0, unread: 1});
    expect(cloudCopy('icloud').restoredBody(summary)).toBe(
      '1 backup could not be read. To try again later, go to Add account > From iCloud. You can now receive and send funds.',
    );
    // No file reads: the retry as before.
    fs.readFile = async () => {
      throw new Error('ENOENT');
    };
    await expect(findLatestCloudBackup(cloud)).rejects.toMatchObject({code: CLOUD_ERROR.UNREACHABLE});
  });

  it('finds an older account without a public id (the same seed, under the app password)', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    // "Old" holds W1 and has no publicId (made before the public id was stored).
    await storeUser({userName: 'Old', password: P1, seeds: {electrum: W1}}, await storedUsers());
    expect((await storedUsers()).find(u => u.id === 'Old').publicId).toBeUndefined();
    await signInAs('Main wallet', P1);
    const ctx = {getState: store.getState, dispatch: store.dispatch};

    // Creating, before each write.
    const again = await restoreMoreWallets(
      {mode: 'add', mainName: 'Main wallet', testProfile: true, wallets: [{seed: W1, backupId: id('a')}]},
      ctx,
    );
    expect(again).toEqual({restored: 0, failed: 0, onPhone: 1});
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet', 'Old']);

    // ImportCloud, Add account: the newest wallet (W1) is on the phone, so W2 opens.
    const split = await splitRestoredWallets(
      [
        {seed: W1, backupId: id('a')},
        {seed: W2, backupId: id('b')},
      ],
      {mode: 'add'},
    );
    expect(split.main.seed).toBe(W2);
    expect(split.more).toEqual([]);
    expect(split.onPhone).toBe(1);
  });

  it('stops between files when the user leaves, and drops the seeds that opened', async () => {
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-05T10:00:00Z'],
      [W3, id('c'), '2026-12-07T10:00:00Z'],
    ]);
    const found = await findLatestCloudBackup(cloud);
    const kdf = jest.spyOn(nodeBackend, 'argon2id');
    let checks = 0;
    // The user leaves after the first file opened.
    const error = await openAllCloudBackups(found, BACKUP_PASSWORD, {isCancelled: () => ++checks > 2}).catch(e => e);
    expect(error).toMatchObject({code: CLOUD_ERROR.CANCELLED});
    // One file opened (one Argon2id run); the other two were not tried.
    expect(kdf).toHaveBeenCalledTimes(1);
  });

  it('Add account with Face ID: the extra accounts keep the Face ID flag and do not open', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
    initializeAccountData.mockClear();
    const {cloud} = await cloudWith([
      [W1, id('a'), '2026-12-01T10:00:00Z'],
      [W2, id('b'), '2026-12-03T10:00:00Z'],
      [W3, id('c'), '2026-12-05T10:00:00Z'],
    ]);
    const {result} = await restoreFromCloud(cloud, {mode: 'add', name: 'Trading', useBiometrics: true});

    expect(result).toEqual({restored: 2, failed: 0, onPhone: 0});
    const users = await storedUsers();
    expect(users.map(u => u.id)).toEqual(['Main wallet', 'Trading', 'Trading 2', 'Trading 3']);
    expect(users.find(u => u.id === 'Trading').biometry).toBe(true);
    expect(users.find(u => u.id === 'Trading 2').biometry).toBe(true);
    expect(users.find(u => u.id === 'Trading 3').biometry).toBe(true);
    // Only "Trading" opens.
    expect(initializeAccountData).toHaveBeenCalledTimes(1);
    expect(initializeAccountData.mock.calls[0][0].id).toBe('Trading');
    expect(store.getState().authentication.activeAccount?.id).not.toBe('Trading 2');
    expect(store.getState().authentication.activeAccount?.id).not.toBe('Trading 3');
  });
});

describe('names of further restored wallets', () => {
  it('numbers the name of the newest wallet, skips taken names, keeps 50 characters', () => {
    expect(restoredWalletName('Main', [{id: 'Main'}])).toBe('Main 2');
    expect(restoredWalletName('Main', [{id: 'Main'}, {id: 'Main 2'}])).toBe('Main 3');
    const long = 'x'.repeat(50);
    expect(restoredWalletName(long, [{id: long}])).toBe(`${'x'.repeat(48)} 2`);
  });
});
