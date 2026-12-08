// Account switcher actions (Paper page "Accounts - switcher and Add account", draft 2026-12-08):
// switch, remove, change the one password, the one Face ID entry, the public identifier of a
// wallet. One password and one Face ID entry open every account. The password is read from the
// session (requestPassword) and stays in local variables only: never in state, logs or errors.
// `deps` replaces the store, the account loader and the storage in tests.
import AsyncStorage from '@react-native-async-storage/async-storage';
import defaultStore from '../../store';
import {requestPassword} from '../../utils/auth/authBox';
import {
  accountPasswordMatches,
  readStoredAccounts,
  reencryptAccountPassword,
  resetPasswordForAllAccounts,
  setAccountPublicId,
  setBiometryForAccounts,
} from '../../utils/asyncStore/authDataStorage';
import {
  clearActiveAccountLifecycles,
  initializeAccountData,
} from '../../actions/actions/account/dispatchers/account';
import {deleteProfile, fetchUsers} from '../../actions/actions/UserData';
import {saveGeneralSettings} from '../../actions/actions/WalletSettings';
import {setAccounts, setSuppressUnlockAutoBiometrics, signOut} from '../../actions/actionCreators';
import {removeSessionCredential} from '../../utils/keychain/keychain';
import {
  SHARED_BIOMETRIC_KEY,
  removeBiometricPassword,
  storeBiometricPassword,
} from '../../utils/keychain/biometrics';
import {BIOMETRIC_AUTH} from '../../utils/constants/storeType';
import {clearBackupRecord} from '../state/backupState';
import {removeWelcome} from '../state/welcomeState';
import {accountAfterRemoval, canRemoveAccount} from './accountList';

const PREVIOUS_KEY = 'valu.redesign.accounts.previous';

export const codedError = (code, message = code) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

export const defaultDeps = () => ({
  store: defaultStore,
  requestPassword,
  readStoredAccounts,
  accountPasswordMatches,
  reencryptAccountPassword,
  resetPasswordForAllAccounts,
  setBiometryForAccounts,
  clearActiveAccountLifecycles,
  initializeAccountData,
  fetchUsers,
  deleteProfile,
  removeSessionCredential,
  storeBiometricPassword,
  removeBiometricPassword,
  clearBackupRecord,
  removeWelcome,
});

const withDeps = deps => ({...defaultDeps(), ...(deps || {})});

// The account that was open before the open one (R1 opens it after a removal).
export const readPreviousAccount = async () => {
  try {
    return await AsyncStorage.getItem(PREVIOUS_KEY);
  } catch (e) {
    return null;
  }
};

export const recordPreviousAccount = async accountHash => {
  try {
    if (accountHash == null) await AsyncStorage.removeItem(PREVIOUS_KEY);
    else await AsyncStorage.setItem(PREVIOUS_KEY, accountHash);
  } catch (e) {
    // Only the choice after a removal depends on it: the first account then.
  }
};

// After Add account: the new account is the one the next unlock opens, and R1 goes back to the
// account that was open before it. Best effort.
export const recordAccountAdded = async (newHash, previousHash, deps = null) => {
  const d = withDeps(deps);
  await recordPreviousAccount(previousHash);
  try {
    d.store.dispatch(await saveGeneralSettings({defaultAccount: newHash}));
  } catch (e) {}
};

// The session password. Throws NO_SESSION_PASSWORD when the session has none (never an empty one).
export const sessionPassword = async deps => {
  let password = null;
  try {
    password = await withDeps(deps).requestPassword();
  } catch (e) {
    password = null;
  }
  if (typeof password !== 'string' || password.length === 0) {
    throw codedError('NO_SESSION_PASSWORD', 'The wallet is locked. Unlock it and try again.');
  }
  return password;
};

// Lock wallet (as the Settings row): close the open account and sign out.
export const lockWallet = async deps => {
  const d = withDeps(deps);
  try {
    await d.clearActiveAccountLifecycles();
  } catch (e) {
    // The sign-out below still ends the session.
  } finally {
    try {
      await d.removeSessionCredential();
    } catch (e) {}
    d.store.dispatch(setSuppressUnlockAutoBiometrics(true));
    d.store.dispatch(signOut());
  }
};

