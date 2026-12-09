// Cloud backup: store contract (fake store), save with read-back, restore of the newest backup,
// and the restore error mapping (plan C2 "Cloud").
import { Buffer } from 'buffer';
import { setKdfBackend } from '../../crypto/kdf';
import { CRYPTO_ERROR } from '../../crypto/cryptoErrors';
import { createFakeStore } from '../../cloudBackup/stores/fakeStore';
import {
  backupDateText,
  backupAccountName,
  backupLosesPrivateKey,
  backupFileName,
  backupIdFromName,
  findLatestCloudBackup,
  listCloudBackups,
  newBackupId,
  newWalletId,
  openCloudBackup,
  saveCloudBackup,
} from '../../cloudBackup/cloudBackup';
import { CloudError, CLOUD_ERROR, cloudErrorKind } from '../../cloudBackup/cloudErrors';
import { resolveCloudStore } from '../../cloudBackup/store';
import { waitForUpload } from '../../cloudBackup/stores/libraryStore';

// Real randomness: the global Jest setup returns zero bytes.
jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

const nodeBackend = require('../../../tests/helpers/nodeKdfBackend');
const golden = require('../../../tests/helpers/backupGolden.json');

// A test-only 24-word phrase (BIP39 test vector), not a wallet.
const SEED = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const PASSWORD = 'correct horse battery staple';
const ID_A = '0123456789abcdef0123456789abcdef';
const ID_B = 'fedcba9876543210fedcba9876543210';

// react-native-fs subset in memory. failOn(op, n): the n-th call of op throws (an app kill).
function memoryFs() {
  const files = new Map();
  const dirs = new Set();
  const counts = {};
  let fail = null;
  const step = op => {
    counts[op] = (counts[op] ?? 0) + 1;
    if (fail && fail.op === op && fail.n === counts[op]) throw new Error('killed');
  };
  return {
    files,
    failOn: (op, n) => {
      fail = { op, n };
      Object.keys(counts).forEach(k => delete counts[k]);
    },
    clearFail: () => {
      fail = null;
    },
    exists: async p => files.has(p) || dirs.has(p),
    mkdir: async p => {
      step('mkdir');
      dirs.add(p);
    },
    readDir: async dir =>
      [...files.keys()]
        .filter(p => p.startsWith(`${dir}/`))
        .map(p => ({ name: p.slice(dir.length + 1), isFile: () => true })),
    readFile: async p => {
      if (!files.has(p)) throw new Error('ENOENT');
      return files.get(p);
    },
    writeFile: async (p, text) => {
      step('writeFile');
      files.set(p, text);
    },
    moveFile: async (from, to) => {
      step('moveFile');
      if (!files.has(from)) throw new Error('ENOENT');
      files.set(to, files.get(from));
      files.delete(from);
    },
    unlink: async p => {
      step('unlink');
      files.delete(p);
    },
  };
}

const newStore = (fs = memoryFs()) => ({ fs, store: createFakeStore({ fs, dir: '/cloud', kind: 'icloud' }) });

beforeAll(() => setKdfBackend(nodeBackend));
afterAll(() => setKdfBackend(null));

describe('fake store contract', () => {
  it('writes, lists, reads and replaces files', async () => {
    const { store } = newStore();
    expect(await store.list()).toEqual([]);
    await store.write('a.json', 'one');
    await store.write('b.json', 'two');
    expect((await store.list()).sort()).toEqual(['a.json', 'b.json']);
    expect(await store.read('a.json')).toBe('one');
    await store.write('a.json', 'three');
    expect(await store.read('a.json')).toBe('three');
    expect((await store.list()).sort()).toEqual(['a.json', 'b.json']);
  });

  it('says NOT_FOUND for a missing file', async () => {
    const { store } = newStore();
    await expect(store.read('none.json')).rejects.toMatchObject({ code: CLOUD_ERROR.NOT_FOUND });
  });

  it('removes a file and the copy of a stopped replace; NOT_FOUND when neither is there', async () => {
    const { store, fs } = newStore();
    await store.write('a.json', 'one');
    fs.files.set('/cloud/a.json.old', 'zero');
    await store.write('b.json', 'two');
    await store.remove('a.json');
    expect(await store.list()).toEqual(['b.json']);
    await expect(store.remove('a.json')).rejects.toMatchObject({ code: CLOUD_ERROR.NOT_FOUND });
  });

  it('keeps the old or the new file when a replace is killed at any step', async () => {
    for (const [op, n] of [['writeFile', 1], ['moveFile', 1], ['moveFile', 2], ['unlink', 1]]) {
      const { fs, store } = newStore();
      await store.write('a.json', 'old');
      fs.failOn(op, n);
      await store.write('a.json', 'new').catch(() => {});
      fs.clearFail();
      expect(await store.list()).toEqual(['a.json']);
      expect(['old', 'new']).toContain(await store.read('a.json'));
    }
  });

  it('keeps the last copy when a replace stops twice in a row', async () => {
    const { fs, store } = newStore();
    await store.write('a.json', 'old');
    // First stop: after the old file moved aside, before the new one is in place.
    fs.failOn('moveFile', 2);
    await store.write('a.json', 'new').catch(() => {});
    // Second stop: before the new file is in place again.
    fs.failOn('moveFile', 1);
    await store.write('a.json', 'newer').catch(() => {});
    fs.clearFail();
    expect(await store.list()).toEqual(['a.json']);
    expect(await store.read('a.json')).toBe('old');
  });

  it('turns a file system failure into UNREACHABLE', async () => {
    const { fs, store } = newStore();
    fs.failOn('writeFile', 1);
    await expect(store.write('a.json', 'x')).rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
  });
});

