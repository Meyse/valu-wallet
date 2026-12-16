// "Lock your wallet" (option B, Max 2026-12-16): the step order of onboarding. On a phone where B
// works, the name step leads to "Lock your wallet"; "Use Face ID" there goes on to the Valu ID step
// (create) or Creating (import), with no Create password and no Use Face ID step. "Use a password
// instead" goes to Create password, then Use Face ID, as before. A phone where B cannot work keeps
// today's order with no Lock step. Add profile has none of these steps.
jest.mock('../../../utils/keychain/deviceLock', () => ({
  getDeviceLockSupport: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccounts: jest.fn(async () => [])}));
import {LOCK_STEP_NAME, ROUTES, nextRoute, stepListFor} from '../steps';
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

describe('Lock your wallet: step order', () => {
  it('B path (create): name, Lock your wallet, then the Valu ID; no password and no Face ID step', () => {
    expect(walk('create', {...B, lockChoice: 'device'})).toEqual([
      'Welcome',
      'NameProfile',
      'LockWallet',
      'CreateValuId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
  });

  it('B path (import): Import wallet, name, Lock your wallet, Creating', () => {
    expect(walk('import', {...B, lockChoice: 'device'}, ROUTES.importKey)).toEqual([
      'ImportKey',
      'NameProfile',
      'LockWallet',
      'Creating',
      'VerifyIdentity',
    ]);
  });

  it('password path: the link on the Lock step leads to Create password, then Use Face ID (unchanged)', () => {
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

  it('the name step always leads to the Lock step when B works, also after a password choice and back', () => {
    expect(nextRoute('create', ROUTES.name, {...B, lockChoice: null})).toBe('LockWallet');
    expect(nextRoute('create', ROUTES.name, {...B, lockChoice: 'password'})).toBe('LockWallet');
    expect(nextRoute('import', ROUTES.name, {...B, lockChoice: 'device'})).toBe('LockWallet');
  });

  it('a phone without B (no passcode, Android below 11): today\'s order, no Lock step', () => {
    expect(walk('create', {biometry: true, deviceLock: false})).toEqual([
      'Welcome',
      'NameProfile',
      'CreatePassword',
      'UseFaceId',
      'CreateValuId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
    // The defaults are a phone without B: callers that pass no flag keep today's order.
    expect(walk('import', {}, ROUTES.importPhrase)).toEqual(['ImportPhrase', 'NameProfile', 'CreatePassword', 'UseFaceId', 'Creating', 'VerifyIdentity']);
    expect(walk('import', {biometry: false}, ROUTES.importPhrase)).toEqual(['ImportPhrase', 'NameProfile', 'CreatePassword', 'Creating', 'VerifyIdentity']);
  });

  it('Add profile: no Lock, password or Face ID step', () => {
    expect(nextRoute('create', ROUTES.name, {...B, add: true})).toBe('Creating');
    expect(stepListFor('create', ROUTES.name, {...B, add: true})).toEqual({done: [], current: 'Name your profile', next: []});
  });

  it('step list: "Lock your wallet" in place of Create password and Use Face ID, until the password link', () => {
    expect(stepListFor('create', ROUTES.lock, {...B, lockChoice: 'device'})).toEqual({
      done: ['Name your profile'],
      current: LOCK_STEP_NAME,
      next: ['Create your Valu ID', 'Verify your identity', 'Customize your profile'],
    });
    expect(stepListFor('import', ROUTES.name, B).next).toEqual([LOCK_STEP_NAME, 'Verify your identity']);
    expect(stepListFor('create', ROUTES.password, {...B, lockChoice: 'password', bioName: 'Touch ID'})).toEqual({
      done: ['Name your profile'],
      current: 'Create password',
      next: ['Use Touch ID', 'Create your Valu ID', 'Verify your identity', 'Customize your profile'],
    });
    // No B: as before.
    expect(stepListFor('create', ROUTES.name, {biometry: true}).next).toEqual([
      'Create password',
      'Use Face ID',
      'Create your Valu ID',
      'Verify your identity',
      'Customize your profile',
    ]);
  });
});

describe('Lock your wallet: is it offered on this phone', () => {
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
});

describe('Lock your wallet: copy', () => {
  it('iOS with Face ID / Touch ID: the biometry opens it, the passcode is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Face ID', biometry: true}, 'ios')).toEqual({
      button: 'Use Face ID',
      body: 'Your wallet is encrypted on this phone. Face ID opens it. Your iPhone passcode is the backup. Nothing goes to Valu.',
      icon: 'faceId',
    });
    expect(lockCopy({biometric: true}, {display_name: 'Touch ID', biometry: true}, 'ios').button).toBe('Use Touch ID');
  });

  it('Android with a fingerprint: the fingerprint opens it, the screen lock is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Fingerprint', biometry: true}, 'android')).toEqual({
      button: 'Use fingerprint',
      body: 'Your wallet is encrypted on this phone. Your fingerprint opens it. Your screen lock is the backup. Nothing goes to Valu.',
      icon: 'fingerprint',
    });
  });

  it('a passcode or screen lock with no biometry: the button names the lock', () => {
    expect(lockCopy({biometric: false}, null, 'ios').button).toBe('Use passcode');
    expect(lockCopy({biometric: false}, null, 'android').button).toBe('Use screen lock');
    expect(lockCopy({biometric: false}, null, 'android').body).toBe(
      'Your wallet is encrypted on this phone. Your screen lock opens it. Nothing goes to Valu.',
    );
  });
});

describe('Lock your wallet: unlock words (QA round 1)', () => {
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
