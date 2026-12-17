// Home's part of the two offers of the identity check (humanPassOffer.js): at each Home focus,
// offerHumanPass (PROOF_READY, no HumanPass stored; at DONE only the kept offer of this run) and
// then offerIdentityCredential (PROOF_READY or DONE, no identity credential stored) decide whether
// to fetch, show the kept offer again, or do nothing. Returns {offerOpen, hasPass,
// hasIdentityCredential}: the HumanPass row of this profile is open on Home; a HumanPass is in the
// wallet; the identity credential is in the wallet (either one: the identity check is done).
import {useEffect, useRef} from 'react';
import {useSelector, useStore} from 'react-redux';
import {IDENTITY} from './proofOfPersonhoodStatus';
import {useOpenRequests} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isHumanPassCard, offerHumanPass, offerIdentityCredential} from './humanPassOffer';
import {isIdentityCredentialCard} from './credentialFormat';

// While Home is open and in front and the check is APPROVED (the Valu ID is not linked yet), the
// status is read again every 10 s until it is PROOF_READY (the effect below then fetches the offer),
// for at most 10 minutes. No read when Home loses focus or the app goes to the background.
export const OFFER_POLL_MS = 10000;
export const OFFER_POLL_MAX_MS = 10 * 60 * 1000;

const mayRead = accountHash => require('../state/identityState').mayReadIdentityStatus(accountHash);

export function useHumanPassOffer({state, focused, active = true, reload}) {
  const store = useStore();
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const stored = useStoredCredentials();
  // Only a read of this profile's store that worked says "no HumanPass" (else nothing is fetched).
  const storedKnown = stored.loaded && stored.current && !stored.error;
  const hasPass = storedKnown && stored.items.some(i => isHumanPassCard(i.card));
  const hasIdentityCredential = storedKnown && stored.items.some(i => isIdentityCredentialCard(i.card));
  const offerOpen = useOpenRequests().some(r => r.humanPassOf === accountHash && !!r.title);
  useEffect(() => {
    const done = state === IDENTITY.DONE;
    if (!focused || (state !== IDENTITY.PROOF_READY && !done) || !storedKnown || (hasPass && hasIdentityCredential)) return;
    const getState = store.getState;
    // The flags above are this profile's and this session's: nothing more once another is active.
    const auth = getState().authentication;
    const scope = {accountHash: auth?.activeAccount?.accountHash, sessionEpoch: auth?.sessionEpoch || 0};
    const same = () => {
      const a = getState().authentication;
      return !!a?.signedIn && a.activeAccount?.accountHash === scope.accountHash && (a.sessionEpoch || 0) === scope.sessionEpoch;
    };
    // The HumanPass first: its fetch ends before the identity credential's starts.
    (async () => {
      if (!hasPass) await offerHumanPass({getState, hasPass, keptOnly: done}).catch(() => {});
      if (hasIdentityCredential || !same()) return;
      // DONE is a local state (a stored HumanPass, also one from a scan): Valu is asked only for a
      // profile that may read its check status (it pressed Verify now), as everywhere else.
      if (done && !(await mayRead(scope.accountHash))) return;
      if (!same()) return;
      await offerIdentityCredential({getState, hasCredential: hasIdentityCredential, hasPass});
    })().catch(() => {});
  }, [focused, state, storedKnown, hasPass, hasIdentityCredential, store]);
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
  return {offerOpen, hasPass, hasIdentityCredential};
}
