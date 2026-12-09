// The next step after a sheet that closes now (a sheet, or navigation that needs the sheet gone).
// iOS drops a Modal that is presented while another one is still leaving, and the dropped one can
// leave a window that takes every touch. So on iOS the step runs from the closing sheet's onDismiss
// (pass `onDismiss` to that sheet), with the fallback of modalHandover when no dismiss reports.
// Android reports no dismiss: the step runs after `androidWait` ms (the wait of before; 0: at once).
import {useCallback, useEffect, useRef} from 'react';
import {Platform} from 'react-native';
import {DISMISS_FALLBACK_MS} from '../accounts/modalHandover';

const IS_IOS = Platform.OS === 'ios';

export function useAfterDismiss() {
  const next = useRef(null);
  const timer = useRef(null);

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    next.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const onDismiss = useCallback(() => {
    clearTimeout(timer.current);
    const fn = next.current;
    next.current = null;
    fn?.();
  }, []);

  const after = useCallback(
    (fn, androidWait = 0) => {
      cancel();
      if (IS_IOS) {
        next.current = fn;
        timer.current = setTimeout(onDismiss, DISMISS_FALLBACK_MS);
      } else if (androidWait > 0) {
        timer.current = setTimeout(fn, androidWait);
      } else {
        fn();
      }
    },
    [cancel, onDismiss],
  );

  return {after, onDismiss, cancel};
}
