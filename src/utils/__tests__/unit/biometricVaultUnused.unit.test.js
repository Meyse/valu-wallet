// Android vault: no fingerprint lock-out once no profile uses it. Removing the last profile with
// Face ID on, or turning Face ID off for every profile, clears the vault, its flag and its key, so a
// new profile can turn it on. A stored list with no profiles is known (a stale vault may be
// replaced); a record that reads null is not (it still refuses). A crash between the rollback steps
// of a failed write leaves a state that the next write takes. Storage is the AsyncStorage mock; only
// the native module (VerusBiometricEnrollment) is a small fake, as in biometricTransientRead.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {NativeModules, Platform} from 'react-native';
import {BigNumber} from 'verus-typescript-primitives';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env';
import {BIOMETRIC_CHECK} from '../../keychain/biometricCheck';
import {
  getUnlockBiometricPassword,
  prepareBiometricPasswordStore,
  removeBiometricPassword,
  storeBiometricPassword,
} from '../../keychain/biometrics';
import {SecureStorage} from '../../keychain/secureStore';
import {readStoredAccounts, setBiometryForAccounts} from '../../asyncStore/authDataStorage';
import {removeLockedAccount, setFaceIdForAllAccounts} from '../../../redesign/accounts/accountActions';

const VAULT_KEY = 'biometricVaultEnrollmentBoundV2';
const FLAGS_KEY = 'secureStoreFlags';
const READ = 'E_BIOMETRIC_ENROLLMENT_KEY_READ';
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
  if (phone.credential == null) throw nativeError(READ);
  phone.prompts++;
  return phone.credential;
};
const resetNative = () => {
  nextKey = 1;
  phone = {key: null, credential: null, statusEmpty: false, held: null, prompts: 0};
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
    if (held == null || held !== phone.credential) throw nativeError('E_BIOMETRIC_AUTHORIZATION_INVALID');
    return held;
  });
  native.releaseAuthorizedEnrollmentBoundCredential.mockImplementation(async () => {
    phone.held = null;
    return true;
  });
};

const account = (accountHash, biometry, extra = {}) => ({
  id: accountHash,
  accountHash,
  encryptedKeys: {electrum: 'encrypted'},
  biometry,
  ...extra,
});
const storeAccounts = users => AsyncStorage.setItem(USER_DATA_STORAGE_INTERNAL_KEY, JSON.stringify({users}));
const vaultFlagSet = async () =>
  !!new BigNumber((await AsyncStorage.getItem(FLAGS_KEY)) || 0).and(new BigNumber(2)).toNumber();

const fakeStore = authentication => ({getState: () => ({authentication}), dispatch: jest.fn()});

