// Second cloud save = safe replace (Max, 2026-12-09, option A). The cloud store is an in-memory
// fake with a call log; the backup record, the envelope crypto and restore are the real code.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {setKdfBackend} from '../../../utils/crypto/kdf';
import {
  backupFileName,
  backupIdFromName,
  findLatestCloudBackup,
  listCloudBackups,
  openCloudBackup,
  saveCloudBackup,
} from '../../../utils/cloudBackup/cloudBackup';
import {CloudError, CLOUD_ERROR, cloudErrorKind} from '../../../utils/cloudBackup/cloudErrors';
import {
  addStaleCloudBackupId,
  hasCloudBackup,
  readBackupStrict,
  recordNeedsBackup,
  recordRestoredCloudBackup,
} from '../../state/backupState';
import {removeStaleCloudBackups, saveToCloud} from '../cloudSave';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
// Real randomness: the global Jest setup returns zero bytes (every new id would be the same).
jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

const nodeBackend = require('../../../tests/helpers/nodeKdfBackend');

// A test-only phrase (BIP39 test vector), not a wallet.
const SEED = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const OLD_PASSWORD = 'correct horse battery staple';
const NEW_PASSWORD = 'purple otter carries lanterns';
const ACCOUNT = 'acct-1';
const T1 = () => new Date('2026-12-01T10:00:00.000Z');
const T2 = () => new Date('2026-12-09T10:00:00.000Z');

// Flips the first byte of the ciphertext: the file still parses, but its GCM tag check fails.
function corrupt(text) {
  const file = JSON.parse(text);
  const ct = Buffer.from(file.ct, 'base64');
  ct[0] ^= 0xff;
  return JSON.stringify({...file, ct: ct.toString('base64')});
}

// The cloud store contract (list, read, write, remove) in memory, with a log of each call.
// fail: {write, read, remove} = a predicate of the file name; true makes that call throw.
function memoryStore() {
  const files = new Map();
  const log = [];
  const fail = {};
  const store = {
    kind: 'icloud',
    list: async () => [...files.keys()],
    read: async name => {
      log.push(['read', name]);
      if (fail.read?.(name)) throw new CloudError(CLOUD_ERROR.UNREACHABLE);
      if (!files.has(name)) throw new CloudError(CLOUD_ERROR.NOT_FOUND);
      return files.get(name);
    },
    write: async (name, text) => {
      log.push(['write', name]);
      if (fail.writePartial?.(name)) {
        files.set(name, text.slice(0, 40));
        throw new CloudError(CLOUD_ERROR.UNREACHABLE);
      }
      if (fail.write?.(name)) throw new CloudError(CLOUD_ERROR.UNREACHABLE);
      // A store that damages the file: the read-back must catch it.
      files.set(name, fail.corrupt?.(name) ? corrupt(text) : text);
    },
    remove: async name => {
      log.push(['remove', name]);
      if (fail.remove?.(name)) throw new CloudError(CLOUD_ERROR.UNREACHABLE);
      if (!files.has(name)) throw new CloudError(CLOUD_ERROR.NOT_FOUND);
      files.delete(name);
    },
  };
  return {store, files, log, fail};
}

const ids = files => [...files.keys()].map(backupIdFromName);

// The account after a first cloud save with OLD_PASSWORD.
async function firstSave(store) {
  await recordNeedsBackup(ACCOUNT);
  await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, now: T1});
  const record = await readBackupStrict(ACCOUNT);
  expect(hasCloudBackup(record)).toBe(true);
  return record.cloudBackupId;
}

beforeAll(() => setKdfBackend(nodeBackend));
afterAll(() => setKdfBackend(null));
beforeEach(() => AsyncStorage.clear());

