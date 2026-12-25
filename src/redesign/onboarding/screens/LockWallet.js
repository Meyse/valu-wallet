// "Lock Valu Wallet" (option B, Max 2026-12-16): one step in place of Create password and Use Face
// ID. "Use Face ID" makes the wallet secret, stores it behind the phone lock, and shows the system
// prompt once (iOS Face ID with the passcode; Android BiometricPrompt with "Use PIN"): the flow goes
// on only when that prompt gave the secret back. The secret stays in memory (the onboarding state)
// until Creating encrypts the wallet with it, as a typed password. No password link (Max 2026-12-19): the step is shown only
// on a phone with biometrics; a phone without biometrics goes to Create password instead.
// A closed prompt stays here (the button tries again). A phone lock confirmed not to work here (the
// native setup failed for good: no lock now, not supported, the new key gone; the same failure twice
// in a row; or a secret a wallet still uses that cannot be replaced) counts as a phone with no phone
// lock support: the run goes on to Create password (then Use Face ID with biometrics), and Back or a
// new start never comes here again in this onboarding.
import React, {useEffect, useRef, useState} from 'react';
import StepScreen from '../../components/StepScreen';
import ValuButton from '../../components/ValuButton';
import Icon from '../../components/Icon';
import {ErrorText} from '../../components/Layout';
import {LOCK_STEP_NAME, ROUTES, nextRoute} from '../../logic/steps';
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

// The probe answer after a confirmed failure: no phone lock support on this phone.
const NOT_WORKING = Object.freeze({supported: false, reason: 'setup-failed', biometric: false});
// Failures that a retry cannot mend; FAILED (a lockout, a busy Keystore) counts on its second time in a row.
const FINAL = new Set([DEVICE_LOCK_ERRORS.NO_LOCK, DEVICE_LOCK_ERRORS.UNSUPPORTED, DEVICE_LOCK_ERRORS.MISSING]);

export default function LockWallet({navigation}) {
  const ob = useOnboarding();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const failures = useRef(0);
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

  // The phone lock does not work here: Create password (then Use Face ID with biometrics) in place
  // of this step, so Back from there goes to the step before it.
  const toPasswordFlow = reason => {
    const lock = {...NOT_WORKING, reason};
    ob.setDeviceLock(lock);
    ob.setPassword('');
    ob.setUseBiometrics(false);
    ob.setLockChoice(null);
    const next = nextRoute(ob.path, ROUTES.lock, {...ob.flowWith(lock), lockChoice: null});
    if (navigation.replace) navigation.replace(next);
    else navigation.navigate(next);
  };

  const useDevice = async () => {
    if (running.current) return;
    running.current = true;
    const mine = ++attempt.current;
    setBusy(true);
    setError(null);
    let refused = false;
    try {
      // Never write over a secret that a wallet on this phone still opens with (the durable list).
      // A replacement that cannot be made: this phone has no phone lock for this run.
      if (!(await secretReplaceable())) {
        if (mine === attempt.current) toPasswordFlow('in-use');
        return;
      }
      // Checked again just before the write, inside the one-at-a-time setup: a step left meanwhile
      // or a wallet that now uses the stored secret writes nothing.
      const secret = await serialized(() =>
        createDeviceLockSecret(SETUP_PROMPT, {
          beforeStore: async () => {
            if (mine !== attempt.current) return false;
            refused = !(await secretReplaceable());
            return !refused;
          },
        }),
      );
      if (mine !== attempt.current) return;
      failures.current = 0;
      ob.setPassword(secret);
      ob.setUseBiometrics(false);
      ob.setLockChoice('device');
      navigation.navigate(nextRoute(ob.path, ROUTES.lock, {...ob.flow, lockChoice: 'device'}));
    } catch (e) {
      if (mine !== attempt.current) return;
      if (refused) {
        toPasswordFlow('in-use');
        return;
      }
      // A closed prompt changes nothing: the button stays for a retry. It also ends a run of
      // failures, so only the same failure twice IN A ROW counts as confirmed.
      if (e?.code === DEVICE_LOCK_ERRORS.CANCELLED) {
        failures.current = 0;
        return;
      }
      failures.current += 1;
      if (FINAL.has(e?.code) || failures.current >= 2) {
        toPasswordFlow('setup-failed');
        return;
      }
      setError('The phone lock did not work. Try again.');
    } finally {
      running.current = false;
      if (mine === attempt.current) setBusy(false);
    }
  };

  return (
    <StepScreen
      onBack={() => navigation.goBack()}
      pinActions
      compact
      icon={<Icon name={copy.icon} />}
      title={LOCK_STEP_NAME}
      body={copy.body}
      actions={
        <>
          <ErrorText>{error}</ErrorText>
          <ValuButton label={copy.button} onPress={useDevice} loading={busy} testID="lock-device" />
        </>
      }
    />
  );
}
