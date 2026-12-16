import {Platform} from 'react-native';
import {migrateLegacyAndroidBiometricVault} from './biometricMigration';
import {
  createBiometricPasswordNotFoundError,
  getLegacyBiometricData,
  isBiometricEnrollmentChangedError,
  isBiometricPasswordNotFoundError,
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
export const storeBiometricPassword = async (accountHash, password, {removeKeys = []} = {}) => {
  const remove = (removeKeys || []).filter(key => key !== accountHash);
  if (Platform.OS === 'ios') {
    return storeLegacyBiometricPassword(accountHash, password, remove);
  }

  await migrateLegacyAndroidBiometricVault(
    'Authenticate to store password in biometric vault',
  );

  return SecureStorage.storePasswordInBiometricVaultAtomic(
    accountHash,
    password,
    remove,
  );
};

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
