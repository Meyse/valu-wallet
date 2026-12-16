// "Lock your wallet" (option B, Max 2026-12-16): the wallet secret that Face ID or the phone
// passcode (Android: fingerprint or the screen lock) opens. The app makes it at setup (32 random
// bytes, Base64) and uses it where a typed password is used: it encrypts the wallet like a password
// (the encryption code does not change). It lives only in this store and in the session; it is never
// logged, shown, synced or written anywhere else.
//
// Storage (this device only: never synced to iCloud Keychain, never moved to another phone):
// - iOS: one keychain item, access control "user presence" (Face ID / Touch ID OR the passcode),
//   accessible "when unlocked, this device only". Not BIOMETRY_CURRENT_SET: a new face or finger
//   does not destroy it. Not WHEN_PASSCODE_SET: Apple deletes items of that class when the passcode
//   is turned off (Apple Platform Security, "Keychain data class protection"). With
//   "when unlocked", the item stays, but it cannot be read while no passcode is set
//   (LocalAuthentication cannot evaluate user presence then).
// - Android 11+: an Android Keystore key (VerusBiometricEnrollmentModule, device lock slot) with
//   auth BIOMETRIC_STRONG | DEVICE_CREDENTIAL per use, NOT invalidated by a new fingerprint. Android
//   permanently invalidates every key that needs user authentication when the secure lock screen is
//   turned off or reset by an admin (KeyGenParameterSpec.Builder#setUserAuthenticationRequired).
//   No setting avoids that: the wallet then needs its backup (the unlock screen says so).
// App reinstall: Android deletes the key with the app. iOS keeps keychain items after a reinstall,
// but the wallet data is gone, so the item opens nothing (a new setup writes over it). Device restore:
// Apple restores "this device only" items only to the SAME device they came from; a restore or
// migration to another phone never brings the item, and the wallet then needs its backup.
// Android: android:allowBackup="false", and Keystore keys are never backed up. What iOS does when
// the passcode is turned off and on again (is the "when unlocked" + user presence item readable
// again?) is not documented: device QA checks it.
import {NativeModules, Platform} from 'react-native';
import * as Keychain from 'react-native-keychain';
import {INTERNAL_APP_ID} from '../../../env/index';
import {randomBytes} from '../crypto/randomBytes';
import {withSystemPrompt} from '../systemPrompt';

export const DEVICE_LOCK_SECRET_BYTES = 32;
const IOS_SERVER = `${INTERNAL_APP_ID}_DeviceLockV1`;

export const DEVICE_LOCK_ERRORS = Object.freeze({
  // The user closed the system prompt: nothing changed, a retry can work.
  CANCELLED: 'DEVICE_LOCK_CANCELLED',
  // The secret is gone for good (the item or key was deleted or permanently invalidated). Only the
  // backup opens the wallet now.
  MISSING: 'DEVICE_LOCK_MISSING',
  // The phone has no passcode or screen lock now.
  NO_LOCK: 'DEVICE_LOCK_NO_LOCK',
  // B cannot work on this phone (Android below 11, or no strong biometric + credential prompt).
  UNSUPPORTED: 'DEVICE_LOCK_UNSUPPORTED',
  // Anything else (a lockout, a busy Keystore, a mismatch): try again.
  FAILED: 'DEVICE_LOCK_FAILED',
});

const deviceLockError = (code, cause = null) => {
  // The message never holds the secret (only fixed text).
  const error = new Error(
    {
      [DEVICE_LOCK_ERRORS.CANCELLED]: 'The phone lock prompt was closed.',
      [DEVICE_LOCK_ERRORS.MISSING]: 'This phone can no longer open the wallet.',
      [DEVICE_LOCK_ERRORS.NO_LOCK]: 'This phone has no passcode or screen lock.',
      [DEVICE_LOCK_ERRORS.UNSUPPORTED]: 'This phone cannot lock the wallet with its own lock.',
    }[code] ?? 'The phone lock did not open the wallet.',
  );
  error.code = code;
  if (cause != null) error.causeCode = cause?.code ?? null;
  return error;
};

export const isDeviceLockError = (error, code) => error?.code === code;

const nativeModule = () => {
  const m = NativeModules.VerusBiometricEnrollment;
  if (
    m == null ||
    typeof m.getDeviceLockSupport !== 'function' ||
    typeof m.setDeviceLockSecret !== 'function' ||
    typeof m.getDeviceLockSecret !== 'function' ||
    typeof m.getDeviceLockSecretStatus !== 'function' ||
    typeof m.removeDeviceLockSecret !== 'function'
  ) {
    throw deviceLockError(DEVICE_LOCK_ERRORS.UNSUPPORTED);
  }
  return m;
};

