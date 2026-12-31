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
  accountPrimarySeedMatches,
  accountWalletMatches,
  readStoredAccounts,
  recoverPasswordMigration,
  reencryptAccountPassword,
  resetPasswordForAllAccounts,
  setAccountPublicId,
  setBiometryForAccounts,
  deleteUser,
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
  clearBiometricVaultIfUnused,
  removeBiometricPassword,
  storeBiometricPassword,
} from '../../utils/keychain/biometrics';
import {ACCOUNT_CLOSED, BIOMETRIC_AUTH, SIGN_OUT_COMPLETE} from '../../utils/constants/storeType';
import {readDeviceLockSecret, removeDeviceLockSecret} from '../../utils/keychain/deviceLock';
import {readSecret} from '../unlock/deviceLockUnlock';
import {captureSessionScope, scopeSessionAction} from '../../actions/actions/updates/sessionRequests';
import {setWidgets} from '../../actions/actionCreators';
import {setDeeplinkData} from '../../actions/actions/deeplink/creators/deeplink';
import {endSession} from '../requests/oneSheet';
import {deleteUserFromCoin} from '../../utils/asyncStore/coinStorage';
import {deleteAddressBookForUser} from '../../utils/asyncStore/addressBookStorage';
import {deleteConversionsForUser} from '../../utils/asyncStore/conversionsStorage';
import {deleteUnclearPaymentsForUser} from '../../utils/asyncStore/unclearPaymentsStorage';
import {deleteAttestationDataForUser} from '../../utils/nativeStore/attestationDataStorage';
import {clearRequests} from '../credentials/credentialRequests';
import {clearBackupRecord} from '../state/backupState';
import {removeWelcome} from '../state/welcomeState';
import {accountAfterRemoval, canRemoveAccount, profileDisplayName} from './accountList';
import {clearIdentityRecord} from '../state/identityState';
import {clearProfileLook, readProfileLook} from '../state/profileLook';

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
  accountWalletMatches,
  accountPrimarySeedMatches,
  recoverPasswordMigration,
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
  clearBiometricVaultIfUnused,
  removeDeviceLockSecret,
  readDeviceLockSecret,
  deleteUser,
  clearBackupRecord,
  removeWelcome,
  clearAccountLeftovers,
  saveGeneralSettings,
});

// Contacts and attestations stored under an account hash that has no account (a removed one, or a
// name used again), and the coin list entries of its name (userName). Throws when a record that is
// there could not be removed, or when the file could not be read (then no account takes this name
// now). A file that is not JSON at all holds nothing that could be read for this hash either.
// Every step runs even when an earlier one failed (a coin list error never leaves the contacts);
// the first error is thrown at the end.
export async function clearAccountLeftovers(accountHash, userName = null) {
  let first = null;
  const step = async work => {
    try {
      await work();
    } catch (e) {
      if (first == null) first = e;
    }
  };
  if (typeof userName === 'string' && userName.length > 0) await step(() => deleteUserFromCoin(userName, null));
  await step(() => deleteAddressBookForUser(accountHash));
  // Its payments with an unknown result.
  await step(() => deleteUnclearPaymentsForUser(accountHash));
  // Its conversions.
  await step(() => deleteConversionsForUser(accountHash));
  // One read and the delete under the file lock: a read between the steps of another write never
  // counts as "no entry". A damaged file with no complete copy reads as empty (no entry), and
  // nothing is written; a file that could not be read throws.
  await step(() => deleteAttestationDataForUser(accountHash));
  // The identity check memory of a removed account with this name (a hidden card, an SDK outcome).
  await step(() => clearIdentityRecord(accountHash));
  // The look (shown name, icon, photo) of a removed account with this name.
  await step(() => clearProfileLook(accountHash));
  // Its Valu login (stored under the account hash): another wallet under this name never uses it.
  // Required here: ValuProvider loads the Valu service.
  await step(() => require('../../utils/services/ValuProvider').default.forgetLogin(accountHash));
  if (first != null) throw first;
}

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

// After Add profile, before the new account opens: the next unlock opens it (a failed write
// throws, and then nothing opens), and R1 goes back to the account that was open before it.
// assertCurrent: runs before the default write is queued, again inside the queued write just
// before it writes (a lock while the write waits stops it: nothing is written), and before the
// store takes the new default.
export const recordAccountAdded = async (newHash, previousHash, deps = null, assertCurrent = null) => {
  const d = withDeps(deps);
  await recordPreviousAccount(previousHash);
  if (assertCurrent) assertCurrent();
  const action = await saveGeneralSettings(
    {defaultAccount: newHash},
    assertCurrent ? {beforeWrite: assertCurrent} : null,
  );
  if (assertCurrent) assertCurrent();
  d.store.dispatch(action);
};

