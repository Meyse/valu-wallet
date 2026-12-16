/*
  Keychain utilities:
  - 2026-01-13: Extend `getSupportedBiometryType()` return value with a stable `type`
    (the underlying `react-native-keychain` BIOMETRY_TYPE), so UI can render correct
    platform-specific labels (Touch ID / Face ID / etc) without brittle string parsing.
*/
import * as Keychain from 'react-native-keychain';
import {withSystemPrompt} from '../systemPrompt';
import {
  INTERNAL_APP_ID,
  BIOMETRIC_SECURITY_THRESHOLD,
} from '../../../env/index';
import {NativeModules, Platform} from 'react-native';
import {randomBytes} from '../crypto/randomBytes';

const INCLUDE_SERVICE = Platform.OS === 'android';

// This credential key is used to encrypt 'hot' data stored in the redux store that
// we don't want to be exposed unless it is requested
const SESSION_CREDENTIAL_KEY = `${INTERNAL_APP_ID}_Session`;

// This credential key is used to encrypt data in async storage to protect access to it
// in case of password bruteforce
const PERSISTENT_CREDENTIAL_KEY = `${INTERNAL_APP_ID}_Persistent`;

// This credential key is used to encrypt the data retrievable through biometric auth
const BIOMETRIC_CREDENTIAL_KEY = `${INTERNAL_APP_ID}_BiometricCurrentSetV1`;
const PRE_CURRENT_SET_BIOMETRIC_CREDENTIAL_KEY = `${INTERNAL_APP_ID}_Biometric`;
const BIOMETRIC_CURRENT_SET_SERVICE =
  'com.verus.verusmobile.biometric.currentset.v1';
const PRE_CURRENT_SET_LEGACY_BIOMETRIC_SERVICE = 'com.verus.verusmobile';

export const ANDROID_BIOMETRIC_CREDENTIAL_STATUS = Object.freeze({
  VALID: 'VALID',
  // No vault key alias and no credential ciphertext: the key is gone (nothing was ever made, or it
  // was removed). A stored vault can never be opened again.
  MISSING: 'MISSING',
  // The only status (with MISSING, the key gone) after which a vault may be erased: the vault key is
  // permanently invalidated (a new fingerprint) or the stored ciphertext is malformed (non-empty,
  // wrong type or form). VerusBiometricEnrollmentModule never reports it for nothing read.
  KEY_PERMANENTLY_INVALIDATED: 'KEY_PERMANENTLY_INVALIDATED',
  // The vault key exists and is usable, but Android read no credential ciphertext. An empty read can
  // be a failed load of the preferences file, so the credential may still exist: nothing is cleared
  // on this status, and a new credential is written only after biometrics.js allows it.
  KEY_ONLY: 'KEY_ONLY',
});

// The retryable read error of the native module (rejectKeystoreFailure "READ"). The JS copy below
// marks the KEY_ONLY state: the vault is kept, nothing is written, the user can try again.
export const BIOMETRIC_KEY_READ_ERROR_CODE = 'E_BIOMETRIC_ENROLLMENT_KEY_READ';

export const createBiometricCredentialUnreadableError = () => {
  const error = new Error(
    'Unable to access the enrollment-bound biometric credential.',
  );
  error.code = BIOMETRIC_KEY_READ_ERROR_CODE;
  error.credentialUnreadable = true;
  return error;
};

export const isBiometricCredentialUnreadableError = error =>
  error?.code === BIOMETRIC_KEY_READ_ERROR_CODE && error?.credentialUnreadable === true;

// THE dedicated error: the only one after which a vault, a secret or a key is erased (biometrics.js
// getUnlockBiometricPassword; secureStore.js and biometricMigration.js check the same statuses).
// Thrown only for the native status KEY_PERMANENTLY_INVALIDATED or MISSING and the native code
// E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED. Every other error is retryable and erases nothing.
export const BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE =
  'BIOMETRIC_KEY_PERMANENTLY_INVALIDATED';
