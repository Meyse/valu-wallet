// The cloud save of one account (Backup iCloud 06), first save and safe replace.
//
// First save (no good cloud backup yet): unchanged. The id is kept before the write, the file is
// written, read back and opened, then the account is marked backed up.
//
// Second save (hasCloudBackup): the new backup never takes the place of the old one in the store
// before it is verified.
//   1. A new random id. It goes to the stale list first, so a kill after the write leaves a file
//      that a later save deletes.
//   2. Write the new file, read it back, open it with the password (saveCloudBackup).
//      Failure: delete the new file if possible; the old file and the old id stay. Not saved.
//   3. One record write: the new id is the backup of the account, the old id goes to the stale list.
//   4. After the save (removeStaleCloudBackups, no seed or password): delete the stale files. A
//      failed delete keeps the id in the list for the next save. A restore picks the newest file
//      (findLatestCloudBackup), so an old file that stays is not used in place of the new one.
//
// No function here keeps the seed or a password after it returns, and no log holds them or an id.
import {backupFileName, newBackupId, saveCloudBackup} from '../../utils/cloudBackup/cloudBackup';
import {CLOUD_ERROR, isCloudError} from '../../utils/cloudBackup/cloudErrors';
import {
  addStaleCloudBackupId,
  commitCloudBackupReplace,
  dropStaleCloudBackupId,
  hasCloudBackup,
  markBackedUp,
  readBackupStrict,
  rememberCloudBackupId,
} from '../state/backupState';

const ID_RE = /^[0-9a-f]{32}$/;

const defaultLog = message => {
  if (typeof console !== 'undefined') console.warn(`Cloud backup: ${message}`);
};

// true: the file is gone (also "was not there"). false: it may still be there. Never throws.
async function removeFile(store, id) {
  if (typeof store?.remove !== 'function') return false;
  try {
    await store.remove(backupFileName(id));
    return true;
  } catch (e) {
    return isCloudError(e, CLOUD_ERROR.NOT_FOUND);
  }
}

// A new file that did not become the backup: delete it, then drop it from the stale list. If the
// record already names it (a record write that threw but was done), keep it.
async function discardNewFile(store, accountHash, newId, error) {
  // A closed Google consent screen: a delete would show it again. The next save deletes the file.
  if (isCloudError(error, CLOUD_ERROR.CANCELLED)) return;
  try {
    const record = await readBackupStrict(accountHash);
    if (record?.cloudBackupId === newId) return;
  } catch (e) {
    return;
  }
  if (await removeFile(store, newId)) await dropStaleCloudBackupId(accountHash, newId).catch(() => {});
}

// Resolves when the new backup is in the store, verified, and recorded as the backup of the account.
// Throws otherwise; then the account keeps its earlier backup file and id.
export async function saveToCloud({accountHash, store, seed, password, now}) {
  const record = await readBackupStrict(accountHash);

  if (!hasCloudBackup(record)) {
    const backupId = record?.cloudBackupId ?? (await newBackupId());
    if (!record?.cloudBackupId) await rememberCloudBackupId(accountHash, backupId);
    await saveCloudBackup({store, seed, password, backupId, now});
    await markBackedUp(accountHash, 'cloud');
    return {replaced: false};
  }

  const oldId = record.cloudBackupId;
  let newId = await newBackupId();
  // 16 random bytes: never the old id, but the delete of step 4 must never hit the new backup.
  while (newId === oldId) newId = await newBackupId();
  await addStaleCloudBackupId(accountHash, newId);
  try {
    await saveCloudBackup({store, seed, password, backupId: newId, now});
  } catch (e) {
    await discardNewFile(store, accountHash, newId, e);
    throw e;
  }
  try {
    await commitCloudBackupReplace(accountHash, newId, oldId);
  } catch (e) {
    await discardNewFile(store, accountHash, newId, e);
    throw e;
  }
  return {replaced: true};
}

// Deletes the cloud files in the stale list of the account. Never the current backup. Never
// throws. Resolves to the number of files that are still there.
export async function removeStaleCloudBackups({accountHash, store, log = defaultLog}) {
  let record;
  try {
    record = await readBackupStrict(accountHash);
  } catch (e) {
    return 0;
  }
  const current = record?.cloudBackupId;
  const stale = Array.isArray(record?.staleCloudBackupIds) ? record.staleCloudBackupIds : [];
  let left = 0;
  for (const id of stale) {
    if (id === current || !ID_RE.test(id ?? '')) continue;
    if (await removeFile(store, id)) {
      await dropStaleCloudBackupId(accountHash, id).catch(() => {});
    } else {
      left += 1;
    }
  }
  if (left > 0) log(`${left} earlier backup file(s) not deleted. A later save tries again.`);
  return left;
}
