// Android vault: nothing read is never an erase. Android can load an empty preferences map after an
// I/O failure, so a transient empty or failed read at any point (the status, before the prompt,
// after it, at take, at the write) is retryable and erases neither the vault nor the key. Only the
// dedicated KEY_PERMANENTLY_INVALIDATED (the key is gone or permanently invalidated, or the stored
// ciphertext is malformed) erases. Only the native module (VerusBiometricEnrollment) is mocked, as a
// small fake that follows VerusBiometricEnrollmentModule.readStoredCiphertext.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules, Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env';
import {BIOMETRIC_CHECK} from '../../keychain/biometricCheck';
import {
  getUnlockBiometricPassword,
  prepareBiometricPasswordStore,
  storeBiometricPassword,
} from '../../keychain/biometrics';
import {
  ANDROID_BIOMETRIC_CREDENTIAL_STATUS,
  assertBiometricVaultReplaceable,
  BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE,
} from '../../keychain/keychain';
import {readDeviceLockSecret, getDeviceLockSecretStatus, DEVICE_LOCK_ERRORS} from '../../keychain/deviceLock';
import {SecureStorage} from '../../keychain/secureStore';

const VAULT_KEY = 'biometricVaultEnrollmentBoundV2';
const READ = 'E_BIOMETRIC_ENROLLMENT_KEY_READ';
const CHECK = 'E_BIOMETRIC_ENROLLMENT_KEY_CHECK';
const PERMANENT = 'E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED';
const native = NativeModules.VerusBiometricEnrollment;

const nativeError = code => Object.assign(new Error(code), {code});

// The fake phone. fail: where the next reads go wrong. statusEmpty: the status read nothing with the
// key present (KEY_ONLY); statusError: the status read failed (CHECK); prePrompt / postPrompt: the
// read before or after the prompt read nothing (READ); take: the take read nothing (READ);
// changed: a real, different ciphertext after the prompt (E_BIOMETRIC_ENROLLMENT_CHANGED).
let phone;
let nextKey;

const status = () => {
  if (phone.fail.statusError) throw nativeError(CHECK);
  if (phone.key == null) return 'MISSING';
  if (phone.invalidated || phone.malformed) return 'KEY_PERMANENTLY_INVALIDATED';
  if (phone.fail.statusEmpty || phone.credential == null) return 'KEY_ONLY';
  return 'VALID';
};

const read = async () => {
  if (phone.fail.prePrompt) throw nativeError(READ);
  if (phone.key == null || phone.invalidated || phone.malformed) throw nativeError(PERMANENT);
  if (phone.credential == null) throw nativeError(READ);
  phone.prompts++;
  if (phone.fail.postPrompt) throw nativeError(READ);
  if (phone.fail.changed) throw nativeError('E_BIOMETRIC_ENROLLMENT_CHANGED');
  if (phone.fail.invalidatedDuringPrompt) throw nativeError(PERMANENT);
  return phone.credential;
};

const resetNative = () => {
  nextKey = 1;
  phone = {key: null, credential: null, invalidated: false, malformed: false, held: null, prompts: 0, fail: {}};
  for (const fn of Object.values(native)) fn.mockReset();
  native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => status());
  native.setEnrollmentBoundCredential.mockImplementation(async value => {
    // As the native write: a failed read refuses; a usable key with a credential is kept; KEY_ONLY
    // reuses the key; only a gone or invalidated key or a malformed ciphertext is replaced.
    if (phone.fail.statusError || phone.fail.prePrompt) throw nativeError(READ);
    if (phone.key != null && !phone.invalidated && !phone.malformed && phone.credential != null && !phone.fail.statusEmpty) {
      throw nativeError('E_BIOMETRIC_ENROLLMENT_KEY_ALREADY_EXISTS');
    }
    if (phone.key == null || phone.invalidated || phone.malformed) phone.key = `key-${nextKey++}`;
    phone.invalidated = false;
    phone.malformed = false;
    phone.credential = value;
    phone.held = null;
    return true;
  });
  native.getEnrollmentBoundCredential.mockImplementation(read);
  native.removeEnrollmentBoundCredential.mockImplementation(async () => {
    phone.key = null;
    phone.credential = null;
    return true;
  });
  native.authorizeEnrollmentBoundCredential.mockImplementation(async () => {
    phone.held = {handle: 'handle', credential: await read()};
    return 'handle';
  });
  native.takeAuthorizedEnrollmentBoundCredential.mockImplementation(async handle => {
    const held = phone.held;
    phone.held = null;
    if (phone.fail.take) throw nativeError(READ);
    if (held == null || held.handle !== handle || held.credential !== phone.credential) {
      throw nativeError('E_BIOMETRIC_AUTHORIZATION_INVALID');
    }
    return held.credential;
  });
  native.releaseAuthorizedEnrollmentBoundCredential.mockImplementation(async () => {
    phone.held = null;
    return true;
  });
};

