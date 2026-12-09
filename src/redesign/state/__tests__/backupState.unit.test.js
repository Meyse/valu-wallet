// Paper p-5-0: no reminder while the wallet is empty, the sheet one time at the first funds, then
// the card until the backup is done. An imported wallet has no record and gets no reminder.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  backupPrompt,
  clearBackupRecord,
  markBackedUp,
  markFundsSheetShown,
  readBackup,
  readBackupStrict,
  recordNeedsBackup,
  recordRestoredCloudBackup,
  rememberCloudWalletId,
  adoptCloudBackupIds,
  rememberCloudBackupId,
} from '../backupState';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

describe('backupPrompt', () => {
  const fresh = {needsBackup: true, fundsSheetShown: false};

  it('asks nothing while the wallet is empty', () => {
    expect(backupPrompt(fresh, false)).toBe('none');
  });

  it('shows the sheet at the first funds, then the card', () => {
    expect(backupPrompt(fresh, true)).toBe('sheet');
    expect(backupPrompt({...fresh, fundsSheetShown: true}, true)).toBe('card');
  });

  it('asks nothing after the backup or for an imported wallet', () => {
    expect(backupPrompt({needsBackup: false, fundsSheetShown: true, backedUpAt: 1, method: 'words'}, true)).toBe('none');
    expect(backupPrompt(null, true)).toBe('none');
  });
});

describe('markFundsSheetShown', () => {
  it('keeps the reminder when the record cannot be read', async () => {
    await recordNeedsBackup('acct');
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('read failed'));
    await markFundsSheetShown('acct');
    expect(await readBackup('acct')).toEqual({needsBackup: true, fundsSheetShown: false});
  });
});

// Plan B4: the cloud file id is kept before the first write, and the reminder stays until the
// saved file reads back. A wallet restored from the cloud keeps the id of its file.
describe('cloud backup record', () => {
  const ID = '0123456789abcdef0123456789abcdef';

  it('keeps the reminder when only the file id is stored (a save stopped before the read-back)', async () => {
    await recordNeedsBackup('cloud1');
    await rememberCloudBackupId('cloud1', ID);
    const record = await readBackup('cloud1');
    expect(record).toEqual({needsBackup: true, fundsSheetShown: false, cloudBackupId: ID});
    expect(backupPrompt({...record, fundsSheetShown: true}, true)).toBe('card');
  });

  it('ends the reminder after the verified save and keeps the file id', async () => {
    await recordNeedsBackup('cloud2');
    await rememberCloudBackupId('cloud2', ID);
    await markBackedUp('cloud2', 'cloud');
    const record = await readBackup('cloud2');
    expect(record).toMatchObject({needsBackup: false, method: 'cloud', cloudBackupId: ID});
    expect(backupPrompt(record, true)).toBe('none');
  });

  it('stores no file id when the record cannot be read', async () => {
    await recordNeedsBackup('cloud3');
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('read failed'));
    await expect(rememberCloudBackupId('cloud3', ID)).rejects.toThrow('read failed');
    expect(await readBackup('cloud3')).toEqual({needsBackup: true, fundsSheetShown: false});
  });

  it('the strict read used by the save throws on a read error instead of saying "no record"', async () => {
    await recordNeedsBackup('cloud5');
    await rememberCloudBackupId('cloud5', ID);
    AsyncStorage.getItem.mockRejectedValueOnce(new Error('read failed'));
    await expect(readBackupStrict('cloud5')).rejects.toThrow('read failed');
    expect((await readBackupStrict('cloud5')).cloudBackupId).toBe(ID);
  });

  it('a restored wallet has a backup and the id of its file', async () => {
    await recordRestoredCloudBackup('cloud4', ID);
    const record = await readBackup('cloud4');
    expect(record).toEqual({needsBackup: false, fundsSheetShown: true, cloudBackupId: ID, cloudBackedUp: true});
    expect(backupPrompt(record, true)).toBe('none');
  });
});

// The wallet id of the cloud backups (cloudBackup.js): kept with the file id, taken over by a restore.
describe('cloud wallet id', () => {
  const ID = '0123456789abcdef0123456789abcdef';
  const WALLET = '11111111111111111111111111111111';

  it('a restored wallet keeps the wallet id of its file; a file without one gives none', async () => {
    await recordRestoredCloudBackup('wallet1', ID, WALLET);
    expect(await readBackup('wallet1')).toEqual({needsBackup: false, fundsSheetShown: true, cloudBackupId: ID, cloudBackedUp: true, cloudWalletId: WALLET});
    await recordRestoredCloudBackup('wallet2', ID, 'not an id');
    expect(await readBackup('wallet2')).toEqual({needsBackup: false, fundsSheetShown: true, cloudBackupId: ID, cloudBackedUp: true});
  });

  it('an account that already holds a restored wallet takes the ids it does not have yet', async () => {
    const OTHER = 'fedcba9876543210fedcba9876543210';
    await adoptCloudBackupIds('held1', {cloudBackupId: ID, cloudWalletId: WALLET});
    expect(await readBackup('held1')).toEqual({cloudBackupId: ID, cloudWalletId: WALLET});
    await recordNeedsBackup('held2');
    await rememberCloudBackupId('held2', OTHER);
    await adoptCloudBackupIds('held2', {cloudBackupId: ID, cloudWalletId: WALLET});
    expect(await readBackup('held2')).toEqual({needsBackup: true, fundsSheetShown: false, cloudBackupId: OTHER, cloudWalletId: WALLET});
    await adoptCloudBackupIds('held2', {cloudBackupId: ID, cloudWalletId: OTHER});
    expect((await readBackup('held2')).cloudWalletId).toBe(WALLET);
  });

  it('the save keeps the wallet id next to the reminder, which stays until the read-back', async () => {
    await recordNeedsBackup('wallet3');
    await rememberCloudBackupId('wallet3', ID);
    await rememberCloudWalletId('wallet3', WALLET);
    expect(await readBackup('wallet3')).toEqual({needsBackup: true, fundsSheetShown: false, cloudBackupId: ID, cloudWalletId: WALLET});
  });
});

describe('clearBackupRecord (an import, before the wallet is made)', () => {
  const ID = '0123456789abcdef0123456789abcdef';

  it('drops a cloud file id left by an earlier attempt', async () => {
    await recordRestoredCloudBackup('stale', ID);
    await clearBackupRecord('stale');
    expect(await readBackupStrict('stale')).toBeNull();
  });

  it('throws on a failed delete, so the creation stops', async () => {
    await recordRestoredCloudBackup('stale2', ID);
    AsyncStorage.removeItem.mockRejectedValueOnce(new Error('delete failed'));
    await expect(clearBackupRecord('stale2')).rejects.toThrow('delete failed');
    expect((await readBackupStrict('stale2')).cloudBackupId).toBe(ID);
  });
});
