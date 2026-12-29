// The IDs that this profile asked a requester for, kept per profile until the user has seen the end of
// it. They are NOT the free Valu ID (state/valuIdClaim.js, state/profileLook.js): that one has its own
// record and its own Home row, and nothing here reads or writes it.
// Where: a data type of its own in the profile's encrypted file, by the rules of the open requests
// (credentials/credentialRequests.js, "Kept per profile"). No key and no secret is in it.
//   {iAddress, network, systemID, fqn, requester, ref, uid, order, hex, link, only, status, reason,
//    at, endedAt, cleanup, hidden}
//   status  'asked':   written just BEFORE the order goes out. What the requester did with it is not known.
//           'pending': the requester confirmed it with a signed answer.
//           'ready':   the chain has it as an ID of this profile, and it is linked.
//           'failed':  reason 'refused': the requester said no with a signed answer; the user may ask again.
//                      'unsure': no clear answer for a long time. It may still come, so it is not asked for again.
//                      'shared': it was made, but this profile is not the only one that can sign with it.
//   ref     the order it came from (orderRef: the requester and its own request ID, so a request that is
//           signed again is the same one).
//   order   what names this very order (orderFacts): a signed "no" counts only when it is about it.
//   uid     the number of this order: the notificationUid of the pending entry that its answer makes. hex, link: to open that request again; hex is null when the request holds a secret.
// An ID is reserved in one write under the file lock, against what the file holds at that moment, so
// two taps, two sheets or an app restart never ask twice for one ID, or twice with one request.
import {useEffect, useState} from 'react';
import {useSelector, useStore} from 'react-redux';
import {KEEP_READ_RETRY_MS, KEEP_READ_TRIES, readKeptCopy} from '../../credentials/credentialRequests';
import {captureSessionScope, sessionScopeIsCurrent} from '../../../actions/actions/updates/sessionRequests';

export const NEW_IDS_TYPE = 'valu_redesign_new_ids';
const DAY_MS = 24 * 60 * 60 * 1000;
export const KEEP_ENDED_MS = 30 * DAY_MS;
const HEX_MAX = 64 * 1024;
const REASONS = ['refused', 'unsure', 'shared'];
const STATUS = ['asked', 'pending', 'ready', 'failed'];
const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;

const text = (v, max = 200) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const time = v => (Number.isFinite(v) && v > 0 ? v : null);

// False for a request with a secret: its bytes are never written here, and never read back. Late: the registry
// imports the types.
export const mayKeep = ({hex, link}) => !require('../registry').holdsSecret({hex, link: link ?? null});

// The stored list in its known form. One that ended is dropped after a while. One on its way, or with no
// clear answer, never is: it could be asked for twice. A refused one stays too: its uid says which entry of
// the old list is about a refused order (ask.js).
export function prunedIds(doc, now = Date.now()) {
  return (Array.isArray(doc?.ids) ? doc.ids : [])
    .filter(r => I_ADDRESS.test(r?.iAddress ?? '') && I_ADDRESS.test(r.systemID ?? '') && text(r.network) && text(r.fqn) && STATUS.includes(r.status) && time(r.at))
    .filter(r => !(r.status === 'ready' || r.reason === 'shared') || now - (time(r.endedAt) ?? r.at) < KEEP_ENDED_MS)
    .map(r => ({
      iAddress: r.iAddress,
      network: text(r.network),
      systemID: r.systemID,
      fqn: text(r.fqn),
      requester: text(r.requester) ?? 'The requester',
      ref: text(r.ref),
      uid: Number.isFinite(r.uid) ? r.uid : null,
      order: r.order ? orderFacts({signing_address: r.order.address, challenge: {challenge_id: r.order.id, name: r.order.name, created_at: r.order.at}}) : null,
      hex: typeof r.hex === 'string' && r.hex.length <= HEX_MAX && /^[0-9a-f]+$/i.test(r.hex) && mayKeep(r) ? r.hex : null,
      link: text(r.link),
      only: r.only === true,
      status: r.status,
      reason: r.status !== 'failed' ? null : REASONS.includes(r.reason) ? r.reason : 'unsure',
      at: r.at,
      endedAt: time(r.endedAt),
      cleanup: r.cleanup === true,
      hidden: r.hidden === true,
    }));
}

// The facts of a LoginConsentProvisioningRequest that make it this one and no other.
export const orderFacts = request => ({
  address: request?.signing_address ?? null,
  id: request?.challenge?.challenge_id ?? null,
  name: request?.challenge?.name ?? null,
  at: Number(request?.challenge?.created_at) || null,
});
export const answersOrder = (reply, order) => {
  const asked = orderFacts(reply?.decision?.request);
  return !!order && ['address', 'id', 'name', 'at'].every(k => asked[k] != null && asked[k] === order[k]);
};

export const isOnItsWay = r => r?.status === 'asked' || r?.status === 'pending';
export const mayAskAgain = r => r.status === 'failed' && r.reason === 'refused';
export const orderRef = offer => `${offer.signerID}:${offer.challengeID}`;
export const sameId = (a, b) => a.iAddress === b.iAddress && a.network === b.network;

