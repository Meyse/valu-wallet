// The step after an import lane, from the screen of that lane: OnboardingContext.afterImport (which
// may wait up to 3 s for the phone lock probe), cancelled when this screen loses focus or unmounts.
// So a wait of a lane the user left (another lane, Back from QR to Key) never navigates later.
import {useEffect, useRef} from 'react';

export function useAfterImport(ob, navigation) {
  const cancel = useRef(null);
  useEffect(() => {
    const stop = () => {
      cancel.current?.();
      cancel.current = null;
    };
    const off = navigation?.addListener?.('blur', stop);
    return () => {
      stop();
      if (typeof off === 'function') off();
    };
  }, [navigation]);
  return (lane, go) => {
    cancel.current?.();
    const next = ob.afterImport(lane, go);
    cancel.current = typeof next === 'function' ? next : null;
  };
}
