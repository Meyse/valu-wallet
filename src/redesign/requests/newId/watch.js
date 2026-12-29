// Follows the IDs that were asked for (store.js) until the chain has them, then links them to the profile.
// Home runs it on each focus and while it stays in front, also after an app restart. The chain decides:
//   the ID is there, and the one key of this profile is the only one that signs with it (the rule of the free
//     Valu ID, credentials/freeValuId.js idRegistration) -> linked, 'ready';
//   it is there, but somebody else can sign with it too -> 'failed' ('shared'), not linked;
//   it is not there and the requester said "failed" (a signed answer that the wallet's poller read,
//     verusid.js checkVerusIdNotificationsForUpdates) -> 'failed' ('refused');
//   it is not there and the requester never confirmed the order for UNCONFIRMED_LIMIT_MS -> 'failed' ('unsure');
//   no answer from the network -> no change.
// A failed one is still looked for: a provider's "failed" does not prove that the ID was never made.
// The link is the one of the free Valu ID and of the old screens (state/valuIdClaim.js linkToProfile).
import {useCallback, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {captureSessionScope, sessionScopeIsCurrent} from '../../../actions/actions/updates/sessionRequests';
import {requestServiceStoredData} from '../../../utils/auth/authBox';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {getIdentity} from '../../../utils/api/channels/verusid/callCreators';
import {NOTIFICATION_TYPE_VERUSID_FAILED, VERUSID_SERVICE_ID} from '../../../utils/constants/services';
import {dispatchRemoveNotification} from '../../../actions/actions/notifications/dispatchers/notifications';
import {updatePendingVerusIds} from '../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {deleteProvisionedIds} from '../../../actions/actions/services/dispatchers/verusid/verusid';
import {linkToProfile, recheckDelay} from '../../state/valuIdClaim';
import {markAnswered, withTimeLimit} from '../../credentials/credentialRequests';
import {changeNewIds, isOnItsWay, loadNewIds, newIdsOf, patchNewId, sameId, useNewIds} from './store';

export const UNCONFIRMED_LIMIT_MS = 60 * 60 * 1000;
const ONE_CHECK_MS = 60 * 1000;

const needsCheck = r => isOnItsWay(r) || r.status === 'failed' || r.cleanup;

// 'mine', 'shared' (others can sign with it too), 'absent' (not there, or not this profile's) or 'unknown' (no answer).
async function onChain(record, account) {
  const owner = account?.keys?.[record.network]?.vrpc?.addresses?.[0];
  if (!owner) return 'unknown';
  try {
    const coin = CoinDirectory.findCoinObj(record.network);
    VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
    const res = await withTimeLimit(getIdentity(record.systemID, record.iAddress));
    if (res?.error) return res.error.code === -5 ? 'absent' : 'unknown';
    const id = res?.result?.identity;
    if (!id || !Array.isArray(id.primaryaddresses) || id.minimumsignatures == null) return 'unknown';
    if (res.result.status !== 'active' || id.identityaddress !== record.iAddress || !id.primaryaddresses.includes(owner)) return 'absent';
    return id.primaryaddresses.length === 1 && Number(id.minimumsignatures) === 1 ? 'mine' : 'shared';
  } catch (e) {
    return 'unknown';
  }
}

// What the wallet keeps of the requester's signed answers: 'failed', 'confirmed', 'nothing', or null (not read).
async function requesterSays(record) {
  try {
    const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
    const entry = data?.pending_ids?.[record.network]?.[record.iAddress];
    // Only the entry that the answer to this very order made: an earlier order of the same ID can leave one.
    return !entry || record.uid == null || entry.notificationUid !== record.uid ? 'nothing' : entry.status === NOTIFICATION_TYPE_VERUSID_FAILED ? 'failed' : 'confirmed';
  } catch (e) {
    return null;
  }
}

// The old screens would offer to link it: their pending entry and its notification go.
async function dropFromOldScreens(record, scope) {
  try {
    const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
    const entry = data?.pending_ids?.[record.network]?.[record.iAddress];
    if (!entry) return true;
    const uid = entry.notificationUid;
    if (uid != null) await dispatchRemoveNotification(uid);
    await deleteProvisionedIds(record.iAddress, record.network, {sessionScope: scope});
    await updatePendingVerusIds({sessionScope: scope});
    return true;
  } catch (e) {
    return false;
  }
}

async function checkOne(record, {scope, getState, now}) {
  const patch = change => patchNewId(scope, getState, record, change);
  // Linked, with only the old pending entry left to remove. linkToProfile does it again as a whole.
  const found = record.cleanup ? 'mine' : await onChain(record, getState().authentication.activeAccount);
  if (!sessionScopeIsCurrent(getState(), scope)) return;
  if (found === 'mine') {
    const {linked, cleaned} = await linkToProfile({identityAddress: record.iAddress, fqn: record.fqn, network: record.network}, scope);
    if (!linked) return;
    await patch(r => ({status: 'ready', endedAt: r.status === 'ready' ? r.endedAt : now(), cleanup: !cleaned, hidden: r.status === 'ready' && r.hidden}));
    // A request that only gives an ID has done its work.
    if (record.only && record.hex) markAnswered(record.hex, scope.accountHash);
    return;
  }
  if (found === 'shared') {
    // At every check: the wallet's poller can write the entry back when it was reading at the same time.
    if (!(await dropFromOldScreens(record, scope)) || record.reason === 'shared') return;
    await patch({status: 'failed', reason: 'shared', endedAt: now(), hidden: false});
    return;
  }
  if (found !== 'absent' || record.status === 'failed') return;
  const said = await requesterSays(record);
  const over = record.status === 'asked' && said === 'nothing' && now() - record.at > UNCONFIRMED_LIMIT_MS;
  if (over || said === 'failed') await patch({status: 'failed', reason: said === 'failed' ? 'refused' : 'unsure', endedAt: now(), hidden: false});
}

// One check at a time per session.
let running = null;
export function checkNewIds({getState, now = Date.now}) {
  const scope = captureSessionScope(getState());
  if (!scope.accountHash) return Promise.resolve();
  if (running && running.epoch === scope.sessionEpoch && running.account === scope.accountHash) return running.run;
  const run = (async () => {
    const ids = newIdsOf(scope) ?? (await loadNewIds(scope, getState));
    for (const record of ids.filter(needsCheck)) {
      if (!sessionScopeIsCurrent(getState(), scope)) return;
      // One that hangs must not hold up the others.
      await withTimeLimit(checkOne(record, {scope, getState, now}), ONE_CHECK_MS).catch(() => {});
    }
  })()
    .catch(() => {})
    .finally(() => {
      if (running?.run === run) running = null;
    });
  running = {run, epoch: scope.sessionEpoch, account: scope.accountHash};
  return run;
}

// The user has seen it: the row goes. The record stays, so the ID, or a second one with the same request, is
// not asked for again; the row of one that was not there comes back when it is.
export const dismissNewId = (record, getState) =>
  changeNewIds(captureSessionScope(getState()), getState, ids =>
    ids.map(r => (sameId(r, record) ? {...r, hidden: true} : r)),
  ).catch(() => {});

// Home: a check on each focus, then again while it keeps the focus and one is on its way (the times of
// the free Valu ID). Returns the list, or [] while it is not read.
export function useNewIdWatch() {
  const store = useStore();
  const {ids} = useNewIds();
  const accountHash = useSelector(s => s.authentication.activeAccount?.accountHash ?? null);
  const waiting = (ids || []).some(needsCheck);
  const list = useRef(ids);
  list.current = ids;
  useFocusEffect(
    useCallback(() => {
      if (!accountHash || !waiting) return undefined;
      let alive = true;
      let timer = null;
      const run = async () => {
        await checkNewIds({getState: store.getState});
        const next = (list.current || []).filter(needsCheck).map(r => recheckDelay({claimedAt: r.at}));
        if (alive && next.length) timer = setTimeout(run, Math.min(...next));
      };
      run();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [accountHash, waiting, store]),
  );
  return ids ?? [];
}
