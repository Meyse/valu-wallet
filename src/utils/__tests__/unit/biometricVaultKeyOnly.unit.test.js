// Android: the vault key exists, but no credential ciphertext was read (KEY_ONLY). Android can load
// an empty preferences map after an I/O failure, so the credential may still be on disk: the vault
// of the other profiles is never cleared and the key never deleted on this status. A new vault is
// made (with the existing key) only when no other stored profile expects an entry in it. Only the
// native module (VerusBiometricEnrollment) is mocked, as a small fake of its key and ciphertext.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules, Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env';
import {BIOMETRIC_CHECK} from '../../keychain/biometricCheck';
import {
  getUnlockBiometricPassword,
  prepareBiometricPasswordStore,
  releaseBiometricPasswordStore,
  storeBiometricPassword,
} from '../../keychain/biometrics';
import {SecureStorage} from '../../keychain/secureStore';

const VAULT_KEY = 'biometricVaultEnrollmentBoundV2';
const READ_CODE = 'E_BIOMETRIC_ENROLLMENT_KEY_READ';
const native = NativeModules.VerusBiometricEnrollment;

// The fake phone: the key (an id), the credential on disk, and whether the last read of the
// preferences file failed (KEY_ONLY: the key is there, the ciphertext was not read).
let phone;
let nextKey;

const status = () => {
  if (phone.key == null) return 'MISSING';
  if (phone.readFails || phone.credential == null) return 'KEY_ONLY';
  return 'VALID';
};

