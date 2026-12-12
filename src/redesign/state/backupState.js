// Backup record of the one wallet (round 5: the backup comes later, inside the wallet).
// It holds no key material: only whether a backup is still needed, whether the one-time
// "You received funds" sheet was shown, the random id of the cloud backup file (plan B1: not
// derived from the seed), and the random wallet id that the cloud backups of this wallet share
// (utils/cloudBackup/cloudBackup.js). One record per account hash.
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = accountHash => `valu.redesign.backup.${accountHash}`;

// The record as last read or written in this run (null: none), so Home has it in its first frame.
// Filled at app start for every stored account (preloadBackup) and by every read and write here.
const known = new Map();
export const peekBackup = accountHash => (known.has(accountHash) ? known.get(accountHash) : undefined);
const write = async (accountHash, record) => {
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
  known.set(accountHash, record);
};
const parse = (accountHash, raw) => {
  const record = raw ? JSON.parse(raw) : null;
  known.set(accountHash, record);
  return record;
};

// One read of every account's record, at app start (VerusMobile, with the other start-up reads).
// A record that does not parse stays unknown: Home then reads it as before.
export async function preloadBackup(accountHashes) {
  const hashes = (accountHashes || []).filter(Boolean);
  if (hashes.length === 0) return;
  try {
    for (const [key, raw] of await AsyncStorage.multiGet(hashes.map(keyFor))) {
      const hash = key.slice(keyFor('').length);
      if (known.has(hash)) continue;
      try {
        parse(hash, raw);
      } catch (e) {}
    }
  } catch (e) {
    // Home reads the record itself.
  }
}

// Written BEFORE a new wallet is created. It throws on a failed write, so creation stops: a wallet
// must never exist without the record that reminds the user to back it up.
export async function recordNeedsBackup(accountHash) {
  await write(accountHash, {needsBackup: true, fundsSheetShown: false});
}

// An imported wallet already has a backup (the words, key, QR code or chip it came from). Written
// BEFORE the wallet is made; it throws on a failed delete, so creation stops.
export async function clearBackupRecord(accountHash) {
  known.delete(accountHash);
  await AsyncStorage.removeItem(keyFor(accountHash));
  known.set(accountHash, null);
}

export async function readBackup(accountHash) {
  try {
    return parse(accountHash, await AsyncStorage.getItem(keyFor(accountHash)));
  } catch (e) {
    return null;
  }
}

// The cloud save reads with this one: a read error must not look like "no file id yet" (a new id
// then makes a second backup file).
export async function readBackupStrict(accountHash) {
  return parse(accountHash, await AsyncStorage.getItem(keyFor(accountHash)));
}

// A read error throws and writes nothing: a partial record would drop needsBackup and end the
// reminder for good.
async function update(accountHash, change) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  const current = raw ? JSON.parse(raw) : {};
  await write(accountHash, {...current, ...change});
}

export const markFundsSheetShown = accountHash => update(accountHash, {fundsSheetShown: true}).catch(() => {});

// Throws on a failed write: the caller keeps the reminder and says the backup was not saved.
// cloudBackedUp: a cloud file of this account was saved and verified. It stays when a later backup
// on paper or a chip changes the method, because the cloud file is still there.
export const markBackedUp = (accountHash, method) =>
  update(accountHash, {
    needsBackup: false,
    backedUpAt: Date.now(),
    method,
    ...(method === 'cloud' ? {cloudBackedUp: true} : {}),
  });

// The cloud file id is kept before the first write, so a first save that is stopped and done
// again replaces the same file instead of leaving a second one. Throws on a failed write.
export const rememberCloudBackupId = (accountHash, cloudBackupId) => update(accountHash, {cloudBackupId});

// The wallet id of the cloud backups, kept before the first write as the file id. Throws on a
// failed write.
export const rememberCloudWalletId = (accountHash, cloudWalletId) => update(accountHash, {cloudWalletId});

const WALLET_ID_RE = /^[0-9a-f]{32}$/;

// Add account restored a cloud backup of a wallet that an account here already holds (A5): that
// account takes the ids of the opened file that it does not have yet, so its next save replaces
// that file and the list shows one row for the wallet. Ids it has stay. Throws on a failed read or
// write.
export async function adoptCloudBackupIds(accountHash, {cloudBackupId, cloudWalletId} = {}) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  const current = raw ? JSON.parse(raw) : {};
  const change = {};
  if (!current.cloudBackupId && WALLET_ID_RE.test(cloudBackupId ?? '')) change.cloudBackupId = cloudBackupId;
  if (!current.cloudWalletId && WALLET_ID_RE.test(cloudWalletId ?? '')) change.cloudWalletId = cloudWalletId;
  if (Object.keys(change).length > 0) await write(accountHash, {...current, ...change});
}

