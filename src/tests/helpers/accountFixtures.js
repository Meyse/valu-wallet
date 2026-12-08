// Fixtures of the account switcher tests. Obvious test values only: no real phrase, key or address.
import AsyncStorage from '@react-native-async-storage/async-storage';
import Keychain from 'react-native-keychain';
import RNFS from 'react-native-fs';
import {
  PERSONAL_DATA_STORAGE_INTERNAL_KEY,
  SERVICE_STORAGE_INTERNAL_KEY,
  USER_DATA_STORAGE_INTERNAL_KEY,
} from '../../../env/index';
import {storeUser} from '../../utils/asyncStore/authDataStorage';
import {SecureStorage} from '../../utils/keychain/secureStore';
import {decryptkey, encryptkey} from '../../utils/seedCrypt';
import {hashAccountId} from '../../utils/crypto/hash';
import {initSession} from '../../utils/auth/authBox';
import store from '../../store';
import {
  authenticateUser,
  setAccounts,
  signIntoAuthenticatedAccount,
  signOut,
} from '../../actions/actionCreators';

export const P1 = 'fixture-password-one';
export const P2 = 'fixture-password-two';
export const Q = 'fixture-password-of-old-ui';
export const seedOf = name => `fixture seed of ${name}`;
export const personalOf = name => JSON.stringify({note: `personal of ${name}`});
export const serviceOf = name => JSON.stringify({token: `service of ${name}`});
export const hashOf = hashAccountId;

// The session credential lives in the Keychain: an in-memory Keychain for these tests.
export function installMemoryKeychain() {
  const items = new Map();
  Keychain.setInternetCredentials.mockImplementation(async (key, username, password) => {
    items.set(key, password);
    return true;
  });
  Keychain.getInternetCredentials.mockImplementation(async key =>
    items.has(key) ? {username: 'app', password: items.get(key)} : false,
  );
  Keychain.resetInternetCredentials.mockImplementation(async key => {
    items.delete(key);
    return true;
  });
  return items;
}

// The attestation file lives in react-native-fs: an in-memory file system for these tests.
export function installMemoryFiles() {
  const files = new Map();
  const missing = () => Object.assign(new Error('ENOENT: no such file'), {code: 'ENOENT'});
  RNFS.readFile.mockImplementation(async path => {
    if (!files.has(path)) throw missing();
    return files.get(path);
  });
  RNFS.writeFile.mockImplementation(async (path, data) => {
    files.set(path, data);
  });
  RNFS.moveFile.mockImplementation(async (from, to) => {
    if (!files.has(from)) throw missing();
    files.set(to, files.get(from));
    files.delete(from);
  });
  RNFS.unlink.mockImplementation(async path => {
    if (!files.has(path)) throw missing();
    files.delete(path);
  });
  return files;
}

// accounts: [{name, password, biometry}] in list order. Each gets personal and service data
// encrypted with its password.
export async function seedAccounts(accounts) {
  await AsyncStorage.clear();
  installMemoryKeychain();
  installMemoryFiles();
  const personal = {};
  const service = {};
  for (const {name, password, biometry = false} of accounts) {
    await storeUser({userName: name, password, seeds: {electrum: seedOf(name)}, biometry}, []);
    personal[hashOf(name)] = {note: await encryptkey(password, personalOf(name))};
    service[hashOf(name)] = {token: await encryptkey(password, serviceOf(name))};
  }
  await SecureStorage.setItem(PERSONAL_DATA_STORAGE_INTERNAL_KEY, JSON.stringify(personal));
  await SecureStorage.setItem(SERVICE_STORAGE_INTERNAL_KEY, JSON.stringify(service));
}

export const storedUsers = async () =>
  JSON.parse(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).users;

export const userNamed = async name => (await storedUsers()).find(u => u.id === name);

// Which of the passwords opens every record of the account (keys, personal, service), or null.
export async function passwordOfAccount(name, candidates = [P1, P2, Q]) {
  const user = await userNamed(name);
  const personal = JSON.parse(await SecureStorage.getItem(PERSONAL_DATA_STORAGE_INTERNAL_KEY));
  const service = JSON.parse(await SecureStorage.getItem(SERVICE_STORAGE_INTERNAL_KEY));
  for (const password of candidates) {
    if (
      decryptkey(password, user.encryptedKeys.electrum) === seedOf(name) &&
      decryptkey(password, personal[hashOf(name)].note) === personalOf(name) &&
      decryptkey(password, service[hashOf(name)].token) === serviceOf(name)
    ) {
      return password;
    }
  }
  return null;
}

// The store as after an unlock of `name` with `password`.
export async function signInAs(name, password) {
  store.dispatch(signOut());
  const users = await storedUsers();
  store.dispatch(setAccounts(users));
  const account = users.find(u => u.id === name);
  const sessionKey = await initSession(password);
  store.dispatch(authenticateUser({...account, keys: {}, seeds: account.encryptedKeys}, sessionKey));
  store.dispatch(signIntoAuthenticatedAccount());
  return account;
}

// The account loader at its boundary (network, chains, native): checks the password like
// validateLogin, then signs the account in as initializeAccountData does.
export const fakeAccountLoader = () =>
  jest.fn(async (account, password) => {
    if (decryptkey(password, account.encryptedKeys.electrum) !== seedOf(account.id)) {
      throw new Error(`Failed to validate and initialize account "${account.id}"`);
    }
    const sessionKey = await initSession(password);
    store.dispatch(authenticateUser({...account, keys: {}, seeds: account.encryptedKeys}, sessionKey));
    store.dispatch(signIntoAuthenticatedAccount());
  });

export {store};
