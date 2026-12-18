// Home's part of the HumanPass offer (humanPassOffer.js): at each Home focus while the identity
// check is PROOF_READY and no HumanPass is stored, offerHumanPass decides whether to fetch, show the
// kept offer again, or do nothing. After a fetch that brought no offer (for example refused because
// the new Valu ID is not on chain yet), it tries again by itself while Home stays in front
// (humanPassRetryIn). Returns {offerOpen, hasPass, autoPass}: the HumanPass card of this profile
// is open on Home; a HumanPass is in the wallet (the identity check is then done); the stored
// HumanPass that Home stored by itself (for the ready row), or null.
// The profile's Valu ID (Max, 2026-12-18: no long wait): while it is being made, or registered but
// not linked to the profile yet, a try that brings no offer comes again after 15 s (ID_WAIT_MS).
// The moment it is ready (registered and linked: Home shows "Your Valu ID is ready"), the wait ends
// and Home reads the status and fetches at once, while Home is in front; else when Home comes to
// the front.
import {useEffect, useRef, useState} from 'react';
import {useSelector, useStore} from 'react-redux';
import {IDENTITY} from './proofOfPersonhoodStatus';
import {useKeptRequestsRead, useOpenRequests} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isAutoStored} from './credentialStore';
import {humanPassRetryIn, isHumanPassCard, offerHumanPass, resetHumanPassWait} from './humanPassOffer';
import {VALU_ID_PENDING} from '../state/profileLook';

// While Home is open and in front and the check is APPROVED (the Valu ID is not linked yet), the
// status is read again every 10 s until it is PROOF_READY (the effect below then fetches the offer),
// for at most 10 minutes. No read when Home loses focus or the app goes to the background.
export const OFFER_POLL_MS = 10000;
export const OFFER_POLL_MAX_MS = 10 * 60 * 1000;
// Ends of offerHumanPass after which Home tries again by itself.
const RETRY_AFTER = new Set(['failed', 'wait', 'busy']);

// The ID record (profileLook.js valuIdOf) says the HumanPass cannot be made yet: the ID is being
// made, or it is registered and not linked to the profile yet.
const idWaitingOf = id => !!id && (VALU_ID_PENDING.includes(id.status) || (id.status === 'registered' && !id.linked));

// valuId: the profile's Valu ID record (profileLook.js valuIdOf), or null.
export function useHumanPassOffer({state, focused, active = true, reload, valuId = null}) {
  const store = useStore();
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const stored = useStoredCredentials();
  // Only a read of this profile's store that worked says "no HumanPass" (else nothing is fetched).
  const storedKnown = stored.loaded && stored.current && !stored.error;
  const hasPass = storedKnown && stored.items.some(i => isHumanPassCard(i.card));
  const autoPass = (storedKnown && stored.items.find(i => isHumanPassCard(i.card) && isAutoStored(i.entry))) || null;
  const offerOpen = useOpenRequests().some(r => r.humanPassOf === accountHash && !!r.title);
  // The kept requests of the profile are read first: a HumanPass offer kept from an earlier app run
  // is shown again, and no new one is fetched (no new record on the server).
  const keptRead = useKeptRequestsRead(accountHash);
  // retry: raised by the timer below to run the effect again; due: raised when a run ended in a
  // failure, a wait or a busy (0 after any other end, such as a shown or kept offer).
  const [retry, setRetry] = useState(0);
  const [due, setDue] = useState(0);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const idWaiting = idWaitingOf(valuId);
  const waitingIdRef = useRef(null);
  waitingIdRef.current = idWaiting ? valuId.identityAddress ?? null : null;
  // The offer effect starts no fetch in the background (a status read that ended there, say): it
  // runs again when the app comes to the front.
  const activeRef = useRef(active);
  activeRef.current = active;
  const [deferred, setDeferred] = useState(false);
  useEffect(() => {
    if (!active || !deferred) return;
    setDeferred(false);
    setRetry(n => n + 1);
  }, [active, deferred]);
  // The ready moment of the Valu ID (waiting, then registered and linked), for this profile: ready
  // is {accountHash, n} until Home in front has acted on it.
  const [ready, setReady] = useState(null);
  const before = useRef({accountHash, idWaiting});
  useEffect(() => {
    const was = before.current;
    before.current = {accountHash, idWaiting};
    if (was.accountHash === accountHash && was.idWaiting && !idWaiting && valuId?.status === 'registered') {
      setReady(r => ({accountHash, n: (r?.n ?? 0) + 1}));
    }
  }, [accountHash, idWaiting, valuId?.status]);
  // Home in front acts on it once: the status is read at once (APPROVED: the server may now say
  // linked), and a wait after a "no offer" ends: the offer effect below runs again (PROOF_READY: a
  // fetch at once). Runs before that effect, so a Home focus at the same time also fetches at once.
  const acted = useRef(null);
  useEffect(() => {
    if (!ready || ready.accountHash !== accountHash || acted.current === ready || !focused || !active) return;
    acted.current = ready;
    if (state === IDENTITY.APPROVED) Promise.resolve(reloadRef.current?.()).catch(() => {});
    if (resetHumanPassWait(accountHash)) setRetry(n => n + 1);
  }, [ready, accountHash, focused, active, state]);
  useEffect(() => {
    if (!focused || state !== IDENTITY.PROOF_READY || !storedKnown || hasPass || !keptRead) return undefined;
    if (!activeRef.current) {
      setDeferred(true);
      return undefined;
    }
    let alive = true;
    offerHumanPass({getState: store.getState, hasPass, waitingId: waitingIdRef.current})
      .then(r => alive && setDue(n => (RETRY_AFTER.has(r) ? n + 1 : 0)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [focused, state, storedKnown, hasPass, keptRead, store, retry]);
  // The next try while Home stays open and in front, at the gap humanPassOffer.js gives. Stops on
  // blur, background, another profile, a stored pass or a state change; a later focus runs the
  // effect above again.
  const retryOn = !!due && focused && active && state === IDENTITY.PROOF_READY && storedKnown && !hasPass && keptRead;
  useEffect(() => {
    if (!retryOn) return undefined;
    const ms = humanPassRetryIn(accountHash);
    if (ms == null) return undefined;
    const timer = setTimeout(() => setRetry(n => n + 1), ms);
    return () => clearTimeout(timer);
  }, [retryOn, due, accountHash]);
  const waiting = focused && active && state === IDENTITY.APPROVED && !hasPass && !!reload;
  // A ready moment starts the 10 minutes again (the server may see the ID a little later).
  useEffect(() => {
    if (!waiting) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= OFFER_POLL_MAX_MS) clearInterval(timer);
      else Promise.resolve(reloadRef.current?.()).catch(() => {});
    }, OFFER_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, ready]);
  return {offerOpen, hasPass, autoPass};
}