export const NATIVE_KEY_PERMANENTLY_INVALIDATED_CODE = 'E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED';

// The statuses after which a stored vault can never be opened again (the key is gone or permanently
// invalidated, or its ciphertext is malformed). KEY_ONLY and a failed status read are never one.
export const isUnrecoverableBiometricCredentialStatus = status =>
  status === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.KEY_PERMANENTLY_INVALIDATED ||
  status === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.MISSING;

// The gate of every write that would clear a stored vault before it makes a new credential
// (secureStore.js, biometricMigration.js). With a vault stored and a status that is not VALID, the
// vault may be cleared only when its key is gone or permanently invalidated or its ciphertext
// malformed (isUnrecoverableBiometricCredentialStatus), or on KEY_ONLY when the caller allows it
// (replaceUnreadableVault: biometrics.js, no other stored profile expects an entry in it). Any other
// status throws the retryable read error and nothing is changed.
export const assertBiometricVaultReplaceable = (status, vault, replaceUnreadableVault) => {
  if (vault == null || isUnrecoverableBiometricCredentialStatus(status)) return;
  if (status === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.KEY_ONLY && replaceUnreadableVault === true) return;
  throw createBiometricCredentialUnreadableError();
};
export const BIOMETRIC_ENROLLMENT_PROTECTION_ERROR_CODE =
  'BIOMETRIC_ENROLLMENT_PROTECTION_UNAVAILABLE';
export const BIOMETRIC_PASSWORD_NOT_FOUND_ERROR_CODE =
  'BIOMETRIC_PASSWORD_NOT_FOUND';

export const createBiometricPasswordNotFoundError = (
  accountHash,
  cause = null,
) => {
  const error = new Error(
    'No biometric password is stored for this profile.',
  );
  error.code = BIOMETRIC_PASSWORD_NOT_FOUND_ERROR_CODE;
  error.accountHash = accountHash;
  if (cause != null) error.cause = cause;
  return error;
};

export const isBiometricPasswordNotFoundError = error =>
  error?.code === BIOMETRIC_PASSWORD_NOT_FOUND_ERROR_CODE;

const DEFAULT_GENERIC_PASSWORD_KEY = 'default';

const getInternetCredential = async (credentialKey, title) => {
  const credentials = await withSystemPrompt(() => Keychain.getInternetCredentials(
    credentialKey,
    INCLUDE_SERVICE
      ? {
          service: 'com.verus.valumobile',
          authenticationPrompt: {title},
        }
      : {
          authenticationPrompt: {title},
        },
  ));

  if (credentials !== false && credentials != null) return credentials.password;
  else throw new Error(`Failed to retrieve credential for ${credentialKey}`);
};

const setInternetCredential = (credentialKey, value) => {
  return Keychain.setInternetCredentials(
    credentialKey,
    INTERNAL_APP_ID,
    value,
    {
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    },
  );
};

const removeInternetCredential = credentialKey => {
  return Keychain.resetInternetCredentials(credentialKey);
};

const getOptionalGenericCredential = async (
  credentialKey = DEFAULT_GENERIC_PASSWORD_KEY,
) => {
  const credentials = await Keychain.getGenericPassword({
    service: credentialKey,
  });

  if (credentials !== false && credentials != null) return credentials.password;
  else return null;
};

