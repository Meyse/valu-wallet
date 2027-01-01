// The state of "Connected apps" (Profile; ConnectedApps.js), on the lead developer's inventory and removals
// (utils/appAuthorization/connectedApps.js, storageManagement.js). The behaviour is that of Verus Mobile's
// ConnectedApps.js: one action at a time, a row that was sent stays marked until the chain shows another state,
// and nothing is written down here.
// The list owns the state while it is open; the page of one app, above it in the stack, reads it here.
import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useSelector} from 'react-redux';
import {EMPTY_IDENTITIES, UNREADABLE_IDENTITIES, useAuthorizationIdentities} from '../../hooks/useAuthorizationIdentities';
import {STORAGE_ACCESS_STATE} from '../../utils/appAuthorization/constants';
import {engineWords, inventoryNote} from '../requests/engineWords';

const engine = {
  jobs: () => require('../../utils/appAuthorization/jobs'),
  apps: () => require('../../utils/appAuthorization/connectedApps'),
  storage: () => require('../../utils/appAuthorization/storageManagement'),
};
// How often the list looks again while a disconnect waits for its block.
const LOOK_AGAIN_MS = 45000;

let shared = null;
const listeners = new Set();
const share = next => {
  shared = next;
  listeners.forEach(l => l());
};
export const useSharedConnectedApps = () =>
  useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shared,
  );

export const phoneKey = (app, phone) => `${app.key}:${phone.key}`;
export const storageKey = storage => `storage:${storage.key}`;
const stateOf = row => JSON.stringify([row.users.map(u => u.identityID), row.status, row.hasCredentials]);

// What the user can do with a shared storage ID.
export function storageActions(storage) {
  const walletOnly = storage.status === STORAGE_ACCESS_STATE.WALLET_ONLY;
  const owned = storage.users.length > 0;
  return {
    walletOnly,
    owned,
    canAdd: owned && walletOnly && storage.hasCredentials === false && storage.adoptable !== false,
    canRemove: owned && (storage.status === STORAGE_ACCESS_STATE.SHARED || (walletOnly && !!storage.hasCredentials)),
  };
}

// The engine names IDs by address.
const wordsOf = (e, inventory) =>
  engineWords(e, text => (inventory || []).reduce((t, i) => (i.title && i.title !== i.identityID ? t.split(i.identityID).join(i.title) : t), text));