// A wallet restored from the cloud: it has a backup, and a later save replaces it (plan B4, safe
// replace below) and keeps the wallet id of the file (none for a file of the first version: then
// the next save takes the file id as the wallet id, cloudSave.js). Throws on a failed write.
export async function recordRestoredCloudBackup(accountHash, cloudBackupId, cloudWalletId = null) {
  const record = {needsBackup: false, fundsSheetShown: true, cloudBackupId, cloudBackedUp: true};
  if (typeof cloudWalletId === 'string' && WALLET_ID_RE.test(cloudWalletId)) record.cloudWalletId = cloudWalletId;
  await write(accountHash, record);
}

export const __resetBackupForTests = () => known.clear();

// The cloud file ids that the records of the OTHER accounts on this phone name as their backup. A
// stale id of one account can be the backup of another (Add account restored that file before its
// delete): the cleanup never deletes it. Throws on a failed read (then the cleanup deletes nothing).
export async function cloudBackupIdsOfOtherAccounts(accountHash) {
  const own = keyFor(accountHash);
  const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(keyFor('')) && k !== own);
  const ids = new Set();
  if (keys.length === 0) return ids;
  for (const [, raw] of await AsyncStorage.multiGet(keys)) {
    const id = raw ? JSON.parse(raw)?.cloudBackupId : null;
    if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

// True when the record names a cloud file id. That file may hold a good backup (a first save that
// stopped after its write, or a cloud save followed by paper or a chip on an app from before
// cloudBackedUp), so a save never writes to that id again: it writes a new file and replaces it.
export const mayHaveCloudBackup = record => Boolean(record?.cloudBackupId);

// True when the account has a good cloud backup, so a new save replaces it. A record from before
// the cloudBackedUp field: method 'cloud', or the shape of a restored wallet (no method, no date).
// A first save that failed has an id but none of these: its retry is still a first save.
export function hasCloudBackup(record) {
  if (!record?.cloudBackupId) return false;
  if (record.cloudBackedUp === true || record.method === 'cloud') return true;
  return record.needsBackup === false && record.method == null && record.backedUpAt == null;
}

// Safe replace (second save). staleCloudBackupIds: cloud files of this account that must go, but
// were not deleted yet. Never the current cloudBackupId. No cap: an id leaves the list only when
// its delete is confirmed (dropStaleCloudBackupId), else its file stays in the cloud for good.
const staleOf = record => (Array.isArray(record?.staleCloudBackupIds) ? record.staleCloudBackupIds : []);
const withStale = (record, ids) => [...new Set(ids)].filter(id => id !== record?.cloudBackupId);

// Before the new file is written: a kill after the write leaves a file that a later save deletes.
// Throws on a failed read or write (then nothing goes to the cloud).
export async function addStaleCloudBackupId(accountHash, id) {
  const record = await readBackupStrict(accountHash);
  await update(accountHash, {staleCloudBackupIds: withStale(record, [...staleOf(record), id])});
}

// After the new file is verified: in ONE write, the new id becomes the backup of the account and
// the old id goes to the stale list. Throws on a failed read or write (the old id stays).
export async function commitCloudBackupReplace(accountHash, newId, oldId) {
  const record = await readBackupStrict(accountHash);
  const next = {...record, cloudBackupId: newId};
  await update(accountHash, {
    needsBackup: false,
    backedUpAt: Date.now(),
    method: 'cloud',
    cloudBackedUp: true,
    cloudBackupId: newId,
    staleCloudBackupIds: withStale(next, [...staleOf(record).filter(id => id !== newId), oldId]),
  });
}

// A stale file is gone. Throws on a failed read or write.
export async function dropStaleCloudBackupId(accountHash, id) {
  const record = await readBackupStrict(accountHash);
  if (!staleOf(record).includes(id)) return;
  await update(accountHash, {staleCloudBackupIds: staleOf(record).filter(x => x !== id)});
}

// What Home shows. No funds: nothing (no backup pressure on an empty wallet). First funds: the
// sheet, one time. After that, the card until the backup is done. The card does not block.
export function backupPrompt(record, hasFunds) {
  if (!record?.needsBackup || !hasFunds) return 'none';
  return record.fundsSheetShown ? 'card' : 'sheet';
}
