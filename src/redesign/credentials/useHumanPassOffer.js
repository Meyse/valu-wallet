// Home's part of the HumanPass offer (humanPassOffer.js): at each Home focus while the identity
// check is PROOF_READY and no HumanPass is stored, offerHumanPass decides whether to fetch, show the
// kept offer again, or do nothing. Returns {offerOpen, hasPass}: the HumanPass card of this profile
// is open on Home; a HumanPass is in the wallet (the identity check is then done).
import {useEffect, useRef} from 'react';
import {useSelector, useStore} from 'react-redux';
import {IDENTITY} from './proofOfPersonhoodStatus';
import {useKeptRequestsRead, useOpenRequests} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isHumanPassCard, offerHumanPass} from './humanPassOffer';

// While Home is open and in front and the check is APPROVED (the Valu ID is not linked yet), the
// status is read again every 10 s until it is PROOF_READY (the effect below then fetches the offer),
// for at most 10 minutes. No read when Home loses focus or the app goes to the background.
export const OFFER_POLL_MS = 10000;
export const OFFER_POLL_MAX_MS = 10 * 60 * 1000;

export function useHumanPassOffer({state, focused, active = true, reload}) {
  const store = useStore();
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const stored = useStoredCredentials();
  // Only a read of this profile's store that worked says "no HumanPass" (else nothing is fetched).
  const storedKnown = stored.loaded && stored.current && !stored.error;
  const hasPass = storedKnown && stored.items.some(i => isHumanPassCard(i.card));
  const offerOpen = useOpenRequests().some(r => r.humanPassOf === accountHash && !!r.title);
  // The kept requests of the profile are read first: a HumanPass offer kept from an earlier app run
  // is shown again, and no new one is fetched (no new record on the server).
  const keptRead = useKeptRequestsRead(accountHash);
  useEffect(() => {
    if (!focused || state !== IDENTITY.PROOF_READY || !storedKnown || hasPass || !keptRead) return;
    offerHumanPass({getState: store.getState, hasPass}).catch(() => {});
  }, [focused, state, storedKnown, hasPass, keptRead, store]);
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
  return {offerOpen, hasPass};
}
