// "Lock your wallet" (option B): the contract of the wallet secret store
// (src/utils/keychain/deviceLock.js). The secret is 32 random bytes in canonical Base64; it is stored
// this-device-only behind user presence (iOS) or the device lock slot of the native module
// (Android); setup reads it back behind the system prompt before any wallet uses it; errors are
// mapped to fixed codes and never carry the secret.
import {NativeModules, Platform} from 'react-native';

jest.mock('react-native-keychain', () => ({
  ACCESS_CONTROL: {USER_PRESENCE: 'UserPresence', BIOMETRY_CURRENT_SET: 'BiometryCurrentSet'},
  ACCESSIBLE: {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly',
    WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 'AccessibleWhenPasscodeSetThisDeviceOnly',
  },
  AUTHENTICATION_TYPE: {DEVICE_PASSCODE_OR_BIOMETRICS: 'AuthenticationWithBiometricsDevicePasscode'},
  canImplyAuthentication: jest.fn(),
  hasInternetCredentials: jest.fn(),
  setInternetCredentials: jest.fn(),
  getInternetCredentials: jest.fn(),
  resetInternetCredentials: jest.fn(),
}));
const mockKeychain = require('react-native-keychain');

import {
  DEVICE_LOCK_ERRORS,
  DEVICE_LOCK_SECRET_BYTES,
  createDeviceLockSecret,
  getDeviceLockSecretStatus,
  getDeviceLockSupport,
  isDeviceLockSecret,
  makeDeviceLockSecret,
  readDeviceLockSecret,
  removeDeviceLockSecret,
  storeDeviceLockSecret,
} from '../../keychain/deviceLock';

const SECRET = Buffer.alloc(32, 9).toString('base64');
const rngOf = byte => async n => Buffer.alloc(n, byte);
const originalOS = Platform.OS;

// iOS keychain in memory: the item is read back only "behind the prompt" (getInternetCredentials).
const installIosKeychain = ({passcode = true} = {}) => {
  const items = new Map();
  mockKeychain.canImplyAuthentication.mockImplementation(async () => passcode);
  mockKeychain.hasInternetCredentials.mockImplementation(async key => items.has(key));
  mockKeychain.setInternetCredentials.mockImplementation(async (key, user, value) => {
    items.set(key, value);
    return true;
  });
  mockKeychain.getInternetCredentials.mockImplementation(async key =>
    items.has(key) ? {username: 'app', password: items.get(key)} : false,
  );
  mockKeychain.resetInternetCredentials.mockImplementation(async key => {
    items.delete(key);
  });
  return items;
};

const installAndroid = () => {
  const store = {value: null, status: 'MISSING'};
  NativeModules.VerusBiometricEnrollment = {
    ...(NativeModules.VerusBiometricEnrollment || {}),
    getDeviceLockSupport: jest.fn(async () => ({supported: true, reason: null, biometricStrong: true})),
    getDeviceLockSecretStatus: jest.fn(async () => store.status),
    setDeviceLockSecret: jest.fn(async value => {
      store.value = value;
      store.status = 'VALID';
      return true;
    }),
    getDeviceLockSecret: jest.fn(async () => {
      if (store.value == null) {
        const e = new Error('No device lock secret is stored.');
        e.code = 'E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED';
        throw e;
      }
      return store.value;
    }),
    removeDeviceLockSecret: jest.fn(async () => {
      store.value = null;
      store.status = 'MISSING';
      return true;
    }),
  };
  return store;
};

describe('wallet secret: creation', () => {
  afterEach(() => {
    Platform.OS = originalOS;
    jest.clearAllMocks();
  });

  it('is 32 random bytes in canonical Base64 (44 characters)', async () => {
    const secret = await makeDeviceLockSecret(rngOf(7));
    expect(DEVICE_LOCK_SECRET_BYTES).toBe(32);
    expect(secret).toHaveLength(44);
    expect(Buffer.from(secret, 'base64')).toEqual(Buffer.alloc(32, 7));
    expect(isDeviceLockSecret(secret)).toBe(true);
    expect(isDeviceLockSecret('short')).toBe(false);
    expect(isDeviceLockSecret(Buffer.alloc(31, 1).toString('base64'))).toBe(false);
  });

  it('uses the app secure RNG by default (react-native-randombytes)', async () => {
    expect(isDeviceLockSecret(await makeDeviceLockSecret())).toBe(true);
  });

  it('refuses an RNG result of the wrong length', async () => {
    await expect(makeDeviceLockSecret(async () => Buffer.alloc(16))).rejects.toThrow();
  });
});

