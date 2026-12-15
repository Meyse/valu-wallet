// The next step after a sheet that closes now (a sheet, or navigation that needs the sheet gone).
// iOS drops a Modal that is presented while another one is still leaving, and the dropped one can
// leave a window that takes every touch. So on iOS the step runs from the closing sheet's onDismiss
// (pass `onDismiss={() => next.dismissed(key)}` to that sheet), with the fallback of modalHandover
// when no dismiss reports. Android: the step runs after `androidWait` ms (the wait of before; 0: at
// once), or, with androidWait AFTER_DISMISS, from the sheet's onDismiss as on iOS (the Material
// sheet reports it too), with the fallback ANDROID_DISMISS_FALLBACK_MS. Use AFTER_DISMISS when the
// step presents a screen of its own (the Sumsub SDK) that must not come while the sheet still
// leaves.
// Each step is keyed to the sheet that closes, and each request has its own fallback: a dismiss of
// another sheet never runs it, and a fallback runs only its own request. When a fallback runs before
// its sheet reported, the late dismiss of that sheet is still owed: the next dismiss of the same key
// is dropped, so it cannot run a step queued for a later close of that sheet. (If that dismiss never
// comes, the later step runs from its own fallback: later, never too early.)
import {useCallback, useEffect, useMemo, useRef} from 'react';
import {Platform} from 'react-native';
import {DISMISS_FALLBACK_MS} from '../accounts/modalHandover';

const IS_IOS = Platform.OS === 'ios';
// androidWait: wait for the sheet's onDismiss on Android too.
export const AFTER_DISMISS = 'dismiss';
// Android: the step runs by itself this long after the request when no dismiss reports (the
// Material sheet slides out in about 250 ms).
export const ANDROID_DISMISS_FALLBACK_MS = 1000;

export function useAfterDismiss() {
  // {key, fn, timer}: the one step that waits (a new request replaces it).
  const pending = useRef(null);
  // Android: the timer of the step that waits.
  const timer = useRef(null);
  // key -> dismisses still owed by a sheet whose step ran from the fallback.
  const owed = useRef(new Map());

  const cancel = useCallback(() => {
    clearTimeout(timer.current);
    clearTimeout(pending.current?.timer);
    pending.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);

  const run = useCallback(request => {
    if (pending.current !== request) return;
    clearTimeout(request.timer);
    pending.current = null;
    request.fn();
  }, []);

  // The sheet of `key` is gone (its onDismiss).
  const dismissed = useCallback(
    key => {
      const late = owed.current.get(key) ?? 0;
      if (late > 0) {
        owed.current.set(key, late - 1);
        return;
      }
      const request = pending.current;
      if (request && request.key === key) run(request);
    },
    [run],
  );

  const after = useCallback(
    (key, fn, androidWait = 0) => {
      cancel();
      if (IS_IOS || androidWait === AFTER_DISMISS) {
        const request = {key, fn, timer: null};
        request.timer = setTimeout(() => {
          if (pending.current !== request) return;
          owed.current.set(key, (owed.current.get(key) ?? 0) + 1);
          run(request);
        }, IS_IOS ? DISMISS_FALLBACK_MS : ANDROID_DISMISS_FALLBACK_MS);
        pending.current = request;
      } else if (androidWait > 0) {
        timer.current = setTimeout(fn, androidWait);
      } else {
        fn();
      }
    },
    [cancel, run],
  );

  // Stable: it may sit in the deps of an effect.
  return useMemo(() => ({after, dismissed, cancel}), [after, dismissed, cancel]);
}