const resetNative = () => {
  nextKey = 1;
  // rereadFails: the status check before the prompt reads the ciphertext (VALID), the reread after
  // the prompt reads nothing (an empty load of the preferences file): the retryable READ error.
  phone = {key: null, credential: null, readFails: false, rereadFails: false, held: null};
  for (const fn of Object.values(native)) fn.mockReset();
  native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => status());
  native.setEnrollmentBoundCredential.mockImplementation(async value => {
    if (status() === 'VALID') {
      throw Object.assign(new Error('exists'), {code: 'E_BIOMETRIC_ENROLLMENT_KEY_ALREADY_EXISTS'});
    }
    // As the native module: a usable key with no ciphertext read is reused, never deleted.
    if (phone.key == null) phone.key = `key-${nextKey++}`;
    phone.credential = value;
    phone.readFails = false;
    phone.held = null;
    return true;
  });
  const read = async () => {
    if (phone.key != null && status() === 'KEY_ONLY') {
      throw Object.assign(new Error('Unable to access the enrollment-bound biometric credential.'), {
        code: READ_CODE,
      });
    }
    if (phone.key == null) {
      throw Object.assign(new Error('missing'), {code: 'E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED'});
    }
    if (phone.rereadFails) {
      throw Object.assign(new Error('Unable to access the enrollment-bound biometric credential.'), {
        code: READ_CODE,
      });
    }
    return phone.credential;
  };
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
    if (held == null || held.handle !== handle || status() !== 'VALID' || held.credential !== phone.credential) {
      throw Object.assign(new Error('invalid'), {code: 'E_BIOMETRIC_AUTHORIZATION_INVALID'});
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

const turnOn = () => prepareBiometricPasswordStore({title: 'Turn on fingerprint unlock'});

describe('Android vault: a key with no credential read (KEY_ONLY)', () => {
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

  // Another profile stored its password; then a read of the preferences file fails (empty map).
  const otherProfileThenFailedRead = async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    await storeAccounts([['otherProfile', true]]);
    const before = {key: phone.key, credential: phone.credential, vault: await AsyncStorage.getItem(VAULT_KEY)};
    phone.readFails = true;
    native.setEnrollmentBoundCredential.mockClear();
    return before;
  };

  const expectUnchanged = async before => {
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.key).toBe(before.key);
    expect(phone.credential).toBe(before.credential);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(before.vault);
  };

  it('another profile expects its entry: the write fails with the retryable read error, nothing deleted or written', async () => {
    const before = await otherProfileThenFailedRead();

    await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code: READ_CODE});
    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.FAILED, handle: null});
    await expectUnchanged(before);

    // The next read of the file works (a retry, a restart): the entry of the other profile opens.
    phone.readFails = false;
    expect(await SecureStorage.getPasswordFromBiometricVault('otherProfile')).toBe('other-pw');
  });

  it('an unlock with fingerprint in that state fails with the retryable error and clears nothing', async () => {
    const before = await otherProfileThenFailedRead();

    await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({code: READ_CODE});
    await expectUnchanged(before);
    phone.readFails = false;
    expect(await getUnlockBiometricPassword('otherProfile', 'Unlock', {sharedFirst: false})).toEqual({
      password: 'other-pw',
      shared: false,
    });
  });

  it('the reread after the prompt reads nothing: the retryable read error on unlock, Turn on and the write; nothing cleared', async () => {
    await storeBiometricPassword('otherProfile', 'other-pw');
    await storeAccounts([['otherProfile', true]]);
    const before = {key: phone.key, credential: phone.credential, vault: await AsyncStorage.getItem(VAULT_KEY)};
    native.setEnrollmentBoundCredential.mockClear();
    phone.rereadFails = true;
    const invalidate = jest.spyOn(SecureStorage, 'invalidateCurrentSetBiometricVault');

    await expect(getUnlockBiometricPassword('otherProfile', 'Unlock')).rejects.toMatchObject({code: READ_CODE});
    expect(await turnOn()).toEqual({result: BIOMETRIC_CHECK.FAILED, handle: null});
    await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code: READ_CODE});
    expect(invalidate).not.toHaveBeenCalled();
    invalidate.mockRestore();
    await expectUnchanged(before);

    // The next reread works: the entry of the other profile opens.
    phone.rereadFails = false;
    expect(await getUnlockBiometricPassword('otherProfile', 'Unlock', {sharedFirst: false})).toEqual({
      password: 'other-pw',
      shared: false,
    });
  });

  it('an account list that cannot be read counts as profiles that expect entries', async () => {
    const before = await otherProfileThenFailedRead();
    await AsyncStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, '{"users": "damaged"}');

    await expect(storeBiometricPassword('newProfile', 'new-pw')).rejects.toMatchObject({code: READ_CODE});
    await expectUnchanged(before);
  });

  it('no other profile expects an entry: the vault is replaced, with the existing key', async () => {
    await storeBiometricPassword('oldProfile', 'old-pw');
    // The only profile with Face ID on is the one this write sets.
    await storeAccounts([['oldProfile', false], ['newProfile', true]]);
    const keyBefore = phone.key;
    phone.readFails = true;

    await storeBiometricPassword('newProfile', 'new-pw');
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.key).toBe(keyBefore);
    expect(await SecureStorage.getPasswordFromBiometricVault('newProfile')).toBe('new-pw');
  });

  it('the entries this write replaces (the one shared entry) are not other profiles', async () => {
    await storeBiometricPassword('profileA', 'pw');
    await storeAccounts([['profileA', true], ['profileB', true]]);
    const keyBefore = phone.key;
    phone.readFails = true;

    await storeBiometricPassword('valu.accounts.shared', 'pw', {removeKeys: ['profileA', 'profileB']});
    expect(phone.key).toBe(keyBefore);
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('pw');
  });

  it('a key with no credential and no stored vault: the write succeeds with the existing key', async () => {
    phone.key = 'key-existing';
    await storeAccounts([['otherProfile', true]]);

    await storeBiometricPassword('newProfile', 'new-pw');
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(phone.key).toBe('key-existing');
    expect(await SecureStorage.getPasswordFromBiometricVault('newProfile')).toBe('new-pw');
  });

  it('Turn on, then Skip: a later Turn on works (the key with no credential is reused)', async () => {
    const first = await turnOn();
    expect(first.result).toBe(BIOMETRIC_CHECK.OK);
    await releaseBiometricPasswordStore(first.handle); // Skip
    const keyMade = phone.key;
    // The key is there; its credential is gone (or was never written) and no vault was stored.
    phone.credential = null;

    const later = await turnOn();
    expect(later.result).toBe(BIOMETRIC_CHECK.OK);
    await storeBiometricPassword('valu.accounts.shared', 'pw', {vaultHandle: later.handle});
    expect(phone.key).toBe(keyMade);
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(await getUnlockBiometricPassword('profileHash', 'Unlock')).toEqual({password: 'pw', shared: true});
  });
});
