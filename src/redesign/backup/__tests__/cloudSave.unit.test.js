// Second cloud save = safe replace (Max, 2026-12-09, option A). The cloud store is an in-memory
// fake with a call log; the backup record, the envelope crypto and restore are the real code.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {setKdfBackend} from '../../../utils/crypto/kdf';
import {
  backupFileName,
  backupIdFromName,
  findLatestCloudBackup,
  openCloudBackup,
} from '../../../utils/cloudBackup/cloudBackup';
import {CloudError, CLOUD_ERROR, cloudErrorKind} from '../../../utils/cloudBackup/cloudErrors';
import {hasCloudBackup, readBackupStrict, recordNeedsBackup, recordRestoredCloudBackup} from '../../state/backupState';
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
      files.set(name, fail.corrupt?.(name) ? text.replace(/"ct":"./, '"ct":"A') : text);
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

    // Two files of one wallet: restore takes the new one, and it opens with the new password only.
    expect(ids(files).sort()).toEqual([oldId, newId].sort());
    const found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe(newId);
    await expect(openCloudBackup(found, OLD_PASSWORD)).rejects.toBeTruthy();
    expect((await openCloudBackup(found, NEW_PASSWORD)).seed).toBe(SEED);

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
});

describe('first save and which saves replace', () => {
  it('a first save, and its retry after a failure, use one file id and delete nothing', async () => {
    const {store, files, fail, log} = memoryStore();
    await recordNeedsBackup(ACCOUNT);
    fail.write = () => true;
    await expect(
      saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, now: T1}),
    ).rejects.toBeInstanceOf(CloudError);
    const id = (await readBackupStrict(ACCOUNT)).cloudBackupId;
    expect(hasCloudBackup(await readBackupStrict(ACCOUNT))).toBe(false);

    fail.write = null;
    const result = await saveToCloud({accountHash: ACCOUNT, store, seed: SEED, password: OLD_PASSWORD, now: T1});
    expect(result.replaced).toBe(false);
    expect(ids(files)).toEqual([id]);
    expect(log.some(([op]) => op === 'remove')).toBe(false);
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