describe('Android vault: nothing left to protect never locks out the next profile', () => {
  const originalPlatform = Platform.OS;

  beforeEach(async () => {
    Platform.OS = 'android';
    await AsyncStorage.clear();
    // An initialized store always has its flags (secureStore writes only from flags it read).
    await AsyncStorage.setItem('secureStoreFlags', '0');
    SecureStorage.flags = new BigNumber(0);
    SecureStorage.mutationCoordinator.queue = Promise.resolve();
    resetNative();
    // The only profile has Face ID on: its entry is in the vault.
    await storeBiometricPassword('p1', 'pw-1');
    await storeAccounts([account('p1', true, {deviceLock: true})]);
    expect(await AsyncStorage.getItem(VAULT_KEY)).not.toBeNull();
    expect(await vaultFlagSet()).toBe(true);
  });

  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  const expectCleared = async () => {
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();
    expect(await vaultFlagSet()).toBe(false);
    expect(phone.key).toBeNull();
  };

  it('removing the last profile with Face ID on clears the vault, flag and key; a new profile turns it on', async () => {
    const d = {
      store: fakeStore({signedIn: false, accounts: []}),
      deleteUser: jest.fn(async () => {
        await storeAccounts([]);
        return [];
      }),
      clearBackupRecord: jest.fn(async () => {}),
      removeWelcome: jest.fn(async () => {}),
      clearAccountLeftovers: jest.fn(async () => {}),
      removeDeviceLockSecret: jest.fn(async () => {}),
    };
    await expect(removeLockedAccount({accountHash: 'p1', deps: d})).resolves.toEqual([]);
    await expectCleared();

    // The first new profile: "Turn on" and its write (the onboarding, one prompt).
    const {result, handle} = await prepareBiometricPasswordStore({title: 'Turn on'});
    expect(result).toBe(BIOMETRIC_CHECK.OK);
    await storeBiometricPassword('p2', 'pw-2', {vaultHandle: handle});
    await storeAccounts([account('p2', true)]);
    await expect(getUnlockBiometricPassword('p2', 'Unlock', {sharedFirst: false})).resolves.toEqual({
      password: 'pw-2',
      shared: false,
    });
  });

  it('a removal that leaves a profile with Face ID on removes only the entry of the removed one', async () => {
    await storeBiometricPassword('p2', 'pw-2');
    await storeAccounts([account('p1', true, {deviceLock: true}), account('p2', true)]);
    const key = phone.key;
    const d = {
      store: fakeStore({signedIn: false, accounts: []}),
      deleteUser: jest.fn(async () => {
        await storeAccounts([account('p2', true)]);
        return [account('p2', true)];
      }),
      clearBackupRecord: jest.fn(async () => {}),
      removeWelcome: jest.fn(async () => {}),
      clearAccountLeftovers: jest.fn(async () => {}),
      removeDeviceLockSecret: jest.fn(async () => {}),
    };
    await removeLockedAccount({accountHash: 'p1', deps: d});
    expect(phone.key).toBe(key);
    expect(await vaultFlagSet()).toBe(true);
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
    await expect(SecureStorage.getPasswordFromBiometricVault('p1')).rejects.toBeTruthy();
  });

  it('a stored list with no profiles and a stale vault (KEY_ONLY): "Turn on" and the write replace it', async () => {
    await storeAccounts([]);
    phone.statusEmpty = true;
    const {result, handle} = await prepareBiometricPasswordStore({title: 'Turn on'});
    expect(result).toBe(BIOMETRIC_CHECK.OK);
    await storeBiometricPassword('p2', 'pw-2', {vaultHandle: handle});
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
    // The stale entry is gone with the old vault.
    await expect(SecureStorage.getPasswordFromBiometricVault('p1')).rejects.toBeTruthy();
  });

  it('a stored list with no profiles and a stale vault (KEY_ONLY): the plain write replaces it', async () => {
    await storeAccounts([]);
    phone.statusEmpty = true;
    await storeBiometricPassword('p2', 'pw-2');
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
  });

  it('an account record that reads null (KEY_ONLY): still refused, nothing changed', async () => {
    await AsyncStorage.removeItem(USER_DATA_STORAGE_INTERNAL_KEY);
    phone.statusEmpty = true;
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    const key = phone.key;
    await expect(storeBiometricPassword('p2', 'pw-2')).rejects.toMatchObject({code: READ});
    await expect(prepareBiometricPasswordStore({title: 'Turn on'})).resolves.toEqual({
      result: BIOMETRIC_CHECK.FAILED,
      handle: null,
    });
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    expect(await vaultFlagSet()).toBe(true);
    expect(phone.key).toBe(key);
    expect(native.removeEnrollmentBoundCredential).not.toHaveBeenCalled();
    // The null list clears nothing on a removal either: only the removed entry goes.
    const {clearBiometricVaultIfUnused} = require('../../keychain/biometrics');
    await expect(clearBiometricVaultIfUnused()).resolves.toBe(false);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
  });

  it('a crash between the rollback steps of a failed first write: the next write recovers', async () => {
    // A key with no vault: the state after the vault was cleared but the key stayed.
    await SecureStorage.clearBiometricVaultAtomic();
    phone.key = 'key-kept';
    phone.credential = 'cred-kept';
    await storeAccounts([account('p2', false)]);
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBeNull();

    // The write's read-back fails (rollback runs), and the process dies at the second rollback step.
    const multiGet = AsyncStorage.multiGet.getMockImplementation();
    const setItem = AsyncStorage.setItem.getMockImplementation();
    const removeItem = AsyncStorage.removeItem.getMockImplementation();
    let rollbackSteps = null;
    const step = impl => (...args) => {
      if (rollbackSteps != null && ++rollbackSteps === 2) return Promise.reject(new Error('process died'));
      return impl(...args);
    };
    AsyncStorage.multiGet.mockImplementation(async (keys, ...rest) => {
      // Only the read-back of the write (vault and flags together).
      if (!(keys.includes(VAULT_KEY) && keys.includes(FLAGS_KEY))) return multiGet(keys, ...rest);
      rollbackSteps = 0;
      return keys.map(key => [key, 'not what was written']);
    });
    AsyncStorage.setItem.mockImplementation(step(setItem));
    AsyncStorage.removeItem.mockImplementation(step(removeItem));
    try {
      await expect(storeBiometricPassword('p2', 'pw-2')).rejects.toThrow('process died');
    } finally {
      AsyncStorage.multiGet.mockImplementation(multiGet);
      AsyncStorage.setItem.mockImplementation(setItem);
      AsyncStorage.removeItem.mockImplementation(removeItem);
    }
    // A restart: the in-memory flags are read again.
    SecureStorage.flags = new BigNumber(0);
    expect(await vaultFlagSet()).toBe(false);

    await storeBiometricPassword('p2', 'pw-2');
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
    expect(await vaultFlagSet()).toBe(true);
  });

  it('a crash in a clear (flag cleared, vault still there) and then "Turn on": the write takes the vault', async () => {
    await storeAccounts([]);
    const removeItem = AsyncStorage.removeItem.getMockImplementation();
    AsyncStorage.removeItem.mockImplementation(key =>
      key === VAULT_KEY ? Promise.reject(new Error('process died')) : removeItem(key),
    );
    try {
      await expect(SecureStorage.clearBiometricVaultAtomic()).rejects.toThrow('process died');
    } finally {
      AsyncStorage.removeItem.mockImplementation(removeItem);
    }
    expect(await vaultFlagSet()).toBe(false);
    await storeBiometricPassword('p2', 'pw-2');
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
  });

  it('a stale stored-vault flag with no vault and no usable key: the next write clears the flag and writes', async () => {
    await AsyncStorage.removeItem(VAULT_KEY);
    phone.key = null;
    phone.credential = null;
    await storeAccounts([account('p2', false)]);
    expect(await vaultFlagSet()).toBe(true);
    await storeBiometricPassword('p2', 'pw-2');
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
  });

  it('turning Face ID off on the last profile with it on clears the vault, flag and key', async () => {
    await storeAccounts([account('p1', true)]);
    const d = {store: fakeStore({signedIn: true, activeAccount: {accountHash: 'p1'}}), setBiometryForAccounts};
    await setFaceIdForAllAccounts(false, {deps: d});
    expect((await readStoredAccounts()).map(a => a.biometry)).toEqual([false]);
    await expectCleared();

    // And Face ID on again works (one new key, one vault).
    phone.statusEmpty = false;
    await storeBiometricPassword('valu.accounts.shared', 'pw-1');
    expect(await SecureStorage.getPasswordFromBiometricVault('valu.accounts.shared')).toBe('pw-1');
  });

  it('turning Face ID off when the list does not hold the open profile: nothing cleared', async () => {
    await storeAccounts([account('other', true)]);
    const vault = await AsyncStorage.getItem(VAULT_KEY);
    const d = {store: fakeStore({signedIn: true, activeAccount: {accountHash: 'p1'}}), setBiometryForAccounts};
    await setFaceIdForAllAccounts(false, {deps: d});
    expect(await AsyncStorage.getItem(VAULT_KEY)).toBe(vault);
    expect(await vaultFlagSet()).toBe(true);
    expect(phone.key).not.toBeNull();
  });

  it('the old path still works: a removal with no list change removes only the entry', async () => {
    await storeBiometricPassword('p2', 'pw-2');
    await removeBiometricPassword('p1');
    expect(await SecureStorage.getPasswordFromBiometricVault('p2')).toBe('pw-2');
  });
});
