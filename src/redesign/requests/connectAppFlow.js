// The state of the Connect app sheet, on the engine in utils/appAuthorization (the lead developer's; its order
// of steps is kept): the job of the request, the ID that connects, shared storage, the gift, the fee, the
// approval, the sign-in and the answer to the app. The words and the cards are in types/connectApp.js.
//
// One tap: the fee is looked up while the page shows (approveAuthorization with a fee check that says no: the
// engine then signs and sends nothing). The tap runs approveAuthorization again and agrees only to what the
// page showed (`coveredBy`). A higher fee shows on the page, and the user taps again.
// Nothing here is kept by the sheet: the engine keeps the job in the profile's encrypted store, saves a sent
// transaction itself, and never sends a second one for the same job.
import {useEffect, useMemo, useRef, useState} from 'react';
import {AppState, Clipboard} from 'react-native';
import {useSelector} from 'react-redux';
import BigNumber from 'bignumber.js';
import {AppAuthorizationOfferRole, RecipientConstraint} from 'verus-typescript-primitives';
import {EMPTY_IDENTITIES, UNREADABLE_IDENTITIES, useAuthorizationIdentities} from '../../hooks/useAuthorizationIdentities';
import {AUTHORIZATION_STATUS as STATUS} from '../../utils/appAuthorization/constants';
import {
  getAuthorizationSelectionDefaults,
  getUsableAuthorizationOffers,
  usesAuthorizationGift,
} from '../../utils/appAuthorization/reviewSelections';
import {DLIGHT_PRIVATE} from '../../utils/constants/intervalConstants';
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';
import {isNetworkFailure, rememberAnswered} from '../credentials/credentialRequests';
import {useIdentityNamesOn} from '../credentials/identityNames';
import {SEND_TIME_LIMIT_MS} from './delivery';
import {engineWords} from './engineWords';
import {PROBLEM} from './problems';
import {loadedPrivateAddress, ownPrivateAddress} from '../privateAddress/keys';
import {gapsOf, REFUSED} from '../privateAddress/step';

const {STORAGE, AUTHORITY, REVOCATION, RECOVERY} = AppAuthorizationOfferRole;
export const ROLES = ['storageIdentity', 'revocationIdentity', 'recoveryIdentity'];
const REFRESH_GAP_MS = 15000;

// Late: these modules use the store, the network and native code.
const engine = {
  jobs: () => require('../../utils/appAuthorization/jobs'),
  workflow: () => require('../../utils/appAuthorization/workflow'),
  gift: () => require('../../utils/appAuthorization/gift'),
  plan: () => require('../../utils/appAuthorization/plan'),
};
const coinOf = systemID => {
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  try {
    return CoinDirectory.getBasicCoinObj(systemID);
  } catch (e) {
    return null;
  }
};
export const networkName = systemID => {
  const coin = coinOf(systemID);
  return coin ? coin.display_ticker || coin.id : systemID;
};

export const keyOf = (systemID, identityID) => `${systemID}:${identityID}`;
const sameId = (a, b) => a?.identityID === b?.identityID && a?.systemID === b?.systemID;
// Why an ID of the list cannot connect ({refused}), or null. The rule of the engine (controls.js): the ID is active, and
// this profile holds each of its keys. From public data; the engine proves the keys themselves at the payment.
function refusalOf(revision, walletKeyIDs) {
  const refused = controlRefusal(revision, walletKeyIDs);
  return refused ? {refused} : null;
}
function controlRefusal(revision, walletKeyIDs) {
  const {active, foreignKeys} = require('../../utils/appAuthorization/identityState').identityControl(revision, walletKeyIDs);
  if (revision.status === 'revoked') return 'This ID is revoked, so it cannot connect.';
  if (revision.blockheight < 1) return 'The network has not confirmed this ID yet, so it cannot connect.';
  if (!active) return 'A control token rules this ID, so it cannot connect.';
  if (foreignKeys.length) return 'This profile does not hold all the keys of this ID, so it cannot connect.';
  return null;
}
// A connection is saved encrypted to the private address of the ID (encryptCredentials.js): {refused}, {adds: true} when
// the step can add what is missing (privateAddress/step.js), or null. own: null when it could not be read: the step then says so.
function privateGap(revision, own, needsKeys) {
  const onChain = revision.identity.privateaddress || null;
  const {refused, profile, id} = own ? gapsOf(onChain, own) : {profile: needsKeys, id: !onChain};
  return refused ? {refused: refused.text} : profile || id ? {adds: true} : null;
}
const shownName = (fqn, address) => (fqn && fqn !== address ? convertFqnToDisplayFormat(fqn) : address);
const answeredWords = result => ({status: result.status, ...(result.signedIn ? {signedIn: true} : null)});

// ---- Opening ---------------------------------------------------------------------------------------

export async function hexOfJob(jobId) {
  return (await engine.jobs().getAuthorizationJob(jobId)).requestHex;
}

// The checks of the sheet (network, signature, grouping, expiry) for a new request, then its job. A request the
// wallet already has goes on from its job: the engine checks it again when it can still be approved, and a
// sent approval can be answered after the request expired.
export async function openConnect({request, sessionScope}) {
  const {findAuthorizationJob, createAuthorizationJob} = engine.jobs();
  const context = {sessionScope};
  const store = require('../../store').default;
  require('../../utils/deeplink/requestAccounts').assertRequestNetworkMatchesAccount(store.getState().authentication.activeAccount, request.isTestnet());
  let job = await findAuthorizationJob(request, context);
  if (!job) {
    const {validateIncomingRequest} = require('../credentials/credentialRequests');
    const {assertResponseDestination} = require('./delivery');
    await validateIncomingRequest(request);
    assertResponseDestination(request);
    job = await createAuthorizationJob(request, context);
  }
  const review = await engine.workflow().loadAuthorizationReview(job.id, context);
  return {jobId: job.id, review, requester: await requesterOf(request, review)};
}

