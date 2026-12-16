// Android vault: a flags read or a vault read that comes back null never writes or deletes.
// - Flags: a clear or a vault write changes only the vault bit, from flags that were read. A null
//   read (a failed read, never "no flags" in an initialized store) throws the retryable read error
//   and writes nothing: flags made from it would drop the encryption bit and leave every encrypted
//   record unreadable.
// - Vault: KEY_ONLY, the stored-vault flag set and a vault that reads null is a vault that may be
//   stored. It is cleared only when no other stored profile expects an entry (the same gate as a
//   vault that was read); otherwise the retryable read error, nothing deleted.
// Storage is the AsyncStorage mock; the native module (VerusBiometricEnrollment) is a small fake.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Buffer} from 'buffer';
import {NativeModules, Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env';
import {BIOMETRIC_CHECK} from '../../keychain/biometricCheck';
import {
  clearBiometricVaultIfUnused,
  prepareBiometricPasswordStore,
  storeBiometricPassword,
} from '../../keychain/biometrics';
import {SecureStorage} from '../../keychain/secureStore';
import {readStoredAccountList} from '../../asyncStore/authDataStorage';

const VAULT_KEY = 'biometricVaultEnrollmentBoundV2';
const FLAGS_KEY = 'secureStoreFlags';
const READ = 'E_BIOMETRIC_ENROLLMENT_KEY_READ';
const CREDENTIAL = Buffer.alloc(128, 7).toString('base64');
const native = NativeModules.VerusBiometricEnrollment;
const nativeError = code => Object.assign(new Error(code), {code});

// The fake phone. statusEmpty: the key is there but its credential reads nothing (KEY_ONLY).
let phone;
let nextKey;
const status = () => {
  if (phone.key == null) return 'MISSING';
  if (phone.statusEmpty || phone.credential == null) return 'KEY_ONLY';
  return 'VALID';
};
const read = async () => {
  if (phone.key == null) throw nativeError('E_BIOMETRIC_KEY_PERMANENTLY_INVALIDATED');
  if (phone.credential == null || phone.statusEmpty) throw nativeError(READ);
  return phone.credential;
};
const resetNative = () => {
  nextKey = 1;
  phone = {key: null, credential: null, statusEmpty: false, held: null};
  for (const fn of Object.values(native)) fn.mockReset();
  native.getEnrollmentBoundCredentialStatus.mockImplementation(async () => status());
  native.setEnrollmentBoundCredential.mockImplementation(async value => {
    if (phone.key != null && phone.credential != null && !phone.statusEmpty) {
      throw nativeError('E_BIOMETRIC_ENROLLMENT_KEY_ALREADY_EXISTS');
    }
    if (phone.key == null) phone.key = `key-${nextKey++}`;
    phone.credential = value;
    phone.statusEmpty = false;
    return true;
  });
  native.getEnrollmentBoundCredential.mockImplementation(read);
  native.removeEnrollmentBoundCredential.mockImplementation(async () => {
    phone.key = null;
    phone.credential = null;
    return true;
  });
  native.authorizeEnrollmentBoundCredential.mockImplementation(async () => {
    phone.held = await read();
    return 'handle';
  });
  native.takeAuthorizedEnrollmentBoundCredential.mockImplementation(async () => {
    const held = phone.held;
    phone.held = null;
    if (held == null) throw nativeError('E_BIOMETRIC_AUTHORIZATION_INVALID');
    return held;
  });
  native.releaseAuthorizedEnrollmentBoundCredential.mockImplementation(async () => {
    phone.held = null;
    return true;
  });
};

const account = (accountHash, biometry) => ({
  id: accountHash,
  accountHash,
  encryptedKeys: {electrum: 'encrypted'},
  biometry,
});
// Through SecureStorage: the record is encrypted while the encryption flag is set.
const storeAccounts = users =>
  SecureStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify({users}));

// While `run` runs, an AsyncStorage read of one of `keys` comes back null (a failed read).
// getItemOnly: multiGet (the read-back after a write) reads storage as it is.
const withNullReads = async (keys, run, {getItemOnly = false} = {}) => {
  const getItem = AsyncStorage.getItem.getMockImplementation();
  const multiGet = AsyncStorage.multiGet.getMockImplementation();
  AsyncStorage.getItem.mockImplementation((key, ...rest) =>
    keys.includes(key) ? Promise.resolve(null) : getItem(key, ...rest),
  );
  if (!getItemOnly) {
    AsyncStorage.multiGet.mockImplementation(async (list, ...rest) =>
      (await multiGet(list, ...rest)).map(([key, value]) => [key, keys.includes(key) ? null : value]),
    );
  }
  try {
    return await run();
  } finally {
    AsyncStorage.getItem.mockImplementation(getItem);
    AsyncStorage.multiGet.mockImplementation(multiGet);
  }
};