describe('second cloud save: safe replace', () => {
  it('writes a new file, verifies it, records the new id, then deletes the old file, in that order', async () => {
    const {store, files, log} = memoryStore();
    const oldId = await firstSave(store);
    log.length = 0;

    // At the delete of the old file, the record must already name the new file.
    const remove = store.remove;
    let idAtRemove = null;
    store.remove = async name => {
      idAtRemove = (await readBackupStrict(ACCOUNT)).cloudBackupId;
      return remove(name);
    };

    const result = await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    expect(result.replaced).toBe(true);
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(newId).not.toBe(oldId);
    // Nothing is deleted during the save itself.
    expect(log.map(([op]) => op)).toEqual(['write', 'read']);
    expect(log[0][1]).toBe(backupFileName(newId));
    expect(ids(files).sort()).toEqual([oldId, newId].sort());

    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(0);
    expect(log).toEqual([
      ['write', backupFileName(newId)],
      ['read', backupFileName(newId)],
      ['remove', backupFileName(oldId)],
    ]);
    expect(idAtRemove).toBe(newId);
    expect(ids(files)).toEqual([newId]);
    const record = await readBackupStrict(ACCOUNT);
    expect(record.staleCloudBackupIds).toEqual([]);
    expect(record.method).toBe('cloud');

    const opened = await openCloudBackup(await findLatestCloudBackup(store), NEW_PASSWORD);
    expect(opened.seed).toBe(SEED);
    expect(opened.backupId).toBe(newId);
  });

  it('a failed write keeps the old file and the old id, and deletes the partial new file', async () => {
    const {store, files, fail} = memoryStore();
    const oldId = await firstSave(store);
    fail.writePartial = name => name !== backupFileName(oldId);

    const save = saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    await expect(save).rejects.toBeInstanceOf(CloudError);

    expect(ids(files)).toEqual([oldId]);
    const record = await readBackupStrict(ACCOUNT);
    expect(record.cloudBackupId).toBe(oldId);
    expect(record.staleCloudBackupIds).toEqual([]);
    // The old backup still opens with the old password.
    const opened = await openCloudBackup(await findLatestCloudBackup(store), OLD_PASSWORD);
    expect(opened.backupId).toBe(oldId);
  });

  it('a failed verify keeps the old file and the old id, and deletes the new file', async () => {
    const {store, files, fail, log} = memoryStore();
    const oldId = await firstSave(store);
    fail.corrupt = name => name !== backupFileName(oldId);
    log.length = 0;

    const save = saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    await expect(save).rejects.toMatchObject({code: CLOUD_ERROR.VERIFY});

    expect(log.some(([op, name]) => op === 'remove' && name === backupFileName(oldId))).toBe(false);
    expect(ids(files)).toEqual([oldId]);
    expect((await readBackupStrict(ACCOUNT)).cloudBackupId).toBe(oldId);
    // No later cleanup may touch the old (current) file.
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect(ids(files)).toEqual([oldId]);
    expect((await openCloudBackup(await findLatestCloudBackup(store), OLD_PASSWORD)).backupId).toBe(oldId);
  });

  it('a failed delete of the old file keeps the new id; restore picks the new file; a later save deletes the old one', async () => {
    const {store, files, fail} = memoryStore();
    const oldId = await firstSave(store);
    fail.remove = () => true;
    const warnings = [];

    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: m => warnings.push(m)})).toBe(1);

    const record = await readBackupStrict(ACCOUNT);
    const newId = record.cloudBackupId;
    expect(newId).not.toBe(oldId);
    expect(record.needsBackup).toBe(false);
    expect(record.staleCloudBackupIds).toEqual([oldId]);
    // The log line holds no id (and no seed or password).
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).not.toContain(oldId);
    expect(warnings[0]).not.toContain('legal');

    // Two files of one wallet: restore tries the new one first. While the old file is still there,
    // the old password opens it (same wallet); the new password opens the new one.
    expect(ids(files).sort()).toEqual([oldId, newId].sort());
    const found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe(newId);
    expect((await openCloudBackup(found, OLD_PASSWORD)).backupId).toBe(oldId);
    const opened = await openCloudBackup(found, NEW_PASSWORD);
    expect(opened.backupId).toBe(newId);
    expect(opened.seed).toBe(SEED);

    // The next save (or its cleanup) deletes the old file and never the current one.
    fail.remove = null;
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(0);
    expect(ids(files)).toEqual([newId]);
  });

  it('restore picks the newest of two files also when the old one is listed last', async () => {
    const {store, files} = memoryStore();
    const oldId = await firstSave(store);
    store.remove = async () => {
      throw new CloudError(CLOUD_ERROR.UNREACHABLE);
    };
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    // List order: new file first, then old.
    const entries = [...files.entries()].reverse();
    files.clear();
    entries.forEach(([k, v]) => files.set(k, v));
    expect(ids(files)).toEqual([newId, oldId]);
    expect((await findLatestCloudBackup(store)).backupId).toBe(newId);
  });

  it('a kill after the new write, before the record changes: a later cleanup deletes the new file, never the old one', async () => {
    const {store, files} = memoryStore();
    const oldId = await firstSave(store);
    // The record write of step 3 fails as a kill would: the record keeps the old id.
    const setItem = AsyncStorage.setItem;
    let writes = 0;
    AsyncStorage.setItem = jest.fn(async (k, v) => {
      writes += 1;
      // 1: stale list with the new id; 2: the commit.
      if (writes === 2) throw new Error('killed');
      return setItem(k, v);
    });
    store.remove = async () => {
      throw new CloudError(CLOUD_ERROR.UNREACHABLE);
    };
    try {
      await expect(
        saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2}),
      ).rejects.toThrow();
    } finally {
      AsyncStorage.setItem = setItem;
    }
    const record = await readBackupStrict(ACCOUNT);
    expect(record.cloudBackupId).toBe(oldId);
    const newId = record.staleCloudBackupIds[0];
    expect(ids(files).sort()).toEqual([oldId, newId].sort());

    store.remove = async name => {
      if (!files.has(name)) throw new CloudError(CLOUD_ERROR.NOT_FOUND);
      files.delete(name);
    };
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect(ids(files)).toEqual([oldId]);
  });

  it('a failed record write after a verified new file: no delete; the new id stays on the stale list; a later save deletes it', async () => {
    const {store, files, log} = memoryStore();
    const oldId = await firstSave(store);
    const setItem = AsyncStorage.setItem;
    let writes = 0;
    AsyncStorage.setItem = jest.fn(async (k, v) => {
      writes += 1;
      // 1: stale list with the new id; 2: the commit.
      if (writes === 2) throw new Error('disk full');
      return setItem(k, v);
    });
    try {
      await expect(
        saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2}),
      ).rejects.toThrow('disk full');
    } finally {
      AsyncStorage.setItem = setItem;
    }
    const record = await readBackupStrict(ACCOUNT);
    expect(record.cloudBackupId).toBe(oldId);
    const newId = record.staleCloudBackupIds[0];
    expect(newId).not.toBe(oldId);
    expect(log.filter(([op]) => op === 'remove')).toEqual([]);
    expect(ids(files).sort()).toEqual([oldId, newId].sort());

    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    const after = await readBackupStrict(ACCOUNT);
    expect(ids(files)).toEqual([after.cloudBackupId]);
    expect([oldId, newId]).not.toContain(after.cloudBackupId);
    expect(after.staleCloudBackupIds).toEqual([]);
  });
});