// The new UI takes over an account that is open already (the user came back from the old wallet UI):
// it becomes the default (last open) account, as after a switch (saveGeneralSettings, the call that
// initializeAccountData makes), so the next unlock opens it. Writes nothing when it is the default
// already or the wallet is locked. A failed write changes nothing: the next unlock opens the
// account it did before.
export const rememberOpenAccount = async (deps = null) => {
  const d = withDeps(deps);
  try {
    const state = d.store.getState();
    const open = state.authentication.activeAccount;
    if (state.authentication.signedIn !== true || open?.accountHash == null) return;
    if (state.settings.generalWalletSettings.defaultAccount === open.accountHash) return;
    const epoch = state.authentication.sessionEpoch || 0;
    const action = await saveGeneralSettings({defaultAccount: open.accountHash});
    if (sessionOf(d) === epoch) d.store.dispatch(action);
  } catch (e) {
    // See above.
  }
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
    throw codedError('NO_SESSION_PASSWORD', 'Valu Wallet is locked. Unlock it and try again.');
  }
  return password;
};

// Lock wallet (as the Settings row): close the open account and sign out.
// A lock or an unlock while the teardown runs is a newer session: it is left as it is (its
// credential stays, and it is not signed out).
export const lockWallet = async deps => {
  const d = withDeps(deps);
  const epoch = d.store.getState().authentication.sessionEpoch || 0;
  try {
    await d.clearActiveAccountLifecycles();
  } catch (e) {
    // The sign-out below still ends the session.
  } finally {
    if ((d.store.getState().authentication.sessionEpoch || 0) === epoch) {
      try {
        await d.removeSessionCredential();
      } catch (e) {}
      if ((d.store.getState().authentication.sessionEpoch || 0) === epoch) {
        d.store.dispatch(setSuppressUnlockAutoBiometrics(true));
        d.store.dispatch(signOut());
      }
    }
  }
};

// The session the operation started in. It is still current when the epoch is the same and the
// wallet is signed in; a lock (or any other sign-in) since then changes the epoch.
const sessionOf = d => d.store.getState().authentication.sessionEpoch || 0;
const assertSession = (d, epoch) => {
  const auth = d.store.getState().authentication;
  if ((auth.sessionEpoch || 0) !== epoch || auth.signedIn !== true) {
    throw codedError('SESSION_CHANGED', 'The profile changed. Try again.');
  }
};

// After the open account was closed: clear what the reducers keep of it until a sign-out completes
// (channel stores, coin menus, widgets, the account and its session key), so the next account never
// shows it. The wallet stays signed in; the next account fills these again.
export const clearClosedAccountState = deps => {
  const d = withDeps(deps);
  const scope = captureSessionScope(d.store.getState());
  d.store.dispatch(scopeSessionAction(setWidgets({}), scope));
  d.store.dispatch(scopeSessionAction({type: ACCOUNT_CLOSED}, scope));
  d.store.dispatch(scopeSessionAction({type: SIGN_OUT_COMPLETE}, scope));
  // The open requests and the Shared rows of Home activity in memory belong to the closed account
  // (its kept copy stays in its own encrypted entry): Home stays mounted through a switch, so they
  // are cleared here, not on unmount only.
  clearRequests();
};

// A switch, a removal or Add profile: the pending deeplink (URL, parsed request, passthrough) of
// the closed account never reaches the next one. A lock and an unlock of the same account keep
// what they keep today.
export const clearPendingDeeplink = deps => {
  withDeps(deps).store.dispatch(setDeeplinkData(null, {}));
  // Also the links that wait for their turn or for a sheet.
  endSession();
};

// A password change can commit while the account records in the store still hold the keys under
// the old password: the store reads the list again after the change. Until a read that started
// after the change succeeds, an unlock reads the list again first (accountForUnlock) and is
// refused when that read fails: it never opens with a record from before the change.
let accountsChangedGeneration = 0;
let accountsLoadedGeneration = 0;
const markStoredAccountsChanged = () => {
  accountsChangedGeneration += 1;
};
const reloadAccounts = async d => {
  const generation = accountsChangedGeneration;
  d.store.dispatch(await d.fetchUsers());
  if (accountsLoadedGeneration < generation) accountsLoadedGeneration = generation;
};

// The record an unlock opens: the one in the store, read again first when a password change may
// have made it old. Throws ACCOUNTS_NOT_LOADED (that read failed; the user can try again) or
// ACCOUNT_NOT_FOUND.
export async function accountForUnlock(accountHash, {deps = null} = {}) {
  const d = withDeps(deps);
  if (accountsLoadedGeneration < accountsChangedGeneration) {
    try {
      await reloadAccounts(d);
    } catch (e) {
      throw codedError('ACCOUNTS_NOT_LOADED', 'Could not load your profiles. Try again.');
    }
  }
  const account = (d.store.getState().authentication.accounts || []).find(
    item => item.accountHash === accountHash,
  );
  if (account == null) throw codedError('ACCOUNT_NOT_FOUND', 'Could not unlock. Try again.');
  return account;
}

// The error of an unlock whose password does not open the account (checkPinForUser, validateLogin).
export const isWrongPasswordError = e => {
  const m = String(e?.message ?? e ?? '');
  return /incorrect password/i.test(m) || /failed to validate and initialize account/i.test(m);
};

