// The step after an import lane, from the screen of that lane: OnboardingContext.afterImport (which
// may wait up to 3 s for the phone lock probe), cancelled when this screen loses focus or unmounts.
// So a wait of a lane the user left (another lane, Back from QR to Key) never navigates later.
// input (optional): the value the lane would import now (the key, the phrase; null when it cannot
// go on). A change of it during the wait cancels the wait too, so a value edited after Continue
// never goes on as the one submitted earlier: the user taps Continue again.
import {useEffect, useRef} from 'react';

export function useAfterImport(ob, navigation, input) {
  const cancel = useRef(null);
  const lastInput = useRef(input);
  useEffect(() => {
    if (Object.is(lastInput.current, input)) return;
    lastInput.current = input;
    cancel.current?.();
    cancel.current = null;
  }, [input]);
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
