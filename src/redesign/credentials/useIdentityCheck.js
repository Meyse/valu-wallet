// The identity check (Sumsub, native SDK) for the onboarding step, the Home card and the Identity
// check screen: the state of the check (proofOfPersonhoodStatus.js), the SDK launch with the
// session guard and the offline check, and the error sheet. The check is free: no purchase, no
// old-UI hand-off.
// Sign-in only when needed (Max, 2026-12-15): a read signs in to Valu only for a profile that pressed
// Verify now (or has a kept SDK outcome); else the state is local (S0, or done with the proof in the
// wallet). verify() records the press.
import {useCallback, useEffect, useRef, useState} from 'react';
import {AccessibilityInfo} from 'react-native';
import {useStore} from 'react-redux';
import ValuProvider from '../../utils/services/ValuProvider';
import {SUMSUB_OUTCOME, isPhoneOffline, isSumsubOffline, launchSumsubSdk} from '../../utils/sumsub/sumsubSdk';
import {AFTER_DISMISS, useAfterDismiss} from '../components/useAfterDismiss';
import {DEV_MAINNET_BLOCK, blocksMainnetInDev} from './devNetworkGuard';
import {CAN_VERIFY, IDENTITY, loadIdentityStatus, loadLocalIdentityStatus, stateAfterOutcome} from './proofOfPersonhoodStatus';
import {markIdentityStarted, mayReadIdentityStatus, noteIdentityState, publishIdentityRead, rememberOutcome, resetIdentityHidden, sharedIdentityRead, withOutcome} from '../state/identityState';

// Tests: a new app start.
export const resetIdentityCheckMemory = resetIdentityHidden;

// Fixed texts only: never an SDK or server message, a token or a URL.
// One offline sheet for every way the check can find the phone offline: the Valu read before the
// SDK (S0) and the SDK launch (sumsubSdk.js, the same NetInfo check).
export const CHECK_ERRORS = Object.freeze({
  offline: {title: 'No internet connection', body: 'Check your connection and try again.'},
  // Also "Payment not received" (payment switch on) and a server without the token route: there is
  // no purchase and no other way in the new UI.
  start: {title: 'The identity check could not start', body: 'Check your connection and try again.'},
});

// Spoken once when the state changes while the screen is open (no colour-only status: the title
// says the state too).
const SPOKEN = {
  [IDENTITY.STARTED]: 'Identity check not finished',
  [IDENTITY.IN_REVIEW]: 'Identity check in review',
  [IDENTITY.ON_HOLD]: 'Identity check in review',
  [IDENTITY.RETRY]: 'Check your ID again',
  [IDENTITY.REJECTED]: 'We could not verify your identity',
  [IDENTITY.APPROVED]: 'Identity verified',
};

