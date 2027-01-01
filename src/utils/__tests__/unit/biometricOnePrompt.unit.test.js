// Android onboarding, one prompt (Max 2026-12-16: "two prompts is unacceptable"). The prompt at
// "Turn on" (prepareBiometricPasswordStore) is the vault prompt itself; Creating writes the password
// with its handle (storeBiometricPassword vaultHandle) and shows no prompt. Only the native module
// (VerusBiometricEnrollment) is mocked, as a small fake of its key, ciphertext and held credential;
// every native call that shows BiometricPrompt counts as a prompt.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules, Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {BIOMETRIC_CHECK} from '../../keychain/biometricCheck';
import {
  getUnlockBiometricPassword,
  prepareBiometricPasswordStore,
  releaseBiometricPasswordStore,
  storeBiometricPassword,
} from '../../keychain/biometrics';
import {SecureStorage} from '../../keychain/secureStore';

const VAULT_KEY = 'biometricVaultEnrollmentBoundV2';
const native = NativeModules.VerusBiometricEnrollment;

// The fake phone: key status, the stored credential, and the one held credential slot.
let phone;
const prompts = () =>
  native.authorizeEnrollmentBoundCredential.mock.calls.length +
  native.getEnrollmentBoundCredential.mock.calls.length;

const resetNative = () => {
  phone = {status: 'MISSING', credential: null, held: null, nextHandle: 1, promptResult: null};
  for (const fn of Object.values(native)) fn.mockReset();
  native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => phone.status);
  native.setEnrollmentBoundCredential.mockImplementation(async value => {
    if (phone.status === 'VALID') {
      throw Object.assign(new Error('exists'), {code: 'E_BIOMETRIC_ENROLLMENT_KEY_ALREADY_EXISTS'});
    }
    phone.credential = value;
    phone.status = 'VALID';
    phone.held = null;
    return true;
  });
  native.getEnrollmentBoundCredential.mockImplementation(async () => {
    if (phone.promptResult) throw phone.promptResult;
    return phone.credential;
  });
  native.removeEnrollmentBoundCredential.mockImplementation(async () => {
    phone.credential = null;
    phone.status = 'MISSING';
    phone.held = null;
    return true;
  });
  native.authorizeEnrollmentBoundCredential.mockImplementation(async () => {
    if (phone.promptResult) throw phone.promptResult;
    const handle = `handle-${phone.nextHandle++}`;
    phone.held = {handle, credential: phone.credential};
    return handle;
  });
  native.takeAuthorizedEnrollmentBoundCredential.mockImplementation(async handle => {
    const held = phone.held;
    phone.held = null;
    if (held == null || held.handle !== handle || phone.status !== 'VALID' || held.credential !== phone.credential) {
      throw Object.assign(new Error('invalid'), {code: 'E_BIOMETRIC_AUTHORIZATION_INVALID'});
    }
    return held.credential;
  });
  native.releaseAuthorizedEnrollmentBoundCredential.mockImplementation(async handle => {
    if (handle == null || phone.held?.handle === handle) phone.held = null;
    return true;
  });
};

const turnOn = (options = {}) =>
  prepareBiometricPasswordStore({
    title: 'Turn on fingerprint unlock',
    subtitle: 'Valu Wallet uses it to unlock your profiles.',
    ...options,
  });