// 32 bytes from the secure RNG, canonical Base64 (44 characters).
export const makeDeviceLockSecret = async (rng = randomBytes) => {
  const bytes = await rng(DEVICE_LOCK_SECRET_BYTES);
  if (!Buffer.isBuffer(bytes) || bytes.length !== DEVICE_LOCK_SECRET_BYTES) {
    throw new Error('The wallet secret could not be made.');
  }
  try {
    return bytes.toString('base64');
  } finally {
    bytes.fill(0);
  }
};

export const isDeviceLockSecret = value => {
  if (typeof value !== 'string' || value.length !== 44) return false;
  try {
    const bytes = Buffer.from(value, 'base64');
    return bytes.length === DEVICE_LOCK_SECRET_BYTES && bytes.toString('base64') === value;
  } catch (e) {
    return false;
  }
};

// Can B work on this phone? {supported, reason: null | 'no-lock' | 'os-version' | 'unavailable',
// biometric: whether Face ID / Touch ID / a strong fingerprint can open it (else the passcode or
// screen lock only)}. Never throws.
export async function getDeviceLockSupport({biometry = null} = {}) {
  try {
    if (Platform.OS === 'ios') {
      const passcode = await Keychain.canImplyAuthentication({
        authenticationType: Keychain.AUTHENTICATION_TYPE.DEVICE_PASSCODE_OR_BIOMETRICS,
      });
      return passcode
        ? {supported: true, reason: null, biometric: biometry?.biometry === true}
        : {supported: false, reason: 'no-lock', biometric: false};
    }
    const result = await nativeModule().getDeviceLockSupport();
    return {
      supported: result?.supported === true,
      reason: result?.supported === true ? null : result?.reason ?? 'unavailable',
      biometric: result?.supported === true && result?.biometricStrong === true,
    };
  } catch (e) {
    return {supported: false, reason: 'unavailable', biometric: false};
  }
}

// 'present' | 'missing' | 'no-lock' | 'unknown'. Asks no prompt. 'missing' is final (deleted or
// permanently invalidated); 'no-lock' may pass when the user sets a passcode or screen lock again
// (iOS: the item stays; Android: the key is invalidated, so it reads 'missing').
export async function getDeviceLockSecretStatus() {
  try {
    if (Platform.OS === 'ios') {
      const passcode = await Keychain.canImplyAuthentication({
        authenticationType: Keychain.AUTHENTICATION_TYPE.DEVICE_PASSCODE_OR_BIOMETRICS,
      });
      const has = await Keychain.hasInternetCredentials(IOS_SERVER);
      if (!has) return 'missing';
      return passcode ? 'present' : 'no-lock';
    }
    const status = await nativeModule().getDeviceLockSecretStatus();
    if (status === 'VALID') return 'present';
    // 'missing' (final; the Lock step may then write a new secret) only when the key is gone (MISSING:
    // no key alias, no ciphertext) or the dedicated KEY_PERMANENTLY_INVALIDATED. KEY_ONLY (the key,
    // no ciphertext read: may be a failed read of the file) and a failed status read are 'unknown'.
    if (status === 'MISSING' || status === 'KEY_PERMANENTLY_INVALIDATED') return 'missing';
    if (status === 'NO_LOCK') return 'no-lock';
    return 'unknown';
  } catch (e) {
    return 'unknown';
  }
}

// iOS errors of react-native-keychain carry the OSStatus as the code.
const IOS_CANCELLED = new Set(['-128', '-2', '-4']); // errSecUserCanceled, LAError userCancel / systemCancel
const IOS_ITEM_NOT_FOUND = '-25300';

const mapIosError = async error => {
  const code = String(error?.code ?? '');
  if (IOS_CANCELLED.has(code) || /cancel/i.test(String(error?.message ?? ''))) {
    return deviceLockError(DEVICE_LOCK_ERRORS.CANCELLED, error);
  }
  if (code === IOS_ITEM_NOT_FOUND) return deviceLockError(DEVICE_LOCK_ERRORS.MISSING, error);
  const status = await getDeviceLockSecretStatus();
  if (status === 'missing') return deviceLockError(DEVICE_LOCK_ERRORS.MISSING, error);
  if (status === 'no-lock') return deviceLockError(DEVICE_LOCK_ERRORS.NO_LOCK, error);
  return deviceLockError(DEVICE_LOCK_ERRORS.FAILED, error);
};

