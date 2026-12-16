// "Remove from this phone" on the restore screen (QA round 1, Max 2026-12-16): removes exactly the
// one locked phone lock account that the phone can no longer open, with its own records, and never
// another account. A failed delete changes nothing and says so. Real storage and store.
jest.setTimeout(60000);

import {
  P1,
  hashOf,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {setAccounts, signOut} from '../../../actions/actionCreators';
import {PERSONAL_DATA_STORAGE_INTERNAL_KEY, SERVICE_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {deleteUser, updateUsers} from '../../../utils/asyncStore/authDataStorage';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {removeLockedAccount, unlockWithPassword, walletOpensWith} from '../accountActions';
import {setDeeplinkData} from '../../../actions/actions/deeplink/creators/deeplink';

const SECRET = Buffer.alloc(32, 1).toString('base64');

const deps = (extra = {}) => ({
  deleteUser: jest.fn((hash, options) => deleteUser(hash, options)),
  clearBackupRecord: jest.fn(async () => {}),
  removeWelcome: jest.fn(async () => {}),
  clearAccountLeftovers: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  removeDeviceLockSecret: jest.fn(async () => {}),
  ...extra,
});

// Dead (phone lock, secret gone) plus the given others; the wallet locked.
const setup = async others => {
  await seedAccounts([{name: 'Dead', password: SECRET}, ...others]);
  await updateUsers(users =>
    users.map(user =>
      user.id === 'Dead' || others.find(o => o.name === user.id)?.deviceLock ? {...user, deviceLock: true} : user,
    ),
  );
  store.dispatch(signOut());
  store.dispatch(setAccounts(await storedUsers()));
};

const records = async key => JSON.parse(await SecureStorage.getItem(key));

describe('remove a wallet this phone can no longer open', () => {
  it('removes only that account and its records; the other account stays intact and is in the store', async () => {
    await setup([{name: 'Main wallet', password: P1, biometry: true}]);
    const d = deps();
    const left = await removeLockedAccount({accountHash: hashOf('Dead'), deps: d});
    expect(left.map(u => u.id)).toEqual(['Main wallet']);
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet']);
    expect(store.getState().authentication.accounts.map(u => u.id)).toEqual(['Main wallet']);
    expect(Object.keys(await records(PERSONAL_DATA_STORAGE_INTERNAL_KEY))).toEqual([hashOf('Main wallet')]);
    expect(Object.keys(await records(SERVICE_STORAGE_INTERNAL_KEY))).toEqual([hashOf('Main wallet')]);
    // The other account still opens with its own password, every record.
    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    // Its own records, by its own hash only.
    expect(d.clearBackupRecord).toHaveBeenCalledWith(hashOf('Dead'));
    expect(d.removeWelcome).toHaveBeenCalledWith(hashOf('Dead'));
    expect(d.clearAccountLeftovers).toHaveBeenCalledWith(hashOf('Dead'), 'Dead');
    // No other phone lock account: the secret goes.
    expect(d.removeDeviceLockSecret).toHaveBeenCalledTimes(1);
    // Never the Face ID entry of another account.
    expect(d.removeBiometricPassword).not.toHaveBeenCalled();
  });

  it('the last account too: none left (the app shows Welcome)', async () => {
    await setup([]);
    const left = await removeLockedAccount({accountHash: hashOf('Dead'), deps: deps()});
    expect(left).toEqual([]);
    expect(await storedUsers()).toEqual([]);
    expect(store.getState().authentication.accounts).toEqual([]);
  });

  it('keeps the phone lock secret while another phone lock account remains', async () => {
    await setup([{name: 'Daily', password: SECRET, deviceLock: true}]);
    const d = deps();
    await removeLockedAccount({accountHash: hashOf('Dead'), deps: d});
    expect(d.removeDeviceLockSecret).not.toHaveBeenCalled();
    expect((await storedUsers()).map(u => [u.id, u.deviceLock])).toEqual([['Daily', true]]);
  });

  it('a failed delete changes nothing and throws REMOVE_FAILED; no record is cleared', async () => {
    await setup([{name: 'Main wallet', password: P1}]);
    const before = await storedUsers();
    const d = deps({deleteUser: jest.fn(async () => Promise.reject(new Error('disk full')))});
    await expect(removeLockedAccount({accountHash: hashOf('Dead'), deps: d})).rejects.toMatchObject({code: 'REMOVE_FAILED'});
    expect(await storedUsers()).toEqual(before);
    expect(store.getState().authentication.accounts.map(u => u.id)).toEqual(['Dead', 'Main wallet']);
    expect(d.clearBackupRecord).not.toHaveBeenCalled();
    expect(d.clearAccountLeftovers).not.toHaveBeenCalled();
    expect(d.removeDeviceLockSecret).not.toHaveBeenCalled();
  });

  it('a password account is never removed here; nor an unknown one', async () => {
    await setup([{name: 'Main wallet', password: P1}]);
    const d = deps();
    await expect(removeLockedAccount({accountHash: hashOf('Main wallet'), deps: d})).rejects.toMatchObject({code: 'NOT_DEVICE_LOCK'});
    await expect(removeLockedAccount({accountHash: 'nope', deps: d})).rejects.toMatchObject({code: 'ACCOUNT_NOT_FOUND'});
    expect(d.deleteUser).not.toHaveBeenCalled();
    expect((await storedUsers()).length).toBe(2);
  });

  it('never while the wallet is open', async () => {
    await setup([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const d = deps();
    await expect(removeLockedAccount({accountHash: hashOf('Dead'), deps: d})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(d.deleteUser).not.toHaveBeenCalled();
    expect((await storedUsers()).length).toBe(2);
  });

  it('the store list changes only after every cleanup (Welcome never meets a removal still running); a pending deeplink is dropped', async () => {
    await setup([]);
    store.dispatch(setDeeplinkData('req', {x: 1}, null, {p: 1}));
    expect(store.getState().deeplink.id).toBe('req');
    let listAtSecret = null;
    const d = deps({
      removeDeviceLockSecret: jest.fn(async () => {
        listAtSecret = store.getState().authentication.accounts.map(u => u.id);
      }),
    });
    await removeLockedAccount({accountHash: hashOf('Dead'), deps: d});
    expect(listAtSecret).toEqual(['Dead']);
    expect(store.getState().authentication.accounts).toEqual([]);
    expect(store.getState().deeplink.id).toBeNull();
    expect(store.getState().deeplink.passthrough).toBeNull();
  });

  it('an unlock and a removal never overlap', async () => {
    await setup([{name: 'Main wallet', password: P1}]);
    let release;
    const gate = new Promise(r => {
      release = r;
    });
    const d = deps({
      deleteUser: jest.fn(async (hash, options) => {
        await gate;
        return deleteUser(hash, options);
      }),
    });
    const removal = removeLockedAccount({accountHash: hashOf('Dead'), deps: d});
    await expect(unlockWithPassword(hashOf('Dead'), SECRET, {typed: false})).rejects.toMatchObject({code: 'REMOVE_RUNNING'});
    release();
    await removal;
    // And the other way: a removal is refused while an unlock runs.
    let releaseUnlock;
    const slow = new Promise(r => {
      releaseUnlock = r;
    });
    const unlock = unlockWithPassword(hashOf('Main wallet'), P1, {
      deps: {initializeAccountData: jest.fn(async () => slow)},
    }).catch(() => {});
    await expect(removeLockedAccount({accountHash: hashOf('Main wallet'), deps: deps()})).rejects.toMatchObject({code: 'SWITCH_RUNNING'});
    releaseUnlock();
    await unlock;
  });

  it('the remove decision reads only the primary seed: a damaged service key never makes a wallet look lost', async () => {
    await setup([]);
    await updateUsers(users =>
      users.map(user => ({...user, encryptedKeys: {...user.encryptedKeys, broken_service: 'not-a-ciphertext'}})),
    );
    expect(await walletOpensWith(hashOf('Dead'), SECRET)).toBe(true);
    expect(await walletOpensWith(hashOf('Dead'), P1)).toBe(false);
    expect(await walletOpensWith('nope', SECRET)).toBeNull();
  });
});
