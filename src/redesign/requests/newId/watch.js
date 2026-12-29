// Follows the IDs that were asked for (store.js) until the chain has them, then links them to the profile.
// Home runs it on each focus and while it stays in front, also after an app restart. The chain decides:
//   the ID is there and this profile alone can sign with it -> linked, 'ready';
//   it is not there and the requester said "failed" (a signed answer that the wallet's poller read,
//     verusid.js checkVerusIdNotificationsForUpdates) -> 'failed';
//   it is not there and the requester never confirmed the order for UNCONFIRMED_LIMIT_MS -> 'failed';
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
import {linkToProfile, recheckDelay} from '../../state/valuIdClaim';
import {markAnswered} from '../../credentials/credentialRequests';
import {changeNewIds, isOnItsWay, loadNewIds, newIdsOf, patchNewId, sameId, useNewIds} from './store';

export const UNCONFIRMED_LIMIT_MS = 60 * 60 * 1000;

const needsCheck = r => isOnItsWay(r) || r.status === 'failed' || r.cleanup;

// 'mine', 'absent' (not there, or not this profile's) or 'unknown' (no answer).
async function onChain(record, account) {
  const owner = account?.keys?.[record.network]?.vrpc?.addresses?.[0];
  if (!owner) return 'unknown';
  try {
    const coin = CoinDirectory.findCoinObj(record.network);
    VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
    const res = await getIdentity(record.systemID, record.iAddress);
    if (res?.error) return res.error.code === -5 ? 'absent' : 'unknown';
    const id = res?.result?.identity;
    if (!id || !Array.isArray(id.primaryaddresses) || id.minimumsignatures == null) return 'unknown';
    // This profile alone can sign with it, as every answer needs.
    const mine = res.result.status === 'active' && id.identityaddress === record.iAddress && id.primaryaddresses.includes(owner) && Number(id.minimumsignatures) === 1;
    return mine ? 'mine' : 'absent';
  } catch (e) {
    return 'unknown';
  }
}

// What the wallet keeps of the requester's signed answers: 'failed', 'confirmed', 'nothing', or null (not read).
async function requesterSays(record) {
  try {
    const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
    const entry = data?.pending_ids?.[record.network]?.[record.iAddress];
    return !entry ? 'nothing' : entry.status === NOTIFICATION_TYPE_VERUSID_FAILED ? 'failed' : 'confirmed';
  } catch (e) {
    return null;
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
  if (found !== 'absent' || record.status === 'failed') return;
  const said = await requesterSays(record);
  const over = record.status === 'asked' && said === 'nothing' && now() - record.at > UNCONFIRMED_LIMIT_MS;
  if (over || said === 'failed') await patch({status: 'failed', endedAt: now(), hidden: false});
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
      await checkOne(record, {scope, getState, now});
    }
  })()
    .catch(() => {})
    .finally(() => {
      if (running?.run === run) running = null;
    });
  running = {run, epoch: scope.sessionEpoch, account: scope.accountHash};
  return run;
}

// The user has seen it. A ready one goes. Any other only hides: its record stays, so it is not asked for
// twice, and its row comes back when the ID is there.
export const dismissNewId = (record, getState) =>
  changeNewIds(captureSessionScope(getState()), getState, ids =>
    ids.flatMap(r => (!sameId(r, record) ? [r] : r.status === 'ready' && !r.cleanup ? [] : [{...r, hidden: true}])),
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
