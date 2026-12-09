// "Choose a backup": the rows of the restore list (more than one backup in the cloud, or a file
// that did not read). One row per wallet, newest first, as listCloudBackups gives them. The name
// and the ids come from the clear header and are not checked before the password: a row is only
// what the file says it is. "Already on this phone" is a hint; after the password the wallet itself
// is looked up (NameProfile, A5) and an account that holds it opens.
import {backupDateText} from '../../utils/cloudBackup/cloudBackup';
import {readStoredAccounts} from '../../utils/asyncStore/authDataStorage';
import {accountInitial} from '../accounts/accountList';
import {readBackup} from '../state/backupState';

export const UNNAMED_BACKUP = 'Backup';

// backups: listCloudBackups().backups. local: the cloud ids of the accounts on this phone.
export const backupRows = (backups = [], local = {}) => {
  const walletIds = new Set(local.walletIds ?? []);
  const backupIds = new Set(local.backupIds ?? []);
  return backups.map(backup => {
    const name = backup.name ?? UNNAMED_BACKUP;
    const date = backupDateText(backup.createdAt);
    // A phone can record the id of any file of the row (an older save, or the first-version file
    // whose id is now the wallet id of the row).
    const fileIds = [backup.backupId, backup.walletId, ...(backup.files ?? []).map(file => file?.backupId)];
    const onPhone =
      (backup.walletId != null && walletIds.has(backup.walletId)) || fileIds.some(id => id != null && backupIds.has(id));
    return {
      key: backup.backupId,
      backup,
      name,
      initial: accountInitial(name),
      line: date ? `Backed up ${date}` : 'Backup date unknown',
      notes: [
        backup.newerUnreadable ? 'A newer backup of this account could not be read' : null,
        onPhone ? 'Already on this phone' : null,
      ].filter(Boolean),
    };
  });
};

// The one line under the list when files did not read.
export const unreadableNote = count => {
  if (!(count > 0)) return null;
  return count === 1 ? 'One backup could not be read.' : `${count} backups could not be read.`;
};

// The one line under the list when files are from a newer app (copy.updateBody, as one line).
export const newerAppNote = count => {
  if (!(count > 0)) return null;
  return count === 1
    ? 'A newer version of Valu Wallet made one backup. Update the app to open it.'
    : `A newer version of Valu Wallet made ${count} backups. Update the app to open them.`;
};

// One backup and nothing to say about other files: straight to the password step, as before.
export const needsBackupList = ({backups = [], unreadable = 0, newerApp = 0}) =>
  backups.length > 1 || unreadable > 0 || newerApp > 0 || backups.some(backup => backup.newerUnreadable);

// The cloud ids in the backup records of the accounts on this phone (state/backupState.js). A read
// that fails gives fewer marks, never an error: the mark is a hint.
export async function localCloudIds({readAccounts = readStoredAccounts, readRecord = readBackup} = {}) {
  const walletIds = [];
  const backupIds = [];
  let accounts = [];
  try {
    accounts = (await readAccounts()) ?? [];
  } catch (e) {
    accounts = [];
  }
  for (const account of accounts) {
    let record = null;
    try {
      record = await readRecord(account?.accountHash);
    } catch (e) {
      record = null;
    }
    if (typeof record?.cloudWalletId === 'string') walletIds.push(record.cloudWalletId);
    if (typeof record?.cloudBackupId === 'string') backupIds.push(record.cloudBackupId);
  }
  return {walletIds, backupIds};
}
