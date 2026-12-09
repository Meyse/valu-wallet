// Backup record of the one wallet (round 5: the backup comes later, inside the wallet).
// It holds no key material: only whether a backup is still needed, whether the one-time
// "You received funds" sheet was shown, the random id of the cloud backup file (plan B1: not
// derived from the seed), and the random wallet id that the cloud backups of this wallet share
// (utils/cloudBackup/cloudBackup.js). One record per account hash.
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
export const markBackedUp = (accountHash, method) =>
  update(accountHash, {needsBackup: false, backedUpAt: Date.now(), method});

// The cloud file id is kept before the first write, so a save that is stopped and done again
// replaces the same file instead of leaving a second one. Throws on a failed write.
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
  if (Object.keys(change).length > 0) await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify({...current, ...change}));
}

// A wallet restored from the cloud: it has a backup, and a later save replaces the same file
// (plan B4) and keeps the wallet id of the file (none for a file of the first version). Throws on
// a failed write.
export async function recordRestoredCloudBackup(accountHash, cloudBackupId, cloudWalletId = null) {
  const record = {needsBackup: false, fundsSheetShown: true, cloudBackupId};
  if (typeof cloudWalletId === 'string' && WALLET_ID_RE.test(cloudWalletId)) record.cloudWalletId = cloudWalletId;
  await AsyncStorage.setItem(keyFor(accountHash), JSON.stringify(record));
}

// What Home shows. No funds: nothing (no backup pressure on an empty wallet). First funds: the
// sheet, one time. After that, the card until the backup is done. The card does not block.
export function backupPrompt(record, hasFunds) {
  if (!record?.needsBackup || !hasFunds) return 'none';
  return record.fundsSheetShown ? 'card' : 'sheet';
}
