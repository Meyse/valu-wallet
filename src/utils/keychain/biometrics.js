import {Platform} from 'react-native';
import {migrateLegacyAndroidBiometricVault} from './biometricMigration';
import {BIOMETRIC_CHECK, confirmBiometric} from './biometricCheck';
import {
  authorizeAndroidBiometricCredential,
  canAuthorizeAndroidBiometricCredential,
  createBiometricPasswordNotFoundError,
  getLegacyBiometricData,
  isBiometricCredentialUnreadableError,
  isBiometricKeyPermanentlyInvalidatedError,
  isBiometricPasswordNotFoundError,
  releaseAuthorizedAndroidBiometricCredential,
  removeLegacyBiometricPassword,
  storeLegacyBiometricPassword,
} from './keychain';
import {SecureStorage} from './secureStore';
import {withSystemPrompt} from '../systemPrompt';

// iOS continues to store its small password map directly in Keychain. Android
// uses an encrypted AsyncStorage vault because its Keychain implementation has
// a much smaller payload limit.

const androidBiometricVaultExists = () => SecureStorage.hasBiometricVault();

export const isBiometricPasswordUnavailableError = error =>
  isBiometricPasswordNotFoundError(error) ||
  isBiometricKeyPermanentlyInvalidatedError(error);

// Redesign: one Face ID entry for all accounts, under this key in the same password map. Account
// hashes are hex, so the key never meets one. An older app version ignores it.
export const SHARED_BIOMETRIC_KEY = 'valu.accounts.shared';

const hasEntry = (data, key) =>
  data != null && Object.prototype.hasOwnProperty.call(data, key);

// One read (one prompt). sharedFirst (redesign): the one entry when it exists, else the entry of
// `accountHash` (an account set up before the one entry existed). Without it (old wallet UI): the
// entry of the account first, then the one entry (an account added in the redesign has no own
// entry). Returns {password, shared}.
// androidPrompt: the text of the Android vault prompt. Without it the prompt keeps its default text
// (`title` is the text on iOS only).
export const getUnlockBiometricPassword = async (accountHash, title, {sharedFirst = true, androidPrompt = undefined} = {}) => {
  const [firstKey, secondKey] = sharedFirst
    ? [SHARED_BIOMETRIC_KEY, accountHash]
    : [accountHash, SHARED_BIOMETRIC_KEY];
  const pick = data => {
    if (hasEntry(data, firstKey)) {
      return {password: data[firstKey], shared: firstKey === SHARED_BIOMETRIC_KEY};
    }
    if (hasEntry(data, secondKey)) {
      return {password: data[secondKey], shared: secondKey === SHARED_BIOMETRIC_KEY};
    }
    throw createBiometricPasswordNotFoundError(accountHash);
  };
  if (Platform.OS === 'ios') {
    let data;
    try {
      data = await withSystemPrompt(() => getLegacyBiometricData(title));
    } catch (error) {
      if (error?.message === 'Biometric authentication not enabled on this device!') {
        throw createBiometricPasswordNotFoundError(accountHash, error);
      }
      throw error;
    }
    return pick(data);
  }

  const migration = await migrateLegacyAndroidBiometricVault(title);
  if (migration.data != null) return pick(migration.data);

  if (!(await androidBiometricVaultExists())) {
    throw createBiometricPasswordNotFoundError(accountHash);
  }

  try {
    const entry = await SecureStorage.getPasswordEntryFromBiometricVault(
      secondKey,
      firstKey,
      androidPrompt,
    );
    return {password: entry.password, shared: entry.key === SHARED_BIOMETRIC_KEY};
  } catch (error) {
    // The only erase on a read: the dedicated error (the key is gone or permanently invalidated,
    // or its ciphertext is malformed). Nothing read, a changed ciphertext, cancellations,
    // lockouts, lifecycle failures and transient Keystore/backend errors keep the vault and key.
    if (isBiometricKeyPermanentlyInvalidatedError(error)) {
      await SecureStorage.invalidateCurrentSetBiometricVault();
    }
    throw error;
  }
};