describe('first save and which saves replace', () => {
  it('the retry of a failed first save writes a new id (the first id may hold a good file), then deletes the first file', async () => {
    const {store, files, fail} = memoryStore();
    await recordNeedsBackup(ACCOUNT);
    // The write lands, the verify read fails: the first id holds a good file the record does not trust.
    fail.read = () => true;
    await expect(
      saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, now: T1}),
    ).rejects.toBeInstanceOf(CloudError);
    const firstId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(hasCloudBackup(await readBackupStrict(ACCOUNT))).toBe(false);
    expect(ids(files)).toEqual([firstId]);
    const firstFile = files.get(backupFileName(firstId));

    fail.read = null;
    const result = await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    expect(result.replaced).toBe(true);
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(newId).not.toBe(firstId);
    // The first file was not written again before the new one was verified.
    expect(files.get(backupFileName(firstId))).toBe(firstFile);
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect(ids(files)).toEqual([newId]);
  });

  it('a cloud save, then paper on an app from before cloudBackedUp: the next save writes a new id and keeps the old file until then', async () => {
    const {store, files, log} = memoryStore();
    const oldId = await firstSave(store);
    // The record of the older app: the cloud id stays, the method is the paper one, no cloudBackedUp.
    const legacy = {...(await readBackupStrict(ACCOUNT)), method: 'words'};
    delete legacy.cloudBackedUp;
    await AsyncStorage.setItem(`valu.redesign.backup.${ACCOUNT}`, JSON.stringify(legacy));
    const oldFile = files.get(backupFileName(oldId));
    log.length = 0;

    const result = await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    expect(result.replaced).toBe(true);
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(newId).not.toBe(oldId);
    expect(log.some(([op, name]) => op === 'write' && name === backupFileName(oldId))).toBe(false);
    expect(files.get(backupFileName(oldId))).toBe(oldFile);
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect(ids(files)).toEqual([newId]);
  });

  it('a restored wallet and a wallet saved to the cloud before paper both replace', () => {
    expect(hasCloudBackup({needsBackup: false, fundsSheetShown: true, cloudBackupId: 'a'.repeat(32)})).toBe(true);
    expect(hasCloudBackup({needsBackup: false, method: 'words', cloudBackedUp: true, cloudBackupId: 'a'.repeat(32)})).toBe(true);
    expect(hasCloudBackup({needsBackup: false, method: 'words', backedUpAt: 1})).toBe(false);
    expect(hasCloudBackup(null)).toBe(false);
  });

  it('a restored wallet: the second save replaces the restored file', async () => {
    const {store, files} = memoryStore();
    const oldId = await firstSave(store);
    await AsyncStorage.clear();
    await recordRestoredCloudBackup(ACCOUNT, oldId);
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(newId).not.toBe(oldId);
    expect(ids(files)).toEqual([newId]);
  });

  it('a closed Google consent screen during the write: no delete call, the old id stays', async () => {
    const {store, log} = memoryStore();
    const oldId = await firstSave(store);
    store.write = async () => {
      throw new CloudError(CLOUD_ERROR.CANCELLED);
    };
    log.length = 0;
    const err = await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2}).catch(e => e);
    expect(cloudErrorKind(err)).toBe('cancelled');
    expect(log.some(([op]) => op === 'remove')).toBe(false);
    expect((await readBackupStrict(ACCOUNT)).cloudBackupId).toBe(oldId);
  });
});

