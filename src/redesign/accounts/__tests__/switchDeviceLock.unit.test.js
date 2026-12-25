// Android re-check round 2, finding 1 (mixed setup): an account from the old wallet UI with its own
// password is open, and the user picks a phone lock account ("Lock your wallet", option B) in Select
// profile. That account has no password: the switch uses the system prompt (its secret) and never
// the "Enter the password of <name>" sheet. A cancel (or a prompt that timed out) leaves the open
// account open, with no error. The reverse direction still asks the old account's own password.
// Real storage and store (accountFixtures); the account loader and the system prompt are mocked.
jest.setTimeout(60000);

import {
  P1,
  Q,
  fakeAccountLoader,
  hashOf,
  passwordOfAccount,
  seedAccounts,
  signInAs,
  store,
  userNamed,
} from '../../../tests/helpers/accountFixtures';
import {updateUsers} from '../../../utils/asyncStore/authDataStorage';
import {requestPassword} from '../../../utils/auth/authBox';
import {SecureStorage} from '../../../utils/keychain/secureStore';
import {USER_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {DEVICE_LOCK_SWITCH_PROMPT, switchAccount} from '../accountActions';
import {otherPasswordBody, problemBody, switchProblemOf} from '../accountList';

// A wallet secret as the Lock step makes it (32 bytes, Base64). Obvious test values.
const SECRET = Buffer.alloc(32, 1).toString('base64');
const OTHER_SECRET = Buffer.alloc(32, 2).toString('base64');
const deviceLockError = (code, causeCode = null) => Object.assign(new Error('x'), {code, causeCode});

const makeDeps = (extra = {}) => ({
  initializeAccountData: fakeAccountLoader(),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
  storeBiometricPassword: jest.fn(async () => {}),
  removeBiometricPassword: jest.fn(async () => {}),
  readDeviceLockSecret: jest.fn(async () => SECRET),
  ...extra,
});

const openHash = () => store.getState().authentication.activeAccount?.accountHash;

// Old: made in the old wallet UI, own password Q. Locked: a phone lock account (the secret).
const mixed = async open => {
  await seedAccounts([
    {name: 'Old', password: Q, biometry: true},
    {name: 'Locked', password: SECRET},
  ]);
  await updateUsers(users => users.map(user => (user.id === 'Locked' ? {...user, deviceLock: true} : user)));
  await signInAs(open, open === 'Old' ? Q : SECRET);
};

describe('switch to a phone lock account from an own-password account', () => {
  it('uses the system prompt, never the password sheet, and opens it with its secret', async () => {
    await mixed('Old');
    const deps = makeDeps();
    const askPassword = jest.fn(async () => null);
    const before = await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY);

    await expect(switchAccount(hashOf('Locked'), {askPassword, deps})).resolves.toBe('switched');

    expect(askPassword).not.toHaveBeenCalled();
    expect(deps.readDeviceLockSecret).toHaveBeenCalledTimes(1);
    expect(deps.readDeviceLockSecret).toHaveBeenCalledWith(DEVICE_LOCK_SWITCH_PROMPT);
    expect(openHash()).toBe(hashOf('Locked'));
    // The session key is now the secret, as after an unlock of that account.
    expect(await requestPassword()).toBe(SECRET);
    // Nothing re-encrypted: both accounts keep their key and their kind.
    expect(await SecureStorage.getItem(USER_DATA_STORAGE_INTERNAL_KEY)).toBe(before);
    expect(await passwordOfAccount('Old')).toBe(Q);
    expect(await passwordOfAccount('Locked', [SECRET, Q])).toBe(SECRET);
    expect((await userNamed('Locked')).deviceLock).toBe(true);
  });

  it('a cancel leaves the user on the open account, with no error and nothing closed', async () => {
    await mixed('Old');
    const deps = makeDeps({readDeviceLockSecret: jest.fn(async () => {
      throw deviceLockError('DEVICE_LOCK_CANCELLED', 'E_BIOMETRIC_AUTH_CANCELLED');
    })});

    await expect(switchAccount(hashOf('Locked'), {askPassword: jest.fn(), deps})).resolves.toBe('cancelled');

    expect(openHash()).toBe(hashOf('Old'));
    expect(store.getState().authentication.signedIn).toBe(true);
    expect(await requestPassword()).toBe(Q);
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
    expect(deps.initializeAccountData).not.toHaveBeenCalled();
  });

  it('a prompt the Android watchdog closed (left open) is a cancel too', async () => {
    await mixed('Old');
    const deps = makeDeps({readDeviceLockSecret: jest.fn(async () => {
      throw deviceLockError('DEVICE_LOCK_FAILED', 'E_BIOMETRIC_AUTH_TIMEOUT');
    })});

    await expect(switchAccount(hashOf('Locked'), {deps})).resolves.toBe('cancelled');
    expect(openHash()).toBe(hashOf('Old'));
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
  });

  it('a secret that is gone, or one that does not open it: DEVICE_LOCK_MISSING, the open account stays open', async () => {
    await mixed('Old');
    for (const readDeviceLockSecret of [
      jest.fn(async () => {
        throw deviceLockError('DEVICE_LOCK_MISSING', 'E_DEVICE_LOCK_KEY_PERMANENTLY_INVALIDATED');
      }),
      jest.fn(async () => OTHER_SECRET),
    ]) {
      const deps = makeDeps({readDeviceLockSecret});
      await expect(switchAccount(hashOf('Locked'), {deps})).rejects.toMatchObject({code: 'DEVICE_LOCK_MISSING'});
      expect(openHash()).toBe(hashOf('Old'));
      expect(store.getState().authentication.signedIn).toBe(true);
      expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
    }
  });

  it('Codex round 2: a secret that opens the wallet but not a damaged other record is a retry, never the restore path', async () => {
    await mixed('Old');
    // Its primary seed opens with the secret; a second stored key is damaged.
    await updateUsers(users =>
      users.map(user =>
        user.id === 'Locked' ? {...user, encryptedKeys: {...user.encryptedKeys, other: 'damaged key'}} : user,
      ),
    );
    const deps = makeDeps();
    await expect(switchAccount(hashOf('Locked'), {deps})).rejects.toMatchObject({code: 'DEVICE_LOCK_FAILED'});
    expect(openHash()).toBe(hashOf('Old'));
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
  });

  it('Codex round 2: an Android prompt slot still busy, or no screen lock now, is said (not a silent cancel)', async () => {
    await mixed('Old');
    for (const [error, code] of [
      [deviceLockError('DEVICE_LOCK_CANCELLED', 'E_BIOMETRIC_AUTH_IN_PROGRESS'), 'DEVICE_LOCK_BUSY'],
      [deviceLockError('DEVICE_LOCK_NO_LOCK', 'E_DEVICE_LOCK_NO_LOCK'), 'DEVICE_LOCK_NO_LOCK'],
    ]) {
      const deps = makeDeps({readDeviceLockSecret: jest.fn(async () => {
        throw error;
      })});
      await expect(switchAccount(hashOf('Locked'), {deps})).rejects.toMatchObject({code});
      expect(openHash()).toBe(hashOf('Old'));
      expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
    }
  });

  it('the problem sheet names each phone lock problem; any other error is the general one', () => {
    expect(problemBody(switchProblemOf({code: 'DEVICE_LOCK_MISSING'}))).toBe(
      'This phone can no longer open this profile. Restore it from your backup.',
    );
    expect(problemBody(switchProblemOf({code: 'DEVICE_LOCK_NO_LOCK'}), 'ios')).toBe(
      'This phone has no passcode now, so it cannot open this profile. Set a passcode and try again.',
    );
    expect(problemBody(switchProblemOf({code: 'DEVICE_LOCK_NO_LOCK'}), 'android')).toBe(
      'This phone has no screen lock now, so it cannot open this profile. Set a screen lock and try again.',
    );
    expect(problemBody(switchProblemOf({code: 'DEVICE_LOCK_BUSY'}))).toBe(
      'The phone lock is busy. Wait a moment and try again.',
    );
    expect(problemBody(switchProblemOf({code: 'DEVICE_LOCK_FAILED'}))).toBe('Something went wrong. Try again.');
    expect(problemBody(switchProblemOf(new Error('x')))).toBe('Something went wrong. Try again.');
  });

  it('any other prompt failure: DEVICE_LOCK_FAILED, the open account stays open', async () => {
    await mixed('Old');
    const deps = makeDeps({readDeviceLockSecret: jest.fn(async () => {
      throw deviceLockError('DEVICE_LOCK_FAILED', 'E_BIOMETRIC_AUTH_RETRYABLE');
    })});
    await expect(switchAccount(hashOf('Locked'), {deps})).rejects.toMatchObject({code: 'DEVICE_LOCK_FAILED'});
    expect(openHash()).toBe(hashOf('Old'));
    expect(deps.clearActiveAccountLifecycles).not.toHaveBeenCalled();
  });

  it('opens nothing when the wallet locked while the prompt was open', async () => {
    await mixed('Old');
    const deps = makeDeps({readDeviceLockSecret: jest.fn(async () => {
      store.dispatch({type: 'SIGN_OUT'});
      return SECRET;
    })});
    await expect(switchAccount(hashOf('Locked'), {deps})).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(deps.initializeAccountData).not.toHaveBeenCalled();
  });

  it('a password account the session opens needs no prompt (unchanged)', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Daily', password: P1},
    ]);
    await signInAs('Main wallet', P1);
    const deps = makeDeps();
    await expect(switchAccount(hashOf('Daily'), {deps})).resolves.toBe('switched');
    expect(deps.readDeviceLockSecret).not.toHaveBeenCalled();
  });
});

