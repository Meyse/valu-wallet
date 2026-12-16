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

// A cloud restore: the account takes the name of the backup (the name step shows it, the user can
// change it) and the wallet id of the file. Another secret drops both.
describe('setRecoverySecret: cloud backup name and wallet id', () => {
  const WALLET = '11111111111111111111111111111111';
  it('offers the backup name and keeps the wallet id with the file id', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setProfileName('Typed before'));
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-B', cloudWalletId: WALLET, name: 'Savings'}));
    expect(ob.current.profileName).toBe('Savings');
    expect(ob.current.cloudWalletId).toBe(WALLET);
    act(() => ob.current.setRecoverySecret(PHRASE_12));
    expect(ob.current.profileName).toBe('');
    expect(ob.current.cloudWalletId).toBeNull();
    act(() => ob.current.setRecoverySecret(PHRASE_24, {cloudBackupId: 'file-A', cloudWalletId: WALLET}));
    act(() => ob.current.reset());
    expect(ob.current.cloudWalletId).toBeNull();
    unmount();
  });
});

// Review finding 2: phrase A, a confirmed name, Back to the phrase, phrase B. The name belonged to
// A: it must not go on with B.
describe('setRecoverySecret: confirmed name', () => {
  it('clears the name when the secret changes', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(PHRASE_24));
    act(() => ob.current.setProfileName('Savings'));
    act(() => ob.current.setRecoverySecret(PHRASE_12));
    expect(ob.current.profileName).toBe('');
    unmount();
  });

  it('keeps the name when the same secret comes again (Back and forward)', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret(PHRASE_24));
    act(() => ob.current.setProfileName('Savings'));
    act(() => ob.current.setRecoverySecret(scanned(PHRASE_24)));
    expect(ob.current.profileName).toBe('Savings');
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
