// The words for what opens a phone lock account ("Lock your wallet", option B), from the same
// capability check as the Lock step (deviceLockProbe.deviceLockWords). Asks no prompt.
import {useEffect, useState} from 'react';
import {AppState} from 'react-native';
import {refreshBiometry} from '../logic/biometryCache';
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

// A probe answer of this screen open: asks the OS biometry again first (the cached value may be
// stale), then probes. Probes again on screen focus and when the app comes to the foreground (an
// enrolment change on Android does not change the legacy biometry value). null until the first
// fresh answer; a later answer replaces the earlier one.
export function useFreshDeviceLockSupport(active, navigation) {
  const [support, setSupport] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    let seq = 0;
    const probe = async () => {
      const id = ++seq;
      try {
        const fresh = await refreshBiometry();
        const result = await getDeviceLockSupport({biometry: fresh});
        if (alive && id === seq) setSupport(result);
      } catch (e) {}
    };
    probe();
    const offFocus = navigation?.addListener?.('focus', probe);
    const sub = AppState?.addEventListener?.('change', s => {
      if (s === 'active') probe();
    });
    return () => {
      alive = false;
      offFocus?.();
      sub?.remove?.();
    };
  }, [active, navigation]);
  return support;
}

export function useDeviceLockWords(active, biometry) {
  const support = useDeviceLockSupport(active, biometry);
  // Until the check answers: the OS biometry answer (iOS: the same; Android: replaced at once).
  return deviceLockWords(support ?? {biometric: biometry?.biometry === true}, biometry);
}