const storeAccounts = accounts =>
  AsyncStorage.setItem(
    USER_DATA_STORAGE_INTERNAL_KEY,
    JSON.stringify({
      users: accounts.map(([accountHash, biometry]) => ({
        id: accountHash,
        accountHash,
        encryptedKeys: {electrum: 'encrypted'},
        biometry,
      })),
    }),
  );

describe('Android vault: a transient empty read never erases; only KEY_PERMANENTLY_INVALIDATED does', () => {
  const originalPlatform = Platform.OS;
  let before;

  beforeEach(async () => {
    Platform.OS = 'android';
    await AsyncStorage.clear();
    // An initialized store always has its flags (secureStore writes only from flags it read).
    await AsyncStorage.setItem('secureStoreFlags', '0');
    SecureStorage.flags = new BigNumber(0);
    SecureStorage.mutationCoordinator.queue = Promise.resolve();
    resetNative();
    // Another profile with Face ID on has its entry in the vault.
    await storeBiometricPassword('otherProfile', 'other-pw');
    await storeAccounts([['otherProfile', true]]);
    before = {key: phone.key, credential: phone.credential, vault: await AsyncStorage.getItem(VAULT_KEY)};
    expect(before.vault).not.toBeNull();
    native.setEnrollmentBoundCredential.mockClear();
  });

  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  const expectNothingErased = async () => {
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.key).toBe(before.key);
    expect(phone.credential).toBe(before.credential);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(before.vault);
    // And once the read works again, the other profile still opens.
    phone.fail = {};
    await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).resolves.toEqual({
      password: 'other-pw',
      shared: false,
    });
  };

  const expectErased = async () => {
    expect(native.removeEnrollmentBoundCredential).toHaveBeenCalledTimes(1);
    expect(phone.key).toBeNull();
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();
  };

  describe('unlock read (getUnlockBiometricPassword)', () => {
    it.each([
      ['the status read nothing (KEY_ONLY)', {statusEmpty: true}, READ],
      ['the status read failed (CHECK)', {statusError: true}, 'BIOMETRIC_ENROLLMENT_PROTECTION_UNAVAILABLE'],
      ['the read before the prompt read nothing', {prePrompt: true}, READ],
      ['the reread after the prompt read nothing', {postPrompt: true}, READ],
      ['a real, different ciphertext after the prompt', {changed: true}, 'E_BIOMETRIC_ENROLLMENT_CHANGED'],
    ])('%s: retryable, nothing erased', async (_, fail, code) => {
      phone.fail = fail;
      await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({code});
      await expectNothingErased();
    });

    it('the key permanently invalidated (status): the dedicated error, vault and key erased', async () => {
      phone.invalidated = true;
      await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({
        code: BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE,
      });
      await expectErased();
    });

    it('the key permanently invalidated during the prompt (native dedicated code): erased', async () => {
      phone.fail = {invalidatedDuringPrompt: true};
      await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({
        code: BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE,
      });
      await expectErased();
    });

    it('a malformed stored ciphertext (status KEY_PERMANENTLY_INVALIDATED): erased', async () => {
      phone.malformed = true;
      await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({
        code: BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE,
      });
      await expectErased();
    });

    it('the key gone (MISSING: no alias, no ciphertext): erased', async () => {
      phone.key = null;
      phone.credential = null;
      await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({
        code: BIOMETRIC_KEY_PERMANENTLY_INVALIDATED_ERROR_CODE,
      });
      expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();
    });
  });

  describe('onboarding "Turn on" (prepareBiometricPasswordStore: status, then the authorize prompt)', () => {
    it.each([
      ['the status read nothing (KEY_ONLY), another profile expects its entry', {statusEmpty: true}],
      ['the status read failed', {statusError: true}],
      ['the read before the prompt read nothing', {prePrompt: true}],
      ['the reread after the prompt read nothing', {postPrompt: true}],
    ])('%s: FAILED, nothing erased', async (_, fail) => {
      phone.fail = fail;
      await expect(prepareBiometricPasswordStore({title: 'Turn on'})).resolves.toEqual({
        result: BIOMETRIC_CHECK.FAILED,
        handle: null,
      });
      await expectNothingErased();
    });
  });

  describe('the write (storeBiometricPassword)', () => {
    it.each([
      ['the status read nothing (KEY_ONLY), another profile expects its entry', {statusEmpty: true}, READ],
      ['the status read failed', {statusError: true}, 'BIOMETRIC_ENROLLMENT_PROTECTION_UNAVAILABLE'],
      ['the read before the prompt read nothing', {prePrompt: true}, READ],
      ['the reread after the prompt read nothing', {postPrompt: true}, READ],
    ])('%s: retryable, nothing erased', async (_, fail, code) => {
      phone.fail = fail;
      await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code});
      await expectNothingErased();
    });

    it('KEY_ONLY and an account list that reads empty (its record read null): retryable, the vault is not replaced', async () => {
      await AsyncStorage.removeItem(USER_DATA_STORAGE_INTERNAL_KEY);
      phone.fail = {statusEmpty: true};
      await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code: READ});
      await expectNothingErased();
    });

    it('a valid key and the stored-vault flag, but the vault read null: retryable, the other entry is not overwritten', async () => {
      // (The storage mock's getItem is a jest.fn: its own implementation is kept and put back.)
      const prompts = phone.prompts;
      const impl = AsyncStorage.getItem.getMockImplementation();
      AsyncStorage.getItem.mockImplementation((key, ...rest) =>
        key === VAULT_KEY ? Promise.resolve(null) : impl(key, ...rest),
      );
      try {
        await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code: READ});
      } finally {
        AsyncStorage.getItem.mockImplementation(impl);
      }
      // Refused before the prompt.
      expect(phone.prompts).toBe(prompts);
      await expectNothingErased();
    });

    it('take read nothing: the handle is not used, the write asks with its prompt and keeps the other entry', async () => {
      const {result, handle} = await prepareBiometricPasswordStore({title: 'Turn on'});
      expect(result).toBe(BIOMETRIC_CHECK.OK);
      phone.fail = {take: true};
      const prompts = phone.prompts;
      await storeBiometricPassword('newProfile', 'new-pw', {vaultHandle: handle});
      expect(phone.prompts).toBe(prompts + 1);
      expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
      expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
      expect(phone.key).toBe(before.key);
      expect(phone.credential).toBe(before.credential);
      phone.fail = {};
      expect(await SecureStorage.getPasswordFromBiometricVault('otherProfile')).toBe('other-pw');
      expect(await SecureStorage.getPasswordFromBiometricVault('newProfile')).toBe('new-pw');
    });

    it('take and the prompt after it both read nothing: retryable, nothing erased', async () => {
      const {handle} = await prepareBiometricPasswordStore({title: 'Turn on'});
      phone.fail = {take: true, postPrompt: true};
      await expect(storeBiometricPassword('newProfile', 'new-pw', {vaultHandle: handle})).rejects.toMatchObject({
        code: READ,
      });
      await expectNothingErased();
    });

    it('the key permanently invalidated: the unreadable vault is replaced by a new key and vault', async () => {
      phone.invalidated = true;
      await storeBiometricPassword('newProfile', 'new-pw');
      expect(phone.key).not.toBe(before.key);
      expect(await AsyncStorage.getItem(VAULT_KEY)).not.toBe(before.vault);
      expect(await SecureStorage.getPasswordFromBiometricVault('newProfile')).toBe('new-pw');
    });
  });

  it('the one gate of every vault replacement: only a gone or invalidated key, or KEY_ONLY when allowed', () => {
    const S = ANDROID_BIOMETRIC_CREDENTIAL_STATUS;
    const vault = 'stored';
    expect(() => assertBiometricVaultReplaceable(S.KEY_PERMANENTLY_INVALIDATED, vault, false)).not.toThrow();
    expect(() => assertBiometricVaultReplaceable(S.MISSING, vault, false)).not.toThrow();
    expect(() => assertBiometricVaultReplaceable(S.KEY_ONLY, vault, true)).not.toThrow();
    expect(() => assertBiometricVaultReplaceable(S.KEY_ONLY, null, false)).not.toThrow();
    for (const badStatus of [S.KEY_ONLY, 'INVALIDATED', undefined, 'SOMETHING_NEW']) {
      expect(() => assertBiometricVaultReplaceable(badStatus, vault, false)).toThrow(
        expect.objectContaining({code: READ}),
      );
    }
  });
});

