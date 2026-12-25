// The recover ways give their secret to OnboardingContext.setRecoverySecret. Review finding 3: the
// QR way did not set the shielded (Z) seed flag, so a 24-word phrase restored by QR lost its Z seed.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {checkPhrase, checkPrivateKey, classifyScannedText} from '../../logic/importValidation';
import {OnboardingProvider, useOnboarding} from '../OnboardingContext';

// BIP39 test vectors and the Bitcoin wiki WIF example (public, hold no funds).
const PHRASE_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ' +
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';
const PHRASE_12 = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const WIF = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';

const renderOnboarding = () => {
  const ob = {current: null};
  function Probe() {
    ob.current = useOnboarding();
    return null;
  }
  let renderer;
  act(() => {
    renderer = create(
      <OnboardingProvider>
        <Probe />
      </OnboardingProvider>,
    );
  });
  return {ob, unmount: () => act(() => renderer.unmount())};
};

// What each way gives to setRecoverySecret for the same text.
const typed = text => checkPhrase(text.split(' ')).phrase;
const scanned = text => classifyScannedText(text).secret;

describe('setRecoverySecret: shielded seed flag', () => {
  it.each([
    ['24 words typed', typed(PHRASE_24), true],
    ['24 words by QR', scanned(PHRASE_24), true],
    ['12 words typed', typed(PHRASE_12), false],
    ['12 words by QR', scanned(PHRASE_12), false],
    ['a private key typed', checkPrivateKey(WIF).key, false],
    ['a private key by QR', scanned(WIF), false],
  ])('%s', (_, secret, hasZ) => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(secret));
    expect(ob.current.secret).toBe(secret);
    expect(ob.current.seedHasZ).toBe(hasZ);
    unmount();
  });

  it('drops the flag and the cloud file id of an earlier secret', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B'}));
    expect(ob.current.cloudBackupId).toBe('file-B');
    act(() => ob.current.setRecoverySecret(PHRASE_12));
    expect(ob.current.seedHasZ).toBe(false);
    expect(ob.current.cloudBackupId).toBeNull();
    unmount();
  });
});

// A cloud restore: the wallet id of the file goes with its file id; another secret drops both. No
// name: Creating names every new profile (Max, 2026-12-17); the run holds no profile name.
describe('setRecoverySecret: cloud wallet id, no name', () => {
  const WALLET = '11111111111111111111111111111111';
  it('keeps the wallet id with the file id and holds no profile name', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', cloudWalletId: WALLET, name: 'Savings'}));
    expect(ob.current.profileName).toBeUndefined();
    expect(ob.current.setProfileName).toBeUndefined();
    expect(ob.current.cloudWalletId).toBe(WALLET);
    act(() => ob.current.setRecoverySecret(PHRASE_12));
    expect(ob.current.cloudWalletId).toBeNull();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-A', cloudWalletId: WALLET}));
    act(() => ob.current.reset());
    expect(ob.current.cloudWalletId).toBeNull();
    unmount();
  });
});

// The date of the opened cloud backup (Activity row "Profile restored"): as a time, only with the
// cloud file; another secret, an unreadable date or a reset drops it.
describe('setRecoverySecret: cloud backup date', () => {
  it('keeps the date of the backup in ms, and drops it with the file', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', createdAt: '2026-12-12T10:00:00Z'}));
    expect(ob.current.cloudBackupAt).toBe(Date.parse('2026-12-12T10:00:00Z'));
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', createdAt: 'nonsense'}));
    expect(ob.current.cloudBackupAt).toBeNull();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', createdAt: '2026-12-12T10:00:00Z'}));
    act(() => ob.current.setRecoverySecret(PHRASE_12, {createdAt: '2026-12-12T10:00:00Z'}));
    expect(ob.current.cloudBackupAt).toBeNull();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', createdAt: '2026-12-12T10:00:00Z'}));
    act(() => ob.current.reset());
    expect(ob.current.cloudBackupAt).toBeNull();
    unmount();
  });
});

