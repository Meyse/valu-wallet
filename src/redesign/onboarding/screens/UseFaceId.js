// R07 Use Face ID. "Turn on Face ID" shows the system biometric prompt at the tap (Max 2026-12-16;
// R08 is the system prompt): the flow goes on only when the prompt succeeds. A closed prompt stays on
// the step with no error. Creating then writes the key (createProfileFromSeed, storeBiometricPassword)
// with no second prompt (Max 2026-12-16: "two prompts is unacceptable"). iOS: the write shows none on
// a phone with no Face ID entry of this app. Android: the prompt at the tap is the vault prompt itself
// (prepareBiometricPasswordStore); its handle in the onboarding state lets Creating write without a
// prompt. Arriving on this step (also by Back) and Skip release a handle from an earlier tap.
import React, {useEffect, useRef, useState} from 'react';
import StepScreen from '../../components/StepScreen';
import ValuButton, {TextLink} from '../../components/ValuButton';
import Icon from '../../components/Icon';
import {ErrorText} from '../../components/Layout';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {biometryIcon, biometryName} from '../../logic/biometry';
import {BIOMETRIC_CHECK} from '../../../utils/keychain/biometricCheck';
import {prepareBiometricPasswordStore, releaseBiometricPasswordStore} from '../../../utils/keychain/biometrics';

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export default function UseFaceId({navigation}) {
  const ob = useOnboarding();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // A prompt counts only while this step is on screen: Back (or any move away) during the prompt
  // drops its result, so a late success never navigates (as LockWallet.js).
  const attempt = useRef(0);
  useEffect(() => {
    const blur = navigation.addListener?.('blur', () => {
      attempt.current += 1;
    });
    // On this step no tap is valid yet: a handle of an earlier tap (Back from a later step) is
    // released; going on needs Turn on (a new prompt) or Skip.
    const focus = navigation.addListener?.('focus', () => {
      ob.setBiometricHandle?.(null);
    });
    return () => {
      attempt.current += 1;
      blur?.();
      focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);
  const name = biometryName(ob.biometry);
  const isFace = /face/i.test(name);

  const go = (use, handle = null) => {
    ob.setBiometricHandle?.(handle);
    ob.setUseBiometrics(use);
    navigation.navigate(nextRoute(ob.path, ROUTES.faceId, ob.flow));
  };

  const turnOn = async () => {
    if (running.current) return;
    setError(null);
    if (ob.biometry?.biometry !== true) {
      setError(`${cap(name)} is not set up on this phone.`);
      return;
    }
    running.current = true;
    const mine = ++attempt.current;
    setBusy(true);
    try {
      // A step left before the prompt skips it (no prompt over the previous screen); a step left
      // during the prompt releases its handle.
      const {result, handle} = await prepareBiometricPasswordStore({
        title: `Turn on ${name}`,
        subtitle: 'Valu Wallet uses it to unlock your profiles.',
        iosTitle: `Turn on ${name} for Valu Wallet`,
        isCurrent: () => mine === attempt.current,
      });
      if (mine !== attempt.current) {
        releaseBiometricPasswordStore(handle);
        return;
      }
      if (result === BIOMETRIC_CHECK.OK) go(true, handle);
      else if (result === BIOMETRIC_CHECK.FAILED) setError(`${cap(name)} did not work. Try again, or skip for now.`);
    } finally {
      // Also when the attempt was dropped (a move away during the prompt): on return the button works.
      running.current = false;
      setBusy(false);
    }
  };

  const skip = () => {
    if (running.current) return;
    go(false);
  };

  return (
    <StepScreen
      onBack={() => navigation.goBack()}
      // A short phone (iOS QA, 375 x 667): the buttons are pinned and the logo tile is left out, so "Skip for now" shows.
      pinActions
      compact
      icon={<Icon name={biometryIcon(ob.biometry)} />}
      title={`Use ${name}`}
      body={
        isFace
          ? 'Unlock Valu Wallet with your face instead of your password.'
          : `Unlock Valu Wallet with ${name} instead of your password.`
      }
      actions={
        <>
          <ErrorText>{error}</ErrorText>
          <ValuButton label={`Turn on ${name}`} onPress={turnOn} loading={busy} testID="faceid-on" />
          <TextLink label="Skip for now" onPress={skip} testID="faceid-skip" />
        </>
      }
    />
  );
}