// Opens `account` (a stored record) after the open account was closed. A failure locks the
// wallet: never two accounts' data, never an account half open.
const openAccountOrLock = async (d, accountHash, password) => {
  try {
    d.store.dispatch(await d.fetchUsers());
    const account = d.store
      .getState()
      .authentication.accounts.find(item => item.accountHash === accountHash);
    if (account == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
    await d.initializeAccountData(account, password, true, undefined, {alertOnFail: false});
    const state = d.store.getState();
    if (
      state.authentication.activeAccount?.accountHash !== accountHash ||
      state.authentication.signedIn !== true
    ) {
      throw codedError('SESSION_CHANGED', 'The account did not open.');
    }
  } catch (error) {
    await lockWallet(d);
    throw error;
  }
};

// ---- Switch (S2, S3) ----

let runningSwitch = null;
export const isSwitchRunning = () => runningSwitch != null;

// One switch at a time: a second call while one runs is refused (SWITCH_RUNNING) and changes
// nothing. askPassword(account, check): only for an account that the session password does not
// open (old wallet UI with two passwords). It resolves with a password that `check` accepted, or
// null (cancel). The account is then re-encrypted with the session password before anything else.
// Result: 'same' | 'cancelled' | 'switched'.
export function switchAccount(targetHash, {askPassword = null, deps = null} = {}) {
  if (runningSwitch != null) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'An account is opening.'));
  }
  const run = runSwitch(targetHash, askPassword, withDeps(deps));
  runningSwitch = run;
  const clear = () => {
    if (runningSwitch === run) runningSwitch = null;
  };
  run.then(clear, clear);
  return run;
}

async function runSwitch(targetHash, askPassword, d) {
  const start = d.store.getState().authentication;
  const open = start.activeAccount;
  if (open == null || start.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'The wallet is locked.');
  if (open.accountHash === targetHash) return 'same';
  const startEpoch = start.sessionEpoch || 0;

  const password = await sessionPassword(d);
  const stored = await d.readStoredAccounts();
  const target = stored.find(account => account.accountHash === targetHash);
  if (target == null) throw codedError('ACCOUNT_NOT_FOUND', 'Account not found.');
  const openRecord = stored.find(account => account.accountHash === open.accountHash);

  if (!(await d.accountPasswordMatches(targetHash, password))) {
    if (askPassword == null) throw codedError('OTHER_PASSWORD', 'This account has another password.');
    const typed = await askPassword(target, candidate =>
      d.accountPasswordMatches(targetHash, candidate),
    );
    if (typed == null) return 'cancelled';
    // One journal; a wrong password throws INCORRECT_PASSWORD and changes nothing.
    await d.reencryptAccountPassword(targetHash, typed, password);
    if (openRecord?.biometry === true) {
      try {
        await d.setBiometryForAccounts([targetHash], true);
      } catch (e) {}
    }
  }

  // A lock or another load since the start: nothing is closed yet, so stop here.
  if ((d.store.getState().authentication.sessionEpoch || 0) !== startEpoch) {
    throw codedError('SESSION_CHANGED', 'The wallet changed. Try again.');
  }

  try {
    await d.clearActiveAccountLifecycles();
  } catch (error) {
    await lockWallet(d);
    throw error;
  }
  await openAccountOrLock(d, targetHash, password);
  await recordPreviousAccount(open.accountHash);
  return 'switched';
}

// ---- Remove (R1) ----

// Removes the OPEN account, never the last one, never another one. Then opens the account used
// before (else the first). Any failure after the open account was closed locks the wallet.
// Returns the hash of the account that opened.
export function removeOpenAccount({deps = null} = {}) {
  if (runningSwitch != null) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'An account is opening.'));
  }
  const run = runRemove(withDeps(deps));
  runningSwitch = run;
  const clear = () => {
    if (runningSwitch === run) runningSwitch = null;
  };
  run.then(clear, clear);
  return run;
}

async function runRemove(d) {
  const state = d.store.getState().authentication;
  const open = state.activeAccount;
  if (open == null || state.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'The wallet is locked.');

  const stored = await d.readStoredAccounts();
  if (!canRemoveAccount(stored, open.accountHash, open.accountHash)) {
    throw codedError(
      stored.length <= 1 ? 'LAST_ACCOUNT' : 'NOT_OPEN_ACCOUNT',
      'This account cannot be removed.',
    );
  }
  const password = await sessionPassword(d);
  const next = accountAfterRemoval(stored, open.accountHash, await readPreviousAccount());
  const removed = stored.find(account => account.accountHash === open.accountHash);

  try {
    await d.deleteProfile(open, d.store.dispatch, {refuseLast: true});
  } catch (error) {
    // The account is closed (or half closed): lock. The storage keeps it when the delete failed.
    await lockWallet(d);
    throw error;
  }
  // The removed account's own records. Never the one Face ID entry.
  await Promise.resolve()
    .then(() => d.clearBackupRecord(open.accountHash))
    .catch(() => {});
  await Promise.resolve()
    .then(() => d.removeWelcome(open.accountHash))
    .catch(() => {});
  if (removed?.biometry === true) {
    await Promise.resolve()
      .then(() => d.removeBiometricPassword(open.accountHash))
      .catch(() => {});
  }
  await recordPreviousAccount(null);
  await openAccountOrLock(d, next.accountHash, password);
  return next.accountHash;
}