export const getBiometricPassword = async (accountHash, title) =>
  (await getUnlockBiometricPassword(accountHash, title, {sharedFirst: false})).password;

// A stored profile (not one of `coveredKeys`, the entries this write sets or replaces) with Face ID
// on expects its entry in the stored vault. Cannot tell (a damaged or locked account list, or no
// account record: a record read that came back null cannot be told apart from a failed read): true,
// nothing replaced. A stored list with no accounts (every profile removed) is known: no profile
// expects an entry, so a vault left by removed profiles may be replaced.
// Required here, not imported: the account storage loads the Redux store.
const readAccountList = () => require('../asyncStore/authDataStorage').readStoredAccountList();

const otherProfilesExpectEntries = async coveredKeys => {
  try {
    const accounts = await readAccountList();
    if (!Array.isArray(accounts)) return true;
    return accounts.some(account => account?.biometry === true && !coveredKeys.has(account.accountHash));
  } catch (e) {
    return true;
  }
};

// Android, after a profile with Face ID on was removed or Face ID was turned off: when the stored
// list (read now; a failed, damaged or null read changes nothing) has no profile with Face ID on,
// nothing is left to protect, and the vault, its flag and its key go (no prompt). A vault that stays
// (a KEY_ONLY state) would otherwise make the next profile's "Turn on" wait for profiles that are
// gone. requireAccount (optional): the list must hold this account (the open one), else no change.
// Resolves true when cleared. iOS: nothing to clear here (false).
export const clearBiometricVaultIfUnused = async ({requireAccount = null} = {}) => {
  if (Platform.OS !== 'android') return false;
  let accounts;
  try {
    accounts = await readAccountList();
  } catch (e) {
    return false;
  }
  if (!Array.isArray(accounts)) return false;
  if (requireAccount != null && !accounts.some(account => account?.accountHash === requireAccount)) return false;
  if (accounts.some(account => account?.biometry === true)) return false;
  await SecureStorage.clearBiometricVaultAtomic();
  return true;
};

// Android, a write that would make a new vault: `run(replaceUnreadableVault)`. When the vault key
// exists but its credential was not read (KEY_ONLY, possibly a failed read of the preferences file)
// and a vault is stored, the first run throws the retryable read error and changes nothing. The
// vault is replaced (the key reused) only when no other profile expects an entry in it; otherwise
// that error goes to the caller, nothing deleted or written, and a later try can read it again.
const withUnreadableVaultCheck = async (coveredKeys, run) => {
  try {
    return await run(false);
  } catch (error) {
    if (!isBiometricCredentialUnreadableError(error)) throw error;
    if (await otherProfilesExpectEntries(coveredKeys)) throw error;
    return run(true);
  }
};

// removeKeys (redesign): entries removed in the same write (one prompt), never `accountHash` itself.
// vaultHandle (Android onboarding): from prepareBiometricPasswordStore; the write then needs no
// prompt of its own. A handle that is gone or no longer valid gives today's prompt instead.
export const storeBiometricPassword = async (accountHash, password, {removeKeys = [], vaultHandle = null} = {}) => {
  const remove = (removeKeys || []).filter(key => key !== accountHash);
  if (Platform.OS === 'ios') {
    return storeLegacyBiometricPassword(accountHash, password, remove);
  }

  try {
    return await withUnreadableVaultCheck(new Set([accountHash, ...remove]), async replaceUnreadableVault => {
      await migrateLegacyAndroidBiometricVault(
        'Authenticate to store password in biometric vault',
        {replaceUnreadableVault},
      );

      return SecureStorage.storePasswordInBiometricVaultAtomic(
        accountHash,
        password,
        remove,
        {vaultHandle, replaceUnreadableVault},
      );
    });
  } finally {
    // One use: never left held after this write, also after an error.
    if (vaultHandle != null) await releaseAuthorizedAndroidBiometricCredential(vaultHandle);
  }
};