// The first stored account other than `shownHash`, in list order, whose wallet the password opens
// (a primary seed, and every stored key opens: accountWalletMatches), or null. One account at a
// time, never in parallel. An account removed meanwhile is skipped. A check that fails for another
// reason throws CHECK_FAILED after the scan when no account opened: the password may be right, so
// the screen must not say "incorrect".
const otherAccountOpeningWith = async (d, password, shownHash) => {
  const stored = await d.readStoredAccounts();
  let failed = false;
  for (const account of stored) {
    if (account.accountHash === shownHash) continue;
    try {
      if (await d.accountWalletMatches(account.accountHash, password)) return account.accountHash;
    } catch (e) {
      if (e?.code !== 'ACCOUNT_NOT_FOUND') failed = true;
    }
  }
  if (failed) throw codedError('CHECK_FAILED', 'Could not unlock. Try again.');
  return null;
};

// U1 unlock. A phone updated from the old app can hold accounts with different passwords: the
// screen shows one account (shownHash), and a TYPED password that does not open it (a wrong
// password, not a storage or load error) opens the first other account in list order that it
// opens. That account becomes the default account (the next unlock shows it). Nothing is
// migrated or re-encrypted: the other accounts keep their own passwords until a switch to them.
// Face ID (typed: false) opens only the shown account. Resolves with the record that opened;
// when no account opens, throws the error of the shown account (one "incorrect password").
// Refused while an account is open (ALREADY_OPEN: a late Face ID result after a typed unlock).
// A lock or another sign-in during the try stops it before a second account loads (SESSION_CHANGED).
// Unlocks and "Remove from this phone" exclude each other (from the first check to the end): an
// unlock never opens an account that a removal deletes, and a removal never runs under an unlock.
let unlocksRunning = 0;
let lockedRemoval = null;

export async function unlockWithPassword(shownHash, password, options = {}) {
  if (lockedRemoval != null) throw codedError('REMOVE_RUNNING', 'Could not unlock. Try again.');
  unlocksRunning += 1;
  try {
    return await runUnlockWithPassword(shownHash, password, options);
  } finally {
    unlocksRunning -= 1;
  }
}

// The stored primary seed of this account opens with this key (other keys not checked). A phone
// lock account whose secret opens the seed but not another record is damaged, not lost: never the
// remove path. null: not known.
export const walletOpensWith = async (accountHash, key, deps = null) => {
  try {
    return (await withDeps(deps).accountPrimarySeedMatches(accountHash, key)) === true;
  } catch (e) {
    return null;
  }
};

async function runUnlockWithPassword(shownHash, password, {typed = true, deps = null} = {}) {
  const d = withDeps(deps);
  const signedIn = () => d.store.getState().authentication.signedIn === true;
  if (signedIn()) throw codedError('ALREADY_OPEN', 'A profile is open.');
  const epoch = sessionOf(d);
  const open = async accountHash => {
    // The stored record of this account, never one from before a password change.
    const record = await accountForUnlock(accountHash, {deps: d});
    await d.initializeAccountData(record, password, false, undefined, {alertOnFail: false});
    return record;
  };
  let record = null;
  try {
    record = await open(shownHash);
  } catch (error) {
    if (!typed || !isWrongPasswordError(error)) throw error;
    let otherHash = null;
    try {
      otherHash = await otherAccountOpeningWith(d, password, shownHash);
    } catch (e) {
      // The list or a check could not be read: not an "incorrect password".
      throw codedError('CHECK_FAILED', 'Could not unlock. Try again.');
    }
    if (otherHash == null) throw error;
    if (sessionOf(d) !== epoch || signedIn()) {
      throw codedError('SESSION_CHANGED', 'The profile changed. Try again.');
    }
    record = await open(otherHash);
  }
  // The account that opened is the one the next unlock opens. Best effort: a failed write keeps
  // the account the next unlock showed before.
  const state = d.store.getState();
  if (
    state.authentication.activeAccount?.accountHash === record.accountHash &&
    state.settings?.generalWalletSettings?.defaultAccount !== record.accountHash
  ) {
    d.saveGeneralSettings({defaultAccount: record.accountHash})
      .then(action => d.store.dispatch(action))
      .catch(() => {});
  }
  return record;
}

// Opens `account` (a stored record) after the open account was closed. `epoch`: the session the
// operation started in; when a lock came in between, nothing opens. A failure locks the wallet:
// never two accounts' data, never an account half open.
const openAccountOrLock = async (d, accountHash, password, epoch) => {
  let loadEpoch = epoch;
  try {
    assertSession(d, epoch);
    clearClosedAccountState(d);
    await reloadAccounts(d);
    assertSession(d, epoch);
    const account = d.store
      .getState()
      .authentication.accounts.find(item => item.accountHash === accountHash);
    if (account == null) throw codedError('ACCOUNT_NOT_FOUND', 'Profile not found.');
    loadEpoch = sessionOf(d);
    await d.initializeAccountData(account, password, true, undefined, {alertOnFail: false});
    const state = d.store.getState();
    if (
      state.authentication.activeAccount?.accountHash !== accountHash ||
      state.authentication.signedIn !== true
    ) {
      throw codedError('SESSION_CHANGED', 'The profile did not open.');
    }
  } catch (error) {
    // This load signs in once (one epoch step). A later step is a newer session (a lock and an
    // unlock meanwhile): it is left alone.
    if (sessionOf(d) <= loadEpoch + 1) await lockWallet(d);
    throw error;
  }
};

