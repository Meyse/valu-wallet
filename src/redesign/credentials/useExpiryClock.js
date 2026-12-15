// The time to check card expiry against, on screens that stay open: the store marks `expired` when
// it reads, so a pass that expires while its sheet or the tab is open would still look valid. This
// clock moves on at the next expiry in `expiryTimes` (ms) and when the app comes to the front.
import {useEffect, useState} from 'react';
import {AppState} from 'react-native';

// setTimeout takes at most 2^31 - 1 ms (about 24.8 days); a later expiry waits in steps.
const MAX_TIMEOUT = 2 ** 31 - 1;

export function useExpiryClock(expiryTimes) {
  const [now, setNow] = useState(() => Date.now());
  const next = (expiryTimes || []).reduce((soonest, t) => (Number.isFinite(t) && t > now && t < soonest ? t : soonest), Infinity);
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') setNow(Date.now());
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!Number.isFinite(next)) return undefined;
    // Just past the expiry: isExpired compares with a strict "before now".
    const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(next - Date.now() + 1, 0), MAX_TIMEOUT));
    return () => clearTimeout(timer);
  }, [next, now]);
  return new Date(now);
}