async function requesterOf(request, review) {
  const name = shownName(review.delegateName, review.delegateId);
  const app = shownName(review.appName, review.appId);
  let display = {};
  try {
    display = await require('../../utils/deeplink/handlers/requestDisplayUtils').getSignedRequestDisplayProps(request);
  } catch (e) {
    // The name and the time are display only; the review holds the checked facts.
  }
  return {
    name: name === review.delegateId ? display.signerFqn || name : name,
    signature: 'valid',
    signer: {identityID: review.delegateId, systemID: review.systemId, systemName: networkName(review.systemId), sigtime: display.sigtime},
    app: {id: review.appId, name: app},
  };
}

// ---- Fees ------------------------------------------------------------------------------------------

const atomicOf = details => Object.fromEntries((details?.fees || []).map(f => [f.currency, new BigNumber(f.atomic)]));

// The page showed `shown`; the engine now asks for `asked`. True only when it asks for the same payment, on the
// same network, from the same source, to the same receivers, and for no more than the page said.
export function coveredBy(asked, shown) {
  if (!shown || !asked) return false;
  if (asked.systemID !== shown.systemID || asked.identityID !== shown.identityID || asked.payer !== shown.payer || !!asked.paidFromGift !== !!shown.paidFromGift) return false;
  if (JSON.stringify(asked.giftAllocation ?? null) !== JSON.stringify(shown.giftAllocation ?? null)) return false;
  const most = atomicOf(shown);
  return Object.entries(atomicOf(asked)).every(([currency, amount]) => amount.lte(most[currency] ?? 0));
}
export const feeText = details => (details?.fees?.length ? details.fees.map(f => `${f.coins} ${f.ticker}`).join(' + ') : 'None');

// ---- Small hooks -----------------------------------------------------------------------------------

// A lookup that belongs to `key`: {data, error, loading}. A new key drops the old result; null: no lookup.
function useLookup(key, load) {
  const [state, setState] = useState({key: null});
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (key == null) return undefined;
    let alive = true;
    Promise.resolve()
      .then(() => latest.current(() => alive))
      .then(
        data => alive && setState({key, data}),
        error => alive && setState({key, error}),
      );
    return () => {
      alive = false;
    };
  }, [key]);
  const own = key != null && state.key === key;
  return {data: own ? state.data : undefined, error: own ? state.error : undefined, loading: key != null && !own, put: data => setState({key, data})};
}

const SLOW = Symbol('slow');
const within = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise(resolve => (timer = setTimeout(() => resolve(SLOW), ms)))]).finally(() => clearTimeout(timer));
};

// ---- The flow --------------------------------------------------------------------------------------