describe('saves that overlap', () => {
  it('two saves and their cleanups at the same time: the record names a file that is there and opens', async () => {
    const {store, files} = memoryStore();
    await firstSave(store);
    const PASSWORD_B = 'seven quiet herons paint';
    // A store call waits a little, so that the two saves would interleave.
    const slow = fn => async (...args) => {
      await new Promise(r => setTimeout(r, Math.random() * 5));
      return fn(...args);
    };
    store.write = slow(store.write);
    store.read = slow(store.read);
    store.remove = slow(store.remove);

    const quiet = {log: () => {}};
    const a = saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2}).then(() =>
      removeStaleCloudBackups({accountHash: ACCOUNT, store, ...quiet}),
    );
    const b = saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: PASSWORD_B, now: T2}).then(() =>
      removeStaleCloudBackups({accountHash: ACCOUNT, store, ...quiet}),
    );
    await Promise.all([a, b]);

    const record = await readBackupStrict(ACCOUNT);
    expect(files.has(backupFileName(record.cloudBackupId))).toBe(true);
    expect(record.staleCloudBackupIds).toEqual([]);
    expect(ids(files)).toEqual([record.cloudBackupId]);
    // The second save is the backup: it opens with its password.
    const opened = await openCloudBackup(await findLatestCloudBackup(store), PASSWORD_B);
    expect(opened.backupId).toBe(record.cloudBackupId);
  });
});

describe('the stale list', () => {
  it('keeps every id until its delete is confirmed (no cap)', async () => {
    const {store, files, fail} = memoryStore();
    await firstSave(store);
    const added = [];
    for (let i = 0; i < 25; i += 1) {
      const id = i.toString(16).padStart(32, '0');
      added.push(id);
      files.set(backupFileName(id), '{}');
      await addStaleCloudBackupId(ACCOUNT, id);
    }
    expect((await readBackupStrict(ACCOUNT)).staleCloudBackupIds).toEqual(added);

    fail.remove = name => name === backupFileName(added[0]);
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(1);
    expect((await readBackupStrict(ACCOUNT)).staleCloudBackupIds).toEqual([added[0]]);
    fail.remove = null;
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(0);
    expect(ids(files)).toEqual([(await readBackupStrict(ACCOUNT)).cloudBackupId]);
  });
});

describe('restore tries the files newest first', () => {
  it('a damaged newest file: the older good file opens', async () => {
    const {store, fail} = memoryStore();
    const oldId = await firstSave(store);
    fail.remove = () => true;
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, now: T2});
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    // The newest file is damaged in the cloud after its save.
    const name = backupFileName(newId);
    const text = await store.read(name);
    const read = store.read;
    store.read = async n => (n === name ? corrupt(text) : read(n));

    const found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe(newId);
    const opened = await openCloudBackup(found, OLD_PASSWORD);
    expect(opened.backupId).toBe(oldId);
    expect(opened.seed).toBe(SEED);
  });

  it('a newest file made with another password: the older file opens with its own password; no file opens: wrong password', async () => {
    const {store, fail} = memoryStore();
    const oldId = await firstSave(store);
    fail.remove = () => true;
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    const newId = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    const found = await findLatestCloudBackup(store);
    expect((await openCloudBackup(found, NEW_PASSWORD)).backupId).toBe(newId);
    expect((await openCloudBackup(found, OLD_PASSWORD)).backupId).toBe(oldId);
    const err = await openCloudBackup(found, 'not the password at all').catch(e => e);
    expect(cloudErrorKind(err)).toBe('wrong-password');
  });
});

