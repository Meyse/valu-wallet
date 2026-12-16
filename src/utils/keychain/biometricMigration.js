import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {saltedDecryptMGK, saltedEncryptMGK} from '../crypto/crypto';
import {
  ANDROID_BIOMETRIC_CREDENTIAL_STATUS,
  assertBiometricVaultReplaceable,
  createBiometricCredentialUnreadableError,
  generateBiometricCredential,
  getAndroidBiometricCredentialStatus,
  getBiometricCredential,
  getPreCurrentSetBiometricCredential,
  getPreCurrentSetBiometricSourceAvailability,
  getPreCurrentSetLegacyBiometricData,
  removePreCurrentSetBiometricCredential,
  removePreCurrentSetLegacyBiometricData,
} from './keychain';
import {
  BIOMETRIC_VAULT_STORAGE_KEY,
  PRE_CURRENT_SET_BIOMETRIC_VAULT_STORAGE_KEY,
  SECURE_STORE_FLAG_KEY,
  SecureStorage,
} from './secureStore';

const createMigrationError = (message, cause) => {
  const error = new Error(message);
  error.code = 'BIOMETRIC_MIGRATION_FAILED';
  if (cause != null) error.cause = cause;
  return error;
};

const validatePasswordMap = value => {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    throw createMigrationError('Legacy biometric password data is invalid.');
  }

  for (const key of Object.keys(value)) {
    if (typeof value[key] !== 'string') {
      throw createMigrationError(
        'Legacy biometric password data contains an invalid password.',
      );
    }
  }
  return value;
};

const canonicalPasswordMap = value =>
  JSON.stringify(
    Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, value[key]]),
    ),
  );

const discoverSources = async () => {
  const [preCurrentVault, availability] = await Promise.all([
    AsyncStorage.getItem(PRE_CURRENT_SET_BIOMETRIC_VAULT_STORAGE_KEY),
    getPreCurrentSetBiometricSourceAvailability(),
  ]);

  return {
    preCurrentVault,
    sources: {
      preCurrentVault: preCurrentVault != null,
      vaultCredential: availability.vaultCredential,
      directService: availability.directService,
    },
  };
};

const sourceContainsPasswordData = sources =>
  sources.preCurrentVault || sources.directService;

const readSourceData = async ({preCurrentVault, sources}, title) => {
  let data = {};

  if (sources.directService) {
    data = {
      ...data,
      ...validatePasswordMap(await getPreCurrentSetLegacyBiometricData(title)),
    };
  }

  if (sources.preCurrentVault) {
    if (!sources.vaultCredential) {
      throw createMigrationError(
        'Legacy biometric vault exists without its wrapping credential.',
      );
    }
    const credential = await getPreCurrentSetBiometricCredential(title);
    try {
      data = {
        ...data,
        ...validatePasswordMap(
          JSON.parse(
            saltedDecryptMGK(credential, preCurrentVault),
          ),
        ),
      };
    } catch (cause) {
      if (cause?.code === 'BIOMETRIC_MIGRATION_FAILED') throw cause;
      throw createMigrationError(
        'Unable to decrypt the legacy biometric vault.',
        cause,
      );
    }
  }

  return data;
};

const readCurrentDestination = async (status, destination, title) => {
  if (status !== ANDROID_BIOMETRIC_CREDENTIAL_STATUS.VALID) {
    return {credential: null, data: {}};
  }

  const credential = await getBiometricCredential(title);
  if (destination == null) return {credential, data: {}};

  try {
    return {
      credential,
      data: validatePasswordMap(
        JSON.parse(saltedDecryptMGK(credential, destination)),
      ),
    };
  } catch (cause) {
    if (cause?.code === 'BIOMETRIC_MIGRATION_FAILED') throw cause;
    throw createMigrationError(
      'Unable to authenticate the current biometric vault.',
      cause,
    );
  }
};