describe('wallet secret on iOS', () => {
  beforeEach(() => {
    Platform.OS = 'ios';
  });
  afterEach(() => {
    Platform.OS = originalOS;
    jest.clearAllMocks();
  });

  it('is stored this-device-only behind user presence (Face ID or passcode), not the current biometric set', async () => {
    installIosKeychain();
    await storeDeviceLockSecret(SECRET);
    expect(mockKeychain.setInternetCredentials).toHaveBeenCalledWith('Valu_Mobile_DeviceLockV1', 'Valu_Mobile', SECRET, {
      accessControl: 'UserPresence',
      accessible: 'AccessibleWhenUnlockedThisDeviceOnly',
    });
  });

  it('setup stores the secret and reads it back behind the prompt before it is used', async () => {
    const items = installIosKeychain();
    const secret = await createDeviceLockSecret('Lock Valu Wallet', {rng: rngOf(3)});
    expect(secret).toBe(Buffer.alloc(32, 3).toString('base64'));
    expect(items.get('Valu_Mobile_DeviceLockV1')).toBe(secret);
    expect(mockKeychain.getInternetCredentials).toHaveBeenCalledWith('Valu_Mobile_DeviceLockV1', {
      authenticationPrompt: {title: 'Lock Valu Wallet'},
    });
  });

  it('setup fails when the read-back differs (nothing is resolved)', async () => {
    installIosKeychain();
    mockKeychain.getInternetCredentials.mockResolvedValue({username: 'app', password: SECRET});
    await expect(createDeviceLockSecret('t', {rng: rngOf(4)})).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.FAILED});
  });

  it('setup writes nothing when beforeStore refuses at the last moment (a step left, a secret in use)', async () => {
    const items = installIosKeychain();
    await expect(createDeviceLockSecret('t', {rng: rngOf(6), beforeStore: async () => false})).rejects.toMatchObject({
      code: DEVICE_LOCK_ERRORS.CANCELLED,
    });
    expect(mockKeychain.setInternetCredentials).not.toHaveBeenCalled();
    expect(items.size).toBe(0);
  });

  it('setup without a passcode stores nothing (NO_LOCK)', async () => {
    installIosKeychain({passcode: false});
    await expect(createDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.NO_LOCK});
    expect(mockKeychain.setInternetCredentials).not.toHaveBeenCalled();
  });

  it('a closed prompt is CANCELLED; a missing item is MISSING; errors never carry the secret', async () => {
    installIosKeychain();
    await storeDeviceLockSecret(SECRET);
    mockKeychain.getInternetCredentials.mockRejectedValueOnce(Object.assign(new Error('User canceled the operation.'), {code: '-128'}));
    const cancelled = await readDeviceLockSecret('t').catch(e => e);
    expect(cancelled.code).toBe(DEVICE_LOCK_ERRORS.CANCELLED);
    expect(JSON.stringify({m: cancelled.message, c: cancelled.causeCode})).not.toContain(SECRET);

    await removeDeviceLockSecret();
    const missing = await readDeviceLockSecret('t').catch(e => e);
    expect(missing.code).toBe(DEVICE_LOCK_ERRORS.MISSING);
  });

  it('status: present, missing (gone), or no-lock (passcode off, item kept)', async () => {
    const items = installIosKeychain();
    expect(await getDeviceLockSecretStatus()).toBe('missing');
    await storeDeviceLockSecret(SECRET);
    expect(await getDeviceLockSecretStatus()).toBe('present');
    mockKeychain.canImplyAuthentication.mockResolvedValue(false);
    expect(await getDeviceLockSecretStatus()).toBe('no-lock');
    expect(items.size).toBe(1);
  });

  it('a read error after the passcode was turned off is NO_LOCK, not a password prompt', async () => {
    installIosKeychain();
    await storeDeviceLockSecret(SECRET);
    mockKeychain.canImplyAuthentication.mockResolvedValue(false);
    mockKeychain.getInternetCredentials.mockRejectedValueOnce(Object.assign(new Error('auth failed'), {code: '-25293'}));
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.NO_LOCK});
  });

  it('support: a passcode is needed; Face ID only picks the words', async () => {
    installIosKeychain();
    expect(await getDeviceLockSupport({biometry: {biometry: true}})).toEqual({supported: true, reason: null, biometric: true});
    expect(await getDeviceLockSupport({biometry: {biometry: false}})).toEqual({supported: true, reason: null, biometric: false});
    installIosKeychain({passcode: false});
    expect(await getDeviceLockSupport({biometry: {biometry: true}})).toEqual({supported: false, reason: 'no-lock', biometric: false});
  });
});

