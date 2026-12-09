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

// Restore all (cloud): the other wallets wait in moreWallets. Another recover way and reset drop them.
describe('setRecoverySecret: other wallets of a cloud restore', () => {
  const more = () => ({kind: 'icloud', wallets: [{seed: 'fixture seed older', backupId: 'a'.repeat(32)}], onPhone: 0});

  it('keeps them for the cloud way, drops them on another way and on reset', () => {
    const {ob, unmount} = renderOnboarding();
    act(() => ob.current.setRecoverySecret('fixture seed newest', {cloudBackupId: 'b'.repeat(32), moreWallets: more()}));
    expect(ob.current.moreWallets.current.wallets).toHaveLength(1);
    act(() => ob.current.setRecoverySecret(typed(PHRASE_12)));
    expect(ob.current.moreWallets.current).toBeNull();
    act(() => ob.current.setRecoverySecret('fixture seed newest', {cloudBackupId: 'b'.repeat(32), moreWallets: more()}));
    act(() => ob.current.reset());
    expect(ob.current.moreWallets.current).toBeNull();
    unmount();
  });

  it('removes the seed of each dropped entry: another way, reset, unmount', () => {
    const {ob, unmount} = renderOnboarding();
    const first = more();
    act(() => ob.current.setRecoverySecret('fixture seed newest', {cloudBackupId: 'b'.repeat(32), moreWallets: first}));
    act(() => ob.current.setRecoverySecret(typed(PHRASE_12)));
    expect(first.wallets[0].seed).toBeNull();
    const second = more();
    act(() => ob.current.setRecoverySecret('fixture seed newest', {cloudBackupId: 'b'.repeat(32), moreWallets: second}));
    act(() => ob.current.reset());
    expect(second.wallets[0].seed).toBeNull();
    const third = more();
    act(() => ob.current.setRecoverySecret('fixture seed newest', {cloudBackupId: 'b'.repeat(32), moreWallets: third}));
    unmount();
    expect(third.wallets[0].seed).toBeNull();
  });

  it('keeps an entry with only unread backups (the ready sheet tells the user)', () => {
    const {ob, unmount} = renderOnboarding();
    act(() =>
      ob.current.setRecoverySecret('fixture seed', {cloudBackupId: 'b'.repeat(32), moreWallets: {kind: 'icloud', wallets: [], onPhone: 0, unread: 1}}),
    );
    expect(ob.current.moreWallets.current.unread).toBe(1);
    unmount();
  });

  it('holds nothing for one wallet', () => {
    const {ob, unmount} = renderOnboarding();
    act(() =>
      ob.current.setRecoverySecret('fixture seed', {cloudBackupId: 'b'.repeat(32), moreWallets: {kind: 'icloud', wallets: [], onPhone: 0}}),
    );
    expect(ob.current.moreWallets.current).toBeNull();
    unmount();
  });
});
