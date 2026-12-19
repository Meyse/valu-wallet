// The rules of state/oneIdPerApp.js for the open profile, from what this phone knows of every
// profile on it: the profile list (each profile's network, from its stored account entry), the ID
// records, the "Verify now was pressed" flags and the marks of the restore search (state/oneIdMarks.js;
// AsyncStorage, no key material, read again on each focus and when the profile list changes), and
// the memory of this run (claims, chain searches, the identity check states shown). No other profile
// is decrypted, nothing is logged.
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
import {readOneIdMarks} from './oneIdMarks';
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
  // {key, ids: {hash: record}, started: {hash: bool}, marks: {hash: {hasId, hasCheck}}, welcomeKind,
  // ownId, ownMarked} of the last read (ownId: the open profile's ID record, until its look is
  // loaded; ownMarked: its stored mark hasId, until its search answers again).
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
          Promise.all([h, readValuId(h), readIdentityStarted(h), readOneIdMarks(h)]),
        ),
      ),
      openHash && openHash !== 'null' ? readWelcome(openHash) : null,
      openHash && openHash !== 'null' ? readValuId(openHash) : null,
      openHash && openHash !== 'null' ? readOneIdMarks(openHash) : null,
    ]).then(
      ([rows, welcome, ownId, ownMarks]) => {
        if (!alive) return;
        const ids = {};
        const started = {};
        const marks = {};
        rows.forEach(([h, id, pressed, marked]) => {
          ids[h] = id;
          started[h] = pressed;
          marks[h] = marked;
        });
        setRead({key, ids, started, marks, welcomeKind: welcome?.kind ?? null, ownId, ownMarked: ownMarks?.hasId === true});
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
    // Its stored mark counts until its search says none in this run.
    marked: ready && read.ownMarked && search?.status !== 'none',
  });
  const known = ready
    ? others.map(o => ({
        network: o.network,
        hasId: profileHasValuId({
          valuId: read.ids[o.hash],
          claim: claimStartOf(o.hash),
          search: valuIdSearchOf(o.hash),
          marked: read.marks[o.hash]?.hasId,
        }),
        hasCheck: profileHasCheck({
          lastState: lastIdentityState(o.hash),
          started: read.started[o.hash],
          marked: read.marks[o.hash]?.hasCheck,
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

// Onboarding ("I'm new to Valu" while other profiles are on this phone, state/oneIdPerApp.js Rule
// 3): whether a profile of `network` among `accounts` (stored account entries) has a Valu ID, one
// being made, or one found (its ID record, a claim of this run, its search, its stored mark).
// Resolves to false on a failed read (hide only). Never throws.
export async function profilesHaveValuId(accounts, network) {
  try {
    const same = (accounts ?? []).filter(a => a?.accountHash && valuNetworkOf(a) === network);
    const rows = await Promise.all(same.map(a => Promise.all([a.accountHash, readValuId(a.accountHash), readOneIdMarks(a.accountHash)])));
    return rows.some(([h, valuId, marks]) =>
      profileHasValuId({valuId, claim: claimStartOf(h), search: valuIdSearchOf(h), marked: marks?.hasId}),
    );
  } catch (e) {
    return false;
  }
}