// Use Face ID step, "Turn on" (Max 2026-12-16: one prompt on the password path). iOS: the check
// prompt of biometricCheck.js (the later write shows no prompt there). Android: this prompt is the
// vault prompt itself. With no usable vault key it makes one first (no prompt); a usable key (a
// vault of another profile on this phone) is kept. The prompt opens the vault credential, which the
// native module keeps under the returned handle until Creating writes the password with it
// (storeBiometricPassword vaultHandle). Resolves {result: BIOMETRIC_CHECK.*, handle}; handle is null
// on iOS and when the result is not OK. Never throws.
// isCurrent (optional): checked before the prompt and after it; when false, no prompt shows (or its
// handle is released) and the result is 'cancelled'.
export const prepareBiometricPasswordStore = async ({title, subtitle = null, iosTitle = title, isCurrent = null} = {}) => {
  if (Platform.OS !== 'android') {
    return {result: await confirmBiometric(iosTitle, {isCurrent}), handle: null};
  }
  // A build without the native call: the check prompt as before (the write asks again).
  if (!canAuthorizeAndroidBiometricCredential()) {
    return {result: await confirmBiometric(title, {isCurrent}), handle: null};
  }
  let handle = null;
  try {
    // An Android phone with biometric data of an old app version moves it first (that move has
    // prompts of its own; a phone with no such data shows none).
    // The profile of this onboarding is not stored yet: every stored profile is another one.
    await withUnreadableVaultCheck(new Set(), async replaceUnreadableVault => {
      await migrateLegacyAndroidBiometricVault(title, {replaceUnreadableVault});
      await SecureStorage.prepareBiometricVaultCredentialAtomic({replaceUnreadableVault});
    });
    if (isCurrent && !(await isCurrent())) return {result: BIOMETRIC_CHECK.CANCELLED, handle: null};
    // isCurrent again right before the prompt (after the awaited status check): null, no prompt.
    handle = await authorizeAndroidBiometricCredential(title, subtitle, {isCurrent});
    if (handle == null) return {result: BIOMETRIC_CHECK.CANCELLED, handle: null};
    if (isCurrent && !(await isCurrent())) {
      await releaseAuthorizedAndroidBiometricCredential(handle);
      return {result: BIOMETRIC_CHECK.CANCELLED, handle: null};
    }
    return {result: BIOMETRIC_CHECK.OK, handle};
  } catch (error) {
    if (handle != null) await releaseAuthorizedAndroidBiometricCredential(handle);
    return {
      result: isAndroidPromptCancel(error) ? BIOMETRIC_CHECK.CANCELLED : BIOMETRIC_CHECK.FAILED,
      handle: null,
    };
  }
};

// Back, Skip, a new attempt, leaving the onboarding: wipe the held credential. Never throws.
export const releaseBiometricPasswordStore = handle =>
  handle == null ? Promise.resolve() : releaseAuthorizedAndroidBiometricCredential(handle);

// The native codes of a closed prompt (Cancel, back gesture, the app left the foreground).
const ANDROID_PROMPT_CANCEL_CODES = new Set([
  'E_BIOMETRIC_AUTH_CANCELLED',
  'E_BIOMETRIC_ACTIVITY_UNAVAILABLE',
  // An earlier prompt is still closing (as deviceLock.js): the user taps again.
  'E_BIOMETRIC_AUTH_IN_PROGRESS',
]);
const isAndroidPromptCancel = error => ANDROID_PROMPT_CANCEL_CODES.has(error?.code);

export const removeBiometricPassword = async accountHash => {
  if (Platform.OS === 'ios') {
    return removeLegacyBiometricPassword(accountHash);
  }

  await migrateLegacyAndroidBiometricVault(
    'Authenticate to remove password from biometric vault',
  );
  if (!(await androidBiometricVaultExists())) return;
  return SecureStorage.removePasswordFromBiometricVault(accountHash);
};
