// "Lock your wallet" (option B, Max 2026-12-16): one step in place of Create password and Use Face
// ID. "Use Face ID" makes the wallet secret, stores it behind the phone lock, and shows the system
// prompt once (iOS Face ID with the passcode; Android BiometricPrompt with "Use PIN"): the flow goes
// on only when that prompt gave the secret back. "Use a password instead": Create password, then
// Use Face ID, as before. The secret stays in memory (the onboarding state) until Creating encrypts
// the wallet with it, as a typed password.
import React, {useEffect, useRef, useState} from 'react';
import StepScreen from '../../components/StepScreen';
import ValuButton, {TextLink} from '../../components/ValuButton';
import Icon from '../../components/Icon';
import {ErrorText} from '../../components/Layout';
import {ROUTES, nextRoute, stepListFor} from '../../logic/steps';
import {useOnboarding} from '../OnboardingContext';
import {DEVICE_LOCK_ERRORS, createDeviceLockSecret} from '../../../utils/keychain/deviceLock';
import {SETUP_PROMPT, lockCopy, secretReplaceable} from '../deviceLockProbe';

// One setup at a time across every Lock screen of the app run (from the random bytes to the read
// back), so an abandoned setup can never write after a newer one.
let setupChain = Promise.resolve();
const serialized = task => {
  const run = setupChain.then(task, task);
  setupChain = run.catch(() => {});
  return run;
};

export default function LockWallet({navigation}) {
  const ob = useOnboarding();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // A setup counts only while this step is on screen: Back (or any move away) during the prompt or
  // the key generation drops its result, so a late success never sets the password or navigates.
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
  const copy = lockCopy(ob.deviceLock, ob.biometry);
  const steps = stepListFor(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'device'});

  const useDevice = async () => {
    if (running.current) return;
    running.current = true;
    const mine = ++attempt.current;
    setBusy(true);
    setError(null);
    try {
      // Never write over a secret that a wallet on this phone still opens with (the durable list).
      if (!(await secretReplaceable())) {
        if (mine === attempt.current) setError('This phone already has a wallet locked this way. Use a password.');
        return;
      }
      // Checked again just before the write, inside the one-at-a-time setup: a step left meanwhile
      // or a wallet that now uses the stored secret writes nothing.
      const secret = await serialized(() =>
        createDeviceLockSecret(SETUP_PROMPT, {
          beforeStore: async () => mine === attempt.current && (await secretReplaceable()),
        }),
      );
      if (mine !== attempt.current) return;
      ob.setPassword(secret);
      ob.setUseBiometrics(false);
      ob.setLockChoice('device');
      navigation.navigate(nextRoute(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'device'}));
    } catch (e) {
      // A closed prompt changes nothing: the button stays for a retry.
      if (mine !== attempt.current || e?.code === DEVICE_LOCK_ERRORS.CANCELLED) return;
      setError(
        e?.code === DEVICE_LOCK_ERRORS.NO_LOCK
          ? 'This phone has no passcode or screen lock now. Set one, or use a password.'
          : 'The phone lock did not work. Try again, or use a password.',
      );
    } finally {
      running.current = false;
      if (mine === attempt.current) setBusy(false);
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