describe('Android device lock: nothing read is never "missing"', () => {
  const originalPlatform = Platform.OS;
  beforeEach(() => {
    Platform.OS = 'android';
    for (const name of ['getDeviceLockSupport', 'setDeviceLockSecret', 'getDeviceLockSecret', 'getDeviceLockSecretStatus', 'removeDeviceLockSecret']) {
      native[name] = native[name] ?? jest.fn();
      native[name].mockReset();
    }
  });
  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  it('status: KEY_ONLY and a failed read are unknown; only MISSING and KEY_PERMANENTLY_INVALIDATED are missing', async () => {
    native.getDeviceLockSecretStatus.mockResolvedValueOnce('KEY_ONLY');
    expect(await getDeviceLockSecretStatus()).toBe('unknown');
    native.getDeviceLockSecretStatus.mockRejectedValueOnce(nativeError(CHECK));
    expect(await getDeviceLockSecretStatus()).toBe('unknown');
    native.getDeviceLockSecretStatus.mockResolvedValueOnce('MISSING');
    expect(await getDeviceLockSecretStatus()).toBe('missing');
    native.getDeviceLockSecretStatus.mockResolvedValueOnce('KEY_PERMANENTLY_INVALIDATED');
    expect(await getDeviceLockSecretStatus()).toBe('missing');
  });

  it('read: nothing read or a changed ciphertext is FAILED (retry); only the dedicated code is MISSING', async () => {
    for (const [code, expected] of [
      [READ, DEVICE_LOCK_ERRORS.FAILED],
      ['E_DEVICE_LOCK_CHANGED', DEVICE_LOCK_ERRORS.FAILED],
      ['E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED', DEVICE_LOCK_ERRORS.MISSING],
    ]) {
      native.getDeviceLockSecret.mockRejectedValueOnce(nativeError(code));
      await expect(readDeviceLockSecret('Unlock')).rejects.toMatchObject({code: expected});
    }
    expect(native.removeDeviceLockSecret).not.toHaveBeenCalled();
  });
});

