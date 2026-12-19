// The rules of state/oneIdPerApp.js for the open profile, from what this phone knows of every
// profile on it: the profile list (each profile's network, from its stored account entry), the ID
// records and the "Verify now was pressed" flags (AsyncStorage, no key material, read again on each
// focus and when the profile list changes), and the memory of this run (claims, chain searches, the
// identity check states shown). No other profile is decrypted, nothing new is stored, nothing is
// logged.
// Returns {look: the shown look (oneIdPerApp.js shownLook), hasId, rules, ready (the other
// profiles are read)}.
import {useEffect, useState} from 'react';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {readValuId, useProfileLook} from './profileLook';
import {lastIdentityState, readIdentityStarted} from './identityState';
import {useValuIdSearchState, valuIdSearchOf} from './valuIdSearch';
import {claimStartOf, useClaimStart} from './valuIdClaim';
import {readWelcome} from './welcomeState';
import {
  appRules,
  profileHasCheck,
  profileHasValuId,
  shownLook,
} from './oneIdPerApp';

// navigation (optional): the screen's navigation; its focus reads the stored part again.
export function useOneIdPerApp(navigation = null) {
  const accounts = useObjectSelector(state => state.authentication.accounts);
  const open = useSelector(
    state => state.authentication.activeAccount?.accountHash ?? null,
  );
  const network = useSelector(state =>
    valuNetworkOf(state.authentication.activeAccount),
  );
  const others = (accounts ?? [])
    .filter(a => a?.accountHash && a.accountHash !== open)
    .map(a => ({hash: a.accountHash, network: valuNetworkOf(a)}));
  const key = `${open}|${others.map(o => o.hash).join(',')}`;
  // {key, ids: {hash: record}, started: {hash: bool}, welcomeKind, ownId} of the last read (ownId:
  // the open profile's ID record, until its look is loaded).
  const [read, setRead] = useState(null);
  const [focusCount, setFocusCount] = useState(0);
  useEffect(() => {
    const off = navigation?.addListener?.('focus', () =>
      setFocusCount(n => n + 1),
    );
    return typeof off === 'function' ? off : undefined;
  }, [navigation]);
  useEffect(() => {
    let alive = true;
    const hashes = key.split('|')[1] ? key.split('|')[1].split(',') : [];
    const openHash = key.split('|')[0];
    Promise.all([
      Promise.all(
        hashes.map(h =>
          Promise.all([h, readValuId(h), readIdentityStarted(h)]),
        ),
      ),
      openHash && openHash !== 'null' ? readWelcome(openHash) : null,
      openHash && openHash !== 'null' ? readValuId(openHash) : null,
    ]).then(
      ([rows, welcome, ownId]) => {
        if (!alive) return;
        const ids = {};
        const started = {};
        rows.forEach(([h, id, pressed]) => {
          ids[h] = id;
          started[h] = pressed;
        });
        setRead({key, ids, started, welcomeKind: welcome?.kind ?? null, ownId});
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [key, focusCount]);
  const ready = read?.key === key;
  const look = useProfileLook(open);
  const claim = useClaimStart(open);
  const search = useValuIdSearchState(open);
  const hasId = profileHasValuId({
    valuId: look ? look.valuId : ready ? read.ownId : null,
    claim,
    search,
  });
  const known = ready
    ? others.map(o => ({
        network: o.network,
        hasId: profileHasValuId({
          valuId: read.ids[o.hash],
          claim: claimStartOf(o.hash),
          search: valuIdSearchOf(o.hash),
        }),
        hasCheck: profileHasCheck({
          lastState: lastIdentityState(o.hash),
          started: read.started[o.hash],
        }),
      }))
    : null;
  const rules = appRules({network, hasId}, known);
  return {
    look: shownLook(look, {
      claim,
      welcomeKind: ready ? read.welcomeKind : null,
      rules,
    }),
    hasId,
    rules,
    ready,
  };
}