// ---- Switch (S2, S3) ----

let runningSwitch = null;
export const isSwitchRunning = () => runningSwitch != null;

// One switch at a time: a second call while one runs is refused (SWITCH_RUNNING) and changes
// nothing. askPassword(account, check, {sessionDeviceLock}): only for an account that the session
// password does not open and that has a password (old wallet UI with two passwords). It resolves
// with a password that `check` accepted, or null (cancel). The account is then re-encrypted with the
// session password before anything else (sessionDeviceLock: the open account is a phone lock
// account, so the phone lock opens it after that). A phone lock account that the session password
// does not open is never asked for a password: the system prompt opens it.
// Result: 'same' | 'cancelled' | 'switched'.
export function switchAccount(targetHash, {askPassword = null, deps = null} = {}) {
  if (runningSwitch != null) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'A profile is opening.'));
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
  if (open == null || start.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'Valu Wallet is locked.');
  if (open.accountHash === targetHash) return 'same';
  const startEpoch = start.sessionEpoch || 0;

  const password = await sessionPassword(d);
  const stored = await d.readStoredAccounts();
  const target = stored.find(account => account.accountHash === targetHash);
  if (target == null) throw codedError('ACCOUNT_NOT_FOUND', 'Profile not found.');
  const openRecord = stored.find(account => account.accountHash === open.accountHash);

  // The key that opens the target: the session password, or the phone lock secret of a phone lock
  // account (below). Local only.
  let key = password;
  if (!(await d.accountPasswordMatches(targetHash, password))) {
    if (target.deviceLock === true) {
      // A phone lock account ("Lock your wallet", option B) has no password: the system prompt
      // (Face ID or the passcode; Android: fingerprint or the screen lock) gives its secret, and it
      // opens with that, as on the unlock screen. Not re-encrypted: it stays a phone lock account.
      // This happens when an account from the old wallet UI with its own password is open. A
      // cancel (or a prompt that timed out) changes nothing: the open account stays open.
      assertSession(d, startEpoch);
      const read = await readSecret(DEVICE_LOCK_SWITCH_PROMPT, {deps: d});
      // An earlier prompt still holds the Android prompt slot: the user tapped, so say so.
      if (read.busy) throw codedError('DEVICE_LOCK_BUSY', 'The phone lock is busy.');
      if (read.state === 'cancelled') return 'cancelled';
      if (read.state === 'missing') throw codedError('DEVICE_LOCK_MISSING', 'This phone can no longer open this profile.');
      if (read.state === 'no-lock') throw codedError('DEVICE_LOCK_NO_LOCK', 'This phone has no passcode or screen lock.');
      if (read.state) throw codedError('DEVICE_LOCK_FAILED', 'The phone lock did not open this profile.');
      assertSession(d, startEpoch);
      if (!(await d.accountPasswordMatches(targetHash, read.secret))) {
        // The stored secret does not open the wallet itself: no prompt can (only its backup). When
        // it opens the primary seed but not another record (damage), it is a retry, never the
        // restore path (as on the unlock screen).
        if ((await walletOpensWith(targetHash, read.secret, d)) === false) {
          throw codedError('DEVICE_LOCK_MISSING', 'This phone can no longer open this profile.');
        }
        throw codedError('DEVICE_LOCK_FAILED', 'The phone lock did not open this profile.');
      }
      key = read.secret;
    } else {
      const moved = await moveToSessionPassword(d, {askPassword, target, password, open, openRecord, startEpoch});
      if (moved === 'cancelled') return 'cancelled';
    }
  }

  // A lock or another load since the start: nothing is closed yet, so stop here.
  assertSession(d, startEpoch);

  try {
    await d.clearActiveAccountLifecycles();
  } catch (error) {
    await lockWallet(d);
    throw error;
  }
  clearPendingDeeplink(d);
  await openAccountOrLock(d, targetHash, key, startEpoch);
  await recordPreviousAccount(open.accountHash);
  return 'switched';
}

// The title of the system prompt for a switch to a phone lock account.
export const DEVICE_LOCK_SWITCH_PROMPT = 'Authenticate to open this profile';

