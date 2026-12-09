// Backup record of the one wallet (round 5: the backup comes later, inside the wallet).
// It holds no key material: only whether a backup is still needed, whether the one-time
// "You received funds" sheet was shown, and the random id of the cloud backup file (plan B1: not
// derived from the seed). One record per account hash.
import AsyncStorage from '@react-native-async-storage/async-storage';

const keyFor = accountHash => `valu.redesign.backup.${accountHash}`;

// Written BEFORE a new wallet is created. It throws on a failed write, so creation stops: a wallet
// must never exist without the record that reminds the user to back it up.
export async function recordNeedsBackup(accountHash) {
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify({needsBackup: true, fundsSheetShown: false}));
}

// An imported wallet already has a backup (the words, key, QR code or chip it came from). Written
// BEFORE the wallet is made; it throws on a failed delete, so creation stops.
export async function clearBackupRecord(accountHash) {
  await AsyncStorage.removeItem(keyFor(accountHash));
}

export async function readBackup(accountHash) {
  try {
    const raw = await AsyncStorage.getItem(keyFor(accountHash));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// The cloud save reads with this one: a read error must not look like "no file id yet" (a new id
// then makes a second backup file).
export async function readBackupStrict(accountHash) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  return raw ? JSON.parse(raw) : null;
}

// A read error throws and writes nothing: a partial record would drop needsBackup and end the
// reminder for good.
async function update(accountHash, change) {
  const raw = await AsyncStorage.getItem(keyFor(accountHash));
  const current = raw ? JSON.parse(raw) : {};
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify({...current, ...change}));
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

// A wallet restored from the cloud: it has a backup, and a later save replaces it (plan B4, safe
// replace below). Throws on a failed write.
export async function recordRestoredCloudBackup(accountHash, cloudBackupId) {
  await AsyncStorage.setItem(
    keyFor(accountHash),
    JSON.stringify({needsBackup: false, fundsSheetShown: true, cloudBackupId, cloudBackedUp: true}),
  );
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
