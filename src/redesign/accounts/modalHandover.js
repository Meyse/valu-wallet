// One Modal at a time for the account switcher (QA 2026-12-08, D2). iOS drops a Modal that is
// presented while another one is still being dismissed, and the dropped one can leave an invisible
// window that takes every touch. The logic says which sheet it wants (`wanted`); the hand-over
// shows it only once the Modal shown before has reported that it is gone (onDismiss on iOS, a
// fallback timer when that never comes; Android reports no dismiss and moves on at once).
import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {Platform} from 'react-native';

// shown: the key of the Modal that is on screen or leaving. closing: it is leaving.
// wanted: the key the logic wants now (null: none).
export const INITIAL_HANDOVER = {shown: null, closing: false, wanted: null};

export function handover(state, event) {
  if (event.type === 'want') {
    const wanted = event.key ?? null;
    if (state.shown == null) return {shown: wanted, closing: false, wanted};
    if (state.closing || state.shown === wanted) return {...state, wanted};
    return {...state, closing: true, wanted};
  }
  if (event.type === 'dismissed') {
    if (event.key !== state.shown || !state.closing) return state;
    return {shown: state.wanted, closing: false, wanted: state.wanted};
  }
  return state;
}

// Is the Modal of `key` presented (its `visible` prop)?
export const isShown = (state, key) => state.shown === key && !state.closing;
// No Modal of the hand-over is on screen or leaving.
export const isIdle = state => state.shown == null;

// iOS: the longest dismissal here is the 'fade' of the Opening overlay (about 0.3 s).
export const DISMISS_FALLBACK_MS = Platform.OS === 'ios' ? 1000 : 0;

// visible(key), onDismiss(key) for each Modal; afterIdle(fn) runs fn once no Modal is on screen or
// leaving (navigation after a sheet closed).
export function useModalHandover(wanted) {
  const [state, dispatch] = useReducer(handover, INITIAL_HANDOVER);
  // In render, not in an effect: the Modal that is no longer wanted gets visible=false in the same
  // commit as the state change, never one frame later with content that is already gone.
  if (state.wanted !== (wanted ?? null)) dispatch({type: 'want', key: wanted});

  // A dismiss that never reports (a Modal hidden before iOS presented it, Android): move on.
  useEffect(() => {
    if (!state.closing) return undefined;
    const key = state.shown;
    const timer = setTimeout(() => dispatch({type: 'dismissed', key}), DISMISS_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [state.closing, state.shown]);

  const idleQueue = useRef([]);
  const [queued, setQueued] = useState(0);
  const idle = isIdle(state) && state.wanted == null;
  useEffect(() => {
    if (!idle || idleQueue.current.length === 0) return;
    const queue = idleQueue.current;
    idleQueue.current = [];
    queue.forEach(fn => fn());
  }, [idle, queued]);

  const visible = key => isShown(state, key);
  const onDismiss = useCallback(key => dispatch({type: 'dismissed', key}), []);
  // Runs from the effect above once the sheets are gone (at once when none is shown).
  const afterIdle = useCallback(fn => {
    idleQueue.current.push(fn);
    setQueued(n => n + 1);
  }, []);
  return {state, visible, onDismiss, afterIdle};
}