// An account from the old wallet UI with its own password: askPassword gets it, then the account
// is re-encrypted with the session password (it then takes the open account's phone lock state).
async function moveToSessionPassword(d, {askPassword, target, password, open, openRecord, startEpoch}) {
  const targetHash = target.accountHash;
  if (askPassword == null) throw codedError('OTHER_PASSWORD', 'This profile has another password.');
  assertSession(d, startEpoch);
  const typed = await askPassword(target, candidate => d.accountPasswordMatches(targetHash, candidate), {
    sessionDeviceLock: openRecord?.deviceLock === true,
  });
  if (typed == null) return 'cancelled';
  assertSession(d, startEpoch);
  // One journal. A wrong password (INCORRECT_PASSWORD) or a session password that no longer
  // opens the open account (STALE_PASSWORD, a password change in between) changes nothing.
  await d.reencryptAccountPassword(targetHash, typed, password, {passwordOf: open.accountHash});
  if (openRecord?.biometry === true) {
    try {
      await d.setBiometryForAccounts([targetHash], true);
    } catch (e) {}
  }
  return 'moved';
}

// ---- Remove (R1) ----

// Removes the OPEN account, never the last one, never another one. Then opens the account used
// before (else the first). Any failure after the open account was closed locks the wallet.
// accountHash, sessionEpoch: the account and the session the user confirmed in R1. When either is
// missing or no longer the open one, nothing is removed (ACCOUNT_CHANGED).
// Returns the hash of the account that opened.
export function removeOpenAccount({accountHash = null, sessionEpoch = null, deps = null} = {}) {
  if (runningSwitch != null) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'A profile is opening.'));
  }
  const run = runRemove(withDeps(deps), {accountHash, sessionEpoch});
  runningSwitch = run;
  const clear = () => {
    if (runningSwitch === run) runningSwitch = null;
  };
  run.then(clear, clear);
  return run;
}

async function runRemove(d, confirmed) {
  const state = d.store.getState().authentication;
  const open = state.activeAccount;
  if (open == null || state.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'Valu Wallet is locked.');
  const epoch = sessionOf(d);
  if (
    typeof confirmed.accountHash !== 'string' ||
    confirmed.accountHash !== open.accountHash ||
    confirmed.sessionEpoch !== epoch
  ) {
    throw codedError('ACCOUNT_CHANGED', 'The open profile changed. Nothing was removed.');
  }
  // The session the user confirmed, and its account (a session change also changes the epoch).
  const assertConfirmed = () => {
    assertSession(d, epoch);
    if (d.store.getState().authentication.activeAccount?.accountHash !== confirmed.accountHash) {
      throw codedError('SESSION_CHANGED', 'The profile changed. Try again.');
    }
  };

  const stored = await d.readStoredAccounts();
  if (!canRemoveAccount(stored, open.accountHash, open.accountHash)) {
    throw codedError(
      stored.length <= 1 ? 'LAST_ACCOUNT' : 'NOT_OPEN_ACCOUNT',
      'This profile cannot be removed.',
    );
  }
  const password = await sessionPassword(d);
  // Only an account whose wallet (primary seed) the session password opens can be the next one: a
  // record whose keys do not open (damage, or an own password), or that has only a service
  // credential, never counts against the last-account rule. The storage checks it again in the
  // same lock as the removal (keepOpenableWith).
  const openable = [];
  for (const account of stored) {
    if (account.accountHash === open.accountHash) openable.push(account);
    else if (await d.accountWalletMatches(account.accountHash, password)) openable.push(account);
  }
  if (openable.length <= 1) throw codedError('LAST_ACCOUNT', 'This profile cannot be removed.');
  const next = accountAfterRemoval(openable, open.accountHash, await readPreviousAccount());
  const removed = stored.find(account => account.accountHash === open.accountHash);
  assertConfirmed();

  try {
    // assertOwner runs inside the storage lock, just before each write of the removal: when the
    // session changed during the native teardown or the storage reads (a lock, maybe an unlock of
    // this same account), the account stays.
    await d.deleteProfile(open, d.store.dispatch, {
      refuseLast: true,
      assertOwner: assertConfirmed,
      keepOpenableWith: password,
    });
  } catch (error) {
    // The account is closed (or half closed): lock, unless a newer session is open now. The
    // storage keeps the account when the delete failed.
    if (sessionOf(d) === epoch) await lockWallet(d);
    throw error;
  }
  // The removed account's own records. Never the one Face ID entry.
  await Promise.resolve()
    .then(() => d.clearBackupRecord(open.accountHash))
    .catch(() => {});
  await Promise.resolve()
    .then(() => d.removeWelcome(open.accountHash))
    .catch(() => {});
  // Contacts and attestations of the account: a later account with the same name has the same
  // hash and must not get them. Also cleared again before a new account is made (createWallet).
  await Promise.resolve()
    .then(() => d.clearAccountLeftovers(open.accountHash, open.id))
    .catch(() => {});
  if (removed?.biometry === true) {
    await Promise.resolve()
      .then(() => removeFaceIdEntryOf(d, open.accountHash))
      .catch(() => {});
  }
  await recordPreviousAccount(null);
  clearPendingDeeplink(d);
  await openAccountOrLock(d, next.accountHash, password, epoch);
  return next.accountHash;
}

// After a profile with Face ID on was removed: when no stored profile has Face ID on any more (the
// last one went), the vault, its flag and its key go (Android; nothing left to protect, and a vault
// left behind would refuse the next profile's "Turn on"). Otherwise, or when the list could not be
// read, only the removed profile's own entry goes, as before.
async function removeFaceIdEntryOf(d, accountHash) {
  if (await d.clearBiometricVaultIfUnused()) return;
  await d.removeBiometricPassword(accountHash);
}