describe('switch from a phone lock account to an own-password account (reverse)', () => {
  it('asks that account its own password (it has one), never the prompt; the phone lock opens it after that', async () => {
    await mixed('Locked');
    const deps = makeDeps();
    const askPassword = jest.fn(async (account, check) => ((await check(Q)) ? Q : null));

    await expect(switchAccount(hashOf('Old'), {askPassword, deps})).resolves.toBe('switched');

    expect(deps.readDeviceLockSecret).not.toHaveBeenCalled();
    expect(askPassword).toHaveBeenCalledTimes(1);
    expect(askPassword.mock.calls[0][0].id).toBe('Old');
    expect(askPassword.mock.calls[0][2]).toEqual({sessionDeviceLock: true});
    expect(openHash()).toBe(hashOf('Old'));
    expect(await passwordOfAccount('Old', [SECRET, Q])).toBe(SECRET);
    expect((await userNamed('Old')).deviceLock).toBe(true);
  });

  it('a password session tells the sheet so (sessionDeviceLock false)', async () => {
    await seedAccounts([
      {name: 'Main wallet', password: P1},
      {name: 'Old', password: Q},
    ]);
    await signInAs('Main wallet', P1);
    const askPassword = jest.fn(async () => null);
    await expect(switchAccount(hashOf('Old'), {askPassword, deps: makeDeps()})).resolves.toBe('cancelled');
    expect(askPassword.mock.calls[0][2]).toEqual({sessionDeviceLock: false});
  });

  it('the sheet names what opens the profile after the one entry', () => {
    expect(otherPasswordBody(false)).toBe(
      'This profile still has its own password from the old wallet. Enter it once. After that, your Valu Wallet password opens it.',
    );
    expect(otherPasswordBody(true)).toBe(
      'This profile still has its own password from the old wallet. Enter it once. After that, your phone lock opens it.',
    );
  });
});