const ANDROID_CODES = {
  E_BIOMETRIC_AUTH_CANCELLED: DEVICE_LOCK_ERRORS.CANCELLED,
  E_BIOMETRIC_ACTIVITY_UNAVAILABLE: DEVICE_LOCK_ERRORS.CANCELLED,
  // The prompt before this one is still closing (the system cancelled it: BiometricPrompt
  // ERROR_CANCELED, and the module keeps its slot until that callback): nothing went wrong, a
  // retry works. Silent, as a cancel.
  E_BIOMETRIC_AUTH_IN_PROGRESS: DEVICE_LOCK_ERRORS.CANCELLED,
  // The only native code that is MISSING (final): the key is gone or permanently invalidated, or
  // the ciphertext is malformed. Nothing read (E_BIOMETRIC_ENROLLMENT_KEY_READ) and a changed
  // ciphertext (E_DEVICE_LOCK_CHANGED) are FAILED: a retry can work.
  E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED: DEVICE_LOCK_ERRORS.MISSING,
  E_DEVICE_LOCK_NO_LOCK: DEVICE_LOCK_ERRORS.NO_LOCK,
  E_DEVICE_LOCK_UNSUPPORTED: DEVICE_LOCK_ERRORS.UNSUPPORTED,
};

const mapAndroidError = error =>
  error?.code && Object.values(DEVICE_LOCK_ERRORS).includes(error.code)
    ? error
    : deviceLockError(ANDROID_CODES[error?.code] ?? DEVICE_LOCK_ERRORS.FAILED, error);

// Writes the secret (no prompt). Replaces an earlier secret of this app.
export async function storeDeviceLockSecret(secret) {
  if (!isDeviceLockSecret(secret)) throw new Error('The wallet secret is not valid.');
  if (Platform.OS === 'ios') {
    const passcode = await Keychain.canImplyAuthentication({
      authenticationType: Keychain.AUTHENTICATION_TYPE.DEVICE_PASSCODE_OR_BIOMETRICS,
    });
    if (!passcode) throw deviceLockError(DEVICE_LOCK_ERRORS.NO_LOCK);
    try {
      await Keychain.setInternetCredentials(IOS_SERVER, INTERNAL_APP_ID, secret, {
        accessControl: Keychain.ACCESS_CONTROL.USER_PRESENCE,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } catch (e) {
      throw await mapIosError(e);
    }
    return;
  }
  try {
    await nativeModule().setDeviceLockSecret(secret);
  } catch (e) {
    throw mapAndroidError(e);
  }
}

// Reads the secret behind the system prompt (iOS: Face ID, then the passcode; Android: the
// BiometricPrompt with "Use PIN"). Throws a DEVICE_LOCK_ERRORS code.
export async function readDeviceLockSecret(title) {
  let value;
  if (Platform.OS === 'ios') {
    let credentials;
    try {
      credentials = await withSystemPrompt(() => Keychain.getInternetCredentials(IOS_SERVER, {authenticationPrompt: {title}}));
    } catch (e) {
      throw await mapIosError(e);
    }
    if (credentials === false || credentials == null) throw deviceLockError(DEVICE_LOCK_ERRORS.MISSING);
    value = credentials.password;
  } else {
    try {
      value = await nativeModule().getDeviceLockSecret(title);
    } catch (e) {
      throw mapAndroidError(e);
    }
  }
  if (!isDeviceLockSecret(value)) throw deviceLockError(DEVICE_LOCK_ERRORS.FAILED);
  return value;
}

export async function removeDeviceLockSecret() {
  if (Platform.OS === 'ios') {
    await Keychain.resetInternetCredentials(IOS_SERVER);
    return;
  }
  await nativeModule().removeDeviceLockSecret();
}

// Setup: makes the secret, stores it, and reads it back behind the system prompt (the prompt the
// user sees on "Use Face ID"). Resolves the secret only when the read gave the same value: the lock
// is proven before any wallet uses it. A cancel or a failure throws (DEVICE_LOCK_ERRORS); the
// caller then makes no wallet with it.
// beforeStore: runs just before the write; when it resolves false nothing is written (CANCELLED).
export async function createDeviceLockSecret(title, {rng = randomBytes, beforeStore = null} = {}) {
  const secret = await makeDeviceLockSecret(rng);
  if (beforeStore && !(await beforeStore())) throw deviceLockError(DEVICE_LOCK_ERRORS.CANCELLED);
  await storeDeviceLockSecret(secret);
  const read = await readDeviceLockSecret(title);
  if (read !== secret) throw deviceLockError(DEVICE_LOCK_ERRORS.FAILED);
  return secret;
}