export function useConnectFlow({request, hex, opened, sessionScope, close}) {
  const jobId = opened?.jobId ?? null;
  const mounted = useRef(true);
  const left = useRef(false); // the user closed the sheet; it unmounts a moment later
  const context = useMemo(
    () =>
      engine.jobs().captureAuthorizationContext({
        ...(sessionScope ? {sessionScope} : null),
        assertActive: () => {
          if (!mounted.current || left.current) throw Object.assign(new Error('The sheet was closed.'), {code: 'SESSION_CHANGED'});
        },
      }),
    [sessionScope],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [newer, setNewer] = useState(null); // the review after the first one
  const review = newer ?? opened?.review ?? null;
  const [refresh, setRefresh] = useState(0);
  const [chosen, setChosen] = useState(null); // the ID the user picked
  const [giftChosen, setGiftChosen] = useState(false);
  const [password, setPassword] = useState(null); // the gift's: in memory only
  const [storageOn, setStorageOn] = useState(false); // offered, not required: the user adds it
  const [storageEdits, setStorageEdits] = useState(null);
  const [act, setAct] = useState(null); // 'approving' | 'signin' | 'sending' | 'checking'
  // An action that takes long gives the X back, but it holds every other action until it ended.
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);
  // The engine takes one operation per job at a time; a new fee lookup waits for the one before it.
  const queue = useRef(Promise.resolve());
  const oneByOne = operation => {
    const next = queue.current.then(operation, operation);
    queue.current = next.catch(() => {});
    return next;
  };

  const status = review?.status;
  const locked = !!review && (status !== STATUS.REVIEW || review.selectionsLocked);
  const reviewing = status === STATUS.REVIEW;
  const systemId = review?.systemId;
  const account = useSelector(state => state.authentication.activeAccount);
  const needsKeys = reviewing && !account?.keys?.[coinOf(systemId)?.id]?.[DLIGHT_PRIVATE];

  const identities = useAuthorizationIdentities(context, refresh, true, act != null);

  // 1. The IDs of this profile that already approved this app.
  // look: the page shows and the IDs are looked up. open: also what needs the private key of the profile.
  const look = reviewing && !locked;
  const open = look && !needsKeys;
  const connectionsLookup = useLookup(open ? `${jobId}|${refresh}` : null, () => engine.workflow().loadAuthorizationConnections(jobId, context));
  // Without that key the profile has no connection yet: each one is encrypted to it.
  const connections = locked || needsKeys ? [] : connectionsLookup.data;
  const connectionOf = id => (connections || []).find(c => sameId(c, id));

  // 2. The gift takes part only when it sets up a new connection.
  const requested = review?.requestedUserID ? {identityID: review.requestedUserID, systemID: systemId} : null;
  // The IDs that cannot connect, before the user picks one. A lookup that fails refuses nothing: the engine checks again.
  const askable = look && identities !== EMPTY_IDENTITIES ? [...new Set([
    ...identities.filter(i => i.systemID === systemId && !i.isStorage).map(i => i.identityID),
    ...(review.offers || []).filter(o => o.role === AUTHORITY && (o.systemID || systemId) === systemId).map(o => o.identityID),
    ...(requested ? [requested.identityID] : []),
  ])] : null;
  const refusals = useLookup(askable ? `${jobId}|${refresh}|${askable.join()}` : null, () => {
    const {authorizationSource, profileAuthorizationKeyIDs, withAuthorizationReadScope} = require('../../utils/appAuthorization/controls');
    const {loadIdentityRevision} = require('verusid-ts-client');
    return withAuthorizationReadScope({...context, displayOnly: true}, async scoped => {
      const source = authorizationSource(systemId, scoped);
      const held = profileAuthorizationKeyIDs(source.coin.testnet, scoped);
      const found = await Promise.all(askable.map(identityID => loadIdentityRevision(source, {identityID, systemID: systemId}).catch(() => null)));
      // The words are read only when an ID or the profile lacks its private address.
      const loaded = needsKeys ? null : loadedPrivateAddress(systemId);
      const own = loaded && found.every(r => !r || r.identity.privateaddress) ? {address: loaded, loaded: true, fromWords: true} : await ownPrivateAddress(systemId).catch(() => null);
      return {
        own,
        // An ID that could not be read, in a profile without its key: the step reads it again, and can say so.
        ids: new Map(askable.map((identityID, i) => [identityID, found[i] ? refusalOf(found[i], held) ?? privateGap(found[i], own, needsKeys) : needsKeys ? {adds: true, unread: true} : null])),
      };
    });
  });
  // The last answer stays while a later look runs, so the chosen ID does not change under the user.
  const lastRefusals = useRef(null);
  if (refusals.data) lastRefusals.current = refusals.data;
  const foundOf = id => (id?.systemID === systemId && !gifted.has(keyOf(systemId, id.identityID)) ? lastRefusals.current?.ids.get(id.identityID) ?? null : null);
  const giftWaits = needsKeys && review?.hasGift === true;
  const refusedBy = id => foundOf(id)?.refused ?? null;
  const addsTo = id => foundOf(id)?.adds === true;
  const picked = chosen ?? (review?.selectedIdentity || null) ?? null;
  const giftUsed = locked ? !!review?.hasGift && !review?.giftIgnored : !needsKeys && !!connections && usesAuthorizationGift(review?.hasGift, giftChosen, connections, picked ?? requested);
  const giftLookup = useLookup(open && giftUsed ? `${jobId}|${refresh}|${password?.at ?? ''}` : null, () =>
    engine.gift().loadAuthorizationGift(jobId, password ? {password: password.text} : {}, context),
  );
  const gift = giftUsed ? giftLookup.data ?? null : null;
  // A password that does not open the gift: the field again.
  const wrongPassword = !!giftLookup.error && !!password && !isNetworkFailure(giftLookup.error);
  const giftLocked = !!gift?.requiresPassword || wrongPassword;
  const giftOpen = !!gift && !gift.requiresPassword;
  useEffect(() => {
    if (giftOpen) setPassword(p => (p?.text ? {...p, text: ''} : p));
  }, [giftOpen]);
  const giftReady = !giftUsed || locked || (!!gift && !giftLocked);
  const gifted = new Map((gift?.identities || []).map(i => [keyOf(i.systemId, i.identityAddress), i]));

  // 3. The ID that connects.
  // An ID that can connect as it is comes before one that only lacks the private address.
  const defaultsOf = fits => getAuthorizationSelectionDefaults({...review, offers: (review.offers || []).filter(o => o.role !== AUTHORITY || fits({identityID: o.identityID, systemID: o.systemID || systemId}))}, gift, identities.filter(i => i.isStorage || fits(i)), giftChosen ? [] : connections, giftUsed);
  const defaults = (() => {
    // A gift can bring the ID, and it is opened only after the profile has its key.
    if (!look || !connections || !giftReady || giftWaits || identities === EMPTY_IDENTITIES) return null;
    const first = defaultsOf(i => !refusedBy(i) && !addsTo(i));
    const ready = identities.some(i => !i.isStorage && i.systemID === systemId && !refusedBy(i) && !addsTo(i));
    return first.user || ready ? first : defaultsOf(i => !refusedBy(i));
  })();
  const usable = id => (id && !refusedBy(id) ? id : null);
  const identity = locked ? review?.selectedIdentity ?? null : usable(picked) ?? usable(defaults?.user) ?? null;
  const connected = !!identity && !!connectionOf(identity);
  const lacksPrivate = look && addsTo(identity);
  // The step is for this ID: it stays the chosen one while the lookups run again.
  const pinned = lacksPrivate && !chosen ? identity.identityID : null;
  useEffect(() => {
    if (pinned) setChosen({identityID: pinned, systemID: systemId});
  }, [pinned, systemId]);
  const giftedUser = !!identity && gifted.has(keyOf(identity.systemID, identity.identityID));

  // 4. What the chain says of that ID: who recovers it, the storage it shares with this app, and whether it
  // approved this very phone. Not before the connections are known: without them an ID that is connected
  // already would look new, and the page would offer a second payment.
  const offers = review?.offers || [];
  const storageOffered = offers.some(o => o.role === STORAGE);
  const storageRequired = review?.requiresSharedStorage === true;
  const withStorage = storageRequired || (storageOffered && (storageOn || (review?.storageBindings || []).length > 0));
  const lookup = useLookup(
    open && connections && identity && !lacksPrivate && giftReady ? [jobId, refresh, identity.systemID, identity.identityID, withStorage, giftedUser, connected].join('|') : null,
    async () => {
      const found = await engine.plan().loadAuthorizationIdentitySelection(identity, review.appId, context, {
        appSystemID: review.appSystemId || systemId,
        withStorage,
        giftedUser,
      });
      const relation =
        connected && !giftedUser && !found.revoked ? await engine.workflow().loadAuthorizationRelationship(jobId, identity, context) : {relationship: null};
      return {...found, ...relation};
    },
  );
  const chain = lookup.data;
  const signingIn = chain?.relationship === 'instance';
  const addingPhone = chain?.relationship === 'app';

  // 5. Shared storage. Storage this ID already shares with the app stays; else the user picks, with the signed
  // offers as the start.
  const keptStorage = (chain?.bindings || []).length > 0;
  const unavailable = chain?.unavailable;
  const isFree = (systemID, id) => !unavailable?.has(keyOf(systemID, id));
  const bindings = (() => {
    if (!withStorage) return [];
    if (locked) return review.storageBindings || [];
    if (!chain || !defaults) return storageEdits ?? [];
    const saved = review.storageBindings?.length ? review.storageBindings : null;
    const start = storageEdits ?? (keptStorage ? chain.bindings : saved ?? [{}]);
    return start.map(binding => {
      const next = {...binding};
      if (next.storageIdentity && !keptStorage && !isFree(next.storageSystemID || systemId, next.storageIdentity)) delete next.storageIdentity;
      if (!next.storageIdentity && start.length === 1 && !storageEdits && defaults.storageID && isFree(defaults.storageSystemID, defaults.storageID)) {
        next.storageIdentity = defaults.storageID;
        if (defaults.storageSystemID !== systemId) next.storageSystemID = defaults.storageSystemID;
      }
      const foreign = next.storageSystemID && next.storageSystemID !== systemId;
      const abroad = identities.filter(i => i.systemID === next.storageSystemID && !i.isStorage && i.identityID !== next.storageIdentity);
      for (const [field, offered] of [
        ['revocationIdentity', defaults.revocationIDs],
        ['recoveryIdentity', defaults.recoveryIDs],
      ]) {
        if (next[field]) continue;
        // More than one offer stays the user's choice. With none, the ID that connects keeps control.
        const id = foreign ? (abroad.length === 1 ? abroad[0].identityID : null) : offered.length === 1 ? offered[0] : offered.length ? null : identity?.identityID;
        if (id && id !== next.storageIdentity) next[field] = id;
      }
      return next;
    });
  })();
  const own = bindings.filter(b => {
    const key = keyOf(b.storageSystemID || systemId, b.storageIdentity);
    const shared = (chain?.bindings || []).some(c => c.alreadyShared && keyOf(c.storageSystemID || systemId, c.storageIdentity) === key);
    return b.storageIdentity && !gifted.has(key) && !shared;
  });
  // New storage must be empty: the app could spend what is on it.
  const empty = useLookup(open && chain && own.length ? `${refresh}|${own.map(b => keyOf(b.storageSystemID || systemId, b.storageIdentity)).join(',')}` : null, () =>
    Promise.all(own.map(b => engine.plan().assertStorageIdentityEmpty(b.storageSystemID || systemId, b.storageIdentity, context))),
  );
  const storageComplete = !withStorage || (bindings.length > 0 && bindings.every(b => ROLES.every(f => b[f]) && (keptStorage || isFree(b.storageSystemID || systemId, b.storageIdentity))));
  const storageReady = storageComplete && !empty.loading && !empty.error;

  // 6. The network fee: the engine builds the transaction and tells the fee; the answer here is always "no".
  const selection = {
    selectedIdentity: identity,
    ...(chain?.recoveryID ? {reviewedRecoveryID: chain.recoveryID} : null),
    delegateRevision: review?.delegateRevision,
    storageBindings: withStorage ? bindings.map(({alreadyShared, ...b}) => b) : [],
    ...(review?.hasGift && !giftUsed ? {ignoreGift: true} : null),
  };
  // Storage on another network was paid for and confirmed: only the connection itself is left to pay.
  const resuming = reviewing && locked;
  const canPay = !needsKeys && (resuming || (open && !!connections && !!chain && !signingIn && !!chain.recoveryID && chain.revoked !== true && giftReady && storageReady));
  const feeKey = canPay && act == null ? JSON.stringify([jobId, refresh, selection]) : null;
  const lastFeeKey = useRef(null);
  if (feeKey) lastFeeKey.current = feeKey;
  const fee = useLookup(canPay ? lastFeeKey.current : null, alive =>
    oneByOne(async () => {
      let asked = null;
      if (!alive()) return null;
      // A connection that was paid for without a note of it needs no fee, also when nothing is left to pay one.
      // (An ID from the gift is in no list of connections either.)
      const paid = resuming || giftedUser ? await grantOnChain() : null;
      if (paid) {
        const state = await adopt(paid);
        if (mounted.current) setNewer(r => ({...(r ?? review), ...state}));
        return null;
      }
      try {
        const moved = await engine.workflow().approveAuthorization(jobId, selection, {
          ...context,
          confirmFees: details => {
            asked = details;
            return false;
          },
        });
        // The chain moved on (a sent approval was found): nothing to pay.
        if (mounted.current) setNewer(r => ({...(r ?? review), ...moved}));
        return null;
      } catch (e) {
        if (e.code === 'AUTHORIZATION_FEES_DECLINED' && asked) return asked;
        throw e;
      }
    }),
  );

  // ---- The chain moves on --------------------------------------------------------------------------

  const reload = async () => {
    const next = await engine.workflow().loadAuthorizationReview(jobId, context);
    if (!mounted.current) return;
    setNewer(previous => {
      const before = previous ?? opened.review;
      // The saved review of a cancelled request has addresses only: the names stay.
      const named = (name, address, earlier) => (name && name !== address ? name : earlier);
      return {...next, appName: named(next.appName, next.appId, before.appName), delegateName: named(next.delegateName, next.delegateId, before.delegateName)};
    });
  };
  const published = useSelector(state => state.channelStore_verusid?.authorizationJobs?.[jobId]);
  const publishedStatus = published && published.accountHash === account?.accountHash ? published.status : undefined;
  // Each publication counts once, also with a word seen before: the store can still hold what an earlier
  // session knew, and the engine starts each session from "waiting".
  const seen = useRef(null);
  useEffect(() => {
    if (!review || act != null || !publishedStatus || seen.current === published) return;
    seen.current = published;
    if (publishedStatus !== review.status) reload().catch(() => {});
    // reload reads the job of this sheet only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [published, publishedStatus, review, act]);
  // One look when the sheet opens and when the app comes to the front; the engine's own poller does the rest.
  useEffect(() => {
    if (!jobId) return undefined;
    const refreshJobs = () => engine.jobs().refreshAuthorizationJobs(context, {now: true, minGapMs: REFRESH_GAP_MS}).catch(() => {});
    refreshJobs();
    const sub = AppState.addEventListener('change', state => state === 'active' && refreshJobs());
    return () => sub?.remove?.();
  }, [jobId, context]);

  // ---- Names ---------------------------------------------------------------------------------------

  const addresses = [
    ...offers.map(o => ({iAddress: o.identityID, systemId: o.systemID || systemId})),
    ...(identity ? [{iAddress: identity.identityID, systemId: identity.systemID}] : []),
    ...(chain?.recoveryID ? [{iAddress: chain.recoveryID, systemId}] : []),
    ...bindings.flatMap(b => ROLES.map(f => (b[f] ? {iAddress: b[f], systemId: b.storageSystemID || systemId} : null)).filter(Boolean)),
  ];
  const onChain = useIdentityNamesOn(review ? addresses : []);
  const nameOf = (identityID, systemID = systemId) => {
    const linked = identities.find(i => i.identityID === identityID && i.systemID === systemID);
    if (linked) return linked.title;
    const fromGift = gifted.get(keyOf(systemID, identityID));
    return fromGift?.fullyQualifiedName ? convertFqnToDisplayFormat(fromGift.fullyQualifiedName) : onChain(identityID, systemID);
  };
  // The engine names IDs by address in its messages.
  const named = text =>
    typeof text === 'string'
      ? [...identities.map(i => [i.identityID, i.title]), ...addresses.map(a => [a.iAddress, nameOf(a.iAddress, a.systemId)])].reduce((t, [address, name]) => (name && name !== address ? t.split(address).join(name) : t), text)
      : null;
  const wordsOf = e => engineWords(e, named);

  // ---- What the user does --------------------------------------------------------------------------

  // One action at a time, until the engine ended it.
  const run = async (name, operation, after) => {
    if (busy.current) return;
    busy.current = true;
    setAct(name);
    setError(null);
    const settle = result => {
      if (!mounted.current) return;
      setError(null);
      after?.(result);
    };
    const fail = async e => {
      if (!mounted.current) return;
      if (e.code === 'AUTHORIZATION_FEES_DECLINED') return;
      setError(wordsOf(e));
      // The page shows the new keys of the app, the approval this phone now needs, or the state of a
      // transaction that may have gone out, before another tap.
      if (e.code === 'AUTHORIZATION_DELEGATE_CHANGED' || e.code === 'AUTHORIZATION_NOT_APPROVED' || e.submitted) {
        await reload().catch(() => {});
        if (mounted.current && !e.submitted) setRefresh(n => n + 1);
      }
    };
    const work = operation().then(settle, fail);
    const end = await within(work, SEND_TIME_LIMIT_MS);
    if (end === SLOW) {
      if (mounted.current) {
        setSlow(true);
        setError('This takes long. Wait, or close this page and open the request again from Home.');
      }
      await work;
    }
    busy.current = false;
    if (mounted.current) {
      setAct(null);
      setSlow(false);
    }
  };

  const finished = (result, line) => {
    setNewer(r => ({...(r ?? opened.review), ...answeredWords(result), selectedIdentity: result.selectedIdentity ?? identity, selectionsLocked: true}));
    // The Activity row, once: a second "Send answer" adds none.
    if (status !== STATUS.DELIVERED) rememberAnswered(hex, {requester: opened.requester.app.name, line, repeats: true}, context.sessionScope?.accountHash ?? null);
  };
  const copy = response => {
    Clipboard.setString(response.toBuffer().toString('hex'));
    setCopied(true);
  };

  // The approval of this very request, if the chain has it: {txid, height} of the ID as it is now. A read that
  // fails, records that cannot be read, or another storage choice than the one on the page stop the payment.
  const grantOnChain = async () => {
    const {assertAuthorizationCredentialsComplete, loadAuthorizationCredentials} = require('../../utils/appAuthorization/credentials');
    const job = await engine.jobs().getAuthorizationJob(jobId, context);
    // The saved approval belongs to the ID it was prepared for: another one was picked since.
    if (!job.grantID || !sameId(job.selectedIdentity, identity)) return null;
    // An ID that is still in the gift, as it was found there, holds nothing for this wallet. One that changed since
    // is read as every other: only when the wallet controls it now can its records be read at all.
    const gifts = job.ignoreGift ? [] : (job.giftDiscovery?.systems || []).filter(g => g.systemId === systemId).flatMap(g => g.identities);
    const given = gifts.find(i => i.identityAddress === identity.identityID);
    if (given) {
      const {loadIdentityRevision} = require('verusid-ts-client');
      const {authorizationSource} = require('../../utils/appAuthorization/controls');
      const now = await loadIdentityRevision(authorizationSource(systemId, context), identity);
      if (now.txid === given.result.txid && now.vout === given.result.vout) return null;
    }
    const view = assertAuthorizationCredentialsComplete(await loadAuthorizationCredentials(identity, context));
    if (!view.grants.some(g => g.record.data.grantID === job.grantID)) return null;
    const theirs = view.storageBindings.filter(b => b.record.data.grantID === job.grantID).map(b => keyOf(b.record.getSystemID(systemId), b.record.data.storageID));
    const here = selection.storageBindings.map(b => keyOf(b.storageSystemID || systemId, b.storageIdentity));
    if ([...new Set(theirs)].sort().join() !== [...new Set(here)].sort().join()) {
      // The code makes the page look at the connection again.
      throw Object.assign(new Error('This phone is connected already, with another storage choice. Nothing was sent.'), {plain: true, code: 'AUTHORIZATION_NOT_APPROVED'});
    }
    return {txid: view.identity.txid, height: view.identity.blockheight};
  };
  // Writes down the payment that the engine could not. The engine then checks the approval itself, as after
  // every payment, before anything goes to the app.
  const adopt = async ({txid, height}) => {
    await engine.jobs().updateAuthorizationJob(
      jobId,
      job => ({...job, receipts: [...(job.receipts || []).filter(x => x.systemId !== systemId), {txid, systemId, expiryHeight: height}]}),
      context,
    );
    const state = await engine.workflow().reconcileAuthorizationJob(jobId, context);
    // As the engine gives it after a payment: the saved choice, which can no longer change.
    return {...state, selectedIdentity: identity, storageBindings: selection.storageBindings, selectionsLocked: true};
  };
  const approve = () => {
    const shown = fee.data;
    if (!shown) return;
    run(
      'approving',
      () => {
        let asked = null;
        let found = null;
        return oneByOne(() =>
          engine.workflow().approveAuthorization(jobId, selection, {
            ...context,
            confirmFees: async details => {
              if (!coveredBy(details, shown)) {
                asked = details;
                return false;
              }
              // The transaction is built by now. An approval that was sent before without a note of it (the app
              // stopped) is either on the ID already, and is found here, or it spends the same output of the ID
              // as this one, and the network takes only one of them.
              if (details.systemID === systemId) found = await grantOnChain();
              return !found;
            },
          }),
        ).catch(async e => {
          if (e.code === 'AUTHORIZATION_FEES_DECLINED' && found) return adopt(found);
          if (e.code === 'AUTHORIZATION_FEES_DECLINED' && asked) {
            fee.put(asked);
            const more = feeText(asked) !== feeText(shown);
            throw Object.assign(new Error(more ? `The network fee is now ${feeText(asked)}. Nothing was sent. Check it, then tap again.` : 'The payment changed. Nothing was sent. Check the network fee, then tap again.'), {plain: true});
          }
          throw e;
        });
      },
      result => setNewer(r => ({...(r ?? opened.review), ...result})),
    );
  };
  // The last look before an answer leaves, also as a copy. The engine verified the approval before it signed (or
  // once in this session): the user can have disconnected this phone since. It then gets no answer and no keys.
  const beforeRelease = async () => {
    const {findCurrentAppApproval} = require('../../utils/deeplink/validator/appEncryptionAuthorization');
    const job = await engine.jobs().getAuthorizationJob(jobId, context);
    // The ID that signs: a request with an answer or an approval keeps the ID it has.
    const signer = job.signedIn || job.receipts?.length ? job.selectedIdentity : identity;
    if (!(await findCurrentAppApproval(request, signer, context))) {
      throw Object.assign(new Error('This connection is gone: it was disconnected. The answer was not sent.'), {plain: true});
    }
  };
  const signIn = () =>
    run(
      'signin',
      () =>
        oneByOne(async () => {
          const result = await engine.workflow().signInAuthorization(jobId, {selectedIdentity: identity}, {...context, beforeRelease}, copy);
          // The ID that really signed: a request answered before is answered with the same ID again.
          return {...result, selectedIdentity: (await engine.jobs().getAuthorizationJob(jobId, context)).selectedIdentity};
        }),
      result => finished({...result, signedIn: true}, `You signed in as ${nameOf(result.selectedIdentity.identityID, result.selectedIdentity.systemID)}`),
    );
  const notify = () =>
    run(
      'sending',
      () =>
        oneByOne(() => engine.workflow().deliverAuthorizationResponse(jobId, {...context, beforeRelease}, copy)),
      result => finished({...result, signedIn: review.signedIn}, `You connected this app as ${nameOf(identity.identityID, identity.systemID)}`),
    );
  const checkNow = () =>
    run(
      'checking',
      async () => {
        const failure = (await engine.jobs().refreshAuthorizationJobs(context, {now: true})).get(jobId);
        if (failure) throw failure;
        await reload();
      },
      null,
    );
  const retry = () => {
    setError(null);
    setRefresh(n => n + 1);
    if (status !== STATUS.REVIEW) reload().catch(e => mounted.current && setError(wordsOf(e)));
  };
  const chooseIdentity = id => {
    setChosen({identityID: id.identityID, systemID: id.systemID});
    setStorageEdits(null);
    setError(null);
  };
  const useGift = on => {
    setGiftChosen(on);
    setChosen(null);
    setStorageEdits(null);
    setError(null);
    setNewer(r => ({...(r ?? opened.review), selectedIdentity: null, storageBindings: []}));
  };
  const editStorage = (index, field, item) => {
    const next = bindings.map(({alreadyShared, ...b}, i) => {
      if (i !== index) return b;
      if (field !== 'storageIdentity' || item.systemID === (b.storageSystemID || systemId)) return {...b, [field]: item.identityID};
      // Storage on another network: its roles are IDs of that network.
      return {storageIdentity: item.identityID, ...(item.systemID !== systemId ? {storageSystemID: item.systemID} : null)};
    });
    setStorageEdits(next);
  };

  // ---- What can be picked --------------------------------------------------------------------------

  // The signed limits on the ID. (A required parent needs the chain: the engine checks it.)
  const limits = request?.details?.[0]?.data?.recipientConstraints ?? [];
  const wanted = type => limits.filter(c => c.type === type).map(c => c.identity.toIAddress());
  const mayAnswer = item => {
    const ids = wanted(RecipientConstraint.REQUIRED_ID);
    const systems = wanted(RecipientConstraint.REQUIRED_SYSTEM);
    return (!ids.length || ids.includes(item.identityID)) && (!systems.length || systems.includes(item.systemID));
  };

  const choicesFor = (field, index = 0) => {
    if (!review) return [];
    const system = field === 'user' ? systemId : bindings[index]?.storageSystemID || systemId;
    const storageKeys = new Set([
      ...identities.filter(i => i.isStorage).map(i => keyOf(i.systemID, i.identityID)),
      ...offers.filter(o => o.role === STORAGE).map(o => keyOf(o.systemID || systemId, o.identityID)),
      ...bindings.map(b => keyOf(b.storageSystemID || systemId, b.storageIdentity)),
    ]);
    const list = new Map();
    const add = (item, detail) => {
      const key = keyOf(item.systemID, item.identityID);
      if (list.has(key)) return;
      if (field === 'storageIdentity') {
        if (sameId(item, identity) || !isFree(item.systemID, item.identityID)) return;
      } else if (item.systemID !== system || storageKeys.has(key) || (field === 'user' && !mayAnswer(item))) return;
      const c = field === 'user' ? connectionOf(item) : null;
      list.set(key, {key, identityID: item.identityID, systemID: item.systemID, name: item.title ?? nameOf(item.identityID, item.systemID), refused: field === 'user' ? refusedBy(item) : null, detail: field === 'user' && addsTo(item) && !foundOf(item).unread ? 'No private address yet. You can add one.' : c ? (c.instance ? 'Already connected to this phone' : 'Already connected to this app') : detail});
    };
    identities.forEach(i => add(i, networkName(i.systemID)));
    const roles = {user: [AUTHORITY], storageIdentity: [STORAGE], revocationIdentity: [AUTHORITY, REVOCATION], recoveryIdentity: [AUTHORITY, RECOVERY]}[field];
    (field === 'user' ? offers : getUsableAuthorizationOffers(review, identities, giftUsed))
      .filter(o => roles.includes(o.role))
      .forEach(o => add({identityID: o.identityID, systemID: o.systemID || systemId}, 'Offered by the app'));
    if (field !== 'storageIdentity') {
      (gift?.identities || []).filter(i => !i.unsupportedReason).forEach(i => add({identityID: i.identityAddress, systemID: i.systemId}, 'From the gift'));
      if (identity) add(identity, networkName(identity.systemID));
    }
    return [...list.values()];
  };

  // ---- The state for the sheet ---------------------------------------------------------------------

  const lost = [connectionsLookup.error, giftLookup.error, lookup.error, empty.error].find(isNetworkFailure);
  const looking = look && (connectionsLookup.loading || refusals.loading || giftLookup.loading || identities === EMPTY_IDENTITIES);
  const users = look && connections && giftReady && !looking ? choicesFor('user') : [];
  // The ID whose reason the "No ID to connect" page gives: the only one.
  const told = users.length === 1 ? users[0] : null;
  // The private address step (privateAddress/usePrivateStep.js): what it is for, or null. A profile that still lacks its key
  // gets only that first when a gift can bring the ID, or when the payment for storage went out before.
  const ownPrivate = lastRefusals.current?.own ?? null;
  const canAdd = !ownPrivate || ownPrivate.fromWords;
  const onlyProfile = needsKeys && canAdd && !looking && (locked || giftWaits);
  const addPrivate = onlyProfile ? {systemID: systemId, identity: null} : lacksPrivate ? {systemID: systemId, identity: {iAddress: identity.identityID, name: nameOf(identity.identityID, identity.systemID)}} : null;
  // Only the first look hides the page. A later one (the gift is taken or left) keeps the open page.
  const settled = useRef(false);
  // A connected ID: the page says "Connect" or "Sign in" only once it is known if this very phone is connected.
  const undecided = looking || (open && connected && lookup.loading);
  if (review && !undecided) settled.current = true;
  // The app asks for one ID, and this profile does not hold it.
  const elsewhere =
    look && connections && giftReady && !looking && requested && !gifted.has(keyOf(systemId, requested.identityID)) && !identities.some(i => sameId(i, requested) && !i.isStorage) ? requested : null;
  const problem = !review
    ? null
    : status === STATUS.CANCELLED
      ? {kind: 'cancelled', final: true, title: 'Request cancelled', text: 'Valu Wallet stopped this request. No answer was sent to the app.'}
      : status === STATUS.EXPIRED
        ? review.selectionsLocked && review.storageBindings?.length
          ? {...PROBLEM.expired, text: 'The app is not connected. Shared storage that you paid for stays in Connected apps. Ask for a new request.'}
          : PROBLEM.expired
        : needsKeys && !canAdd
          ? ownPrivate.saved
            ? PROBLEM.keyNotLoaded
            : {kind: 'keys', title: REFUSED.words.title, text: `A connection is saved encrypted. ${REFUSED.words.text}`}
          : lost
            ? PROBLEM.offline
            : look && identities === UNREADABLE_IDENTITIES
              ? {kind: 'refused', retry: true, title: 'Could not check this request', text: 'Valu Wallet could not read the IDs of this profile. Try again.'}
            : connectionsLookup.error
              ? {kind: 'refused', retry: true, title: 'Could not check this request', text: wordsOf(connectionsLookup.error)}
              : elsewhere && !onlyProfile
                ? {kind: 'otherId', title: 'Another ID needed', text: `This app asks for the ID ${nameOf(elsewhere.identityID, elsewhere.systemID)}, and this profile does not hold it. Open the profile that has it. The request stays on Home.`}
                : look && !onlyProfile && connections && giftReady && !looking && requested && refusedBy(requested)
                  ? {kind: 'otherId', title: 'Another ID needed', text: `This app asks for the ID ${nameOf(requested.identityID, requested.systemID)}. ${refusedBy(requested)} The request stays on Home.`}
                : look && !onlyProfile && connections && giftReady && !looking && !users.some(u => !u.refused)
                  ? {kind: 'otherId', title: 'No ID to connect', text: `${told ? `${told.name}: ${told.refused}` : users.length ? 'None of the IDs of this profile can connect to this app.' : 'This profile has no VerusID that can connect to this app.'}${told ? '' : ' Get an ID first.'} The request stays on Home until it expires.`}
                  : null;

  const manual = review?.hasResponseDestination === false;
  const notifyLabel = manual ? 'Copy answer' : 'Send answer';
  const working = act != null && act !== 'checking' && !slow;
  // Each other network with storage has a payment of its own, before the connection.
  const storageNetworks = new Set(bindings.map(b => b.storageSystemID).filter(id => id && id !== systemId)).size;
  const paysTwice = storageNetworks > 0;
  const done = (() => {
    const button = (label, onPress, testID, more) => ({label, onPress, testID, ...more});
    const problemText = error ? ` ${error}` : '';
    if (status === STATUS.WAITING) {
      return {
        icon: 'send48',
        title: paysTwice ? 'Payment sent' : 'Connection sent',
        body: `${paysTwice ? 'It confirms after one block, in about 1 minute. Home shows when the next step is ready.' : 'It starts after one block, in about 1 minute. Home shows when it is ready.'}${problemText}`,
        buttons: [button('Done', close, 'connect-later', {variant: 'accent'}), button('Check now', checkNow, 'connect-check', {loading: act === 'checking'})],
      };
    }
    if (status === STATUS.CONFIRMED) {
      return {
        title: 'Connected',
        body: `${manual ? 'This request gives no address. Copy the answer and give it to the app.' : 'The app does not know it yet.'}${problemText}`,
        buttons: [
          button(notifyLabel, notify, 'connect-notify', {variant: 'accent', loading: act != null}),
          button('Later', close, 'connect-later', {disabled: working}),
        ],
      };
    }
    if (status === STATUS.DELIVERED) {
      return {
        title: manual ? 'Answer copied' : review.signedIn ? 'You are signed in' : 'App connected',
        body: `${
          manual
            ? copied
              ? 'Give the answer to the app to finish.'
              : 'The answer was copied before. Copy it again if the app does not have it.'
            : review.signedIn
              ? 'The app has the answer. Nothing was paid.'
              : `The app has the answer. You can disconnect it under Profile, Connected apps.`
        }${problemText}`,
        buttons: [
          button('Done', close, 'request-done-button', {variant: 'accent', disabled: working}),
          button(manual ? 'Copy answer again' : 'Send answer again', notify, 'connect-notify-again', {loading: act != null}),
        ],
      };
    }
    return null;
  })();

  return {
    // For the sheet.
    loading: !!review && !problem && !done && undecided && !settled.current,
    working,
    // The lock of the action that runs: it outlives the page.
    isBusy: () => busy.current,
    problem,
    error: done ? null : error,
    retry,
    // Closing stops what still runs at its next check, before React takes the sheet away. A payment that went
    // out is still written down: that write knows only the session.
    leave: () => {
      left.current = true;
    },
    tap: () => (signingIn ? signIn() : approve()),
    done,
    // For the page.
    review,
    identity,
    identityName: identity ? nameOf(identity.identityID, identity.systemID) : null,
    users,
    signingIn,
    // The title of the sheet, in the place of the one of the type.
    title: signingIn ? 'Sign In' : null,
    addingPhone,
    approvalProblem: addingPhone && !!chain.problem,
    checking: open && !!identity && (connectionsLookup.loading || lookup.loading),
    lookupError: lookup.error ? wordsOf(lookup.error) : null,
    recoveryID: chain?.recoveryID ?? null,
    revoked: chain?.revoked === true,
    giftedUser,
    gift: review?.hasGift ? {
          used: giftUsed && !signingIn,
          waits: giftWaits && !locked,
          plan: giftOpen ? gift : null,
          locked: giftLocked,
          loading: giftLookup.loading,
          error: wrongPassword ? 'This password does not open the gift. Try again.' : giftLookup.error ? wordsOf(giftLookup.error) : null,
          canSwitch: !locked && (connections || []).length > 0,
        } : null,
    storage: {offered: storageOffered, required: storageRequired, used: withStorage, bindings, kept: keptStorage, complete: storageComplete, checking: empty.loading || (withStorage && open && (connectionsLookup.loading || lookup.loading)), error: wordsOf(empty.error), someUnavailable: (unavailable?.size ?? 0) > 0, locked},
    fee: {details: fee.data ?? null, loading: canPay && !fee.data && !fee.error, error: fee.error ? wordsOf(fee.error) : null, unaffordable: fee.error?.code === 'AUTHORIZATION_FEE_UNFUNDED', resuming, foreign: !!fee.data && fee.data.systemID !== systemId},
    canPay,
    addPrivate,
    acting: act != null,
    storageNetworks,
    nameOf,
    choicesFor,
    chooseIdentity,
    useGift,
    unlockGift: text => setPassword(p => ({text, at: (p?.at ?? 0) + 1})),
    setStorage: on => {
      setStorageOn(on);
      setStorageEdits(null);
      if (!on) setNewer(r => ({...(r ?? opened.review), storageBindings: []}));
    },
    editStorage,
    addStorage: () => setStorageEdits([...bindings.map(({alreadyShared, ...b}) => b), {}]),
    removeStorage: index => setStorageEdits(bindings.map(({alreadyShared, ...b}) => b).filter((b, i) => i !== index)),
  };
}