describe('Android vault: a null flags or vault read never writes or deletes', () => {
  const originalPlatform = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'android';
    await AsyncStorage.clear();
    SecureStorage.flags = new BigNumber(0);
    SecureStorage.credential = null;
    SecureStorage.mutationCoordinator.queue = Promise.resolve();
    resetNative();
    // An encrypted store (flag 1) with an encrypted account list, and a vault with p1's entry.
    await AsyncStorage.setItem(FLAGS_KEY, '1');
    await SecureStorage.initialize(CREDENTIAL);
    await storeAccounts([account('p1', true)]);
    await storeBiometricPassword('p1', 'pw-1');
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(await AsyncStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).not.toContain('p1');
    native.setEnrollmentBoundCredential.mockClear();
    native.removeEnrollmentBoundCredential.mockClear();
  });

  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  const expectAccountsReadable = async () =>
    expect((await readStoredAccountList()).map(a => a.accountHash)).toEqual(['p1']);

  it('a null flags read during the clear: retryable, flags and vault unchanged, accounts still readable', async () => {
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    const key = phone.key;
    await withNullReads([FLAGS_KEY], () =>
      expect(SecureStorage.clearBiometricVaultAtomic()).rejects.toMatchObject({code: READ}),
    );
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    expect(phone.key).toBe(key);
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    SecureStorage.flags = new BigNumber(0); // a restart: the flags are read again
    await expectAccountsReadable();
    expect(await SecureStorage.getPasswordFromBiometricVault('p1')).toBe('pw-1');
  });

  it('a null flags read reached through clearBiometricVaultIfUnused (no profile with Face ID on) changes nothing', async () => {
    await storeAccounts([account('p1', false)]);
    // The list itself cannot be read then (no encryption flag read): nothing is cleared.
    await withNullReads([FLAGS_KEY], () => expect(clearBiometricVaultIfUnused()).resolves.toBe(false));
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(await AsyncStorage.getItem(VAULT_KEY)).not.toBeNull();
    await expectAccountsReadable();
  });

  it('a successful flags read: the clear changes only the vault bit', async () => {
    await SecureStorage.clearBiometricVaultAtomic();
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('1');
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();
    await expectAccountsReadable();

    // Every other bit stays, also one this version does not know.
    await AsyncStorage.setItem(FLAGS_KEY, '7');
    await AsyncStorage.setItem(VAULT_KEY, 'stale');
    await SecureStorage.clearBiometricVaultAtomic();
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('5');
  });

  it('a null flags read in the vault write: retryable, nothing written, the encryption flag kept', async () => {
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    await withNullReads([FLAGS_KEY], () =>
      expect(SecureStorage.storePasswordInBiometricVaultAtomic('p1', 'pw-new')).rejects.toMatchObject({code: READ}),
    );
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    SecureStorage.flags = new BigNumber(0);
    await expectAccountsReadable();
  });

  it('a null flags read after an invalidated key: retryable, vault and flags kept', async () => {
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    await withNullReads([FLAGS_KEY], () =>
      expect(SecureStorage.invalidateCurrentSetBiometricVault()).rejects.toMatchObject({code: READ}),
    );
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    SecureStorage.flags = new BigNumber(0);
    await expectAccountsReadable();
  });

  it('KEY_ONLY, the vault flag set, the vault read null and another profile expecting: refused, nothing deleted', async () => {
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    const {key, credential} = phone;
    phone.statusEmpty = true; // KEY_ONLY
    await withNullReads([VAULT_KEY], async () => {
      await expect(storeBiometricPassword('p2', 'pw-2')).rejects.toMatchObject({code: READ});
      await expect(prepareBiometricPasswordStore({title: 'Turn on'})).resolves.toEqual({
        result: BIOMETRIC_CHECK.FAILED,
        handle: null,
      });
    });
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    expect(phone.key).toBe(key);
    expect(phone.credential).toBe(credential);
    expect(native.setEnrollmentBoundCredential).not.toHaveBeenCalled();
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    // The read works again: p1's entry is there.
    phone.statusEmpty = false;
    expect(await SecureStorage.getPasswordFromBiometricVault('p1')).toBe('pw-1');
  });

  it('the same with a confirmed list where no other profile expects an entry: the vault is replaced', async () => {
    await storeAccounts([account('p1', false)]);
    phone.statusEmpty = true;
    await withNullReads([VAULT_KEY], () => storeBiometricPassword('p2', 'pw-2'), {getItemOnly: true});
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
    expect(await AsyncStorage.getItem(FLAGS_KEY)).toBe('3');
    await expectAccountsReadable();
  });
});
