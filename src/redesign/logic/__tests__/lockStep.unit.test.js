// "Lock Valu Wallet" (option B, Max 2026-12-16; Max 2026-12-19: biometrics OR a password, never both):
// the step order of onboarding. On a phone with biometrics where B works, the name step leads to
// "Lock Valu Wallet"; "Use Face ID" there goes on to the Valu ID step (create) or Creating (import), with
// no Create password and no Use Face ID step, and no password link. A phone without biometrics has
// no Lock step: Create password only. A phone with biometrics where B cannot work keeps Create
// password, then Use Face ID. Add profile has none of these steps.
jest.mock('../../../utils/keychain/deviceLock', () => ({
  getDeviceLockSupport: jest.fn(),
  getDeviceLockSecretStatus: jest.fn(),
}));
jest.mock('../../../utils/asyncStore/authDataStorage', () => ({readStoredAccountList: jest.fn(async () => [])}));
import {LOCK_STEP_NAME, ROUTES, faceIdStepShown, flowFor, lockStepShown, nextRoute} from '../steps';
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

describe('Lock Valu Wallet: the Lock step is shown only with biometrics (Max 2026-12-19)', () => {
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

describe('Lock Valu Wallet: step order', () => {
  it('B path (create): Lock Valu Wallet first, then the Valu ID; no password and no Face ID step', () => {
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

  it('B path (import): Import wallet, Lock Valu Wallet, Creating', () => {
    expect(walk('import', {...B, lockChoice: 'device'}, ROUTES.importKey)).toEqual([
      'ImportKey',
      'LockWallet',
      'Creating',
      'VerifyIdentity',
    ]);
  });

  it('Welcome and the import step always lead to the Lock step when it is shown', () => {
    expect(nextRoute('create', ROUTES.welcome, {...B, lockChoice: null})).toBe('LockWallet');
    expect(nextRoute('import', ROUTES.importPhrase, {...B, lockChoice: 'device'})).toBe('LockWallet');
    // With the Lock step shown, no lockChoice brings back the password steps (no password link).
    expect(nextRoute('create', ROUTES.lock, {...B, lockChoice: 'password'})).toBe('CreateValuId');
    expect(nextRoute('import', ROUTES.lock, {...B, lockChoice: null})).toBe('Creating');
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

  it('the Lock step is called "Lock Valu Wallet" (Max 2026-12-16: the lock opens the app, all profiles)', () => {
    expect(LOCK_STEP_NAME).toBe('Lock Valu Wallet');
  });
});

describe('Lock Valu Wallet: the probe decides both steps once it answered (review finding 4)', () => {
  it('faceIdStepShown: the probe when it says the phone lock works, else the legacy check', () => {
    expect(faceIdStepShown({supported: true, biometric: false}, true)).toBe(false);
    expect(faceIdStepShown({supported: true, biometric: true}, false)).toBe(true);
    expect(faceIdStepShown({supported: false, biometric: false}, true)).toBe(true);
    expect(faceIdStepShown({supported: false, biometric: false}, false)).toBe(false);
    expect(faceIdStepShown(null, true)).toBe(true);
  });

  it('phone lock without biometrics, legacy says biometry: Create password only, no Use Face ID', () => {
    expect(walk('create', flowFor({supported: true, biometric: false}, true)).slice(0, 3)).toEqual(['Welcome', 'CreatePassword', 'CreateValuId']);
    expect(walk('import', flowFor({supported: true, biometric: false}, true), ROUTES.importKey)).toEqual([
      'ImportKey',
      'CreatePassword',
      'Creating',
      'VerifyIdentity',
    ]);
  });

  it('phone lock with biometrics: Lock Valu Wallet only, also when the legacy check says none', () => {
    expect(walk('create', flowFor({supported: true, biometric: true}, false)).slice(0, 3)).toEqual(['Welcome', 'LockWallet', 'CreateValuId']);
  });

  it('Add profile: no Lock step, whatever the probe', () => {
    expect(flowFor({supported: true, biometric: true}, true, {add: true}).deviceLock).toBe(false);
  });
});

describe('Lock Valu Wallet: a phone lock confirmed not to work (review findings 1 and 2)', () => {
  const NOT_WORKING = {supported: false, reason: 'setup-failed', biometric: false};

  it('after the fallback, Back to Welcome and a new start go to Create password, then Use Face ID with biometrics', () => {
    expect(nextRoute('create', ROUTES.lock, flowFor(NOT_WORKING, true))).toBe('CreatePassword');
    expect(walk('create', flowFor(NOT_WORKING, true)).slice(0, 4)).toEqual(['Welcome', 'CreatePassword', 'UseFaceId', 'CreateValuId']);
    expect(walk('import', flowFor(NOT_WORKING, true), ROUTES.importPhrase)).toEqual([
      'ImportPhrase',
      'CreatePassword',
      'UseFaceId',
      'Creating',
      'VerifyIdentity',
    ]);
    // No biometrics at all: Create password only.
    expect(walk('create', flowFor(NOT_WORKING, false)).slice(0, 3)).toEqual(['Welcome', 'CreatePassword', 'CreateValuId']);
  });
});

describe('Lock Valu Wallet: a write never replaces a secret that opens a profile on the phone (re-review finding 1)', () => {
  // A small model of the phone: the durable account list (hashes come from profile names, so a
  // removed and re-added profile has the same hash) and the stored phone lock secret.
  const phone = () => {
    const state = {accounts: [], secret: null};
    const hash = name => `hash(${name})`;
    return {
      state,
      add: (name, secret) => {
        state.accounts.push({accountHash: hash(name), deviceLock: secret != null, secret});
      },
      remove: name => {
        state.accounts = state.accounts.filter(a => a.accountHash !== hash(name));
      },
      deps: {
        readStoredAccountList: jest.fn(async () => state.accounts.map(({accountHash, deviceLock}) => ({accountHash, deviceLock}))),
        getDeviceLockSecretStatus: jest.fn(async () => (state.secret == null ? 'missing' : 'present')),
      },
      // The write the Lock step makes when the check allows it (the old forWrite call shape).
      write: async (secret, deps) => {
        const ok = await secretReplaceable({deps, forWrite: true});
        if (ok) state.secret = secret;
        return ok;
      },
      opens: () => state.accounts.filter(a => a.deviceLock && a.secret === state.secret).map(a => a.accountHash),
    };
  };

  it('restore with dead A and B, create C, remove A, a new A on C\'s secret, remove C, restore B: never writes over A\'s secret', async () => {
    const p = phone();
    // Restore from backup: A and B are phone lock profiles whose secret is gone for good.
    p.add('A', 'old');
    p.add('B', 'old');
    expect(await p.write('s1', p.deps)).toBe(true);
    // Create C with that secret; remove A; Add profile makes a new A on the same secret; remove C.
    p.add('C', 's1');
    p.remove('A');
    p.add('A', 's1');
    p.remove('C');
    expect(p.opens()).toEqual(['hash(A)']);
    // Restore B again in the same app run: the Lock step must not write.
    await expect(secretReplaceable({deps: p.deps})).resolves.toBe(false);
    expect(await p.write('s2', p.deps)).toBe(false);
    expect(p.state.secret).toBe('s1');
    expect(p.opens()).toEqual(['hash(A)']);
  });

  it('restore: a prompt closed after the write leaves a present secret: the retry is refused (then Create password)', async () => {
    const p = phone();
    p.add('old', 'gone');
    p.add('pw', null);
    expect(await p.write('s1', p.deps)).toBe(true);
    await expect(secretReplaceable({deps: p.deps})).resolves.toBe(false);
    await expect(probeDeviceLock({deps: {...p.deps, getDeviceLockSupport: async () => ({supported: true, biometric: true})}})).resolves.toMatchObject({
      supported: false,
      reason: 'in-use',
    });
  });

  it('no phone lock profile on the phone: a retry may write again, and the first new one is never written over', async () => {
    const p = phone();
    expect(await p.write('s1', p.deps)).toBe(true);
    expect(await p.write('s2', p.deps)).toBe(true);
    p.add('P1', 's2');
    expect(await p.write('s3', p.deps)).toBe(false);
    expect(p.opens()).toEqual(['hash(P1)']);
  });
});

describe('Lock Valu Wallet: is it offered on this phone', () => {
  const deps = (support, status = 'missing', stored = []) => ({
    getDeviceLockSupport: jest.fn(async () => support),
    getDeviceLockSecretStatus: jest.fn(async () => status),
    readStoredAccountList: jest.fn(async () => stored),
  });

  it('offered when the phone lock works and no wallet on the phone uses a stored secret', async () => {
    const d = deps({supported: true, reason: null, biometric: true});
    await expect(probeDeviceLock({deps: d})).resolves.toEqual({supported: true, reason: null, biometric: true});
    expect(d.readStoredAccountList).toHaveBeenCalled();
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
    const broken = {...d, readStoredAccountList: jest.fn(async () => Promise.reject(new Error('busy')))};
    await expect(secretReplaceable({deps: broken})).resolves.toBe(false);
    // Only password accounts on disk: a new secret is fine (it opens nothing else).
    await expect(secretReplaceable({deps: deps(null, 'present', [{accountHash: 'b'}])})).resolves.toBe(true);
  });

  it('a null account read (no account record) means no phone lock profile, whatever the secret status', async () => {
    for (const status of ['present', 'unknown', 'no-lock', 'missing']) {
      const d = {...deps(null, status, []), readStoredAccountList: jest.fn(async () => null)};
      await expect(secretReplaceable({deps: d})).resolves.toBe(true);
    }
    // undefined is not a reader result: refused, whatever the secret status.
    for (const status of ['present', 'missing']) {
      const odd = {...deps(null, status, []), readStoredAccountList: jest.fn(async () => undefined)};
      await expect(secretReplaceable({deps: odd})).resolves.toBe(false);
    }
  });

  it('iOS reinstall: no account record and a stored secret: the Lock step is shown and the write is allowed', async () => {
    const support = {supported: true, reason: null, biometric: true};
    const d = {...deps(support, 'present', []), readStoredAccountList: jest.fn(async () => null)};
    const probed = await probeDeviceLock({deps: d});
    expect(probed).toEqual(support);
    expect(lockStepShown(probed)).toBe(true);
    await expect(secretReplaceable({deps: d, forWrite: true})).resolves.toBe(true);
  });
});

describe('Lock Valu Wallet: copy', () => {
  it('iOS with Face ID / Touch ID: the biometry opens it, the passcode is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Face ID', biometry: true}, 'ios')).toEqual({
      button: 'Use Face ID',
      body: 'Your profiles are encrypted on this phone. Face ID opens Valu Wallet. Your iPhone passcode is the backup. Nothing goes to Valu.',
      icon: 'faceId',
    });
    expect(lockCopy({biometric: true}, {display_name: 'Touch ID', biometry: true}, 'ios').button).toBe('Use Touch ID');
  });

  it('Android with a fingerprint: the fingerprint opens it, the screen lock is the backup', () => {
    expect(lockCopy({biometric: true}, {display_name: 'Fingerprint', biometry: true}, 'android')).toEqual({
      button: 'Use fingerprint',
      body: 'Your profiles are encrypted on this phone. Your fingerprint opens Valu Wallet. Your screen lock is the backup. Nothing goes to Valu.',
      icon: 'fingerprint',
    });
  });

  it('a passcode or screen lock with no biometry: the button names the lock', () => {
    expect(lockCopy({biometric: false}, null, 'ios').button).toBe('Use passcode');
    expect(lockCopy({biometric: false}, null, 'android').button).toBe('Use screen lock');
    expect(lockCopy({biometric: false}, null, 'android').body).toBe(
      'Your profiles are encrypted on this phone. Your screen lock opens Valu Wallet. Nothing goes to Valu.',
    );
  });
});

describe('Lock Valu Wallet: unlock words (QA round 1)', () => {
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