// ---- Remove a wallet this phone can no longer open (unlock screen, option B) ----

// "Remove from this phone" on the restore screen: the wallet is locked and the phone lock account
// shown there cannot be opened (its secret is gone). removeOpenAccount needs that account open and
// keeps the last one; this path removes exactly the one locked phone lock account, also the last
// one (the app then shows Welcome). The account record, its keys and its personal and service
// records go in one journaled write (deleteUser): a failure there throws REMOVE_FAILED and leaves
// every record as it was. Then its own records (backup, welcome, contacts, attestations, look,
// coin list entries, its own Face ID entry) go, best effort, as after R1. The phone lock secret
// goes only when no other account on the phone is a phone lock account (another one may still
// open with it). Other accounts are never changed. Resolves the list of the accounts left.
export function removeLockedAccount({accountHash = null, deps = null} = {}) {
  if (runningSwitch != null || lockedRemoval != null || unlocksRunning > 0) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'A profile is opening.'));
  }
  const run = runRemoveLocked(withDeps(deps), accountHash);
  runningSwitch = run;
  lockedRemoval = run;
  const clear = () => {
    if (runningSwitch === run) runningSwitch = null;
    if (lockedRemoval === run) lockedRemoval = null;
  };
  run.then(clear, clear);
  return run;
}

async function runRemoveLocked(d, accountHash) {
  // Only while the wallet is locked and no unlock runs: an open session is never closed from here.
  const assertLocked = () => {
    if (d.store.getState().authentication.signedIn === true || unlocksRunning > 0) {
      throw codedError('SESSION_CHANGED', 'Valu Wallet opened. Nothing was removed.');
    }
  };
  assertLocked();
  if (typeof accountHash !== 'string' || accountHash.length === 0) {
    throw codedError('ACCOUNT_NOT_FOUND', 'Profile not found.');
  }
  const stored = await d.readStoredAccounts();
  const target = stored.find(account => account.accountHash === accountHash);
  if (target == null) throw codedError('ACCOUNT_NOT_FOUND', 'Profile not found.');
  if (target.deviceLock !== true) {
    throw codedError('NOT_DEVICE_LOCK', 'This profile cannot be removed here.');
  }
  assertLocked();

  let remaining;
  try {
    remaining = await d.deleteUser(accountHash, {assertOwner: assertLocked});
  } catch (error) {
    // The journal rolled back: every account is as it was.
    throw codedError('REMOVE_FAILED', 'The profile was not removed.');
  }
  remaining = Array.isArray(remaining) ? remaining : [];
  // A request that waited for an unlock belonged to the removed account's unlock screen.
  clearPendingDeeplink(d);

  const bestEffort = work =>
    Promise.resolve()
      .then(work)
      .catch(() => {});
  await bestEffort(() => d.clearBackupRecord(accountHash));
  await bestEffort(() => d.removeWelcome(accountHash));
  await bestEffort(() => d.clearAccountLeftovers(accountHash, target.id));
  if (target.biometry === true) await bestEffort(() => removeFaceIdEntryOf(d, accountHash));
  if (!remaining.some(account => account?.deviceLock === true)) {
    await bestEffort(() => d.removeDeviceLockSecret());
  }
  if ((await readPreviousAccount()) === accountHash) await recordPreviousAccount(null);
  // The list in the store last, after every cleanup (also the phone lock secret): with no account
  // left the app shows Welcome, and a new setup there never meets a removal still running.
  d.store.dispatch(setAccounts(remaining));
  return remaining;
}

// ---- One password (Security, Change password) ----

// The stored accounts that the password opens, and the ones it does not open (they keep their
// own password: made in the old wallet UI, not opened in the redesign yet). In list order.
const splitByPassword = async (d, password) => {
  const stored = await d.readStoredAccounts();
  const opens = [];
  const other = [];
  for (const account of stored) {
    if (await d.accountPasswordMatches(account.accountHash, password)) opens.push(account);
    else other.push(account);
  }
  return {opens, other};
};

const accountsOpeningWith = async (d, password) =>
  (await splitByPassword(d, password)).opens.map(account => account.accountHash);

// The entries of the accounts a password does not open (changePasswordCopy.js kept): the name of an
// account with its own password, or {name, phoneLock: true} for a phone lock account (option B). A
// switch moves only the first kind to the shared password; a phone lock account keeps its phone lock.
// The name the user sees (a renamed profile: its shown name; else the stored name).
const shownNameOf = async account => profileDisplayName(account, await readProfileLook(account.accountHash).catch(() => null));
const keptEntries = accounts =>
  Promise.all(
    accounts.map(async account => {
      const name = await shownNameOf(account);
      return account.deviceLock === true ? {name, phoneLock: true} : name;
    }),
  );