// navigation: the screen's navigation (the session guard checks that it still has focus).
// canLaunch (optional): false when the SDK screens must not open any more (the user went on).
export function useIdentityCheck({navigation, canLaunch} = {}) {
  const store = useStore();
  // status: {state, reasonCode} or null before the first read.
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  // Try again was pressed: the check opens once the error sheet is gone. It counts as busy.
  const [retrying, setRetrying] = useState(false);
  // The error sheet keeps its text while it closes.
  const [sheet, setSheet] = useState(null); // {title, body}
  const [sheetOpen, setSheetOpen] = useState(false);
  const after = useAfterDismiss();
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const accountOf = useCallback(() => store.getState().authentication.activeAccount?.accountHash ?? null, [store]);
  // The account and the session when an action began.
  const sessionOf = useCallback(() => {
    const auth = store.getState().authentication;
    return `${auth.signedIn ? 1 : 0}:${auth.activeAccount?.accountHash}:${auth.sessionEpoch || 0}`;
  }, [store]);
  // The same, for the Valu status read: the read stays with this profile and session through the
  // challenge, the signature, the request and the retry (ValuApi.checkAttestationStatus).
  const scopeOf = useCallback(() => {
    const auth = store.getState().authentication;
    return {sessionScoped: true, accountHash: auth.activeAccount?.accountHash ?? null, sessionEpoch: auth.sessionEpoch || 0};
  }, [store]);
  const stillHere = useCallback(
    session =>
      alive.current && navigation?.isFocused?.() !== false && canLaunch?.() !== false && sessionOf() === session,
    [canLaunch, navigation, sessionOf],
  );

  // The last server status read ({state, reasonCode}), before the SDK outcome is put over it.
  const raw = useRef(null);
  // Each read has a number; only the latest read changes the state (an older read that ends later
  // would bring back an old state).
  const readId = useRef(0);
  // When the last read ended with an answer of this session. A read cancelled or failed does not
  // count, so the next focus reads again.
  const lastRead = useRef(0);
  // The revision of the newest shared read this instance has (own or taken over).
  const seenRev = useRef(0);
  const show = useCallback(
    (account, fresh) => {
      raw.current = fresh;
      seenRev.current = publishIdentityRead(account, fresh);
      setStatus({reasonCode: fresh.reasonCode ?? null, state: withOutcome(account, fresh.state)});
      setLoadError(false);
      lastRead.current = Date.now();
    },
    [],
  );
  // minGap: skip the read when the last answer is newer than this (ms). Resolves to the shown state,
  // or null. No Valu request for a profile that never pressed Verify now.
  const reload = useCallback(
    async ({minGap = 0} = {}) => {
      if (minGap && Date.now() - lastRead.current < minGap) return null;
      const id = ++readId.current;
      const session = sessionOf();
      const scope = scopeOf();
      const account = accountOf();
      try {
        const remote = await mayReadIdentityStatus(account);
        const next = remote ? await loadIdentityStatus({sessionScope: scope}) : await loadLocalIdentityStatus();
        if (!alive.current || id !== readId.current || sessionOf() !== session) return null;
        show(account, next);
        return withOutcome(account, next.state);
      } catch (e) {
        if (alive.current && id === readId.current && sessionOf() === session) setLoadError(true);
        return null;
      }
    },
    [accountOf, scopeOf, sessionOf, show],
  );
  // A read in flight ends without changing the state (screen leaves focus).
  const cancelReads = useCallback(() => {
    readId.current += 1;
  }, []);
  // The SDK outcome kept for this account (another screen ran the check) over the last read, with
  // no new read.
  const applyKept = useCallback(() => {
    const account = accountOf();
    // Another instance (the HumanPass sheet) read newer: take that read over, and count it as a
    // fresh read here (no 30 s wait for the next one). The kept SDK outcome belongs to that read.
    const shared = sharedIdentityRead(account);
    if (shared && shared.rev > seenRev.current) {
      seenRev.current = shared.rev;
      raw.current = shared.raw;
      lastRead.current = Date.now();
    }
    if (!raw.current) return;
    const fresh = raw.current;
    setStatus(s => ({reasonCode: s?.reasonCode ?? fresh.reasonCode ?? null, state: withOutcome(account, fresh.state)}));
  }, [accountOf]);

  const showError = useCallback(error => {
    setSheet(error);
    setSheetOpen(true);
  }, []);

  // A second tap before the button shows busy does not open a second check.
  const busyRef = useRef(false);
  const setBusyBoth = useCallback(value => {
    busyRef.current = value;
    setBusy(value);
  }, []);
  // Opens the SDK screens. Resolves to the new state, or null when the check did not open.
  const verify = useCallback(async () => {
    if (busyRef.current) return null;
    setBusyBoth(true);
    const session = sessionOf();
    const scope = scopeOf();
    const account = accountOf();
    let before = raw.current?.state ?? IDENTITY.NOT_STARTED;
    // A dev or QA build opens no mainnet identity check (devNetworkGuard.js); release builds do.
    // Before anything is marked or read: no signed mainnet request either.
    if (blocksMainnetInDev(store.getState().authentication.activeAccount)) {
      setBusyBoth(false);
      if (stillHere(session)) showError(DEV_MAINNET_BLOCK);
      return null;
    }
    // S0 can be local only (no read before Verify now): a check started in the old UI, before this
    // build, on another phone or before the profile was recovered here is on the server. Read it
    // first and show its state. The SDK screens open when that state may start a check (not
    // started, not finished, check again), as Continue and Try again do; else (in review, done)
    // they do not open.
    if (before === IDENTITY.NOT_STARTED) {
      // Offline: the offline sheet at once, as the SDK launch shows it (no wait for the read to time
      // out, and the same sheet on every phone).
      if (await isPhoneOffline()) {
        if (!alive.current) return null;
        setBusyBoth(false);
        if (stillHere(session)) showError(CHECK_ERRORS.offline);
        return null;
      }
      const id = ++readId.current;
      let fresh;
      try {
        fresh = await loadIdentityStatus({sessionScope: scope});
      } catch (error) {
        // The connection went during the read: the offline sheet too.
        const offline = await isPhoneOffline();
        if (!alive.current) return null;
        setBusyBoth(false);
        if (stillHere(session)) showError(offline ? CHECK_ERRORS.offline : CHECK_ERRORS.start);
        return null;
      }
      if (!alive.current) return null;
      if (sessionOf() !== session) {
        setBusyBoth(false);
        return null;
      }
      if (id === readId.current) show(account, fresh);
      // Valu has a check of this profile: from now on Home and onboarding may sign in to Valu for it
      // (stored only for a check that exists or starts: an offline press, or a failed read, marks
      // nothing; one identity check per app, state/oneIdPerApp.js, counts it).
      if (fresh.state !== IDENTITY.NOT_STARTED) markIdentityStarted(account);
      const shown = withOutcome(account, fresh.state);
      if (!CAN_VERIFY.includes(shown)) {
        setBusyBoth(false);
        return shown;
      }
      before = fresh.state;
    }
    // The latest state may have moved on meanwhile (a refresh while the error sheet was open, then
    // Try again): the SDK opens only from a state that may start a check.
    const latest = raw.current ? withOutcome(account, raw.current.state) : IDENTITY.NOT_STARTED;
    if (!CAN_VERIFY.includes(latest)) {
      setBusyBoth(false);
      return latest;
    }
    // The check starts: from now on Home and onboarding may sign in to Valu for this profile.
    markIdentityStarted(account);
    // Also the SDK's later token refreshes: never a token of another account or session.
    const getToken = async payload => {
      if (sessionOf() !== session) throw new Error('session changed');
      const reply = await ValuProvider.getSumsubSdkToken(payload);
      if (sessionOf() !== session) throw new Error('session changed');
      return reply;
    };
    let result;
    try {
      // The user left (back, "Do it later") while the token loads: the SDK screens do not open.
      result = await launchSumsubSdk(getToken, {}, {shouldLaunch: () => stillHere(session)});
    } catch (error) {
      if (!alive.current) return null;
      setBusyBoth(false);
      // The user went on meanwhile: no sheet over the next screen.
      if (stillHere(session)) showError(isSumsubOffline(error) ? CHECK_ERRORS.offline : CHECK_ERRORS.start);
      return null;
    }
    if (!alive.current) return null;
    // Left before the SDK opened (or another session): nothing happened, nothing is recorded.
    if (!stillHere(session)) {
      setBusyBoth(false);
      return null;
    }
    if (result.outcome === SUMSUB_OUTCOME.ERROR) {
      setBusyBoth(false);
      // result.message is a fixed text of sumsubSdk.js (never the SDK's errorMsg).
      showError({title: CHECK_ERRORS.start.title, body: result.message || CHECK_ERRORS.start.body});
      return null;
    }
    // Keep the SDK outcome at once (a screen left during the read below must not lose it). It
    // counts until the server state moves on.
    const first = stateAfterOutcome(before, result);
    rememberOutcome(account, before, first);
    readId.current += 1;
    setStatus(s => ({reasonCode: s?.reasonCode ?? null, state: first}));
    // Then read the server again now the SDK screens are closed.
    let fresh = null;
    try {
      fresh = await loadIdentityStatus({sessionScope: scope});
    } catch (e) {
      // Offline after the check: the SDK outcome shows.
    }
    if (!alive.current) return null;
    if (sessionOf() !== session) {
      setBusyBoth(false);
      return null;
    }
    let state = first;
    if (fresh) {
      state = stateAfterOutcome(fresh.state, result);
      rememberOutcome(account, fresh.state, state);
      readId.current += 1;
      show(account, fresh);
    }
    setBusyBoth(false);
    return state;
  }, [accountOf, scopeOf, sessionOf, setBusyBoth, show, showError, stillHere, store]);

  // The screen reader hears a new state once.
  const spoken = useRef(null);
  const state = status?.state ?? null;
  // The Profile tab shows the last state of this app run (state/identityState.js).
  useEffect(() => {
    if (state) noteIdentityState(accountOf(), state);
  }, [state, accountOf]);
  useEffect(() => {
    if (!state) return;
    if (spoken.current && spoken.current !== state && SPOKEN[state]) {
      AccessibilityInfo.announceForAccessibility?.(SPOKEN[state]);
    }
    spoken.current = state;
  }, [state]);

  // The sheet closes first; the check opens again once it is gone (iOS drops a screen presented
  // while a sheet is still leaving, and the SDK presents its own screen).
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  // A refresh moved the check on (in review, done): the error sheet and its Try again are stale.
  useEffect(() => {
    if (sheetOpen && state && !CAN_VERIFY.includes(state)) setSheetOpen(false);
  }, [sheetOpen, state]);
  const retry = useCallback(() => {
    setSheetOpen(false);
    setRetrying(true);
    after.after(
      'identity-error',
      () => {
        setRetrying(false);
        verify();
      },
      AFTER_DISMISS,
    );
  }, [after, verify]);

  // Props for the error Sheet (S10): one blue Try again (a lone sheet button, Max 2026-12-15); the handle, a drag down, a tap outside and
  // Android Back close it (DESIGN.md: a sheet with a handle has no close button).
  const sheetProps = {
    visible: sheetOpen,
    onClose: closeSheet,
    onDismiss: () => after.dismissed('identity-error'),
    title: sheet?.title ?? CHECK_ERRORS.start.title,
    body: sheet?.body,
    buttons: [{label: 'Try again', variant: 'accent', onPress: retry, testID: 'identity-error-retry'}],
    testID: 'identity-error-sheet',
  };

  // settled: the first read ended (an answer or an error).
  const settled = status != null || loadError;
  // busy: the check is starting or open (also while the error sheet leaves after Try again).
  return {status, state, loadError, settled, busy: busy || retrying, reload, cancelReads, applyKept, verify, sheetProps};
}