// The payments of the engine ({systemID, txid}) as the rows of TxList.
const txsOf = sent => sent.map(s => ({txid: s.txid, systemId: s.systemID}));
export function useConnectedAppsState() {
  const session = useSelector(s => `${s.authentication.activeAccount?.accountHash}|${s.authentication.sessionEpoch || 0}`);
  const mounted = useRef(true);
  const shownSession = useRef(session);
  shownSession.current = session;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      share(null);
    };
  }, []);
  const context = useMemo(
    () =>
      engine.jobs().captureAuthorizationContext({
        assertActive: () => {
          if (!mounted.current || shownSession.current !== session) throw Object.assign(new Error('The page was closed.'), {code: 'SESSION_CHANGED'});
        },
      }),
    [session],
  );
  const [idsAgain, setIdsAgain] = useState(0);
  const inventory = useAuthorizationIdentities(context, idsAgain, true);
  const latest = useRef(inventory);
  latest.current = inventory;
  const inventoryKey = inventory === EMPTY_IDENTITIES ? null : inventory === UNREADABLE_IDENTITIES ? 'unreadable' : JSON.stringify(inventory);

  // {apps, unassigned, notes, unread}: null until the first read ended. unread: a part of it could not be read.
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState({}); // row key -> {state, list, partial, unsure}, list: its transactions [{txid, systemId}]
  // The open sheet: {title, body, button, phase, fee, users, error, list, unsure}. unsure: a transaction that the network
  // did not answer for. phase: 'fee' (it is looked up),
  // 'ask' (the user decides), 'sending', 'done', 'part' (sent on some networks only), 'failed'.
  const [action, setAction] = useState(null);
  const busy = useRef(false);
  const again = useRef(null);
  const answer = useRef(null); // resolves the fee question of the engine
  const stopped = useRef(false);
  const queued = useRef(null); // a tap that waits for the read or the cancelled lookup before it

  const runQueued = () => {
    const next = queued.current;
    queued.current = null;
    if (!next || !mounted.current) return false;
    next();
    return true;
  };

  const load = useCallback(
    async (fresh = false) => {
      if (busy.current) {
        again.current = {fresh: fresh || !!again.current?.fresh};
        return;
      }
      if (latest.current === EMPTY_IDENTITIES) return;
      // Not known is not "none": the page says so, and Refresh reads the IDs again.
      if (latest.current === UNREADABLE_IDENTITIES) return setError('Valu Wallet could not read the IDs of this profile. Refresh to try again.');
      busy.current = true;
      setLoading(true);
      const asked = JSON.stringify(latest.current);
      try {
        if (fresh) await engine.jobs().refreshAuthorizationJobs(context, {now: true});
        const result = await engine.apps().loadConnectedApps(latest.current, context, {fresh});
        if (!mounted.current || shownSession.current !== session) return;
        if (asked === JSON.stringify(latest.current)) {
          const rows = new Map([
            ...result.apps.flatMap(app => app.instances.map(p => [phoneKey(app, p), stateOf(p)])),
            ...[...result.apps.flatMap(app => app.storage), ...(result.unassignedStorage || [])].map(s => [storageKey(s), stateOf(s)]),
          ]);
          setData({apps: result.apps, unassigned: result.unassignedStorage || [], notes: result.errors.map(inventoryNote), unread: result.errors.length > 0});
          // A sent row leaves its mark once the chain shows another state.
          setSent(before => Object.fromEntries(Object.entries(before).filter(([key, s]) => rows.get(key) === s.state)));
          setError(null);
        } else again.current = {fresh: !!again.current?.fresh};
      } catch (e) {
        if (mounted.current && shownSession.current === session) setError(wordsOf(e, latest.current));
      } finally {
        busy.current = false;
        if (mounted.current) setLoading(false);
        if (!runQueued()) {
          const next = again.current;
          again.current = null;
          if (next && mounted.current) load(next.fresh);
        }
      }
    },
    [context, session],
  );
  useEffect(() => {
    setData(null);
    setSent({});
    setAction(null);
    setError(null);
  }, [context]);
  useEffect(() => {
    if (inventoryKey != null) load();
  }, [load, inventoryKey]);
  const waiting = Object.keys(sent).length > 0;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => load(true), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  // One removal. The engine builds it and asks for the fee; it sends only after the user says yes to that fee.
  const start = async (key, row, words, operation) => {
    if (sent[key]) return;
    if (busy.current) {
      if (action && !stopped.current) return; // a double tap
      queued.current = () => start(key, row, words, operation);
      setAction({...words, phase: 'fee', fee: null});
      return;
    }
    busy.current = true;
    stopped.current = false;
    setAction({...words, phase: words.free ? 'sending' : 'fee', fee: null, retry: () => start(key, row, words, operation)});
    let paidOn = null; // the network of the last payment
    const confirmFees = details =>
      new Promise(resolve => {
        paidOn = details.systemID;
        if (stopped.current || !mounted.current) return resolve(false);
        answer.current = resolve;
        setAction(a => (a ? {...a, phase: 'ask', fee: details} : a));
      });
    try {
      const result = await operation({...context, confirmFees});
      engine.apps().invalidateConnectedApps();
      if (!mounted.current) return;
      // One transaction per network.
      const list = result?.sent?.length ? txsOf(result.sent) : result?.txid ? [{txid: result.txid, systemId: paidOn}] : [];
      if (list.length) setSent(before => ({...before, [key]: {state: stateOf(row), list}}));
      setAction(a => (a ? {...a, phase: 'done', list, already: !!result?.alreadyRemoved} : a));
      again.current = {fresh: !result?.txid};
    } catch (e) {
      if (!mounted.current) return;
      // The network did not answer for this one. The engine puts that error inside its own.
      const lost = e.submitted ? e : e.cause?.submitted ? e.cause : null;
      const unsureId = lost ? lost.txid ?? e.txid : null;
      if (e.sent?.length || unsureId) {
        // One payment per network: some went out, also when the user said no to a later one.
        engine.apps().invalidateConnectedApps();
        const list = txsOf(e.sent ?? []);
        const unsure = unsureId ? {txid: unsureId, systemId: paidOn} : null;
        if (list.length) setSent(before => ({...before, [key]: {state: stateOf(row), list, partial: true, unsure}}));
        setAction({...words, phase: 'part', list, unsure});
        again.current = {fresh: !list.length};
      } else if (e.code === 'AUTHORIZATION_FEES_DECLINED' || stopped.current) {
        if (!queued.current) setAction(null);
      } else {
        setAction(a => (a ? {...a, phase: 'failed', error: wordsOf(e, latest.current)} : a));
        // It may have gone out: read the chain again.
        if (lost) again.current = {fresh: true};
      }
    } finally {
      answer.current = null;
      busy.current = false;
      if (!runQueued()) {
        const next = again.current;
        again.current = null;
        if (next && mounted.current) load(next.fresh);
      }
    }
  };
  const agree = () => {
    const resolve = answer.current;
    if (!resolve) return;
    answer.current = null;
    setAction(a => ({...a, phase: 'sending'}));
    resolve(true);
  };
  // Leaves the sheet. While the fee is looked up nothing was asked yet: the engine then hears "no".
  const dismiss = () => {
    if (action?.phase === 'sending') return;
    stopped.current = true;
    queued.current = null;
    setAction(null);
    const resolve = answer.current;
    answer.current = null;
    resolve?.(false);
  };

  const names = users => users.map(u => u.title || u.identityID).join(', ');
  const disconnect = (app, phone, users = phone.users) =>
    start(
      phoneKey(app, phone),
      phone,
      {
        kind: 'disconnect',
        title: `Disconnect ${phone.title}?`,
        body: `It can no longer send you requests as ${app.title}${users.length < phone.users.length ? ` for ${names(users)}` : ''}.${app.storage.length ? ' It can still use the shared storage until you take that back.' : ''} Other phones stay connected.`,
        button: 'Disconnect',
        done: 'It ends after one block, in about 1 minute. The phone stays in the list until then.',
      },
      ctx =>
        engine.storage().removeAccess(
          users[0],
          {grant: {appID: app.appID, appSystemID: app.systemID, delegateID: phone.delegateID, delegateSystemID: phone.systemID}},
          {...ctx, relatedUsers: users},
        ),
    );

  const selected = storage => ({storageIDs: [{storageID: storage.storageID, storageSystemID: storage.storageSystemID}]});
  const optionsFor = (storage, users, ctx) => ({...ctx, relatedUsers: users, partialAuthorizationJobIds: storage.partialAuthorizationJobIds});
  const stops = storage => (storage.partialAuthorizationJobIds?.length ? ' This also stops the request that waits for this storage. A connection that was sent already can still start.' : '');
  const takeBack = (storage, users = storage.users) =>
    users.length &&
    start(
      storageKey(storage),
      storage,
      {
        kind: 'storage',
        title: `Take back ${storage.title}?`,
        body: `Only this profile can sign for it then. Every app that uses it loses access, and connections that need it end. Data that an app already has stays with the app.${stops(storage)}`,
        button: 'Take back',
        done: 'It ends after one block, in about 1 minute. Then choose "Add to wallet" here.',
      },
      ctx => engine.storage().removeAccess(users[0], selected(storage), optionsFor(storage, users, ctx)),
    );
  // No transaction: the engine checks again that only this wallet controls the ID, then lists it as yours.
  const addToWallet = storage =>
    storage.users.length &&
    start(
      storageKey(storage),
      storage,
      {kind: 'add', free: true, title: 'Adding to your wallet', body: `${storage.title} becomes one of your IDs.`, done: `${storage.title} is one of your IDs now. Nothing was paid.`},
      ctx => engine.storage().addAuthorizationStorageToWallet(storage.users[0], selected(storage), optionsFor(storage, storage.users, ctx)),
    );

  const state = {
    apps: data?.apps ?? [],
    unassigned: data?.unassigned ?? [],
    notes: data?.notes ?? [],
    unread: data?.unread ?? false,
    loaded: data != null,
    loading,
    error,
    sent,
    action,
    refresh: () => (inventory === UNREADABLE_IDENTITIES ? setIdsAgain(n => n + 1) : load(true)),
    disconnect,
    takeBack,
    addToWallet,
    agree,
    dismiss,
  };
  useEffect(() => {
    if (mounted.current) share(state);
  });
  return state;
}