const discardUnrecoverableDestination = async () => {
  let newFlags = new BigNumber(SecureStorage.flags || 0);
  if (
    newFlags
      .and(SecureStorage.constructor.FLAG_STORE_HAS_BIOMETRIC_VAULT)
      .toNumber()
  ) {
    newFlags = newFlags.xor(
      SecureStorage.constructor.FLAG_STORE_HAS_BIOMETRIC_VAULT,
    );
  }

  // Native status has already proved that this ciphertext has no usable key.
  // Clear it before creating a replacement so a process stop cannot pair a
  // newly durable native key with stale ciphertext. Legacy sources remain.
  await AsyncStorage.removeItem(BIOMETRIC_VAULT_STORAGE_KEY);
  await AsyncStorage.setItem(SECURE_STORE_FLAG_KEY, newFlags.toString());
  const [storedDestination, storedFlags] = await AsyncStorage.multiGet([
    BIOMETRIC_VAULT_STORAGE_KEY,
    SECURE_STORE_FLAG_KEY,
  ]);
  if (
    storedDestination[1] != null ||
    storedFlags[1] !== newFlags.toString()
  ) {
    throw createMigrationError(
      'Unable to clear an unrecoverable biometric destination.',
    );
  }
  SecureStorage.flags = newFlags;
};

const bestEffortRestoreCurrentDestination = async (
  previousDestination,
  previousFlags,
  attemptedDestination,
  attemptedFlags,
) => {
  try {
    const stored = new Map(
      await AsyncStorage.multiGet([
        BIOMETRIC_VAULT_STORAGE_KEY,
        SECURE_STORE_FLAG_KEY,
      ]),
    );
    if (stored.get(BIOMETRIC_VAULT_STORAGE_KEY) === attemptedDestination) {
      if (previousDestination == null) {
        await AsyncStorage.removeItem(BIOMETRIC_VAULT_STORAGE_KEY);
      } else {
        await AsyncStorage.setItem(
          BIOMETRIC_VAULT_STORAGE_KEY,
          previousDestination,
        );
      }
    }
    if (stored.get(SECURE_STORE_FLAG_KEY) === attemptedFlags.toString()) {
      await AsyncStorage.setItem(
        SECURE_STORE_FLAG_KEY,
        previousFlags.toString(),
      );
    }
    SecureStorage.flags = previousFlags;
  } catch (_) {
    // The original destination remains authoritative on the next read. A
    // failed best-effort rollback never authorizes legacy source deletion.
  }
};

const persistAndVerifyDestination = async (
  data,
  existingCredential,
  previousDestination,
  preserveCurrentDestinationOnFailure,
) => {
  // The flags written below keep every bit but the vault bit: from a read, never a null read or
  // flags in memory (retryable, nothing written, no new key; the legacy sources stay for the next start).
  const previousFlags = await SecureStorage._readConfirmedFlagsUnlocked();
  const credential =
    existingCredential == null
      ? await generateBiometricCredential()
      : existingCredential;
  const plaintext = canonicalPasswordMap(data);
  const encryptedVault = await saltedEncryptMGK(credential, plaintext);
  if (saltedDecryptMGK(credential, encryptedVault) !== plaintext) {
    throw createMigrationError(
      'Biometric migration destination failed local encryption verification.',
    );
  }

  const newFlags = previousFlags.or(
    SecureStorage.constructor.FLAG_STORE_HAS_BIOMETRIC_VAULT,
  );

  try {
    await AsyncStorage.multiSet([
      [BIOMETRIC_VAULT_STORAGE_KEY, encryptedVault],
      [SECURE_STORE_FLAG_KEY, newFlags.toString()],
    ]);
    SecureStorage.flags = newFlags;

    const stored = new Map(
      await AsyncStorage.multiGet([
        BIOMETRIC_VAULT_STORAGE_KEY,
        SECURE_STORE_FLAG_KEY,
      ]),
    );
    if (
      stored.get(BIOMETRIC_VAULT_STORAGE_KEY) !== encryptedVault ||
      stored.get(SECURE_STORE_FLAG_KEY) !== newFlags.toString()
    ) {
      throw createMigrationError(
        'Biometric migration destination write could not be verified.',
      );
    }

    // Bind cleanup authorization to another prompt-backed read of the native
    // key, then authenticate the exact ciphertext read back from storage.
    const verifiedCredential = await getBiometricCredential(
      'Verify migrated biometric passwords',
    );
    if (verifiedCredential !== credential) {
      throw createMigrationError(
        'Migrated biometric wrapping credential did not round-trip.',
      );
    }
    const verifiedData = validatePasswordMap(
      JSON.parse(
        saltedDecryptMGK(
          verifiedCredential,
          stored.get(BIOMETRIC_VAULT_STORAGE_KEY),
        ),
      ),
    );
    if (canonicalPasswordMap(verifiedData) !== plaintext) {
      throw createMigrationError(
        'Migrated biometric vault data did not round-trip.',
      );
    }
    return verifiedData;
  } catch (cause) {
    if (preserveCurrentDestinationOnFailure) {
      await bestEffortRestoreCurrentDestination(
        previousDestination,
        previousFlags,
        encryptedVault,
        newFlags,
      );
    }
    throw cause;
  }
};