// The first step after Welcome waits for the phone lock probe (Welcome.js).
describe('whenDeviceLockKnown', () => {
  it('gives the probe answer once it is set, also to a wait that started before', async () => {
    const {ob, unmount} = renderOnboarding();
    const waiting = ob.current.whenDeviceLockKnown(10000);
    act(() => ob.current.setDeviceLock({supported: true}));
    await expect(waiting).resolves.toEqual({supported: true});
    await expect(ob.current.whenDeviceLockKnown(10000)).resolves.toEqual({supported: true});
    expect(ob.current.deviceLock).toEqual({supported: true});
    unmount();
  });

  it('afterImport: a lane that ends before the probe answered waits for it (no Create password on a phone with the Lock step)', async () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setBiometry({biometry: true}));
    const go = jest.fn();
    act(() => ob.current.afterImport('ImportPhrase', go));
    // A second tap during the wait routes once.
    act(() => ob.current.afterImport('ImportPhrase', go));
    expect(go).not.toHaveBeenCalled();
    await act(async () => ob.current.setDeviceLock({supported: true, reason: null, biometric: true}));
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith('LockWallet');
    expect(ob.current.lockChoice).toBeNull();
    unmount();
  });

  it('afterImport: once the probe answered, it routes at once by the probe (Lock Valu Wallet, or Create password with the right Face ID step)', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setBiometry({biometry: true}));
    act(() => ob.current.setDeviceLock({supported: true, biometric: true}));
    const go = jest.fn();
    ob.current.afterImport('ImportKey', go);
    expect(go).toHaveBeenCalledWith('LockWallet');
    unmount();
  });

  it('afterImport: a wait of an earlier run (reset) routes nowhere', async () => {
    const {ob, unmount} = renderOnboarding();
    const go = jest.fn();
    act(() => ob.current.afterImport('ScanQr', go));
    act(() => ob.current.reset());
    await act(async () => ob.current.setDeviceLock({supported: false, reason: 'os-version', biometric: false}));
    expect(go).not.toHaveBeenCalled();
    unmount();
  });

  it('afterImport: a cancelled wait (the lane was left) routes nowhere; a newer lane replaces an older wait', async () => {
    const {ob, unmount} = renderOnboarding();
    const qr = jest.fn();
    const key = jest.fn();
    let cancel;
    act(() => {
      cancel = ob.current.afterImport('ScanQr', qr);
    });
    act(() => cancel());
    act(() => {
      ob.current.afterImport('ImportPhrase', jest.fn());
    });
    act(() => {
      ob.current.afterImport('ImportKey', key);
    });
    await act(async () => ob.current.setDeviceLock({supported: false, reason: 'os-version', biometric: false}));
    expect(qr).not.toHaveBeenCalled();
    expect(key).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('a phone lock without biometrics gives no Lock step and no Use Face ID step (Create password only)', () => {
    const {ob, unmount} = renderOnboarding();
    // The legacy check says biometry; the probe that answered says none: the probe decides.
    act(() => ob.current.setBiometry({biometry: true}));
    act(() => ob.current.setDeviceLock({supported: true, biometric: false}));
    expect(ob.current.flow).toMatchObject({deviceLock: false, biometry: false});
    const go = jest.fn();
    ob.current.afterImport('ImportPhrase', go);
    expect(go).toHaveBeenCalledWith('CreatePassword');
    unmount();
  });

  it('a phone the probe calls unsupported keeps the legacy biometry for Use Face ID', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setBiometry({biometry: true}));
    act(() => ob.current.setDeviceLock({supported: false, reason: 'setup-failed', biometric: false}));
    expect(ob.current.flow).toMatchObject({deviceLock: false, biometry: true});
    expect(ob.current.flowWith({supported: true, biometric: true})).toMatchObject({deviceLock: true});
    unmount();
  });

  it('gives null after the time limit (then no Lock step)', async () => {
    const {ob, unmount} = renderOnboarding();
    await expect(ob.current.whenDeviceLockKnown(5)).resolves.toBeNull();
    unmount();
  });
});

// Android Use Face ID (one prompt): the handle of the vault prompt is released when it is replaced,
// on reset (dropSecrets, back to the start) and when the onboarding closes.
describe('biometric handle', () => {
  const {NativeModules, Platform} = require('react-native');
  const release = NativeModules.VerusBiometricEnrollment.releaseAuthorizedEnrollmentBoundCredential;
  const originalPlatform = Platform.OS;
  beforeEach(() => {
    Platform.OS = 'android';
    release.mockClear();
  });
  afterAll(() => {
    Platform.OS = originalPlatform;
  });

  it('is released on replace, reset and leaving the onboarding', async () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setBiometricHandle('h1'));
    expect(ob.current.biometricHandle.current).toBe('h1');
    act(() => ob.current.setBiometricHandle('h2'));
    act(() => ob.current.reset());
    expect(ob.current.biometricHandle.current).toBeNull();
    act(() => ob.current.setBiometricHandle('h3'));
    unmount();
    await Promise.resolve();
    expect(release.mock.calls.map(c => c[0])).toEqual(['h1', 'h2', 'h3']);
  });
});
