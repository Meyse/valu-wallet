// The stored steps of Create 06 (Creating.js): the backup record, the profile (createProfileFromSeed,
// unchanged) and the first-run record. The screen keeps the phases, the navigation and the secrets.
import {assertProfileNameFree, readStoredAccounts} from '../../utils/asyncStore/authDataStorage';
import {nextProfileName, uniqueShownName} from '../logic/profileName';
import {readProfileNameStrict, renameProfileLook} from '../state/profileLook';
import {createProfileFromSeed} from '../../utils/profile/createProfileFromSeed';
import {hashAccountId} from '../../utils/crypto/hash';
import {getKey} from '../../utils/keyGenerator/keyGenerator';
import {clearBackupRecord, recordNeedsBackup, recordRestoredCloudBackup} from '../state/backupState';
import {recordWalletMade} from '../state/welcomeState';
import {SHARED_BIOMETRIC_KEY} from '../../utils/keychain/biometrics';
import {
  clearAccountLeftovers,
  clearClosedAccountState,
  clearPendingDeeplink,
  codedError,
  lockWallet,
  recordAccountAdded,
  sessionPassword,
} from '../accounts/accountActions';
import {publicIdsForSecret} from '../accounts/walletIdentity';
import {clearActiveAccountLifecycles} from '../../actions/actions/account/dispatchers/account';
import {saveGeneralSettings} from '../../actions/actions/WalletSettings';

// The name of a new profile (no name step since 2026-12-17, Max): "Profile 1" or the next free
// number, free among the stored names (durable storage, not the store: it can be empty after a
// startup that failed) and the shown names of their looks (a renamed profile). Throws when the
// stored list or a look does not read: no wallet is made then (Creating says it; Try again).
export async function freeProfileName(deps = {}) {
  const accounts = await (deps.readAccounts ?? readStoredAccounts)();
  const readName = deps.readName ?? readProfileNameStrict;
  const names = await Promise.all(accounts.map(a => readName(a.accountHash)));
  return nextProfileName([...accounts.map(a => a.id), ...names]);
}

// The shown name of a profile restored from a cloud backup: the name stored in the backup, made
// unique against the shown names on the phone (profileName.js uniqueShownName), or null when the
// backup holds no name (the profile then shows its auto name). Reads like freeProfileName and throws
// the same way.
export async function restoredShownName(backupName, deps = {}) {
  if (typeof backupName !== 'string' || backupName.trim().length === 0) return null;
  const accounts = await (deps.readAccounts ?? readStoredAccounts)();
  const readName = deps.readName ?? readProfileNameStrict;
  const names = await Promise.all(accounts.map(async a => (await readName(a.accountHash)) ?? a.id));
  return uniqueShownName(backupName.trim(), names);
}

// One creation at a time in this app run (Creating.js): the name is picked and the profile saved
// before the next creation picks its name, so two creations never take the same name and a losing
// one never clears the records of the winner (createWallet clears the leftovers of its name before
// storeUser refuses a duplicate).
let creationChain = Promise.resolve();
export function oneCreationAtATime(task) {
  const run = creationChain.then(task, task);
  creationChain = run.catch(() => {});
  return run;
}