// ---- One password (Security, Change password) ----

const accountsOpeningWith = async (d, password) => {
  const stored = await d.readStoredAccounts();
  const hashes = [];
  for (const account of stored) {
    if (await d.accountPasswordMatches(account.accountHash, password)) hashes.push(account.accountHash);
  }
  return hashes;
};

const publishBiometry = (d, biometry, accounts) => {
  const open = d.store.getState().authentication.activeAccount;
  if (open == null || !Array.isArray(accounts)) return;
  d.store.dispatch({
    type: BIOMETRIC_AUTH,
    payload: {biometry, accountHash: open.accountHash, accounts},
  });
};

// Changes the password of the open account and of every account that uses the same password, in
// one journal (all or none). The one Face ID entry follows: it holds the new password, or Face ID
// is off. Throws INCORRECT_PASSWORD (nothing changed) or CHANGE_FAILED. Returns {faceId}.
export async function changePasswordForAll(oldPassword, newPassword, {deps = null} = {}) {
  const d = withDeps(deps);
  const open = d.store.getState().authentication.activeAccount;
  if (open == null) throw codedError('NOT_SIGNED_IN', 'The wallet is locked.');
  if (typeof newPassword !== 'string' || newPassword.length === 0) {
    throw codedError('NO_PASSWORD', 'Enter a new password.');
  }
  const current = await sessionPassword(d);
  if (oldPassword !== current) throw codedError('INCORRECT_PASSWORD', 'Incorrect password');
  const stored = await d.readStoredAccounts();
  const faceIdWasOn = stored.find(a => a.accountHash === open.accountHash)?.biometry === true;

  const result = await d.resetPasswordForAllAccounts(open.accountHash, newPassword, oldPassword);
  if (!result) throw codedError('CHANGE_FAILED', 'The password was not changed.');

  let faceId = 'off';
  if (faceIdWasOn) {
    try {
      await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, newPassword);
      const hashes = await accountsOpeningWith(d, newPassword);
      publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
      faceId = 'on';
    } catch (e) {
      // Face ID stays off (the transaction set it off): the password still opens every account.
    }
  }
  if (faceId === 'off') {
    try {
      d.store.dispatch(await d.fetchUsers());
    } catch (e) {}
  }
  return {faceId};
}

// ---- One Face ID entry ----

// Security: Face ID on stores the session password as the one entry; off clears the flags (the
// entry stays until Face ID is set again, as in the old wallet UI).
export async function setFaceIdForAllAccounts(on, {deps = null} = {}) {
  const d = withDeps(deps);
  if (on) {
    const password = await sessionPassword(d);
    await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, password);
    const hashes = await accountsOpeningWith(d, password);
    publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
  } else {
    publishBiometry(d, false, await d.setBiometryForAccounts(null, false));
  }
}

// After an unlock: the entry that opened it becomes the one entry (a phone from before), or a
// typed password replaces an entry that did not open the account. Best effort: unlock never waits
// on it to succeed, and a failure keeps the old state.
export async function adoptUnlockPassword(password, {deps = null} = {}) {
  const d = withDeps(deps);
  if (typeof password !== 'string' || password.length === 0) return false;
  try {
    await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, password);
    const hashes = await accountsOpeningWith(d, password);
    publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
    return true;
  } catch (e) {
    return false;
  }
}

// ---- Public identifier of a wallet ----

// From the keys of the open account: the primary Verus address (no key material).
export const publicIdOfKeys = keys => {
  const pick = id => keys?.[id]?.electrum?.addresses?.[0];
  return pick('VRSC') || pick('VRSCTEST') || null;
};

// Fills the public identifier of the open account when its record has none (or another one).
export async function fillOpenAccountPublicId({deps = null, setPublicId = setAccountPublicId} = {}) {
  const d = withDeps(deps);
  const {activeAccount, accounts} = d.store.getState().authentication;
  if (activeAccount == null) return null;
  const publicId = publicIdOfKeys(activeAccount.keys);
  if (publicId == null) return null;
  const record = (accounts || []).find(a => a.accountHash === activeAccount.accountHash);
  if (record?.publicId === publicId) return publicId;
  try {
    const users = await setPublicId(activeAccount.accountHash, publicId);
    if (Array.isArray(users)) d.store.dispatch(setAccounts(users));
  } catch (e) {
    return null;
  }
  return publicId;
}