describe('save and restore', () => {
  it('round trips: save, read back, find the newest, open with the password', async () => {
    const { store, fs } = newStore();
    const saved = await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: ID_A });
    expect(saved.backupId).toBe(ID_A);
    const raw = fs.files.get(`/cloud/${backupFileName(ID_A)}`);
    // The file holds no plain seed word and no password.
    expect(raw).not.toContain('legal');
    expect(raw).not.toContain('horse');
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['ct', 'format', 'header']);
    // The header is base64url: decode it before looking for secrets.
    const headerText = Buffer.from(JSON.parse(raw).header, 'base64url').toString('utf8');
    expect(Object.keys(JSON.parse(headerText)).sort()).toEqual(['backupId', 'cipher', 'createdAt', 'kdf', 'v']);
    expect(headerText).not.toContain('legal');
    expect(headerText).not.toContain('horse');

    const found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe(ID_A);
    const opened = await openCloudBackup(found, PASSWORD);
    expect(opened).toEqual({ seed: SEED, backupId: ID_A, createdAt: saved.createdAt });
  });

  it('keeps the seed string exactly, also when it is not a BIP39 phrase', async () => {
    const { store } = newStore();
    const odd = '  Custom Text Seed  with  spaces ';
    await saveCloudBackup({ store, seed: odd, password: PASSWORD, backupId: ID_A });
    expect((await openCloudBackup(await findLatestCloudBackup(store), PASSWORD)).seed).toBe(odd);
  });

  it('opens the known-answer backup file of the vault branch from the store', async () => {
    const { store } = newStore();
    await store.write(backupFileName('00112233445566778899aabbccddeeff'), JSON.stringify(golden.backup));
    const found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe('00112233445566778899aabbccddeeff');
    const opened = await openCloudBackup(found, golden.password);
    expect(opened.seed).toBe(JSON.parse(golden.backupPlaintext).seed);
  });

  it('picks the newest of two backups and replaces a file with the same id', async () => {
    const { store } = newStore();
    const t = iso => () => new Date(iso);
    await saveCloudBackup({ store, seed: 'first seed', password: PASSWORD, backupId: ID_A, now: t('2026-11-20T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'second seed', password: PASSWORD, backupId: ID_B, now: t('2026-11-26T10:00:00Z') });
    let found = await findLatestCloudBackup(store);
    expect(found.backupId).toBe(ID_B);
    expect(found.createdAt).toBe('2026-11-26T10:00:00Z');
    // Re-save of A replaces A and makes it the newest.
    await saveCloudBackup({ store, seed: 'first seed', password: PASSWORD, backupId: ID_A, now: t('2026-11-27T10:00:00Z') });
    expect((await store.list()).length).toBe(2);
    found = await findLatestCloudBackup(store);
    expect((await openCloudBackup(found, PASSWORD)).seed).toBe('first seed');
  });

  it('fails the save when the file read back does not open to the same seed', async () => {
    const { store } = newStore();
    const lying = { ...store, read: async () => store.read(backupFileName(ID_B)) };
    await saveCloudBackup({ store, seed: 'other seed', password: PASSWORD, backupId: ID_B });
    await expect(saveCloudBackup({ store: lying, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.VERIFY });
    const truncating = { ...store, read: async name => (await store.read(name)).slice(0, -10) };
    await expect(saveCloudBackup({ store: truncating, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.VERIFY });
  });

  it('fails the save as UNREACHABLE when the store cannot write or read', async () => {
    const { store } = newStore();
    const noWrite = { ...store, write: async () => { throw new Error('offline'); } };
    await expect(saveCloudBackup({ store: noWrite, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
    const noRead = { ...store, read: async () => { throw new CloudError(CLOUD_ERROR.UNREACHABLE); } };
    await expect(saveCloudBackup({ store: noRead, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
  });

  it('waits for the upload of an iCloud file, and fails the save when it does not upload', async () => {
    const { store } = newStore();
    const uploaded = [];
    const uploads = { ...store, confirmUploaded: async name => { uploaded.push(name); } };
    await saveCloudBackup({ store: uploads, seed: SEED, password: PASSWORD, backupId: ID_A });
    expect(uploaded).toEqual([backupFileName(ID_A)]);
    const stuck = { ...store, confirmUploaded: async () => { throw new Error('not uploaded'); } };
    await expect(saveCloudBackup({ store: stuck, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
  });

  it('refuses an empty seed and a malformed backup id before any write', async () => {
    const { store, fs } = newStore();
    await expect(saveCloudBackup({ store, seed: '', password: PASSWORD, backupId: ID_A })).rejects.toBeInstanceOf(CloudError);
    await expect(saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: 'abc' })).rejects.toBeInstanceOf(CloudError);
    expect(fs.files.size).toBe(0);
  });

  it('makes a new 16-byte hex backup id each time', async () => {
    const a = await newBackupId();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await newBackupId()).not.toBe(a);
  });
});

describe('restore error mapping', () => {
  const saved = async () => {
    const { store, fs } = newStore();
    await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: ID_A });
    return { store, fs, path: `/cloud/${backupFileName(ID_A)}` };
  };

  it('a failed tag check is a wrong password, and the error holds no seed', async () => {
    const { store } = await saved();
    const found = await findLatestCloudBackup(store);
    const error = await openCloudBackup(found, 'correct horse battery stapl').catch(e => e);
    expect(error.code).toBe(CRYPTO_ERROR.WRONG_PASSWORD);
    expect(cloudErrorKind(error)).toBe('wrong-password');
    expect(`${error.message} ${error.stack}`).not.toContain('legal');
  });

  it('an edited header fails the tag check; a cut file or an out-of-bounds KDF is damaged', async () => {
    const { store, fs, path } = await saved();
    const file = JSON.parse(fs.files.get(path));
    const header = JSON.parse(Buffer.from(file.header.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());

    // Header edit inside bounds: the tag check fails. It cannot be told from a wrong password,
    // so it shows as one (plan B4).
    const edited = { ...header, createdAt: '2020-01-01T00:00:00Z' };
    const enc = h => Buffer.from(JSON.stringify(h)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    fs.files.set(path, JSON.stringify({ ...file, header: enc(edited) }));
    const tampered = await openCloudBackup(await findLatestCloudBackup(store), PASSWORD).catch(e => e);
    expect(cloudErrorKind(tampered)).toBe('wrong-password');

    // Out of bounds: rejected by the parse, so the file does not count as a backup.
    fs.files.set(path, JSON.stringify({ ...file, header: enc({ ...header, kdf: { ...header.kdf, m: 4 * 1024 * 1024 } }) }));
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('damaged');

    fs.files.set(path, fs.files.get(path).slice(0, 40));
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('damaged');

    fs.files.set(path, JSON.stringify({ ...file, header: enc({ ...header, v: 99 }) }));
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('update-app');
  });

  it('a file too large for a backup is damaged and is not parsed, also when the save reads it back', async () => {
    const huge = 'x'.repeat(200 * 1024);
    const parse = jest.spyOn(JSON, 'parse');
    const { store } = newStore();
    await store.write(backupFileName(ID_B), huge);
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('damaged');
    expect(parse.mock.calls.some(([text]) => text === huge)).toBe(false);

    const bigReadBack = { ...store, read: async () => huge };
    await expect(saveCloudBackup({ store: bigReadBack, seed: SEED, password: PASSWORD, backupId: ID_A }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.VERIFY });
    expect(parse.mock.calls.some(([text]) => text === huge)).toBe(false);
    parse.mockRestore();
  });

  it('a valid file next to a damaged one is still found', async () => {
    const { store, fs } = await saved();
    fs.files.set(`/cloud/${backupFileName(ID_B)}`, '{"format":"valu-wallet-backup"');
    expect((await findLatestCloudBackup(store)).backupId).toBe(ID_A);
  });

  it('finds the newest backup also when it is listed after 20 others', async () => {
    const { store, fs } = newStore();
    const t = iso => () => new Date(iso);
    await saveCloudBackup({ store, seed: 'old seed', password: PASSWORD, backupId: ID_A, now: t('2026-11-20T10:00:00Z') });
    const oldFile = await store.read(backupFileName(ID_A));
    for (let i = 0; i < 21; i++) {
      fs.files.set(`/cloud/${backupFileName(i.toString(16).padStart(32, 'c'))}`, oldFile);
    }
    await saveCloudBackup({ store, seed: 'new seed', password: PASSWORD, backupId: ID_B, now: t('2026-11-26T10:00:00Z') });
    const names = await store.list();
    const last = { ...store, list: async () => [...names.filter(n => n !== backupFileName(ID_B)), backupFileName(ID_B)] };
    expect((await findLatestCloudBackup(last)).backupId).toBe(ID_B);
  });

  it('skips a file that does not read when another file is valid; stops on a cancelled consent', async () => {
    const { store } = await saved();
    const names = [backupFileName(ID_B), backupFileName(ID_A)];
    const oneFails = {
      list: async () => names,
      read: async name => {
        if (name === backupFileName(ID_B)) throw new CloudError(CLOUD_ERROR.UNREACHABLE);
        return store.read(name);
      },
    };
    const found = await findLatestCloudBackup(oneFails);
    expect(found.backupId).toBe(ID_A);
    expect(found.files.map(c => c.backupId)).toEqual([ID_A]);
    const cancelled = { list: async () => names, read: async () => { throw new CloudError(CLOUD_ERROR.CANCELLED); } };
    await expect(findLatestCloudBackup(cancelled)).rejects.toMatchObject({ code: CLOUD_ERROR.CANCELLED });
  });

  it('a listed file that does not download is skipped next to a valid one; "unreachable" when no file is valid', async () => {
    const { store, fs } = await saved();
    const listedGone = {
      list: async () => [backupFileName(ID_B), backupFileName(ID_A)],
      read: async name => {
        if (name === backupFileName(ID_B)) throw new CloudError(CLOUD_ERROR.NOT_FOUND);
        return store.read(name);
      },
    };
    expect((await findLatestCloudBackup(listedGone)).backupId).toBe(ID_A);
    // No valid file: one does not read, one has a damaged header. The read error wins (retry).
    fs.files.set(`/cloud/${backupFileName(ID_A)}`, '{"format":"valu-wallet-backup"');
    await expect(findLatestCloudBackup(listedGone)).rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
  });

  it('a file from a newer app does not block the readable backups; it asks for the update only when no backup reads', async () => {
    const { store, fs, path } = await saved();
    const header = Buffer.from(JSON.stringify({ v: 99, createdAt: '2026-12-01T10:00:00Z', backupId: ID_B })).toString('base64url');
    fs.files.set(`/cloud/${backupFileName(ID_B)}`, JSON.stringify({ format: 'valu-wallet-backup', header, ct: 'AAAA' }));
    const list = await listCloudBackups(store);
    expect(list.backups.map(b => b.backupId)).toEqual([ID_A]);
    expect([list.newerApp, list.unreadable]).toEqual([1, 0]);
    expect((await openCloudBackup(list.backups[0], PASSWORD)).seed).toBe(SEED);
    fs.files.delete(path);
    expect(cloudErrorKind(await listCloudBackups(store).catch(e => e))).toBe('update-app');
  });

  it('no backup file is "no-backup", other files are ignored', async () => {
    const { store, fs } = newStore();
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('no-backup');
    fs.files.set('/cloud/notes.txt', 'hello');
    fs.files.set('/cloud/valu-backup-xyz.json', '{}');
    expect(cloudErrorKind(await findLatestCloudBackup(store).catch(e => e))).toBe('no-backup');
  });

  it('a store that cannot list or read is "unreachable"; off and cancel map to their states', async () => {
    const listFails = { list: async () => { throw new Error('offline'); } };
    expect(cloudErrorKind(await findLatestCloudBackup(listFails).catch(e => e))).toBe('unreachable');
    const readFails = { list: async () => [backupFileName(ID_A)], read: async () => { throw new CloudError(CLOUD_ERROR.UNREACHABLE); } };
    expect(cloudErrorKind(await findLatestCloudBackup(readFails).catch(e => e))).toBe('unreachable');
    expect(cloudErrorKind(new CloudError(CLOUD_ERROR.OFF))).toBe('off');
    expect(cloudErrorKind(new CloudError(CLOUD_ERROR.CANCELLED))).toBe('cancelled');
  });

  it('a decrypted payload that is not a seed record is damaged', async () => {
    const { sealBackupFile } = require('../../crypto/envelope');
    for (const plaintext of ['not json', '{"seed":"","channel":"electrum"}', '{"seed":"x","channel":"dlight_private"}']) {
      const { store } = newStore();
      const file = await sealBackupFile({ password: PASSWORD, plaintext, backupId: ID_A, createdAt: '2026-11-26T12:00:00Z' });
      await store.write(backupFileName(ID_A), JSON.stringify(file));
      const error = await openCloudBackup(await findLatestCloudBackup(store), PASSWORD).catch(e => e);
      expect(cloudErrorKind(error)).toBe('damaged');
    }
  });
});

describe('backup list (one row per wallet)', () => {
  const W1 = '11111111111111111111111111111111';
  const W2 = '22222222222222222222222222222222';
  const id = n => n.toString(16).padStart(32, 'a');
  const t = iso => () => new Date(iso);
  const decodeHeader = raw =>
    JSON.parse(Buffer.from(JSON.parse(raw).header, 'base64url').toString('utf8'));

  it('two wallets with two saves each give two rows, each with the newest save, newest first', async () => {
    const { store } = newStore();
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(1), name: 'Main', walletId: W1, now: t('2026-11-20T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed two', password: PASSWORD, backupId: id(2), name: 'Savings', walletId: W2, now: t('2026-11-21T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(3), name: 'Main', walletId: W1, now: t('2026-11-27T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed two', password: PASSWORD, backupId: id(4), name: 'Savings', walletId: W2, now: t('2026-11-24T10:00:00Z') });

    const { backups, unreadable } = await listCloudBackups(store);
    expect(unreadable).toBe(0);
    expect(backups.map(b => [b.name, b.walletId, b.backupId, b.createdAt])).toEqual([
      ['Main', W1, id(3), '2026-11-27T10:00:00Z'],
      ['Savings', W2, id(4), '2026-11-24T10:00:00Z'],
    ]);
    // A row opens its own file, and the opened backup says which account it is.
    const opened = await openCloudBackup(backups[1], PASSWORD);
    expect(opened).toEqual({ seed: 'seed two', backupId: id(4), createdAt: '2026-11-24T10:00:00Z', name: 'Savings', walletId: W2 });
  });

  it('files from before this version (no name, no wallet id) each give their own row', async () => {
    const { store } = newStore();
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(1), now: t('2026-11-20T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed two', password: PASSWORD, backupId: id(2), now: t('2026-11-22T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed three', password: PASSWORD, backupId: id(3), name: 'New', walletId: W1, now: t('2026-11-21T10:00:00Z') });
    const { backups } = await listCloudBackups(store);
    expect(backups.map(b => [b.backupId, b.name ?? null, b.walletId ?? null])).toEqual([
      [id(2), null, null],
      [id(3), 'New', W1],
      [id(1), null, null],
    ]);
    // The known-answer file of the first version opens as before.
    await store.write(backupFileName('00112233445566778899aabbccddeeff'), JSON.stringify(golden.backup));
    const old = (await listCloudBackups(store)).backups.find(b => b.backupId === '00112233445566778899aabbccddeeff');
    expect((await openCloudBackup(old, golden.password)).seed).toBe(JSON.parse(golden.backupPlaintext).seed);
  });

  it('a damaged newest file of one wallet: the older file shows, marked, and the count says one file did not read', async () => {
    const { store, fs } = newStore();
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(1), name: 'Main', walletId: W1, now: t('2026-11-20T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(2), name: 'Main', walletId: W1, now: t('2026-11-26T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'seed two', password: PASSWORD, backupId: id(3), name: 'Savings', walletId: W2, now: t('2026-11-22T10:00:00Z') });
    // The newest file of Main is cut in its ciphertext: the header still reads, the file does not.
    const path = `/cloud/${backupFileName(id(2))}`;
    const file = JSON.parse(fs.files.get(path));
    fs.files.set(path, JSON.stringify({ ...file, ct: file.ct.slice(0, 5) }));

    let list = await listCloudBackups(store);
    expect(list.unreadable).toBe(1);
    expect(list.backups.map(b => [b.name, b.backupId, b.newerUnreadable])).toEqual([
      ['Savings', id(3), false],
      ['Main', id(1), true],
    ]);

    // A file that is not even JSON belongs to no known wallet: no row is marked, the count says it.
    fs.files.set(path, 'not a backup');
    list = await listCloudBackups(store);
    expect(list.unreadable).toBe(1);
    expect(list.backups.every(b => b.newerUnreadable === false)).toBe(true);

    // A damaged file of the wallet with no date this app can read can be the newer one: marked.
    const undated = Buffer.from(JSON.stringify({ v: 1, backupId: id(5), walletId: W1, createdAt: 'soon' })).toString('base64url');
    fs.files.set(`/cloud/${backupFileName(id(5))}`, JSON.stringify({ format: 'valu-wallet-backup', header: undated, ct: 'AA' }));
    list = await listCloudBackups(store);
    expect(list.unreadable).toBe(2);
    expect(list.backups.find(b => b.name === 'Main').newerUnreadable).toBe(true);
    fs.files.delete(`/cloud/${backupFileName(id(5))}`);

    // An older damaged file of a wallet does not mark its row.
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(2), name: 'Main', walletId: W1, now: t('2026-11-26T10:00:00Z') });
    const older = `/cloud/${backupFileName(id(1))}`;
    fs.files.set(older, JSON.stringify({ ...JSON.parse(fs.files.get(older)), ct: 'AA' }));
    list = await listCloudBackups(store);
    expect(list.backups.map(b => [b.backupId, b.newerUnreadable])).toEqual([[id(2), false], [id(3), false]]);
    expect(list.unreadable).toBe(1);
  });

  it('a file of a wallet with a date this app cannot read marks the row; a file under another name is damaged', async () => {
    const { sealBackupFile } = require('../../crypto/envelope');
    const { store, fs } = newStore();
    await saveCloudBackup({ store, seed: 'seed one', password: PASSWORD, backupId: id(1), name: 'Main', walletId: W1, now: t('2026-11-20T10:00:00Z') });
    const undated = await sealBackupFile({
      password: PASSWORD,
      plaintext: JSON.stringify({ seed: 'seed one', channel: 'electrum' }),
      backupId: id(2),
      createdAt: 'not a date',
      fields: { name: 'Main', walletId: W1 },
    });
    await store.write(backupFileName(id(2)), JSON.stringify(undated));
    let list = await listCloudBackups(store);
    expect(list.backups.map(b => [b.backupId, b.newerUnreadable])).toEqual([[id(1), true]]);

    // The same file under another name: the next save would write to the id in the header, not to
    // the file the user picked. It does not count as a backup.
    fs.files.delete(`/cloud/${backupFileName(id(2))}`);
    fs.files.set(`/cloud/${backupFileName(id(3))}`, fs.files.get(`/cloud/${backupFileName(id(1))}`));
    list = await listCloudBackups(store);
    expect(list.backups.map(b => b.backupId)).toEqual([id(1)]);
    expect(list.unreadable).toBe(1);
  });

  it('keeps the rules of the newest-only restore: a failed read is counted (or stops when no file reads), a newer app, nothing readable', async () => {
    const { store, fs } = newStore();
    await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: id(1), name: 'Main', walletId: W1 });
    const failing = {
      list: async () => [backupFileName(id(1)), backupFileName(id(2))],
      read: async name => {
        if (name === backupFileName(id(2))) throw new CloudError(CLOUD_ERROR.UNREACHABLE);
        return store.read(name);
      },
    };
    // One file that does not read does not block the list: it is counted, and the list says so.
    const partial = await listCloudBackups(failing);
    expect(partial.backups.map(b => b.backupId)).toEqual([id(1)]);
    expect(partial.unreadable).toBe(1);
    const allFail = { list: failing.list, read: async () => { throw new CloudError(CLOUD_ERROR.UNREACHABLE); } };
    await expect(listCloudBackups(allFail)).rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
    const header = Buffer.from(JSON.stringify({ v: 2, createdAt: '2026-12-01T10:00:00Z', backupId: id(2), walletId: W2 })).toString('base64url');
    fs.files.set(`/cloud/${backupFileName(id(2))}`, JSON.stringify({ format: 'valu-wallet-backup', header, ct: 'AAAA' }));
    const withNewer = await listCloudBackups(store);
    expect(withNewer.backups.map(b => b.backupId)).toEqual([id(1)]);
    expect([withNewer.newerApp, withNewer.unreadable]).toEqual([1, 0]);
    fs.files.delete(`/cloud/${backupFileName(id(1))}`);
    expect(cloudErrorKind(await listCloudBackups(store).catch(e => e))).toBe('update-app');
    fs.files.set(`/cloud/${backupFileName(id(2))}`, 'damaged');
    expect(cloudErrorKind(await listCloudBackups(store).catch(e => e))).toBe('damaged');
  });

  it('Back during the restore: the open stops before the next key derivation and runs no more Argon2id', async () => {
    const { store } = newStore();
    await saveCloudBackup({ store, seed: 'old seed', password: 'old password', backupId: id(1), walletId: W1, now: t('2026-11-20T10:00:00Z') });
    await saveCloudBackup({ store, seed: 'new seed', password: PASSWORD, backupId: id(2), walletId: W1, now: t('2026-11-27T10:00:00Z') });
    const [row] = (await listCloudBackups(store)).backups;
    expect(row.files.map(f => f.backupId)).toEqual([id(2), id(1)]);
    let runs = 0;
    setKdfBackend({ ...nodeBackend, argon2id: args => { runs += 1; return nodeBackend.argon2id(args); } });
    try {
      // The newest file fails with this password; the user leaves the screen during that run.
      let left = false;
      const error = await openCloudBackup(row, 'old password', {
        isCancelled: () => {
          const now = left;
          left = true;
          return now;
        },
      }).catch(e => e);
      expect(error).toMatchObject({ code: CLOUD_ERROR.CANCELLED });
      expect(runs).toBe(1);
      runs = 0;
      expect((await openCloudBackup(row, 'old password', { isCancelled: () => false })).seed).toBe('old seed');
      expect(runs).toBe(2);
    } finally {
      setKdfBackend(nodeBackend);
    }
  });

  it('a forged name is cut to nothing or cleaned, never shown as it is', async () => {
    const { sealBackupFile } = require('../../crypto/envelope');
    const { store } = newStore();
    const forge = async (n, name, walletId = undefined) => {
      const file = await sealBackupFile({
        password: PASSWORD,
        plaintext: JSON.stringify({ seed: 'x', channel: 'electrum' }),
        backupId: id(n),
        createdAt: `2026-11-2${n}T10:00:00Z`,
        fields: { name, walletId },
      });
      await store.write(backupFileName(id(n)), JSON.stringify(file));
    };
    await forge(1, 'x'.repeat(51));
    await forge(2, '‮evil‬\nname\u0000');
    await forge(3, { not: 'text' }, 'not-an-id');
    await forge(4, '   ');
    const { backups } = await listCloudBackups(store);
    expect(backups.map(b => [b.backupId, b.name ?? null, b.walletId ?? null])).toEqual([
      [id(4), null, null],
      [id(3), null, null],
      [id(2), 'evil name', null],
      [id(1), null, null],
    ]);
    expect(backupAccountName('Main  account')).toBe('Main  account');
    expect(backupAccountName('a'.repeat(50))).toBe('a'.repeat(50));
  });

  it('the save puts the account name and wallet id in the header; it refuses a bad wallet id', async () => {
    const { store, fs } = newStore();
    await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: id(1), name: ' Main ', walletId: W1 });
    const header = decodeHeader(fs.files.get(`/cloud/${backupFileName(id(1))}`));
    expect(header).toMatchObject({ v: 1, name: 'Main', walletId: W1, backupId: id(1) });
    // No address, balance or seed-derived value.
    expect(Object.keys(header).sort()).toEqual(['backupId', 'cipher', 'createdAt', 'kdf', 'name', 'v', 'walletId']);
    // A name the account rule does not allow is left out, not cut.
    await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: id(2), name: 'n'.repeat(60), walletId: W2 });
    expect(decodeHeader(fs.files.get(`/cloud/${backupFileName(id(2))}`)).name).toBeUndefined();
    await expect(saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: id(3), walletId: 'W1' }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.VERIFY });
    expect(fs.files.has(`/cloud/${backupFileName(id(3))}`)).toBe(false);
    expect(await newWalletId()).toMatch(/^[0-9a-f]{32}$/);
  });

  it('an app of the first version reads a new file: same envelope version, the new fields are ignored', async () => {
    const { parseBackupFile, openBackupFile } = require('../../crypto/envelope');
    const { store } = newStore();
    await saveCloudBackup({ store, seed: SEED, password: PASSWORD, backupId: id(1), name: 'Main', walletId: W1 });
    const file = JSON.parse(await store.read(backupFileName(id(1))));
    // The first version checks exactly these: v 1, the KDF, the cipher; the header bytes are the
    // associated data, so the new fields are authenticated and do not change the check.
    expect(parseBackupFile(file).header.v).toBe(1);
    const { plaintext } = await openBackupFile(file, PASSWORD);
    expect(JSON.parse(plaintext)).toEqual({ seed: SEED, channel: 'electrum' });
    expect((await findLatestCloudBackup(store)).backupId).toBe(id(1));
  });
});