// run: the onboarding values of this attempt ({path, profileName, secret, password, seedHasZ,
// testProfile, useBiometrics, biometricHandle, deviceLock, cloudBackupId, cloudWalletId, cloudBackupAt (ms, or null), shownName}). shownName: the name
// a cloud restore shows (restoredShownName), written to the profile's look only; profileName stays the key. deviceLock (option B):
// `password` is the phone lock secret, not a typed password. Returns the account hash. Throws when no wallet
// was made, or when a step after the profile failed (the caller checks the store).
// run.mode 'add' (Add account, A2-A4): the wallet is a further account, made inside the app. Its
// phrase is encrypted with the password of the session (never run.password, never an empty or a
// stale one: storeUser checks that it still opens the open account). No Face ID step: the record
// takes the Face ID flag of the open account, and the one Face ID entry serves it. The open account
// is closed just before the new one opens. `deps` replaces the session and the account closer in
// tests.
export async function createWallet(run, {getState, dispatch}, deps = {}) {
  const {path, profileName} = run;
  const accountHash = hashAccountId(profileName);
  const add = run.mode === 'add';
  let password = run.password;
  let open = null;
  let epoch = 0;
  if (add) {
    const auth = getState().authentication;
    open = auth.activeAccount;
    if (open == null || auth.signedIn !== true) throw codedError('NOT_SIGNED_IN', 'Valu Wallet is locked.');
    epoch = auth.sessionEpoch || 0;
    password = await sessionPassword(deps.session);
  }
  // freeProfileName read durable storage, but another creation can have saved this name since.
  // Check durable storage again before the first write: the records below
  // are keyed by the name, and a refused duplicate must leave the records of that account as they are.
  await assertProfileNameFree(profileName);
  // No account has this name: contacts or attestations under its hash belong to a removed account.
  // A failed removal stops here, before any wallet exists.
  await (deps.clearLeftovers ?? clearAccountLeftovers)(accountHash, profileName);
  // Create path: the "not backed up" record first (a failed write stops here, before any
  // wallet exists), then a new phrase for this attempt only. It is never put in shared state.
  if (path === 'create') await recordNeedsBackup(accountHash);
  // Import: no record yet, also no record left by an earlier attempt with this name. A failed delete
  // stops here. A cloud restore writes its file id only after the profile is saved (below): if the
  // app stops in between, no record can give that id to a later profile with this name.
  if (path === 'import') await clearBackupRecord(accountHash);
  const seed = path === 'create' ? await getKey(256) : run.secret;
  const state = getState();
  // Cloud restore: the id of the opened backup file, so a later cloud backup replaces that file.
  // Written only after the creation ended with no error. A failed write does not undo the wallet: it
  // then has no file id, and a later cloud backup makes a new file (the old file stays in the cloud).
  const recordCloudFile = () =>
    path === 'import' && run.cloudBackupId
      ? recordRestoredCloudBackup(accountHash, run.cloudBackupId, run.cloudWalletId).catch(() => {})
      : null;
  let closedOpenAccount = false;
  const openRecord = add
    ? (state.authentication.accounts || []).find(a => a.accountHash === open.accountHash)
    : null;
  const addOptions = add
    ? {
        useBiometrics: false,
        biometryFlag: openRecord?.biometry === true,
        // Option B: the session password is the phone lock secret of the open account; the new
        // account opens with the same secret, so it is a phone lock account too.
        deviceLock: openRecord?.deviceLock === true,
        passwordOf: open.accountHash,
        publicId: (await publicIdsForSecret(seed))[0] ?? null,
        beforeOpen: async () => {
          const auth = getState().authentication;
          // A lock since the start: the new account is stored, but nothing opens in a locked wallet.
          if ((auth.sessionEpoch || 0) !== epoch || auth.signedIn !== true) {
            throw codedError('SESSION_CHANGED', 'The profile changed.');
          }
          closedOpenAccount = true;
          await (deps.closeOpenAccount ?? clearActiveAccountLifecycles)();
          // A lock during the close (or later, up to the write of the default): the next unlock
          // keeps the account it had.
          const assertOwnSession = () => {
            const now = getState().authentication;
            if ((now.sessionEpoch || 0) !== epoch || now.signedIn !== true) {
              throw codedError('SESSION_CHANGED', 'The profile changed.');
            }
          };
          assertOwnSession();
          // The next unlock opens the new account, also when the app stops while it opens.
          await recordAccountAdded(accountHash, open.accountHash, deps.session, assertOwnSession);
          // Last check, with no wait between it and the start of the account load: a lock during
          // the steps above stops the load (the loader takes the epoch it starts in as its own).
          const after = getState().authentication;
          if ((after.sessionEpoch || 0) !== epoch || after.signedIn !== true) {
            throw codedError('SESSION_CHANGED', 'The profile changed.');
          }
          clearClosedAccountState(deps.session);
          clearPendingDeeplink(deps.session);
        },
      }
    : run.deviceLock === true
      ? // "Lock your wallet" (option B): run.password is the secret that the phone lock opens
        // (made and stored on the Lock step). No Face ID entry: the phone lock is the lock.
        {useBiometrics: false, deviceLock: true}
      : // biometricHandle (Android): the prompt at "Turn on" already opened the vault (one prompt).
        {useBiometrics: run.useBiometrics, biometricKey: SHARED_BIOMETRIC_KEY, biometricHandle: run.biometricHandle ?? null};
  // Onboarding: the new wallet is the one the next unlock opens, written before the profile, so a
  // stop or a failure after the profile is saved (coins, sign-in, the steps after Creating) still
  // opens it next time (after "Restore from backup" the phone also holds the wallet it can no longer
  // open; the unlock screen must not show that one again). When no profile with this hash is saved,
  // the unlock screen falls back to the first account. Best effort: a failed write keeps the old one.
  if (!add) {
    try {
      dispatch(await (deps.saveGeneralSettings ?? saveGeneralSettings)({defaultAccount: accountHash}));
    } catch (e) {}
  }
  const making = createProfileFromSeed({
    profileName,
    password,
    seed,
    accounts: state.authentication.accounts,
    activeCoinList: state.coins.activeCoinList,
    dispatch,
    testProfile: run.testProfile,
    // As the old flows: a new mainnet wallet also gets the shielded (Z) seed (SeedWords
    // useSeedAsZ = !testProfile). An import does when the phrase is 24 BIP39 words, typed or
    // from a chip (ImportNfc useSeedAsZ). Unlike the old ImportText: a typed Valu backup must
    // give back the shielded funds too.
    includeDlightSeed: path === 'create' ? !run.testProfile : run.seedHasZ,
    ...addOptions,
  });
  try {
    await making;
  } catch (error) {
    // Add account: the open account was closed and the new one did not open. Lock: never an account
    // half open. The unlock screen opens the account that was open last. The load of the new account
    // signs in once (one epoch step); a later step is a newer session (a lock and an unlock in
    // between), which is left open.
    const now = getState().authentication.sessionEpoch || 0;
    if (add && closedOpenAccount && now <= epoch + 1) await (deps.lock ?? lockWallet)();
    throw error;
  }
  // Only after a creation with no error. After an error, a stored profile with this name can be
  // the one of another creation that saved first, so this attempt must not write its file id.
  // A wallet of this attempt that was saved before the error has no file id then: its next cloud
  // backup makes a new file.
  // A cloud restore shows the name of the backup. Only the look's name is written: profileName (the
  // key of the records) stays. A failed write leaves the auto name; the wallet is made.
  if (path === 'import' && run.shownName && run.shownName !== profileName) {
    await (deps.renameLook ?? renameProfileLook)(accountHash, run.shownName).catch(() => {});
  }
  await recordCloudFile();
  // A cloud restore says so (Activity row "Profile restored", with the date of the opened backup);
  // a phrase, key, QR or chip import stays "Profile imported", a new wallet "Profile created".
  const fromCloud = path === 'import' && run.cloudBackupId;
  await recordWalletMade(accountHash, fromCloud ? 'restored' : path === 'import' ? 'imported' : 'created', {
    backupAt: run.cloudBackupAt,
  });
  return accountHash;
}
