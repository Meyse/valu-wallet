// R07 Use Face ID. "Turn on Face ID" shows the system biometric prompt at the tap (Max 2026-12-16;
// R08 is the system prompt): the flow goes on only when the prompt succeeds. A closed prompt stays on
// the step with no error. Creating still writes the key (createProfileFromSeed,
// storeBiometricPassword): on iOS that write shows no second prompt on a phone with no Face ID entry
// of this app; Android shows BiometricPrompt again there (accepted by Max for now).
import React, {useEffect, useRef, useState} from 'react';
import StepScreen from '../../components/StepScreen';
import ValuButton, {TextLink} from '../../components/ValuButton';
import Icon from '../../components/Icon';
import {ErrorText} from '../../components/Layout';
import {ROUTES, nextRoute} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {biometryIcon, biometryName} from '../../logic/biometry';
import {BIOMETRIC_CHECK, confirmBiometric} from '../../../utils/keychain/biometricCheck';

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
    return () => {
      attempt.current += 1;
      blur?.();
    };
  }, [navigation]);
  const name = biometryName(ob.biometry);
  const isFace = /face/i.test(name);

  const go = use => {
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
      // A step left during the check-item write skips the prompt (no prompt over the previous screen).
      const result = await confirmBiometric(`Turn on ${name} for ValuMe`, {isCurrent: () => mine === attempt.current});
      if (mine !== attempt.current) return;
      if (result === BIOMETRIC_CHECK.OK) go(true);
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
          ? 'Unlock ValuMe with your face instead of your password.'
          : `Unlock ValuMe with ${name} instead of your password.`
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