// Change password, before the change: the accounts that the session password does not open. They
// keep their own password or their phone lock (keptEntries).
export async function accountsWithOwnPassword({deps = null} = {}) {
  const d = withDeps(deps);
  const password = await sessionPassword(d);
  return await keptEntries((await splitByPassword(d, password)).other);
}

// Shown on the unlock screen after a change that set the new password but locked the wallet.
const PASSWORD_CHANGED_NOTICE = 'Your password was changed. Unlock with the new password.';
let unlockNotice = null;
const noticeListeners = new Set();
const setUnlockNotice = notice => {
  unlockNotice = notice;
  noticeListeners.forEach(listener => {
    try {
      listener(notice);
    } catch (e) {}
  });
};
export const peekUnlockNotice = () => unlockNotice;
export const clearUnlockNotice = () => setUnlockNotice(null);
// The unlock screen can be shown before the notice is set (the change signed out first). The
// listener also gets the current notice at once: one set after the screen first read it and
// before it subscribed is never missed.
export const subscribeUnlockNotice = listener => {
  noticeListeners.add(listener);
  try {
    listener(unlockNotice);
  } catch (e) {}
  return () => noticeListeners.delete(listener);
};
// The new password is in force and the wallet is (or will be) locked: the account list in the store
// must be the stored one (the unlock opens the keys from it), and the unlock screen says why.
const reopenFailed = async d => {
  setUnlockNotice(PASSWORD_CHANGED_NOTICE);
  try {
    await reloadAccounts(d);
  } catch (e) {
    // The unlock reads the list again (accountForUnlock) and is refused until that works.
  }
  return codedError('REOPEN_FAILED', 'The password changed. Unlock with the new password.');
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
// is off. Throws INCORRECT_PASSWORD or CHANGE_FAILED (nothing changed), or REOPEN_FAILED (the new
// password is in force and the wallet is locked). Returns {faceId, opened, kept}: names of the
// accounts the new password opens, and the entries (keptEntries) of those that keep their own
// password or their phone lock (null: not known).
// After the change the open account opens again with the new password: its keys in the session
// were encrypted with the old one. If that fails, the wallet locks (the new password unlocks it).
export function changePasswordForAll(oldPassword, newPassword, {deps = null} = {}) {
  if (runningSwitch != null) {
    return Promise.reject(codedError('SWITCH_RUNNING', 'A profile is opening.'));
  }
  const run = runChangePassword(oldPassword, newPassword, withDeps(deps));
  runningSwitch = run;
  const clear = () => {
    if (runningSwitch === run) runningSwitch = null;
  };
  run.then(clear, clear);
  return run;
}

async function runChangePassword(oldPassword, newPassword, d) {
  const auth = d.store.getState().authentication;
  const open = auth.activeAccount;
  if (open == null || auth.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'Valu Wallet is locked.');
  if (typeof newPassword !== 'string' || newPassword.length === 0) {
    throw codedError('NO_PASSWORD', 'Enter a new password.');
  }
  const current = await sessionPassword(d);
  if (oldPassword !== current) throw codedError('INCORRECT_PASSWORD', 'Incorrect password');
  const stored = await d.readStoredAccounts();
  const openRecord = stored.find(a => a.accountHash === open.accountHash);
  // "Add a password" (option B): `oldPassword` is the phone lock secret (read behind the system
  // prompt by the caller). The change re-encrypts with the typed password and clears the phone lock
  // flag in the same journal; the account then works as a password account with Face ID on.
  const wasDeviceLock = openRecord?.deviceLock === true;
  const faceIdWasOn = openRecord?.biometry === true || wasDeviceLock;

  // From here the stored records may change: the records in the store count as old until read again.
  markStoredAccountsChanged();
  const result = await d.resetPasswordForAllAccounts(open.accountHash, newPassword, oldPassword);
  if (!result) {
    // A change that committed but could not install the new session keeps its committed marker,
    // which refuses every protected read until it is cleared (also the unlock). Clear it (a prepared
    // journal rolls back), then ask the storage which password is in force.
    try {
      await d.recoverPasswordMigration();
    } catch (e) {}
    let changed = null;
    try {
      changed = await d.accountPasswordMatches(open.accountHash, newPassword);
    } catch (e) {
      changed = null;
    }
    if (changed === false) throw codedError('CHANGE_FAILED', 'The password was not changed.');
    // Changed, or not known: one state, locked. Never "failed" while the new password is in force.
    setUnlockNotice(PASSWORD_CHANGED_NOTICE);
    if (d.store.getState().authentication.signedIn) await lockWallet(d);
    throw await reopenFailed(d);
  }
  // The session of the new password (the transaction stepped the epoch once). Anything newer, after
  // the Face ID prompt below, is another session and is left alone.
  const epoch = sessionOf(d);
  const stillOpen = () =>
    d.store.getState().authentication.activeAccount?.accountHash === open.accountHash;

  // Which accounts the new password opens and which keep their own (for the success sheet).
  // Unknown after a read error: the sheet then names none.
  let split = null;
  try {
    split = await splitByPassword(d, newPassword);
  } catch (e) {
    split = null;
  }
  const opened = split ? await Promise.all(split.opens.map(shownNameOf)) : null;
  const kept = split ? await keptEntries(split.other) : null;

  // Option B: the secret no longer opens any account (they changed in one journal): remove it.
  // Best effort: a left secret opens nothing.
  if (wasDeviceLock) {
    await Promise.resolve()
      .then(() => d.removeDeviceLockSecret())
      .catch(() => {});
  }
  let faceId = 'off';
  if (faceIdWasOn) {
    try {
      const hashes = split ? split.opens.map(account => account.accountHash) : await accountsOpeningWith(d, newPassword);
      // One write: the one entry takes the new password, and the own entries of these accounts
      // (older app, old password) go, so no entry holds the old password of a changed account.
      await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, newPassword, {removeKeys: hashes});
      publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
      faceId = 'on';
    } catch (e) {
      // Face ID stays off (the transaction set it off): the password still opens every account.
    }
  }
  // The open account again, under the new password (the transaction already set the new session).
  try {
    assertSession(d, epoch);
    if (!stillOpen()) throw codedError('SESSION_CHANGED', 'The profile changed.');
  } catch (error) {
    return {faceId, opened, kept, reopened: false};
  }
  try {
    await d.clearActiveAccountLifecycles();
  } catch (error) {
    setUnlockNotice(PASSWORD_CHANGED_NOTICE);
    await lockWallet(d);
    throw await reopenFailed(d);
  }
  try {
    await openAccountOrLock(d, open.accountHash, newPassword, epoch);
  } catch (error) {
    throw await reopenFailed(d);
  }
  return {faceId, opened, kept};
}