const setGenericCredential = (
  credentialKey = DEFAULT_GENERIC_PASSWORD_KEY,
  value,
) => {
  return Keychain.setGenericPassword(INTERNAL_APP_ID, value, {
    service: credentialKey,
    accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
};

const removeGenericCredential = (
  credentialKey = DEFAULT_GENERIC_PASSWORD_KEY,
) => {
  return Keychain.resetGenericPassword({
    service: credentialKey,
  });
};

export const getPersistentCredential = () => {
  return getOptionalGenericCredential(PERSISTENT_CREDENTIAL_KEY);
};

export const setPersistentCredential = value => {
  return setGenericCredential(PERSISTENT_CREDENTIAL_KEY, value);
};

export const removePersistentCredential = async () => {
  return removeGenericCredential(PERSISTENT_CREDENTIAL_KEY);
};

export const generatePersistentCredential = async () => {
  return await saveNewPersistentCredential(await randomBytes(128));
};

export const saveNewPersistentCredential = async credBuf => {
  if (!Buffer.isBuffer(credBuf)) throw new Error('Credential is not buffer');

  const credString = credBuf.toString('base64');

  const originalCred = await getPersistentCredential();
  await setPersistentCredential(credString);
  const retrievedCred = await getPersistentCredential();

  if (retrievedCred !== credString) {
    if (originalCred != null) {
      await setPersistentCredential(originalCred);
    } else {
      await removePersistentCredential();
    }

    throw new Error(
      'Loaded credential does not equal set credential, reset cred',
    );
  }

  return retrievedCred;
};

export const getSessionCredential = (title = 'Authenticate Profile') => {
  return getInternetCredential(SESSION_CREDENTIAL_KEY, title);
};

export const setSessionCredential = password => {
  return setInternetCredential(SESSION_CREDENTIAL_KEY, password);
};

export const removeSessionCredential = async () => {
  return removeInternetCredential(SESSION_CREDENTIAL_KEY);
};

const getAndroidBiometricEnrollmentModule = () => {
  const enrollmentModule = NativeModules.VerusBiometricEnrollment;

  if (
    enrollmentModule == null ||
    typeof enrollmentModule.getEnrollmentBoundCredentialStatus !== 'function' ||
    typeof enrollmentModule.setEnrollmentBoundCredential !== 'function' ||
    typeof enrollmentModule.getEnrollmentBoundCredential !== 'function' ||
    typeof enrollmentModule.removeEnrollmentBoundCredential !== 'function'
  ) {
    const error = new Error(
      'Biometric enrollment protection is unavailable on this device.',
    );
    error.code = BIOMETRIC_ENROLLMENT_PROTECTION_ERROR_CODE;
    throw error;
  }

  return enrollmentModule;
};

const removeAndroidBiometricEnrollmentKey = async () => {
  if (Platform.OS !== 'android') return;

  const enrollmentModule = getAndroidBiometricEnrollmentModule();
  await enrollmentModule.removeEnrollmentBoundCredential();
};

const throwKeyPermanentlyInvalidated = cause => {
  const error = new Error(
    'Biometric enrollment changed. Re-enable biometric authentication with your wallet password.',
  );
  error.code = BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE;
  error.cause = cause;
  throw error;
};

// A native read error: only the dedicated native code becomes the dedicated error. Everything else
// (E_BIOMETRIC_ENROLLMENT_KEY_READ, a changed ciphertext E_BIOMETRIC_ENROLLMENT_CHANGED, a cancel,
// a lockout, a Keystore failure) goes to the caller as it is: retryable, nothing erased.
const rethrowNativeReadError = cause => {
  if (cause?.code === NATIVE_KEY_PERMANENTLY_INVALIDATED_CODE) throwKeyPermanentlyInvalidated(cause);
  throw cause;
};

export const getAndroidBiometricCredentialStatus = async () => {
  if (Platform.OS !== 'android') {
    return ANDROID_BIOMETRIC_CREDENTIAL_STATUS.MISSING;
  }
  const enrollmentModule = getAndroidBiometricEnrollmentModule();
  let status;

  try {
    status = await enrollmentModule.getEnrollmentBoundCredentialStatus();
  } catch (cause) {
    const error = new Error(
      'Unable to verify biometric enrollment. Use your wallet password instead.',
    );
    error.code = BIOMETRIC_ENROLLMENT_PROTECTION_ERROR_CODE;
    error.cause = cause;
    throw error;
  }

  if (!Object.values(ANDROID_BIOMETRIC_CREDENTIAL_STATUS).includes(status)) {
    const error = new Error(
      'Android returned an invalid biometric enrollment status.',
    );
    error.code = BIOMETRIC_ENROLLMENT_PROTECTION_ERROR_CODE;
    error.nativeStatus = status;
    throw error;
  }

  return status;
};

export const assertAndroidBiometricEnrollmentUnchanged = async () => {
  if (Platform.OS !== 'android') return true;

  const status = await getAndroidBiometricCredentialStatus();
  if (status === ANDROID_BIOMETRIC_CREDENTIAL_STATUS.VALID) return true;
  if (isUnrecoverableBiometricCredentialStatus(status)) throwKeyPermanentlyInvalidated();
  // KEY_ONLY: the credential may only be unreadable now. Retryable, never the dedicated error.
  throw createBiometricCredentialUnreadableError();
};

export const isBiometricKeyPermanentlyInvalidatedError = error =>
  error?.code === BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE;

export const isBiometricEnrollmentProtectionError = error => {
  return (
    isBiometricKeyPermanentlyInvalidatedError(error) ||
    error?.code === BIOMETRIC_ENROLLMENT_PROTECTION_ERROR_CODE
  );
};

export const getBiometricCredential = async (
  title = 'Authenticate to retrieve password',
) => {
  if (Platform.OS === 'android') {
    await assertAndroidBiometricEnrollmentUnchanged();

    try {
      // The native implementation passes the decrypt Cipher into the prompt,
      // so this read cannot reuse react-native-keychain's five-second window.
      return await getAndroidBiometricEnrollmentModule().getEnrollmentBoundCredential(
        title,
      );
    } catch (cause) {
      rethrowNativeReadError(cause);
    }
  }

  const credentials = await withSystemPrompt(() => Keychain.getGenericPassword({
    service: BIOMETRIC_CREDENTIAL_KEY,
    authenticationPrompt: {title},
  }));

  if (credentials !== false && credentials != null) return credentials.password;
  else throw new Error(`Failed to retrieve biometric credential`);
};

// Use Face ID step (Android, one prompt): the prompt at the tap opens the vault credential, and the
// native module keeps it under an opaque handle until Creating takes it (one use). JS never holds
// the credential before the write. Null when this build has no such native call.
const getAndroidAuthorizationModule = () => {
  const enrollmentModule = getAndroidBiometricEnrollmentModule();
  return typeof enrollmentModule.authorizeEnrollmentBoundCredential === 'function' &&
    typeof enrollmentModule.takeAuthorizedEnrollmentBoundCredential === 'function' &&
    typeof enrollmentModule.releaseAuthorizedEnrollmentBoundCredential === 'function'
    ? enrollmentModule
    : null;
};

export const canAuthorizeAndroidBiometricCredential = () => {
  if (Platform.OS !== 'android') return false;
  try {
    return getAndroidAuthorizationModule() != null;
  } catch (e) {
    return false;
  }
};

// One CryptoObject prompt (title, subtitle). Resolves the handle. Errors as getBiometricCredential.
// isCurrent (optional): checked again after the awaited status check, right before the prompt; when
// false, no prompt shows and this resolves null (Back during the check: no prompt over the previous
// screen).
export const authorizeAndroidBiometricCredential = async (title, subtitle, {isCurrent = null} = {}) => {
  await assertAndroidBiometricEnrollmentUnchanged();
  const enrollmentModule = getAndroidAuthorizationModule();
  if (enrollmentModule == null) {
    throw new Error('Biometric authorization is unavailable in this app version.');
  }
  if (isCurrent && !(await isCurrent())) return null;
  try {
    const handle = await enrollmentModule.authorizeEnrollmentBoundCredential(title, subtitle ?? null);
    if (typeof handle !== 'string' || handle.length === 0) {
      throw new Error('Android returned an invalid biometric authorization.');
    }
    return handle;
  } catch (cause) {
    rethrowNativeReadError(cause);
  }
};

// The credential of the handle, once, with no prompt. Null when the handle is gone or no longer
// valid (app restart, too old, the key changed): the caller then asks with a prompt.
export const takeAuthorizedAndroidBiometricCredential = async handle => {
  if (Platform.OS !== 'android' || typeof handle !== 'string' || handle.length === 0) return null;
  try {
    const enrollmentModule = getAndroidAuthorizationModule();
    if (enrollmentModule == null) return null;
    const credential = await enrollmentModule.takeAuthorizedEnrollmentBoundCredential(handle);
    return typeof credential === 'string' && credential.length > 0 ? credential : null;
  } catch (e) {
    return null;
  }
};

// Wipes the held credential (handle null: any). Never throws.
export const releaseAuthorizedAndroidBiometricCredential = async (handle = null) => {
  if (Platform.OS !== 'android') return;
  try {
    const enrollmentModule = getAndroidAuthorizationModule();
    if (enrollmentModule == null) return;
    await enrollmentModule.releaseAuthorizedEnrollmentBoundCredential(handle ?? null);
  } catch (e) {}
};

export const setBiometricCredential = async value => {
  let credentialBytes;
  try {
    credentialBytes = Buffer.from(value, 'base64');
  } catch (_) {
    credentialBytes = null;
  }
  if (
    typeof value !== 'string' ||
    credentialBytes?.length !== 128 ||
    credentialBytes.toString('base64') !== value
  ) {
    throw new Error(
      'Biometric credential must be canonical Base64 for exactly 128 bytes.',
    );
  }

  if (Platform.OS === 'android') {
    await getAndroidBiometricEnrollmentModule().setEnrollmentBoundCredential(
      value,
    );
    return value;
  }

  return Keychain.setGenericPassword(INTERNAL_APP_ID, value, {
    service: BIOMETRIC_CREDENTIAL_KEY,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  });
};

export const generateBiometricCredential = async () => {
  const bytes = await randomBytes(128);
  if (!Buffer.isBuffer(bytes)) throw new Error('Credential is not buffer');

  const value = bytes.toString('base64');
  await setBiometricCredential(value);
  return value;
};

export const removeBiometricCredential = async () => {
  if (Platform.OS === 'android') {
    await removeAndroidBiometricEnrollmentKey();
    return;
  }

  return Keychain.resetGenericPassword({service: BIOMETRIC_CREDENTIAL_KEY});
};

export const getPreCurrentSetBiometricSourceAvailability = async () => {
  if (Platform.OS !== 'android') {
    return {
      vaultCredential: false,
      directService: false,
    };
  }

  const services = await Keychain.getAllGenericPasswordServices();
  return {
    vaultCredential: services.includes(
      PRE_CURRENT_SET_BIOMETRIC_CREDENTIAL_KEY,
    ),
    directService: services.includes(PRE_CURRENT_SET_LEGACY_BIOMETRIC_SERVICE),
  };
};

const getRequiredGenericCredential = async (service, title) => {
  const credentials = await withSystemPrompt(() => Keychain.getGenericPassword({
    service,
    authenticationPrompt: {title},
  }));

  if (credentials !== false && credentials != null) return credentials.password;
  throw new Error(`No biometric credential found for ${service}`);
};

export const getPreCurrentSetBiometricCredential = title => {
  if (Platform.OS !== 'android') {
    throw new Error(
      'Android legacy biometric credentials are unavailable on iOS.',
    );
  }
  return getRequiredGenericCredential(
    PRE_CURRENT_SET_BIOMETRIC_CREDENTIAL_KEY,
    title,
  );
};

export const getPreCurrentSetLegacyBiometricData = async title => {
  if (Platform.OS !== 'android') {
    throw new Error('Android legacy biometric data is unavailable on iOS.');
  }
  const password = await getRequiredGenericCredential(
    PRE_CURRENT_SET_LEGACY_BIOMETRIC_SERVICE,
    title,
  );
  return JSON.parse(password);
};

export const removePreCurrentSetBiometricCredential = () =>
  Keychain.resetGenericPassword({
    service: PRE_CURRENT_SET_BIOMETRIC_CREDENTIAL_KEY,
  });

export const removePreCurrentSetLegacyBiometricData = () => {
  if (Platform.OS !== 'android') return;
  return Keychain.resetGenericPassword({
    service: PRE_CURRENT_SET_LEGACY_BIOMETRIC_SERVICE,
  });
};

export const removePreCurrentSetBiometricCredentials = async () => {
  await removePreCurrentSetBiometricCredential();
  if (Platform.OS === 'android') {
    await removePreCurrentSetLegacyBiometricData();
  }
};

const parseBiometricPasswordMap = value => {
  const parsed = JSON.parse(value);
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Biometric password data is invalid.');
  }
  for (const key of Object.keys(parsed)) {
    if (typeof parsed[key] !== 'string') {
      throw new Error('Biometric password data contains an invalid password.');
    }
  }
  return parsed;
};

const canonicalBiometricPasswordMap = value =>
  JSON.stringify(
    Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = value[key];
        return result;
      }, {}),
  );

