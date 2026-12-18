// Home's part of the HumanPass offer (humanPassOffer.js): at each Home focus while the identity
// check is PROOF_READY and no HumanPass is stored, offerHumanPass decides whether to fetch, show the
// kept offer again, or do nothing. After a fetch that brought no offer (for example refused because
// the new Valu ID is not on chain yet), it tries again by itself while Home stays in front
// (humanPassRetryIn). Returns {offerOpen, hasPass, autoPass}: the HumanPass card of this profile
// is open on Home; a HumanPass is in the wallet (the identity check is then done); the stored
// HumanPass that Home stored by itself (for the ready row), or null.
import {useEffect, useRef, useState} from 'react';
import {useSelector, useStore} from 'react-redux';
import {IDENTITY} from './proofOfPersonhoodStatus';
import {useKeptRequestsRead, useOpenRequests} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isAutoStored} from './credentialStore';
import {humanPassRetryIn, isHumanPassCard, offerHumanPass} from './humanPassOffer';

// While Home is open and in front and the check is APPROVED (the Valu ID is not linked yet), the
// status is read again every 10 s until it is PROOF_READY (the effect below then fetches the offer),
// for at most 10 minutes. No read when Home loses focus or the app goes to the background.
export const OFFER_POLL_MS = 10000;
export const OFFER_POLL_MAX_MS = 10 * 60 * 1000;
// Ends of offerHumanPass after which Home tries again by itself.
const RETRY_AFTER = new Set(['failed', 'wait', 'busy']);

export function useHumanPassOffer({state, focused, active = true, reload}) {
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
  useEffect(() => {
    if (!focused || state !== IDENTITY.PROOF_READY || !storedKnown || hasPass || !keptRead) return undefined;
    let alive = true;
    offerHumanPass({getState: store.getState, hasPass})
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
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    if (!waiting) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started >= OFFER_POLL_MAX_MS) clearInterval(timer);
      else Promise.resolve(reloadRef.current?.()).catch(() => {});
    }, OFFER_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting]);
  return {offerOpen, hasPass, autoPass};
}
