// "Lock your wallet" (option B, Max 2026-12-16): one step in place of Create password and Use Face
// ID. "Use Face ID" makes the wallet secret, stores it behind the phone lock, and shows the system
// prompt once (iOS Face ID with the passcode; Android BiometricPrompt with "Use PIN"): the flow goes
// on only when that prompt gave the secret back. "Use a password instead": Create password, then
// Use Face ID, as before. The secret stays in memory (the onboarding state) until Creating encrypts
// the wallet with it, as a typed password.
import React, {useRef, useState} from 'react';
import StepScreen from '../../components/StepScreen';
import ValuButton, {TextLink} from '../../components/ValuButton';
import Icon from '../../components/Icon';
import {ErrorText} from '../../components/Layout';
import {ROUTES, nextRoute, stepListFor} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {DEVICE_LOCK_ERRORS, createDeviceLockSecret} from '../../../utils/keychain/deviceLock';
import {SETUP_PROMPT, lockCopy} from '../deviceLockProbe';

export default function LockWallet({navigation}) {
  const ob = useOnboarding();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const copy = lockCopy(ob.deviceLock, ob.biometry);
  const steps = stepListFor(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'device'});

  const useDevice = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      const secret = await createDeviceLockSecret(SETUP_PROMPT);
      ob.setPassword(secret);
      ob.setUseBiometrics(false);
      ob.setLockChoice('device');
      navigation.navigate(nextRoute(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'device'}));
    } catch (e) {
      // A closed prompt changes nothing: the button stays for a retry.
      if (e?.code === DEVICE_LOCK_ERRORS.CANCELLED) return;
      setError(
        e?.code === DEVICE_LOCK_ERRORS.NO_LOCK
          ? 'This phone has no passcode or screen lock now. Set one, or use a password.'
          : 'The phone lock did not work. Try again, or use a password.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const usePassword = () => {
    if (running.current) return;
    // The secret of an earlier tap is never put in the password fields.
    if (ob.lockChoice === 'device') ob.setPassword('');
    ob.setLockChoice('password');
    navigation.navigate(nextRoute(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'password'}));
  };

  return (
    <StepScreen
      onBack={() => navigation.goBack()}
      done={steps.done}
      next={steps.next}
      pinActions
      compact
      icon={<Icon name={copy.icon} />}
      title="Lock your wallet"
      body={copy.body}
      actions={
        <>
          <ErrorText>{error}</ErrorText>
          <ValuButton label={copy.button} onPress={useDevice} loading={busy} testID="lock-device" />
          <TextLink label="Use a password instead" onPress={usePassword} testID="lock-password" />
        </>
      }
    />
  );
}