const getIosCurrentBiometricData = async title => {
  const credentials = await withSystemPrompt(() => Keychain.getGenericPassword({
    service: BIOMETRIC_CURRENT_SET_SERVICE,
    authenticationPrompt: {title},
  }));
  return credentials === false || credentials == null
    ? null
    : parseBiometricPasswordMap(credentials.password);
};

const setIosCurrentBiometricData = data =>
  Keychain.setGenericPassword(INTERNAL_APP_ID, JSON.stringify(data), {
    service: BIOMETRIC_CURRENT_SET_SERVICE,
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
    accessible: Keychain.ACCESSIBLE.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  });

export const getLegacyBiometricData = async (
  title = 'Authenticate to retrieve password',
) => {
  if (Platform.OS !== 'ios') {
    throw new Error(
      'iOS biometric keychain storage is unavailable on Android.',
    );
  }

  const currentData = await getIosCurrentBiometricData(title);
  if (currentData != null) {
    // Idempotent crash/beta recovery: do not assume an existing current-set
    // map already contains every entry from the old default service. Merge the
    // source first, let the newer current-set values win, verify any rewrite,
    // and only then remove BIOMETRY_ANY.
    const oldCredentials = await withSystemPrompt(() => Keychain.getGenericPassword({
      authenticationPrompt: {title},
    }));
    if (oldCredentials === false || oldCredentials == null) return currentData;

    const oldData = parseBiometricPasswordMap(oldCredentials.password);
    const mergedData = {...oldData, ...currentData};
    if (
      canonicalBiometricPasswordMap(mergedData) !==
      canonicalBiometricPasswordMap(currentData)
    ) {
      await setIosCurrentBiometricData(mergedData);
      const verifiedData = await getIosCurrentBiometricData(
        'Verify migrated biometric passwords',
      );
      if (
        verifiedData == null ||
        canonicalBiometricPasswordMap(verifiedData) !==
          canonicalBiometricPasswordMap(mergedData)
      ) {
        throw new Error('Unable to verify recovered iOS biometric passwords.');
      }
    }

    await Keychain.resetGenericPassword();
    return mergedData;
  }

  const oldCredentials = await withSystemPrompt(() => Keychain.getGenericPassword({
    authenticationPrompt: {title},
  }));
  if (oldCredentials === false || oldCredentials == null) {
    throw new Error('Biometric authentication not enabled on this device!');
  }

  // This accepted upgrade can be authorized by a newly enrolled biometric.
  // It protects all future reads with BIOMETRY_CURRENT_SET, but it cannot prove
  // that the biometric performing this one-time migration is the old owner.
  const oldData = parseBiometricPasswordMap(oldCredentials.password);
  await setIosCurrentBiometricData(oldData);
  const verifiedData = await getIosCurrentBiometricData(
    'Verify migrated biometric passwords',
  );
  if (
    verifiedData == null ||
    canonicalBiometricPasswordMap(verifiedData) !==
      canonicalBiometricPasswordMap(oldData)
  ) {
    throw new Error('Unable to verify migrated iOS biometric passwords.');
  }

  await Keychain.resetGenericPassword();
  return verifiedData;
};