// ---- One Face ID entry ----

// Security: Face ID on stores the session password as the one entry; off clears the flags of every
// profile. The entry stays until Face ID is set again (as in the old wallet UI), except on Android
// when the list read after it holds the open profile and no profile with Face ID on: then the vault,
// its flag and its key go (clearBiometricVaultIfUnused), so no stale vault refuses a later "Turn on".
export async function setFaceIdForAllAccounts(on, {deps = null} = {}) {
  const d = withDeps(deps);
  if (on) {
    const password = await sessionPassword(d);
    // The one entry serves these accounts: their own older entries go in the same write.
    const hashes = await accountsOpeningWith(d, password);
    await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, password, {removeKeys: hashes});
    publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
  } else {
    publishBiometry(d, false, await d.setBiometryForAccounts(null, false));
    const openHash = d.store.getState().authentication.activeAccount?.accountHash;
    if (typeof openHash === 'string' && openHash.length > 0) {
      // Best effort: Face ID is off either way.
      await Promise.resolve()
        .then(() => d.clearBiometricVaultIfUnused({requireAccount: openHash}))
        .catch(() => {});
    }
  }
}

// After an unlock: the entry that opened it becomes the one entry (a phone from before), or a
// typed password replaces an entry that did not open the account. Best effort: unlock never waits
// on it to succeed, and a failure keeps the old state.
export async function adoptUnlockPassword(password, {deps = null} = {}) {
  const d = withDeps(deps);
  if (typeof password !== 'string' || password.length === 0) return false;
  try {
    const hashes = await accountsOpeningWith(d, password);
    await d.storeBiometricPassword(SHARED_BIOMETRIC_KEY, password, {removeKeys: hashes});
    publishBiometry(d, true, await d.setBiometryForAccounts(hashes, true));
    return true;
  } catch (e) {
    return false;
  }
}

// One Face ID state for every account that the session password opens (QA 2026-12-08, D5). An
// account made in the old wallet UI with the same password has the flag off while the others have
// it on: it takes the state of the others, so the Account tab, Security and the unlock screen show
// Face ID on for it, and the one entry (which holds this password) opens it. Only the flags change:
// no keychain write, so no prompt. Face ID off for all, or an account with its own password: left
// as it is (the one entry cannot open that account). Not while a switch, removal or password
// change runs, and not into another session. Returns the hashes it turned on (none: []).
export async function syncSharedFaceId({deps = null} = {}) {
  const d = withDeps(deps);
  const busy = () => runningSwitch != null;
  const auth = d.store.getState().authentication;
  if (busy() || auth.signedIn !== true || auth.activeAccount == null) return [];
  const epoch = sessionOf(d);
  const password = await sessionPassword(d);
  const {opens} = await splitByPassword(d, password);
  if (!opens.some(account => account.biometry === true)) return [];
  const missing = opens.filter(account => account.biometry !== true).map(account => account.accountHash);
  if (missing.length === 0 || busy()) return [];
  assertSession(d, epoch);
  const accounts = await d.setBiometryForAccounts(missing, true);
  if (sessionOf(d) === epoch) publishBiometry(d, true, accounts);
  return missing;
}

// ---- Public identifier of a wallet ----

// From the keys of the open account: the primary Verus address (no key material).
// The Verus coins use the vrpc channel; electrum is the same address for older lists.
export const publicIdOfKeys = keys => {
  const pick = id => keys?.[id]?.vrpc?.addresses?.[0] || keys?.[id]?.electrum?.addresses?.[0];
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