// Every JS erase of the vault or the key, and the only gate in front of it.
describe('JS erase sites are reached only through the dedicated code or status', () => {
  const fs = require('fs');
  const path = require('path');
  const sourceOf = file => fs.readFileSync(path.resolve(__dirname, '../../keychain', file), 'utf8');
  const callsOf = (source, call) => source.split(call).length - 1;

  it('biometrics.js: the vault and key are erased on a read only after the dedicated error', () => {
    const source = sourceOf('biometrics.js');
    expect(callsOf(source, 'invalidateCurrentSetBiometricVault(')).toBe(1);
    expect(source).toMatch(
      /if \(isBiometricKeyPermanentlyInvalidatedError\(error\)\) \{\s*await SecureStorage\.invalidateCurrentSetBiometricVault\(\);/,
    );
  });

  it('keychain.js: the dedicated error comes only from the dedicated native code or statuses', () => {
    const source = sourceOf('keychain.js');
    expect(callsOf(source, 'throwKeyPermanentlyInvalidated(')).toBe(2);
    expect(source).toContain(
      'if (cause?.code === NATIVE_KEY_PERMANENTLY_INVALIDATED_CODE) throwKeyPermanentlyInvalidated(cause);',
    );
    expect(source).toContain('if (isUnrecoverableBiometricCredentialStatus(status)) throwKeyPermanentlyInvalidated();');
    expect(source).not.toMatch(/E_BIOMETRIC_ENROLLMENT_CHANGED'|E_BIOMETRIC_ENROLLMENT_KEY_MISSING/);
  });

  it('secureStore.js and biometricMigration.js: a stored vault is cleared only after assertBiometricVaultReplaceable', () => {
    const store = sourceOf('secureStore.js');
    // The declaration plus the two writes (prepare, the atomic write).
    expect(callsOf(store, '_clearUnrecoverableBiometricVaultUnlocked(')).toBe(3);
    for (const [start, end] of [
      ['async prepareBiometricVaultCredentialAtomic(', '_assertVaultReplaceableUnlocked(status, vault, replaceUnreadableVault) {'],
      ['async _storePasswordInBiometricVaultAtomicUnlocked(', 'async removePasswordFromBiometricVault('],
    ]) {
      const body = store.slice(store.indexOf(start), store.indexOf(end, store.indexOf(start)));
      const gate = body.indexOf('this._assertVaultReplaceableUnlocked(');
      expect(gate).toBeGreaterThan(0);
      expect(body.indexOf('_clearUnrecoverableBiometricVaultUnlocked(')).toBeGreaterThan(gate);
    }
    // removeBiometricCredential (the native key) only in the dedicated invalidation, and in the clear
    // when no stored profile has Face ID on (biometrics.js clearBiometricVaultIfUnused decides it).
    expect(callsOf(store, 'await removeBiometricCredential(')).toBe(2);
    const invalidate = store.indexOf('async _invalidateCurrentSetBiometricVaultUnlocked(');
    const first = store.indexOf('await removeBiometricCredential(');
    expect(first).toBeGreaterThan(invalidate);
    expect(first).toBeLessThan(store.indexOf('async initializeUnlocked('));
    const unused = store.indexOf('async clearBiometricVaultAtomic(');
    const second = store.indexOf('await removeBiometricCredential(', first + 1);
    expect(second).toBeGreaterThan(unused);
    expect(second).toBeLessThan(store.indexOf('async _clearUnusedBiometricVaultUnlocked('));
    const biometrics = sourceOf('biometrics.js');
    expect(callsOf(biometrics, 'SecureStorage.clearBiometricVaultAtomic(')).toBe(1);
    expect(biometrics).toMatch(
      /if \(!Array\.isArray\(accounts\)\) return false;[\s\S]*if \(accounts\.some\(account => account\?\.biometry === true\)\) return false;\s*await SecureStorage\.clearBiometricVaultAtomic\(\);/,
    );

    const migration = sourceOf('biometricMigration.js');
    expect(callsOf(migration, 'await discardUnrecoverableDestination()')).toBe(1);
    expect(migration).toMatch(
      /assertBiometricVaultReplaceable\(destinationStatus, destination, replaceUnreadableVault\);\s*await discardUnrecoverableDestination\(\);/,
    );
  });
});