// The restore list (claude/backup-list) after a safe replace: one row per wallet in each state.
describe('safe replace and the restore list', () => {
  const rowsOf = async store => (await listCloudBackups(store)).backups;

  it('a second save keeps the wallet id and the name: one row while the old file waits for its delete, and after it', async () => {
    const {store, files, fail} = memoryStore();
    await recordNeedsBackup(ACCOUNT);
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, name: 'Main', now: T1});
    const first = await readBackupStrict(ACCOUNT);
    expect(first.cloudWalletId).toMatch(/^[0-9a-f]{32}$/);

    fail.remove = () => true;
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, name: 'Main', now: T2});
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(1);
    const second = await readBackupStrict(ACCOUNT);
    expect(second.cloudWalletId).toBe(first.cloudWalletId);
    expect(second.staleCloudBackupIds).toEqual([first.cloudBackupId]);
    expect(ids(files).sort()).toEqual([first.cloudBackupId, second.cloudBackupId].sort());

    // Old file still there (pending delete): one row, the new file, with the name of the account.
    let rows = await rowsOf(store);
    expect(rows.map(r => [r.backupId, r.walletId, r.name])).toEqual([[second.cloudBackupId, first.cloudWalletId, 'Main']]);
    // The old file is still in the row: it opens with its own password until its delete.
    const opened = await openCloudBackup(rows[0], OLD_PASSWORD);
    expect(opened.backupId).toBe(first.cloudBackupId);
    expect(opened.walletId).toBe(first.cloudWalletId);

    fail.remove = null;
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(0);
    rows = await rowsOf(store);
    expect(rows.map(r => [r.backupId, r.walletId, r.name])).toEqual([[second.cloudBackupId, first.cloudWalletId, 'Main']]);
    expect(rows[0].files).toHaveLength(1);
  });

  it('an account and file of the first version (no name, no wallet id): the second save moves it to the new format, one row throughout', async () => {
    const {store, files, fail} = memoryStore();
    const legacyId = 'f'.repeat(31) + '1';
    await saveCloudBackup({store, seed: SEED, password: OLD_PASSWORD, backupId: legacyId, now: T1});
    await recordRestoredCloudBackup(ACCOUNT, legacyId);
    expect((await readBackupStrict(ACCOUNT)).cloudWalletId).toBeUndefined();
    expect((await rowsOf(store)).map(r => [r.backupId, r.walletId])).toEqual([[legacyId, undefined]]);

    fail.remove = () => true;
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, name: 'Main', now: T2});
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    const record = await readBackupStrict(ACCOUNT);
    // The wallet id is the id of the first-version file: the list puts that file in the same row.
    expect(record.cloudWalletId).toBe(legacyId);
    expect(record.staleCloudBackupIds).toEqual([legacyId]);
    expect(ids(files).sort()).toEqual([legacyId, record.cloudBackupId].sort());
    let rows = await rowsOf(store);
    expect(rows.map(r => [r.backupId, r.walletId, r.name])).toEqual([[record.cloudBackupId, legacyId, 'Main']]);
    expect(rows[0].files.map(f => f.backupId)).toEqual([record.cloudBackupId, legacyId]);

    fail.remove = null;
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    rows = await rowsOf(store);
    expect(rows.map(r => [r.backupId, r.walletId])).toEqual([[record.cloudBackupId, legacyId]]);
    // A third save keeps that wallet id.
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, name: 'Main', now: T2});
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect((await readBackupStrict(ACCOUNT)).cloudWalletId).toBe(legacyId);
    expect(await rowsOf(store)).toHaveLength(1);
  });

  it('a file on the stale list of one account that another account restored: the cleanup does not delete it', async () => {
    const {store, files, fail} = memoryStore();
    const oldId = await firstSave(store);
    fail.remove = () => true;
    await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: NEW_PASSWORD, now: T2});
    await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}});
    expect((await readBackupStrict(ACCOUNT)).staleCloudBackupIds).toEqual([oldId]);

    // Another account opens the old file before its delete.
    const opened = await openCloudBackup((await rowsOf(store))[0], OLD_PASSWORD);
    expect(opened.backupId).toBe(oldId);
    await recordRestoredCloudBackup('acct-2', opened.backupId, opened.walletId);

    fail.remove = null;
    expect(await removeStaleCloudBackups({accountHash: ACCOUNT, store, log: () => {}})).toBe(0);
    expect(files.has(backupFileName(oldId))).toBe(true);
    expect((await readBackupStrict(ACCOUNT)).staleCloudBackupIds).toEqual([]);
    expect((await readBackupStrict('acct-2')).cloudBackupId).toBe(oldId);
  });
});
