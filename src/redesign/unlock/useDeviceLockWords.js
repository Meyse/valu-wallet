// The words for what opens a phone lock account ("Lock your wallet", option B), from the same
// capability check as the Lock step (deviceLockProbe.deviceLockWords). Asks no prompt.
import {useEffect, useState} from 'react';
import {getDeviceLockSupport} from '../../utils/keychain/deviceLock';
import {deviceLockWords} from '../onboarding/deviceLockProbe';

// The probe's own answer (getDeviceLockSupport), null until it answers or when it fails.
export function useDeviceLockSupport(active, biometry) {
  const [support, setSupport] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    getDeviceLockSupport({biometry})
      .then(result => {
        if (alive) setSupport(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [active, biometry]);
  return support;
}

export function useDeviceLockWords(active, biometry) {
  const support = useDeviceLockSupport(active, biometry);
  // Until the check answers: the OS biometry answer (iOS: the same; Android: replaced at once).
  return deviceLockWords(support ?? {biometric: biometry?.biometry === true}, biometry);
}