export const getLegacyBiometricPassword = async (
  accountHash,
  title = 'Authenticate to retrieve password',
) => {
  let data;

  try {
    data = await getLegacyBiometricData(title);
  } catch (error) {
    if (
      error?.message === 'Biometric authentication not enabled on this device!'
    ) {
      throw createBiometricPasswordNotFoundError(accountHash, error);
    }
    throw error;
  }

  if (!Object.prototype.hasOwnProperty.call(data, accountHash)) {
    throw createBiometricPasswordNotFoundError(accountHash);
  }

  return data[accountHash];
};

const getIosBiometricDataForMutation = async title => {
  try {
    return await getLegacyBiometricData(title);
  } catch (error) {
    if (
      error?.message === 'Biometric authentication not enabled on this device!'
    ) {
      return {};
    }
    throw error;
  }
};

export const storeLegacyBiometricPassword = async (accountHash, password, removeKeys = []) => {
  if (Platform.OS !== 'ios') {
    throw new Error(
      'iOS biometric keychain storage is unavailable on Android.',
    );
  }
  let credentials = {};

  try {
    credentials = await getIosBiometricDataForMutation(
      'Authenticate to store password in biometric keychain',
    );
  } catch (e) {
    console.warn(e);
    throw e;
  }

  const next = {...credentials, [accountHash]: password};
  for (const key of removeKeys || []) if (key !== accountHash) delete next[key];
  await setIosCurrentBiometricData(next);
};