// The list of the open profile session: {scope, ids}. ids null: not read yet.
let held = {scope: null, ids: null};
const listeners = new Set();
const setHeld = (scope, ids) => {
  held = {scope, ids};
  listeners.forEach(l => l());
};
const isHeldFor = scope => held.scope?.accountHash === scope?.accountHash && held.scope?.sessionEpoch === scope?.sessionEpoch;
export const newIdsOf = scope => (scope && isHeldFor(scope) ? held.ids : null);
export const forgetNewIds = () => setHeld(null, null);

const isOpen = (scope, getState) => sessionScopeIsCurrent(getState(), scope);

// Reads the file. scope: the session (captureSessionScope). Throws when it cannot be read.
export async function loadNewIds(scope, getState) {
  const doc = await readKeptCopy(scope, NEW_IDS_TYPE);
  if (!isOpen(scope, getState)) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
  const ids = prunedIds(doc);
  setHeld(scope, ids);
  return ids;
}

// Changes the list in one write under the file lock. change(ids) gets what the file holds now and
// returns the new list; it throws to refuse, and then nothing is written. Throws when nothing was written.
export async function changeNewIds(scope, getState, change) {
  if (!isOpen(scope, getState)) throw Object.assign(new Error('The profile changed.'), {code: 'SESSION_CHANGED'});
  const {updateAttestationTypeForUser} = require('../../../actions/actions/attestations/dispatchers/attestations');
  let ids = null;
  await updateAttestationTypeForUser(scope.accountHash, NEW_IDS_TYPE, stored => {
    ids = prunedIds({ids: change(prunedIds(stored))});
    return {v: 1, ids};
  });
  if (isOpen(scope, getState)) setHeld(scope, ids);
  return ids;
}

export const ASKED_BEFORE = 'ASKED_BEFORE';
// Writes down that `record` is asked for, before the order goes out. Refuses (code ASKED_BEFORE) when
// this ID, or an ID from this request, is asked for already. An earlier try that was refused is replaced; one
// with another name stays, hidden: the wallet still looks for it. Returns what releaseNewId needs.
export async function reserveNewId(scope, getState, record) {
  let replaced = [];
  await changeNewIds(scope, getState, ids => {
    const other = ids.find(r => !mayAskAgain(r) && (sameId(r, record) || (r.ref && r.ref === record.ref)));
    if (other) throw Object.assign(new Error('Asked before'), {code: ASKED_BEFORE, record: other});
    replaced = ids.filter(r => sameId(r, record));
    return [{...record, status: 'asked'}, ...ids.filter(r => !sameId(r, record)).map(r => (r.ref && r.ref === record.ref ? {...r, hidden: true} : r))];
  });
  return replaced;
}

// The order did not go out, or was refused: the record goes, and the refused one it replaced comes back.
export const releaseNewId = (scope, getState, record, replaced) =>
  changeNewIds(scope, getState, ids => ids.flatMap(r => (sameId(r, record) && r.at === record.at ? replaced.map(o => ({...o, hidden: true})) : [r])));

// Changes one record. patch: an object or (record) => object; null removes it.
export const patchNewId = (scope, getState, record, patch) =>
  changeNewIds(scope, getState, ids =>
    ids.flatMap(r => {
      if (!sameId(r, record) || r.at !== record.at) return [r];
      const next = typeof patch === 'function' ? patch(r) : patch;
      return next ? [{...r, ...next}] : [];
    }),
  );

// The ID that was asked for with the request of this offer (one that still counts first), or null.
export const newIdOfRequest = (ids, offer) => {
  const own = (ids || []).filter(r => r.ref === orderRef(offer));
  return own.find(r => !mayAskAgain(r)) ?? own[0] ?? null;
};

// The list of the open profile, read once per session. null until it was read. `failed`: it could not be
// read (then nothing may be asked for). on: false reads nothing.
export function useNewIds(on = true) {
  const store = useStore();
  const accountHash = useSelector(s => (s.authentication.signedIn === false ? null : s.authentication.activeAccount?.accountHash ?? null));
  const sessionEpoch = useSelector(s => s.authentication.sessionEpoch || 0);
  const [, tick] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const l = () => tick(t => t + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  useEffect(() => {
    if (!on || !accountHash) return undefined;
    let alive = true;
    const scope = captureSessionScope(store.getState());
    let timer = null;
    setFailed(false);
    const read = tries => {
      if (newIdsOf(scope) != null) return;
      loadNewIds(scope, store.getState).then(
        () => alive && setFailed(false),
        () => {
          if (!alive) return;
          setFailed(true);
          if (tries > 1) timer = setTimeout(() => read(tries - 1), KEEP_READ_RETRY_MS);
        },
      );
    };
    read(KEEP_READ_TRIES);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [on, store, accountHash, sessionEpoch]);
  return {ids: accountHash ? newIdsOf({accountHash, sessionEpoch}) : null, failed};
}
