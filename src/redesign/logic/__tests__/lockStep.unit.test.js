// "Lock ValuMe" (option B, Max 2026-12-16; Max 2026-12-19: biometrics OR a password, never both):
// the step order of onboarding. On a phone with biometrics where B works, the name step leads to
// "Lock ValuMe"; "Use Face ID" there goes on to the Valu ID step (create) or Creating (import), with
// no Create password and no Use Face ID step, and no password link. A phone without biometrics has
// no Lock step: Create password only. A phone with biometrics where B cannot work keeps Create
// password, then Use Face ID. Add profile has none of these steps.
jest.mock('../../../utils/keychain/deviceLock', () => ({
  getDeviceLockSupport: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn(async () => [])}));
import {LOCK_STEP_NAME, ROUTES, lockStepShown, nextRoute} from '../steps';
import {
  deviceLockButton,
  deviceLockLead,
  deviceLockWords,
  lockCopy,
  probeDeviceLock,
  secretReplaceable,
} from '../../onboarding/deviceLockProbe';

const walk = (path, opts, from = ROUTES.welcome) => {
  const order = [from];
  let r = from;
  while ((r = nextRoute(path, r, opts))) order.push(r);
  return order;
};

const B = {biometry: true, deviceLock: true};

describe('Lock ValuMe: the Lock step is shown only with biometrics (Max 2026-12-19)', () => {
  it('lockStepShown: phone lock works AND biometrics', () => {
    expect(lockStepShown({supported: true, biometric: true})).toBe(true);
    expect(lockStepShown({supported: true, biometric: false})).toBe(false);
    expect(lockStepShown({supported: false, biometric: true})).toBe(false);
    expect(lockStepShown(null)).toBe(false);
  });

  it('no biometrics: Create password only, no Use Face ID step', () => {
    expect(walk('create', {biometry: false, deviceLock: lockStepShown({supported: true, biometric: false})}).slice(0, 3)).toEqual([
      'Welcome',
      'CreatePassword',
      'CreateValuId',
    ]);
    expect(walk('import', {biometry: false, deviceLock: false}, ROUTES.importPhrase)).toEqual(['ImportPhrase', 'CreatePassword', 'Creating', 'VerifyIdentity']);
  });
});