export const removeLegacyBiometricPassword = async accountHash => {
  if (Platform.OS !== 'ios') {
    throw new Error(
      'iOS biometric keychain storage is unavailable on Android.',
    );
  }
  let credentials = {};

  try {
    credentials = await getIosBiometricDataForMutation(
      'Authenticate to remove password in biometric keychain',
    );
  } catch (e) {
    console.warn(e);
    throw e;
  }

  delete credentials[accountHash];

  await setIosCurrentBiometricData(credentials);
};

export const removeAllLegacyBiometricPasswords = async () => {
  if (Platform.OS !== 'ios') {
    throw new Error(
      'iOS biometric keychain storage is unavailable on Android.',
    );
  }
  await setIosCurrentBiometricData({});
};

export const getSupportedBiometryType = async () => {
  const biometryType = await Keychain.getSupportedBiometryType();

  switch (biometryType) {
    case Keychain.BIOMETRY_TYPE.TOUCH_ID:
      return {
        display_name: 'Touch ID',
        biometry: await passesSecurityThreshold(),
      };
    case Keychain.BIOMETRY_TYPE.FACE_ID:
      return {
        display_name: 'Face ID',
        biometry: await passesSecurityThreshold(),
      };
    case Keychain.BIOMETRY_TYPE.FINGERPRINT:
      return {
        display_name: 'Fingerprint',
        biometry: await passesSecurityThreshold(),
      };
    case Keychain.BIOMETRY_TYPE.IRIS:
      return {
        display_name: 'Iris Recognition',
        biometry: await passesSecurityThreshold(),
      };
    case Keychain.BIOMETRY_TYPE.FACE:
      return {
        display_name: 'Facial Recognition',
        biometry: await passesSecurityThreshold(),
      };
    default:
      return {
        display_name: 'None',
        biometry: false,
      };
  }
};

export const passesSecurityThreshold = async () => {
  const securityLevel = await Keychain.getSecurityLevel({
    accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_CURRENT_SET,
  });

  return securityLevel == Keychain.SECURITY_LEVEL[BIOMETRIC_SECURITY_THRESHOLD];
};
