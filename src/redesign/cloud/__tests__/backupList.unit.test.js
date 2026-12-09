// The rows of "Choose a backup" (restore from the cloud with more than one backup), from the
// result of listCloudBackups and the accounts on this phone.
import {backupRows, localCloudIds, needsBackupList, newerAppNote, unreadableNote} from '../backupList';

const W1 = '11111111111111111111111111111111';
const W2 = '22222222222222222222222222222222';
const id = n => n.toString(16).padStart(32, 'a');
const backup = (n, changes = {}) => ({
  file: {},
  backupId: id(n),
  createdAt: `2026-11-2${n}T10:00:00Z`,
  newerUnreadable: false,
  ...changes,
});

describe('backup rows', () => {
  it('shows the account name and the date; a file without a name is "Backup"', () => {
    const rows = backupRows([backup(6, {name: 'Main', walletId: W1}), backup(4)]);
    expect(rows.map(r => [r.name, r.line, r.notes])).toEqual([
      ['Main', 'Backed up 26 November 2026', []],
      ['Backup', 'Backed up 24 November 2026', []],
    ]);
    expect(rows[0].backup.backupId).toBe(id(6));
  });

  it('marks a wallet that is already on this phone, by wallet id or by the file it came from', () => {
    const rows = backupRows([backup(6, {name: 'Main', walletId: W1}), backup(5, {name: 'Savings', walletId: W2}), backup(3)], {
      walletIds: [W1],
      backupIds: [id(3)],
    });
    expect(rows.map(r => r.notes)).toEqual([['Already on this phone'], [], ['Already on this phone']]);
  });

  it('marks the row when the phone holds the id of any file of the row, also the legacy id', () => {
    const files = [{backupId: id(9)}, {backupId: id(8)}];
    const row = changes => backup(9, {walletId: id(7), files, ...changes});
    const notesFor = backupIds => backupRows([row()], {walletIds: [], backupIds})[0].notes;
    // An older file of the row.
    expect(notesFor([id(8)])).toEqual(['Already on this phone']);
    // The first-version file: its id is the wallet id of the row, and it can be gone from the cloud.
    expect(notesFor([id(7)])).toEqual(['Already on this phone']);
    expect(notesFor([id(5)])).toEqual([]);
  });

  it('says so when a newer backup of the wallet did not read, and counts the files that did not read', () => {
    const [row] = backupRows([backup(6, {name: 'Main', walletId: W1, newerUnreadable: true})]);
    expect(row.notes).toEqual(['A newer backup of this account could not be read']);
    expect(unreadableNote(0)).toBeNull();
    expect(unreadableNote(1)).toBe('One backup could not be read.');
    expect(unreadableNote(3)).toBe('3 backups could not be read.');
    expect(newerAppNote(0)).toBeNull();
    expect(newerAppNote(1)).toBe('A newer version of Valu Wallet made one backup. Update the app to open it.');
    expect(newerAppNote(2)).toBe('A newer version of Valu Wallet made 2 backups. Update the app to open them.');
  });

  it('goes straight to the password only for one backup with nothing to say about others', () => {
    expect(needsBackupList({backups: [backup(1)], unreadable: 0})).toBe(false);
    expect(needsBackupList({backups: [backup(1), backup(2)], unreadable: 0})).toBe(true);
    expect(needsBackupList({backups: [backup(1)], unreadable: 1})).toBe(true);
    expect(needsBackupList({backups: [backup(1, {newerUnreadable: true})], unreadable: 1})).toBe(true);
    expect(needsBackupList({backups: [backup(1)], unreadable: 0, newerApp: 1})).toBe(true);
  });
});

describe('cloud ids of the accounts on this phone', () => {
  it('reads the wallet and file ids of each account; a failed read gives no mark', async () => {
    const records = {a: {cloudBackupId: id(1), cloudWalletId: W1}, b: {cloudBackupId: id(2)}, c: null};
    const ids = await localCloudIds({
      readAccounts: async () => [{accountHash: 'a'}, {accountHash: 'b'}, {accountHash: 'c'}],
      readRecord: async hash => records[hash],
    });
    expect(ids).toEqual({walletIds: [W1], backupIds: [id(1), id(2)]});
    const none = await localCloudIds({readAccounts: async () => { throw new Error('damaged list'); }});
    expect(none).toEqual({walletIds: [], backupIds: []});
  });
});
