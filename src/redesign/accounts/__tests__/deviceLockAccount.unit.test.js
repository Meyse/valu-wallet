// "Lock your wallet" (option B): an account whose password is the phone lock secret. The record
// says so (deviceLock), the secret opens it exactly as a typed password does, "Add a password"
// re-encrypts it and clears the flag in the same journal, and password accounts are unchanged.
// Real storage and store (accountFixtures); the account loader is the fixture fake.
jest.setTimeout(60000);

import {
  P1,
  P2,
  fakeAccountLoader,
  hashOf,
  installMemoryFiles,
  installMemoryKeychain,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  storedUsers,
  userNamed,
} from '../../../tests/helpers/accountFixtures';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {setAccounts, signOut} from '../../../actions/actionCreators';
import {reencryptAccountPassword, storeUser, updateUsers} from '../../../utils/asyncStore/authDataStorage';
import {requestPassword} from '../../../utils/auth/authBox';
import {SHARED_BIOMETRIC_KEY} from '../../../utils/keychain/biometrics';
import {changePasswordForAll, unlockWithPassword} from '../accountActions';

// A wallet secret as the Lock step makes it (32 bytes, Base64). Obvious test value.
const SECRET = Buffer.alloc(32, 1).toString('base64');

const deps = () => ({
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  removeDeviceLockSecret: jest.fn(async () => {}),
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
});

// Main wallet and Daily: phone lock accounts (made with the secret).
const setupB = async () => {
  await seedAccounts([
    {name: 'Main wallet', password: SECRET},
    {name: 'Daily', password: SECRET},
  ]);
  await updateUsers(users => users.map(user => ({...user, deviceLock: true})));
};

const signedOut = async () => {
  store.dispatch(signOut());
  store.dispatch(setAccounts(await storedUsers()));
};

describe('phone lock account record', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    installMemoryKeychain();
    installMemoryFiles();
  });

  it('storeUser writes deviceLock only for a phone lock account; a password account record is as before', async () => {
    await storeUser({userName: 'Locked', password: SECRET, seeds: {electrum: 'fixture seed'}, deviceLock: true}, []);
    await storeUser({userName: 'Typed', password: P1, seeds: {electrum: 'fixture seed'}}, []);
    expect((await userNamed('Locked')).deviceLock).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(await userNamed('Typed'), 'deviceLock')).toBe(false);
    expect((await userNamed('Locked')).biometry).toBe(false);
  });
});

describe('unlock of a phone lock account', () => {
  afterEach(() => jest.restoreAllMocks());

  it('the secret from the system prompt opens it as a password would (typed: false)', async () => {
    await setupB();
    await signedOut();
    const d = deps();
    const record = await unlockWithPassword(hashOf('Main wallet'), SECRET, {typed: false, deps: d});
    expect(record.accountHash).toBe(hashOf('Main wallet'));
    expect(record.deviceLock).toBe(true);
    expect(store.getState().authentication.signedIn).toBe(true);
    // The session password is the secret: Add account and the wallet check use it.
    expect(await requestPassword()).toBe(SECRET);
  });

  it('a secret that does not open it is refused and tries no other account', async () => {
    await setupB();
    await signedOut();
    const d = deps();
    const wrong = Buffer.alloc(32, 2).toString('base64');
    await expect(unlockWithPassword(hashOf('Main wallet'), wrong, {typed: false, deps: d})).rejects.toThrow(/validate/i);
    expect(d.initializeAccountData).toHaveBeenCalledTimes(1);
    expect(store.getState().authentication.signedIn).toBe(false);
  });
});

describe('Add a password (Security, phone lock account)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('re-encrypts every account of the secret with the new password, clears deviceLock, turns Face ID on, and removes the secret', async () => {
    await setupB();
    await signInAs('Main wallet', SECRET);
    const d = deps();

    const result = await changePasswordForAll(SECRET, P2, {deps: d});

    expect(result).toMatchObject({faceId: 'on', opened: ['Main wallet', 'Daily'], kept: []});
    for (const name of ['Main wallet', 'Daily']) {
      expect(await passwordOfAccount(name, [SECRET, P2])).toBe(P2);
      const user = await userNamed(name);
      expect(user.deviceLock).toBeUndefined();
      expect(user.biometry).toBe(true);
    }
    expect(d.storeBiometricPassword).toHaveBeenCalledWith(SHARED_BIOMETRIC_KEY, P2, {
      removeKeys: [hashOf('Main wallet'), hashOf('Daily')],
    });
    expect(d.removeDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(await requestPassword()).toBe(P2);
  });

  it('refuses a value that is not the session secret and changes nothing', async () => {
    await setupB();
    await signInAs('Main wallet', SECRET);
    const d = deps();
    await expect(changePasswordForAll(P1, P2, {deps: d})).rejects.toMatchObject({code: 'INCORRECT_PASSWORD'});
    expect((await userNamed('Main wallet')).deviceLock).toBe(true);
    expect(d.removeDeviceLockSecret).not.toHaveBeenCalled();
  });
});

describe('password accounts are unchanged', () => {
  afterEach(() => jest.restoreAllMocks());

  it('Change password of a password account never touches the phone lock secret', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1, biometry: true}]);
    await signInAs('Main wallet', P1);
    const d = deps();
    await expect(changePasswordForAll(P1, P2, {deps: d})).resolves.toMatchObject({faceId: 'on'});
    expect(d.removeDeviceLockSecret).not.toHaveBeenCalled();
    expect((await userNamed('Main wallet')).deviceLock).toBeUndefined();
  });

  it('an own-password account re-encrypted to the session password takes the phone lock state of the open account', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: SECRET},
      {name: 'Old', password: P1},
    ]);
    await updateUsers(users => users.map(user => (user.id === 'Main wallet' ? {...user, deviceLock: true} : user)));
    await reencryptAccountPassword(hashOf('Old'), P1, SECRET, {passwordOf: hashOf('Main wallet')});
    expect((await userNamed('Old')).deviceLock).toBe(true);
    expect(await passwordOfAccount('Old', [SECRET, P1])).toBe(SECRET);

    await seedAccounts([
      {name: 'Main wallet', password: P2},
      {name: 'Old', password: P1},
    ]);
    await updateUsers(users => users.map(user => (user.id === 'Old' ? {...user, deviceLock: true} : user)));
    await reencryptAccountPassword(hashOf('Old'), P1, P2, {passwordOf: hashOf('Main wallet')});
    expect((await userNamed('Old')).deviceLock).toBeUndefined();
  });
});