describe('wallet secret on Android', () => {
  let saved;
  beforeEach(() => {
    Platform.OS = 'android';
    saved = NativeModules.VerusBiometricEnrollment;
  });
  afterEach(() => {
    Platform.OS = originalOS;
    NativeModules.VerusBiometricEnrollment = saved;
    jest.clearAllMocks();
  });

  it('goes through the device lock slot of the native module, and setup reads it back behind the prompt', async () => {
    installAndroid();
    const m = NativeModules.VerusBiometricEnrollment;
    const secret = await createDeviceLockSecret('Lock Valu Wallet', {rng: rngOf(5)});
    expect(m.setDeviceLockSecret).toHaveBeenCalledWith(secret);
    expect(m.getDeviceLockSecret).toHaveBeenCalledWith('Lock Valu Wallet');
    // Never the Face ID vault of password accounts.
    expect(m.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(await getDeviceLockSecretStatus()).toBe('present');
  });

  it('maps native codes: cancel, key gone or invalidated (MISSING), no screen lock, Android below 11', async () => {
    installAndroid();
    const m = NativeModules.VerusBiometricEnrollment;
    const fail = code => m.getDeviceLockSecret.mockRejectedValueOnce(Object.assign(new Error('x'), {code}));
    fail('E_BIOMETRIC_AUTH_CANCELLED');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.CANCELLED});
    fail('E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.MISSING});
    // Nothing read (the retryable READ error) and a changed ciphertext are never MISSING.
    fail('E_BIOMETRIC_ENROLLMENT_KEY_READ');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.FAILED});
    fail('E_DEVICE_LOCK_CHANGED');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.FAILED});
    fail('E_DEVICE_LOCK_NO_LOCK');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.NO_LOCK});
    // QA round 1: the system closed the prompt before (BiometricPrompt ERROR_CANCELED) and the slot
    // still drains: a cancel (no error line), not a failure.
    fail('E_BIOMETRIC_AUTH_IN_PROGRESS');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.CANCELLED});
    fail('E_BIOMETRIC_AUTH_RETRYABLE');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({code: DEVICE_LOCK_ERRORS.FAILED});
    // The native watchdog closed a prompt left open (AUTHENTICATION_WATCHDOG_MS): the native code
    // stays on the error, so the unlock screen can treat it as a cancel (deviceLockUnlock.readSecret).
    fail('E_BIOMETRIC_AUTH_TIMEOUT');
    await expect(readDeviceLockSecret('t')).rejects.toMatchObject({
      code: DEVICE_LOCK_ERRORS.FAILED,
      causeCode: 'E_BIOMETRIC_AUTH_TIMEOUT',
    });
    m.getDeviceLockSecretStatus.mockResolvedValueOnce('KEY_PERMANENTLY_INVALIDATED');
    expect(await getDeviceLockSecretStatus()).toBe('missing');
  });

  it('support comes from the module (API 30+, screen lock); an old module is not supported', async () => {
    installAndroid();
    const m = NativeModules.VerusBiometricEnrollment;
    expect(await getDeviceLockSupport()).toEqual({supported: true, reason: null, biometric: true});
    m.getDeviceLockSupport.mockResolvedValueOnce({supported: false, reason: 'os-version', biometricStrong: false});
    expect(await getDeviceLockSupport()).toEqual({supported: false, reason: 'os-version', biometric: false});
    NativeModules.VerusBiometricEnrollment = {getEnrollmentBoundCredentialStatus: jest.fn()};
    expect(await getDeviceLockSupport()).toEqual({supported: false, reason: 'unavailable', biometric: false});
  });

  it('refuses to store anything that is not a 32-byte secret', async () => {
    installAndroid();
    await expect(storeDeviceLockSecret('typed password')).rejects.toThrow('The wallet secret is not valid.');
    expect(NativeModules.VerusBiometricEnrollment.setDeviceLockSecret).not.toHaveBeenCalled();
  });
});
