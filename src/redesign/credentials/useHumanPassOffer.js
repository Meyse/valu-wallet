// Home's part of the HumanPass offer (humanPassOffer.js): at each Home focus while the identity
// check is PROOF_READY and no HumanPass is stored, offerHumanPass decides whether to fetch, show the
// kept offer again, or do nothing. Returns {offerOpen, hasPass}: the HumanPass card of this profile
// is open on Home; a HumanPass is in the wallet (the identity check is then done).
import {useEffect} from 'react';
import {useSelector, useStore} from 'react-redux';
import {IDENTITY} from './proofOfPersonhoodStatus';
import {useOpenRequests} from './credentialRequests';
import {useStoredCredentials} from './useStoredCredentials';
import {isHumanPassCard, offerHumanPass} from './humanPassOffer';

export function useHumanPassOffer({state, focused}) {
  const store = useStore();
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const stored = useStoredCredentials();
  // Only a read of this profile's store that worked says "no HumanPass" (else nothing is fetched).
  const storedKnown = stored.loaded && stored.current && !stored.error;
  const hasPass = storedKnown && stored.items.some(i => isHumanPassCard(i.card));
  const offerOpen = useOpenRequests().some(r => r.humanPassOf === accountHash && !!r.title);
  useEffect(() => {
    if (!focused || state !== IDENTITY.PROOF_READY || !storedKnown || hasPass) return;
    offerHumanPass({getState: store.getState, hasPass}).catch(() => {});
  }, [focused, state, storedKnown, hasPass, store]);
  return {offerOpen, hasPass};
}
