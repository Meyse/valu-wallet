import {Platform} from 'react-native';
import {migrateLegacyAndroidBiometricVault} from './biometricMigration';
import {BIOMETRIC_CHECK, confirmBiometric} from './biometricCheck';
import {
  authorizeAndroidBiometricCredential,
  canAuthorizeAndroidBiometricCredential,
  createBiometricPasswordNotFoundError,
  getLegacyBiometricData,
  isBiometricEnrollmentChangedError,
  isBiometricPasswordNotFoundError,
  releaseAuthorizedAndroidBiometricCredential,
  removeLegacyBiometricPassword,
  storeLegacyBiometricPassword,
} from './keychain';
import {SecureStorage} from './secureStore';

// iOS continues to store its small password map directly in Keychain. Android
// uses an encrypted AsyncStorage vault because its Keychain implementation has
// a much smaller payload limit.

const androidBiometricVaultExists = () => SecureStorage.hasBiometricVault();

export const isBiometricPasswordUnavailableError = error =>
  isBiometricPasswordNotFoundError(error) ||
  isBiometricEnrollmentChangedError(error);

// Redesign: one Face ID entry for all accounts, under this key in the same password map. Account
// hashes are hex, so the key never meets one. An older app version ignores it.
export const SHARED_BIOMETRIC_KEY = 'valu.accounts.shared';

const hasEntry = (data, key) =>
  data != null && Object.prototype.hasOwnProperty.call(data, key);

// One read (one prompt). sharedFirst (redesign): the one entry when it exists, else the entry of
// `accountHash` (an account set up before the one entry existed). Without it (old wallet UI): the
// entry of the account first, then the one entry (an account added in the redesign has no own
// entry). Returns {password, shared}.
export const getUnlockBiometricPassword = async (accountHash, title, {sharedFirst = true} = {}) => {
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
      data = await getLegacyBiometricData(title);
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
    );
    return {password: entry.password, shared: entry.key === SHARED_BIOMETRIC_KEY};
  } catch (error) {
    // Only a confirmed missing/permanently-invalidated enrollment key may
    // erase the current vault. Cancellations, lockouts, lifecycle failures,
    // and transient Keystore/backend errors preserve it for a later retry.
    if (isBiometricEnrollmentChangedError(error)) {
      await SecureStorage.invalidateCurrentSetBiometricVault();
    }
    throw error;
  }
};

export const getBiometricPassword = async (accountHash, title) =>
  (await getUnlockBiometricPassword(accountHash, title, {sharedFirst: false})).password;

// removeKeys (redesign): entries removed in the same write (one prompt), never `accountHash` itself.
// vaultHandle (Android onboarding): from prepareBiometricPasswordStore; the write then needs no
// prompt of its own. A handle that is gone or no longer valid gives today's prompt instead.
export const storeBiometricPassword = async (accountHash, password, {removeKeys = [], vaultHandle = null} = {}) => {
  const remove = (removeKeys || []).filter(key => key !== accountHash);
  if (Platform.OS === 'ios') {
    return storeLegacyBiometricPassword(accountHash, password, remove);
  }

  try {
    await migrateLegacyAndroidBiometricVault(
      'Authenticate to store password in biometric vault',
    );

    return await SecureStorage.storePasswordInBiometricVaultAtomic(
      accountHash,
      password,
      remove,
      {vaultHandle},
    );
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
    await migrateLegacyAndroidBiometricVault(title);
    await SecureStorage.prepareBiometricVaultCredentialAtomic();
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