const removeVerifiedSources = async sources => {
  const removals = [];
  // The legacy vault's wrapping credential goes only with the vault it opened. A credential with no
  // vault read (a read that came back null can be a failed read) is kept: deleting it would make
  // that vault unreadable for good. A later migration reads the vault and removes both.
  if (sources.preCurrentVault) {
    removals.push(async () => {
      await AsyncStorage.removeItem(
        PRE_CURRENT_SET_BIOMETRIC_VAULT_STORAGE_KEY,
      );
      if (sources.vaultCredential) {
        await removePreCurrentSetBiometricCredential();
      }
    });
  }
  if (sources.directService) {
    removals.push(() => removePreCurrentSetLegacyBiometricData());
  }

  const results = await Promise.allSettled(
    removals.map(remove => Promise.resolve().then(remove)),
  );
  if (results.some(result => result.status === 'rejected')) {
    throw createMigrationError(
      'The new biometric vault was verified, but legacy credential cleanup did not finish.',
    );
  }
};

const migrateUnlocked = async (title, replaceUnreadableVault) => {
  await SecureStorage.recoverTransitionUnlocked();

  const discovered = await discoverSources();
  if (!sourceContainsPasswordData(discovered.sources)) {
    return {migrated: false, data: null};
  }
  // From here the flags may be written. The store is initialized at app start (VerusMobile.js), so
  // its flags are stored: a null read is a failed read, never "no flags" (flags of 0 would drop the
  // encryption bit). Retryable, nothing written; the legacy sources stay for the next attempt.
  await SecureStorage._readConfirmedFlagsUnlocked();

  // All password plaintext remains in memory. Legacy records are unchanged if
  // any prompt, parse, decrypt, native-key, or destination verification fails.
  const legacyData = await readSourceData(discovered, title);
  let destination = await AsyncStorage.getItem(BIOMETRIC_VAULT_STORAGE_KEY);
  const destinationStatus = await getAndroidBiometricCredentialStatus();
  // The destination is discarded only through assertBiometricVaultReplaceable (keychain.js): its key
  // is gone or permanently invalidated or its ciphertext malformed, or KEY_ONLY when the caller
  // allows a new vault. Any other status throws the retryable read error and changes nothing.
  if (
    destination != null &&
    destinationStatus !== ANDROID_BIOMETRIC_CREDENTIAL_STATUS.VALID
  ) {
    assertBiometricVaultReplaceable(destinationStatus, destination, replaceUnreadableVault);
    await discardUnrecoverableDestination();
    destination = null;
  } else if (
    destination == null &&
    destinationStatus === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.VALID &&
    SecureStorage.biometryFlagSet()
  ) {
    // A usable key and the stored-vault flag, but the destination read null: a failed read, not an
    // empty vault. Merging into {} would replace its entries. Retryable; nothing is written.
    throw createBiometricCredentialUnreadableError();
  }
  const current = await readCurrentDestination(
    destinationStatus,
    destination,
    title,
  );
  const mergedData = {...legacyData, ...current.data};
  const verifiedData = await persistAndVerifyDestination(
    mergedData,
    current.credential,
    destination,
    destinationStatus === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.VALID,
  );

  // Cleanup is the only destructive stage and is unreachable until the new
  // credential and encrypted destination have both round-tripped.
  await removeVerifiedSources(discovered.sources);
  return {migrated: true, data: verifiedData};
};

/**
 * Performs one in-memory Android legacy-to-native migration attempt. There is
 * deliberately no marker or crash-recovery journal: an interrupted attempt
 * leaves legacy data intact, and the user can authenticate with their password.
 */
// replaceUnreadableVault: see SecureStore._assertVaultReplaceableUnlocked.
export const migrateLegacyAndroidBiometricVault = (title, {replaceUnreadableVault = false} = {}) => {
  if (Platform.OS !== 'android') {
    return Promise.resolve({migrated: false, data: null});
  }

  return SecureStorage.withStoreMutationLock(() =>
    migrateUnlocked(title, replaceUnreadableVault),
  );
};