describe('iCloud upload wait', () => {
  const fastClock = () => {
    let t = 0;
    return { now: () => t, pause: async ms => { t += ms; } };
  };
  const states = list => {
    let i = 0;
    return async () => list[Math.min(i++, list.length - 1)];
  };

  it('waits while a newer copy uploads, then resolves when it is uploaded', async () => {
    const read = jest.fn(states([
      { uploaded: true, uploading: true, failed: false },
      { uploaded: false, uploading: true, failed: false },
      { uploaded: true, uploading: false, failed: false },
    ]));
    await waitForUpload(read, { timeoutMs: 10000, pollMs: 1000, ...fastClock() });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('fails on an upload error, also when the old copy is uploaded, and after the time limit', async () => {
    await expect(waitForUpload(states([{ uploaded: true, uploading: false, failed: true }]), { ...fastClock() }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
    await expect(waitForUpload(states([{ uploaded: false, uploading: true, failed: false }]), { timeoutMs: 5000, pollMs: 1000, ...fastClock() }))
      .rejects.toMatchObject({ code: CLOUD_ERROR.UNREACHABLE });
  });
});

describe('which sheets the app shows', () => {
  const store = availability => ({ isAvailable: async () => availability });
  it('flag off, or debug "off": the sheets without cloud', async () => {
    expect((await resolveCloudStore({ enabled: false, realStore: () => store({ ok: true }) })).mode).toBe('none');
    expect((await resolveCloudStore({ dev: true, readDebug: async () => 'off', realStore: () => store({ ok: true }) })).mode).toBe('none');
  });
  it('a store that is not set up: without cloud; iCloud off: the cloud tile with the off state', async () => {
    expect((await resolveCloudStore({ dev: false, realStore: () => store({ ok: false, reason: 'unsupported' }) })).mode).toBe('none');
    expect((await resolveCloudStore({ dev: false, realStore: () => store({ ok: false, reason: 'off' }) })).mode).toBe('off');
    expect((await resolveCloudStore({ dev: false, realStore: () => ({ isAvailable: async () => { throw new Error('x'); } }) })).mode).toBe('none');
  });
  it('the fake store is used only in debug builds', async () => {
    const fake = store({ ok: true });
    const real = store({ ok: false, reason: 'unsupported' });
    expect((await resolveCloudStore({ dev: true, readDebug: async () => 'fake', fakeStore: () => fake, realStore: () => real })).store).toBe(fake);
    expect((await resolveCloudStore({ dev: false, readDebug: async () => 'fake', fakeStore: () => fake, realStore: () => real })).mode).toBe('none');
  });
});

describe('names and dates', () => {
  it('reads the backup id only from a well-formed file name', () => {
    expect(backupIdFromName(backupFileName(ID_A))).toBe(ID_A);
    expect(backupIdFromName('valu-backup-ABC.json')).toBeNull();
    expect(backupIdFromName(`${backupFileName(ID_A)}.tmp`)).toBeNull();
  });
  it('writes the date as Paper does', () => {
    expect(backupDateText('2026-11-26T12:00:00Z')).toBe('26 November 2026');
    expect(backupDateText('nonsense')).toBeNull();
  });
});

describe('private (shielded) key and the one-seed file', () => {
  // BIP39 test vectors (24 and 12 words), not wallets.
  const WORDS24 = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';
  const WORDS12 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

  it('allows a wallet without a private key, or with the same 24-word phrase', () => {
    expect(backupLosesPrivateKey({ electrum: WORDS12, dlight_private: null })).toBe(false);
    expect(backupLosesPrivateKey({ electrum: WORDS24, dlight_private: WORDS24 })).toBe(false);
  });

  it('refuses a private key from another seed, or the same seed that is not 24 words', () => {
    expect(backupLosesPrivateKey({ electrum: WORDS24, dlight_private: WORDS12 })).toBe(true);
    expect(backupLosesPrivateKey({ electrum: WORDS12, dlight_private: WORDS12 })).toBe(true);
  });
});