describe('Lock ValuMe: step order', () => {
  it('B path (create): Lock ValuMe first, then the Valu ID; no password and no Face ID step', () => {
    expect(walk('create', {...B, lockChoice: 'device'})).toEqual([
      'Welcome',
      'LockWallet',
      'CreateValuId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
  });

  it('B path (import): Import wallet, Lock ValuMe, Creating', () => {
    expect(walk('import', {...B, lockChoice: 'device'}, ROUTES.importKey)).toEqual([
      'ImportKey',
      'LockWallet',
      'Creating',
      'VerifyIdentity',
    ]);
  });

  it('password path chosen by the import lane (probe answered late): Create password, then Use Face ID', () => {
    expect(walk('create', {...B, lockChoice: 'password'}, ROUTES.lock)).toEqual([
      'LockWallet',
      'CreatePassword',
      'UseFaceId',
      'CreateValuId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
    expect(nextRoute('import', ROUTES.lock, {...B, lockChoice: 'password'})).toBe('CreatePassword');
    expect(nextRoute('import', ROUTES.password, {...B, lockChoice: 'password'})).toBe('UseFaceId');
    expect(nextRoute('create', ROUTES.password, {...B, biometry: false, lockChoice: 'password'})).toBe('CreateValuId');
  });

  it('Welcome and the import step always lead to the Lock step when B works, also after a password choice and back', () => {
    expect(nextRoute('create', ROUTES.welcome, {...B, lockChoice: null})).toBe('LockWallet');
    expect(nextRoute('create', ROUTES.welcome, {...B, lockChoice: 'password'})).toBe('LockWallet');
    expect(nextRoute('import', ROUTES.importPhrase, {...B, lockChoice: 'device'})).toBe('LockWallet');
  });

  it('a phone without B (no passcode, Android below 11): today\'s order, no Lock step', () => {
    expect(walk('create', {biometry: true, deviceLock: false})).toEqual([
      'Welcome',
      'CreatePassword',
      'UseFaceId',
      'CreateValuId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
    // The defaults are a phone without B: callers that pass no flag keep today's order.
    expect(walk('import', {}, ROUTES.importPhrase)).toEqual(['ImportPhrase', 'CreatePassword', 'UseFaceId', 'Creating', 'VerifyIdentity']);
    expect(walk('import', {biometry: false}, ROUTES.importPhrase)).toEqual(['ImportPhrase', 'CreatePassword', 'Creating', 'VerifyIdentity']);
  });

  it('Add profile: no Lock, password or Face ID step', () => {
    expect(nextRoute('create', ROUTES.welcome, {...B, add: true})).toBe('Creating');
    expect(nextRoute('import', ROUTES.importPhrase, {...B, add: true})).toBe('Creating');
  });

  it('the Lock step is called "Lock ValuMe" (Max 2026-12-16: the lock opens the app, all profiles)', () => {
    expect(LOCK_STEP_NAME).toBe('Lock ValuMe');
  });
});

describe('Lock ValuMe: is it offered on this phone', () => {
  const deps = (support, status = 'missing', stored = []) => ({
    getDeviceLockSupport: jest.fn(async () => support),
    getDeviceLockSecretStatus: jest.fn(async () => status),
    readStoredAccounts: jest.fn(async () => stored),
  });

  it('offered when the phone lock works and no wallet on the phone uses a stored secret', async () => {
    const d = deps({supported: true, reason: null, biometric: true});
    await expect(probeDeviceLock({deps: d})).resolves.toEqual({supported: true, reason: null, biometric: true});
    expect(d.readStoredAccounts).toHaveBeenCalled();
    expect(d.getDeviceLockSecretStatus).not.toHaveBeenCalled();
  });

  it('not offered without a passcode / screen lock or below Android 11 (straight to the password path)', async () => {
    await expect(probeDeviceLock({deps: deps({supported: false, reason: 'no-lock', biometric: false})})).resolves.toMatchObject({supported: false});
    await expect(probeDeviceLock({deps: deps({supported: false, reason: 'os-version', biometric: false})})).resolves.toMatchObject({supported: false});
  });

  it('never writes over a secret that a wallet on this phone still uses (restore path)', async () => {
    const stored = [{accountHash: 'a', deviceLock: true}];
    await expect(probeDeviceLock({deps: deps({supported: true, biometric: true}, 'present', stored)})).resolves.toEqual({
      supported: false,
      reason: 'in-use',
      biometric: false,
    });
    await expect(probeDeviceLock({deps: deps({supported: true, biometric: true}, 'unknown', stored)})).resolves.toMatchObject({supported: false});
    await expect(probeDeviceLock({deps: deps({supported: true, biometric: true}, 'no-lock', stored)})).resolves.toMatchObject({supported: false});
    // The secret is gone for good: a new one may be made.
    await expect(probeDeviceLock({deps: deps({supported: true, biometric: true}, 'missing', stored)})).resolves.toMatchObject({supported: true});
  });

  it('reads the durable list, not the store: an empty store with a phone lock wallet on disk refuses', async () => {
    // A startup that failed before it loaded the accounts leaves the store empty; the probe takes
    // no store list at all, only storage.
    const d = deps({supported: true, biometric: true}, 'present', [{accountHash: 'a', deviceLock: true}]);
    await expect(secretReplaceable({deps: d})).resolves.toBe(false);
    // A list that cannot be read refuses too.
    const broken = {...d, readStoredAccounts: jest.fn(async () => Promise.reject(new Error('busy')))};
    await expect(secretReplaceable({deps: broken})).resolves.toBe(false);
    // Only password accounts on disk: a new secret is fine (it opens nothing else).
    await expect(secretReplaceable({deps: deps(null, 'present', [{accountHash: 'b'}])})).resolves.toBe(true);
  });

  it('a null or undefined account read is never an empty list: refuses, whatever the secret status', async () => {
    for (const read of [null, undefined]) {
      const d = {...deps(null, 'present', []), readStoredAccounts: jest.fn(async () => read)};
      await expect(secretReplaceable({deps: d})).resolves.toBe(false);
      await expect(probeDeviceLock({deps: {...d, getDeviceLockSupport: async () => ({supported: true, biometric: true})}})).resolves.toMatchObject({
        supported: false,
        reason: 'in-use',
      });
    }
  });
});

describe('Lock ValuMe: copy', () => {
  it('iOS with Face ID / Touch ID: the biometry opens it, the passcode is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Face ID', biometry: true}, 'ios')).toEqual({
      button: 'Use Face ID',
      body: 'Your profiles are encrypted on this phone. Face ID opens ValuMe. Your iPhone passcode is the backup. Nothing goes to Valu.',
      icon: 'faceId',
    });
    expect(lockCopy({biometric: true}, {display_name: 'Touch ID', biometry: true}, 'ios').button).toBe('Use Touch ID');
  });

  it('Android with a fingerprint: the fingerprint opens it, the screen lock is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Fingerprint', biometry: true}, 'android')).toEqual({
      button: 'Use fingerprint',
      body: 'Your profiles are encrypted on this phone. Your fingerprint opens ValuMe. Your screen lock is the backup. Nothing goes to Valu.',
      icon: 'fingerprint',
    });
  });

  it('a passcode or screen lock with no biometry: the button names the lock', () => {
    expect(lockCopy({biometric: false}, null, 'ios').button).toBe('Use passcode');
    expect(lockCopy({biometric: false}, null, 'android').button).toBe('Use screen lock');
    expect(lockCopy({biometric: false}, null, 'android').body).toBe(
      'Your profiles are encrypted on this phone. Your screen lock opens ValuMe. Nothing goes to Valu.',
    );
  });
});

describe('Lock ValuMe: unlock words (QA round 1)', () => {
  const words = (support, biometry, os) => deviceLockWords(support, biometry, os);
  it('Android: a strong fingerprint the legacy check calls "no biometry" still names the fingerprint', () => {
    const w = words({biometric: true}, {display_name: 'Fingerprint', biometry: false}, 'android');
    expect(w).toEqual({biometric: 'fingerprint', backup: 'screen lock'});
    expect(deviceLockButton(w)).toBe('Unlock with fingerprint');
    expect(deviceLockLead(w)).toBe('Use your fingerprint or your screen lock');
  });
  it('iOS: Face ID and the passcode', () => {
    const w = words({biometric: true}, {display_name: 'Face ID', biometry: true}, 'ios');
    expect(deviceLockButton(w)).toBe('Unlock with Face ID');
    expect(deviceLockLead(w)).toBe('Use Face ID or your passcode');
  });
  it('no biometric for the lock: the passcode or the screen lock only', () => {
    const ios = words({biometric: false}, {display_name: 'Face ID', biometry: true}, 'ios');
    expect(deviceLockButton(ios)).toBe('Unlock with passcode');
    expect(deviceLockLead(ios)).toBe('Use your passcode');
    const android = words({biometric: false}, {display_name: 'Fingerprint', biometry: false}, 'android');
    expect(deviceLockButton(android)).toBe('Unlock with screen lock');
    expect(deviceLockLead(android)).toBe('Use your screen lock');
  });
});