describe('Android onboarding: one biometric prompt', () => {
  const originalPlatform = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'android';
    await AsyncStorage.clear();
    // An initialized store always has its flags (secureStore writes only from flags it read).
    await AsyncStorage.setItem('secureStoreFlags', '0');
    SecureStorage.flags = new BigNumber(0);
    SecureStorage.mutationCoordinator.queue = Promise.resolve();
    resetNative();
  });

  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  it('a clean phone: the key is made before the prompt at the tap, and Creating writes with no prompt', async () => {
    const {result, handle} = await turnOn();
    expect(result).toBe(BIOMETRIC_CHECK.OK);
    expect(handle).toBe('handle-1');
    expect(native.setEnrollmentBoundCredential).toHaveBeenCalledTimes(1);
    expect(native.authorizeEnrollmentBoundCredential).toHaveBeenCalledWith(
      'Turn on fingerprint unlock',
      'Valu Wallet uses it to unlock your profiles.',
    );
    expect(prompts()).toBe(1);

    await storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: handle});
    expect(prompts()).toBe(1);
    expect(native.takeAuthorizedEnrollmentBoundCredential).toHaveBeenCalledWith('handle-1');
    expect(phone.held).toBeNull();
    expect(await AsyncStorage.getItem(VAULT_KEY)).not.toBeNull();

    // The vault opens with the key of the prompt (the next unlock).
    expect(await getUnlockBiometricPassword('profileHash', 'Unlock')).toEqual({password: 'pw', shared: true});
    expect(native.getEnrollmentBoundCredential).toHaveBeenLastCalledWith('Authenticate to retrieve password');
    // A payment says what the prompt is for.
    await getUnlockBiometricPassword('profileHash', 'Unlock', {androidPrompt: 'Confirm the payment'});
    expect(native.getEnrollmentBoundCredential).toHaveBeenLastCalledWith('Confirm the payment');
  });

  it('a phone with the vault of another profile: the key is kept and the earlier entry stays readable', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    const keyBefore = phone.credential;
    const vaultBefore = await AsyncStorage.getItem(VAULT_KEY);
    native.getEnrollmentBoundCredential.mockClear();
    native.setEnrollmentBoundCredential.mockClear();

    const {result, handle} = await turnOn();
    expect(result).toBe(BIOMETRIC_CHECK.OK);
    // Never a new key over a usable one; nothing written before the password write.
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.credential).toBe(keyBefore);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vaultBefore);

    await storeBiometricPassword('valu.accounts.shared', 'new-pw', {vaultHandle: handle});
    expect(prompts()).toBe(1);
    expect(await SecureStorage.getPasswordFromBiometricVault('otherProfile')).toBe('other-pw');
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('new-pw');
  });

  it('a handle that is gone (app restart, too old, released) falls back to the prompt at Creating', async () => {
    const {handle} = await turnOn();
    phone.held = null; // the native memory is gone
    await storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: handle});
    expect(native.getEnrollmentBoundCredential).toHaveBeenCalledTimes(1);
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('pw');
  });

  it('a key invalidated after the tap (a new fingerprint): the unreadable vault is cleared, a new key and its prompt', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    const {handle} = await turnOn();
    phone.status = 'KEY_PERMANENTLY_INVALIDATED';
    native.getEnrollmentBoundCredential.mockClear();

    await storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: handle});
    // The handle is never used with the new key; the write asks with today's prompt.
    expect(native.takeAuthorizedEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.releaseAuthorizedEnrollmentBoundCredential).toHaveBeenCalledWith(handle);
    expect(native.getEnrollmentBoundCredential).toHaveBeenCalledTimes(1);
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('pw');
  });

  it('an invalidated key at the tap: the unreadable vault is cleared and a new key made, then one prompt', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    phone.status = 'KEY_PERMANENTLY_INVALIDATED';
    native.getEnrollmentBoundCredential.mockClear();

    const {result, handle} = await turnOn();
    expect(result).toBe(BIOMETRIC_CHECK.OK);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();
    await storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: handle});
    expect(native.getEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('pw');
  });

  it('a status that cannot be read changes nothing and fails', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    const vaultBefore = await AsyncStorage.getItem(VAULT_KEY);
    native.getEnrollmentBoundCredentialStatus.mockRejectedValueOnce(new Error('keystore busy'));
    native.setEnrollmentBoundCredential.mockClear();

    const {result, handle} = await turnOn();
    expect(result).toBe(BIOMETRIC_CHECK.FAILED);
    expect(handle).toBeNull();
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vaultBefore);
  });

  it('a credential file that cannot be read (native CHECK error, not INVALIDATED): the tap and the write fail and delete nothing', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    const vaultBefore = await AsyncStorage.getItem(VAULT_KEY);
    const keyBefore = phone.credential;
    const readError = () =>
      Object.assign(new Error('Unable to access the enrollment-bound biometric credential.'), {
        code: 'E_BIOMETRIC_ENROLLMENT_KEY_CHECK',
      });
    native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => {
      throw readError();
    });
    native.setEnrollmentBoundCredential.mockClear();
    native.authorizeEnrollmentBoundCredential.mockClear();

    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.FAILED, handle: null});
    await expect(storeBiometricPassword('valu.accounts.shared', 'pw')).rejects.toBeTruthy();
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.authorizeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.credential).toBe(keyBefore);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vaultBefore);

    // Once the file reads again, the earlier entry still opens.
    native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => phone.status);
    expect(await SecureStorage.getPasswordFromBiometricVault('otherProfile')).toBe('other-pw');
  });

  it('Back during the status check before the prompt: no prompt (the step is checked again right before it)', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    // The status checks of one tap on a phone with a usable key; the last one is right before the prompt.
    let calls = 0;
    native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => {
      calls += 1;
      return phone.status;
    });
    const first = await turnOn();
    await releaseBiometricPasswordStore(first.handle);
    const perTap = calls;
    expect(perTap).toBeGreaterThan(1);

    calls = 0;
    let current = true;
    native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => {
      calls += 1;
      if (calls === perTap) current = false; // Back while the last check is awaited
      return phone.status;
    });
    native.authorizeEnrollmentBoundCredential.mockClear();
    expect(await turnOn({isCurrent: async () => current})).toEqual({result: BIOMETRIC_CHECK.CANCELLED, handle: null});
    expect(native.authorizeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.held).toBeNull();
  });

  it('a closed prompt is cancelled; a failed prompt is failed; no handle is held', async () => {
    phone.promptResult = Object.assign(new Error('closed'), {code: 'E_BIOMETRIC_AUTH_CANCELLED'});
    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.CANCELLED, handle: null});
    phone.promptResult = Object.assign(new Error('busy'), {code: 'E_BIOMETRIC_AUTH_IN_PROGRESS'});
    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.CANCELLED, handle: null});
    phone.promptResult = Object.assign(new Error('lockout'), {code: 'E_BIOMETRIC_AUTH_PERMANENT_LOCKOUT'});
    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.FAILED, handle: null});
    expect(phone.held).toBeNull();
  });

  it('a step left before the prompt shows none; left during the prompt releases its handle', async () => {
    expect(await turnOn({isCurrent: async () => false})).toEqual({result: BIOMETRIC_CHECK.CANCELLED, handle: null});
    expect(native.authorizeEnrollmentBoundCredential).not.toHaveBeenCalled();

    let current = true;
    native.authorizeEnrollmentBoundCredential.mockImplementationOnce(async () => {
      phone.held = {handle: 'late', credential: phone.credential};
      current = false; // Back during the prompt
      return 'late';
    });
    expect(await turnOn({isCurrent: async () => current})).toEqual({result: BIOMETRIC_CHECK.CANCELLED, handle: null});
    expect(native.releaseAuthorizedEnrollmentBoundCredential).toHaveBeenCalledWith('late');
    expect(phone.held).toBeNull();
  });

  it('release wipes the held credential; a failed write still releases its handle', async () => {
    const first = await turnOn();
    await releaseBiometricPasswordStore(first.handle);
    expect(phone.held).toBeNull();

    const second = await turnOn();
    const failure = new Error('disk full');
    const setItem = jest.spyOn(AsyncStorage, 'multiSet').mockRejectedValueOnce(failure);
    await expect(
      storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: second.handle}),
    ).rejects.toBe(failure);
    setItem.mockRestore();
    expect(native.releaseAuthorizedEnrollmentBoundCredential).toHaveBeenCalledWith(second.handle);
    expect(phone.held).toBeNull();
  });

  it('a build without the native call: the earlier check prompt (no handle)', async () => {
    const authorize = native.authorizeEnrollmentBoundCredential;
    delete native.authorizeEnrollmentBoundCredential;
    try {
      const Keychain = require('react-native-keychain');
      Keychain.getGenericPassword.mockResolvedValueOnce({username: 'x', password: 'check'});
      expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.OK, handle: null});
      expect(Keychain.getGenericPassword).toHaveBeenLastCalledWith(
        expect.objectContaining({authenticationPrompt: {title: 'Turn on fingerprint unlock'}}),
      );
    } finally {
      native.authorizeEnrollmentBoundCredential = authorize;
    }
  });
});

describe('iOS: no change', () => {
  const originalPlatform = Platform.OS;
  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  it('the check prompt with the iOS title, no handle, no Android call', async () => {
    Platform.OS = 'ios';
    resetNative();
    const Keychain = require('react-native-keychain');
    Keychain.getGenericPassword.mockResolvedValueOnce({username: 'x', password: 'check'});
    const out = await prepareBiometricPasswordStore({
      title: 'Turn on Face ID',
      iosTitle: 'Turn on Face ID for Valu Wallet',
    });
    expect(out).toEqual({result: BIOMETRIC_CHECK.OK, handle: null});
    expect(Keychain.getGenericPassword).toHaveBeenLastCalledWith(
      expect.objectContaining({authenticationPrompt: {title: 'Turn on Face ID for Valu Wallet'}}),
    );
    expect(native.authorizeEnrollmentBoundCredential).not.toHaveBeenCalled();
  });
});
