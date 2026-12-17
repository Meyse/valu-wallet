// Rename a profile (Profile tab, Edit profile; Max 2026-12-17). Only the shown name changes: it is
// the name of the profile's look (state/profileLook.js renameProfileLook). The stored name
// (account.id) and its hash stay as they are: they key the encrypted keys, the credentials file,
// the Valu ID record, the backup, lock and Face ID records and every other per-profile record, so a
// rename moves nothing and the profile opens as before. A profile made before this change (its
// stored name typed on the old name step) is renamed the same way.
import {readStoredAccounts} from '../../utils/asyncStore/authDataStorage';
import {checkProfileRename} from '../logic/profileName';
import {editProfileLook, readProfileNameStrict, renameProfileLook} from '../state/profileLook';
import {profileDisplayName} from './accountList';

// The shown names of the profiles on the phone, read from durable storage: {accounts, names}.
async function shownNames(d) {
  const accounts = await d.readAccounts();
  // Strict: a look that does not read fails the rename (the user tries again), never a check that
  // takes a renamed profile for its stored name.
  const names = await Promise.all(accounts.map(a => d.readName(a.accountHash)));
  return {accounts, names: accounts.map((a, i) => profileDisplayName(a, {name: names[i]}))};
}

// Checks the name against the other profiles (logic/profileName.js checkProfileRename) and, when it
// is valid, saves it. Returns {name, status}: 'valid' (saved), 'same', 'empty', 'tooLong' or
// 'duplicate' (nothing saved). Throws ACCOUNT_NOT_FOUND, or on a failed read or write (nothing
// saved then, or the old name stays).
export async function renameProfile(accountHash, raw, deps = {}) {
  const d = {
    readAccounts: deps.readAccounts ?? readStoredAccounts,
    readName: deps.readName ?? readProfileNameStrict,
    rename: deps.rename ?? renameProfileLook,
  };
  const {accounts, names} = await shownNames(d);
  const index = accounts.findIndex(a => a.accountHash === accountHash);
  if (index < 0) {
    const error = new Error('Profile not found.');
    error.code = 'ACCOUNT_NOT_FOUND';
    throw error;
  }
  const result = checkProfileRename(raw, names.filter((_, i) => i !== index), names[index]);
  if (result.status !== 'valid') return result;
  await d.rename(accountHash, result.name);
  return result;
}

// Edit profile (Max 2026-12-17): the name, the icon and the photo in one save. The name goes through
// the rename rule (checkProfileRename against the stored shown names; nothing is saved when it is
// 'empty', 'tooLong' or 'duplicate'); an unchanged name ('same') is not written, so a name of an
// older, longer rule stays as it is. look: {icon, photo} as the page shows them (photo null: the
// letter placeholder). Returns the rename result ({name, status}); the look is saved when the status
// is 'valid' or 'same'. The stored name (account.id) never changes. Throws as renameProfile.
export async function saveProfileEdit(accountHash, raw, look = {}, deps = {}) {
  const d = {
    readAccounts: deps.readAccounts ?? readStoredAccounts,
    readName: deps.readName ?? readProfileNameStrict,
    edit: deps.edit ?? editProfileLook,
  };
  const {accounts, names} = await shownNames(d);
  const index = accounts.findIndex(a => a.accountHash === accountHash);
  if (index < 0) {
    const error = new Error('Profile not found.');
    error.code = 'ACCOUNT_NOT_FOUND';
    throw error;
  }
  const current = names[index];
  // An unchanged name (spaces at both ends not counted) passes whatever its length (a name of the
  // older 50 character rule) and is not written.
  const same = (raw ?? '').trim() === (current ?? '').trim();
  const result = same ? {name: current, status: 'same'} : checkProfileRename(raw, names.filter((_, i) => i !== index), current);
  if (result.status !== 'valid' && result.status !== 'same') return result;
  await d.edit(accountHash, {
    ...(result.status === 'valid' ? {name: result.name} : null),
    ...(look.icon !== undefined ? {icon: look.icon} : null),
    ...(look.photo !== undefined ? {photo: look.photo} : null),
  });
  return result;
}
