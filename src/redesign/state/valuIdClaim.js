// The free ValuID of "I'm new to Valu" after Create your Valu ID (Max, 2026-12-15): the claim runs
// at Creating, once the wallet's keys exist, in the background while the user goes on (identity
// check intro, Customize your profile, Welcome to ValuMe). Then the chain is checked until the ID is
// registered or failed: on Welcome to ValuMe, at app start and on each focus of Home and of the
// Profile tab (Astra review finding 5: an ID left at "Registering" must not stay so for ever).
// The ID record (state/profileLook.js writeValuId) holds the status:
//   claiming -> registering -> registered      (the chain has it; then linked to the profile)
//            -> refused {refusal}              (Customize your profile offers another name)
//   claiming -> failed                         (the chain says "absent" PENDING_LIMIT_MS after the claim)
//   claiming (never sent) -> refused 'failed'  (retryable: Customize your profile offers it again)
// A claim whose outcome the app does not know (closed, another profile opened after the request
// went out, the answer lost or unusable) stays "claiming": its ID address is known before the claim
// (freeIdAddress), so the chain check decides it as well. No second claim while one is pending.
// The record says whether the provisioning request went out (`sent`, written just before it): a
// claim stopped before that (the wallet locked while signing, the app closed) sent nothing and is
// made retryable, never shown as Registering. A "registering" claim (the server confirmed it with a
// verified reply) never expires: it is checked on, less often as it gets older (recheckDelay).
// Auto-link (Max, 2026-12-15): once the chain shows the ID as the profile's (active, in ValuID@,
// the profile's key its one primary address, minimumsignatures 1: freeValuId.js idRegistration),
// it is linked to the profile with the old UI's Link step (linkVerusId, as ValuAttestation.js does
// for a pending ID), its pending entry and its notification are removed, and the VerusID wallet is
// refreshed as the old Link step does (LinkIdentityConfirm.js: updateVerusIdWallet, then the coin
// lifecycles), so Receive pass and Share request see it. No tap. Once: the ID record keeps
// `linked`; a cleanup that fails is kept as `cleanup` and done at the next check. One check at a
// time per profile (a second caller gets the running one).
// Never shows or logs a key, a signature or a token.
import {useCallback, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {checkFreeId, claimFreeValuId, freeIdAddress, freeIdFqn, idRegistration} from '../credentials/freeValuId';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope, scopeSessionAction, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {deleteProvisionedIds, linkVerusId} from '../../actions/actions/services/dispatchers/verusid/verusid';
import {updatePendingVerusIds, updateVerusIdWallet} from '../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {dispatchRemoveNotification} from '../../actions/actions/notifications/dispatchers/notifications';
import {requestServiceStoredData} from '../../utils/auth/authBox';
import {VERUSID_SERVICE_ID} from '../../utils/constants/services';
import {VALU_ID_PENDING, markValuIdRegistered, readValuId, readValuIdStrict, useProfileLook, writeValuId} from './profileLook';

// A claim the server never confirmed ("claiming") that the chain does not show after a day is
// failed (VRSCTEST registers in about 5 minutes; a mainnet registration takes longer, never a day).
export const PENDING_LIMIT_MS = 24 * 60 * 60 * 1000;
// How often a focused screen asks the chain again while the ID is pending.
export const RECHECK_MS = 30000;
// The longest wait between two checks of a focused screen.
export const RECHECK_MAX_MS = 30 * 60 * 1000;

// The wait before the next check of a focused screen: RECHECK_MS for the first hour after the
// claim, then doubled for each further hour, at most RECHECK_MAX_MS.
export const recheckDelay = (id, now = Date.now()) => {
  const hours = id?.claimedAt != null ? Math.floor(Math.max(0, now - id.claimedAt) / 3600000) : 0;
  return Math.min(RECHECK_MAX_MS, RECHECK_MS * 2 ** Math.min(hours, 16));
};

// Account hashes with a claim running in this app run: the chain check waits for it.
const running = new Set();
export const claimRunning = accountHash => running.has(accountHash);

// The statuses that block a new claim for the profile (one ID per profile).
const HELD = ['claiming', 'registering', 'registered'];

// Claims `label` for the open profile. Resolves to the final status ('registering' | 'refused' |
// 'claiming' when the outcome is not known: the profile changed after the request went out, the
// server's answer was lost or unusable, or the result did not save) or null when nothing was
// started (no profile, a claim running, the profile has an ID already, or the storage did not
// read). Never throws.
export async function startValuIdClaim(label, {getState, now = Date.now}, deps = {}) {
  const state = getState();
  const account = state.authentication.activeAccount;
  const accountHash = account?.accountHash;
  if (!accountHash || !label || running.has(accountHash)) return null;
  // The profile and session the claim is for: every signed request is bound to them.
  const sessionScope = captureSessionScope(state);
  running.add(accountHash);
  try {
    let before;
    try {
      before = await readValuIdStrict(accountHash);
    } catch (e) {
      return null;
    }
    if (before && HELD.includes(before.status)) return null;
    const network = valuNetworkOf(account);
    const claimedAt = now();
    const pending = {
      fqn: freeIdFqn(label),
      label,
      identityAddress: freeIdAddress(label, network) ?? '',
      network,
      status: 'claiming',
      claimedAt,
      sent: false,
    };
    try {
      await writeValuId(accountHash, cur => (cur && HELD.includes(cur.status) ? undefined : pending));
    } catch (e) {
      return null;
    }
    // Nothing was sent yet: a refusal here is final ('failed' when the profile changed).
    const refuse = refusal =>
      writeValuId(accountHash, id => (id?.label === label && id.status === 'claiming' ? {...id, status: 'refused', refusal} : undefined))
        .then(() => 'refused')
        .catch(() => 'claiming');
    const guard = () => {
      if (!sessionScopeIsCurrent(getState(), sessionScope)) {
        const e = new Error('The profile changed.');
        e.code = 'SESSION_CHANGED';
        throw e;
      }
    };
    try {
      guard();
      await (deps.check ?? checkFreeId)(label, {}, {valuSessionScope: sessionScope, valuGuard: guard});
    } catch (e) {
      return refuse(e?.code === 'SESSION_CHANGED' ? 'failed' : e?.refusal ?? 'failed');
    }
    // Recorded before the provisioning request goes out; a claim without it sent nothing.
    const onSend = async () => {
      const id = await writeValuId(accountHash, cur => (cur?.label === label && cur.status === 'claiming' ? {...cur, sent: true} : undefined));
      if (!(id?.label === label && id.status === 'claiming' && id.sent)) throw new Error('not recorded');
    };
    let claimed;
    try {
      claimed = await (deps.claim ?? claimFreeValuId)(label, {getState, sessionScope, onSend});
    } catch (e) {
      // The request may have gone out: the chain decides (the derived address is in the record).
      // If it never went out, the claim can be tried again.
      if (e?.code === 'SESSION_CHANGED' || e?.outcomeUnknown) return releaseUnsent(accountHash, label);
      return refuse(e?.refusal ?? 'failed');
    }
    try {
      await writeValuId(accountHash, {
        fqn: claimed.fqn,
        label: claimed.label,
        identityAddress: claimed.identityAddress,
        network: claimed.network,
        status: 'registering',
        claimedAt,
        sent: true,
      });
      return 'registering';
    } catch (e) {
      // Still "claiming" with the same ID address: the chain check finds it.
      return 'claiming';
    }
  } finally {
    running.delete(accountHash);
  }
}

// A claim left "claiming" that never sent its request: refused ('failed'), so it can be tried
// again. Resolves to the status after it ('claiming' when it was sent or did not save).
const releaseUnsent = (accountHash, label = null) =>
  writeValuId(accountHash, id =>
    id && id.status === 'claiming' && id.sent === false && (label == null || id.label === label) ? {...id, status: 'refused', refusal: 'failed'} : undefined,
  )
    .then(id => id?.status ?? 'claiming')
    .catch(() => 'claiming');

// A pending ID, a registered one not linked yet (a link that failed, or an ID of round 1), or a
// linked one whose cleanup is still to do.
const needsCheck = id => VALU_ID_PENDING.includes(id.status) || (id.status === 'registered' && (!id.linked || id.cleanup));
export const valuIdNeedsCheck = id => !!id && needsCheck(id);

// The VerusID wallet after a link, as the old Link step refreshes it (LinkIdentityConfirm.js,
// identityRegistration/registration.js): the linked IDs into the store, then the coin lifecycles.
export async function refreshVerusIdWallet(network, context) {
  await updateVerusIdWallet(context);
  const store = require('../../store').default;
  const {setUserCoins} = require('../../actions/actionCreators');
  const {clearChainLifecycle, refreshActiveChainLifecycles} = require('../../actions/actions/intervals/dispatchers/lifecycleManager');
  const current = () => {
    if (!sessionScopeIsCurrent(store.getState(), context.sessionScope)) throw new Error('The profile changed.');
  };
  current();
  clearChainLifecycle(network, undefined, context.sessionScope);
  const state = store.getState();
  const action = setUserCoins(state.coins.activeCoinList, state.authentication.activeAccount.id);
  store.dispatch(scopeSessionAction(action, context.sessionScope));
  current();
  refreshActiveChainLifecycles(action.payload.activeCoinsForUser);
}

// After the link: removes the pending entry and its notification, then refreshes the VerusID
// wallet. Resolves to true when all of it is done. Never throws.
async function finishLink(id, context, deps) {
  let notificationUid = null;
  try {
    const data = await (deps.readService ?? (() => requestServiceStoredData(VERUSID_SERVICE_ID)))();
    notificationUid = data?.pending_ids?.[id.network]?.[id.identityAddress]?.notificationUid ?? null;
  } catch (e) {
    notificationUid = null;
  }
  try {
    await (deps.deletePending ?? deleteProvisionedIds)(id.identityAddress, id.network, context);
    await (deps.updatePending ?? updatePendingVerusIds)(context);
  } catch (e) {
    // The pending entry stays: done again at the next check.
    return false;
  }
  if (notificationUid != null) {
    try {
      (deps.removeNotification ?? dispatchRemoveNotification)(notificationUid);
    } catch (e) {
      // Only a stale notification stays.
    }
  }
  try {
    await (deps.refreshWallet ?? refreshVerusIdWallet)(id.network, context);
  } catch (e) {
    return false;
  }
  return true;
}

// Links a registered ID to the open profile (the old UI's Link step), then removes its pending
// entry and its notification and refreshes the VerusID wallet. Resolves to {linked, cleaned}.
// Never throws.
export async function linkToProfile(id, sessionScope, deps = {}) {
  const context = {sessionScope};
  try {
    await (deps.link ?? linkVerusId)(id.identityAddress, id.fqn, id.network, context);
  } catch (e) {
    return {linked: false, cleaned: false};
  }
  return {linked: true, cleaned: await finishLink(id, context, deps)};
}

// The owner address of the open profile on a network (the profile's one key), or null.
const ownerOf = (state, network) => state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;

// The check running per profile (account hash): a second caller gets it, so an ID is never linked
// twice by two checks at once.
const checking = new Map();

// One chain check of the open profile's pending ID. Resolves to its status after the check (or null
// with no ID). Expires only a claim the server never confirmed ("claiming"), and only on a
// conclusive answer of the chain ("absent"), never when the chain did not answer or the key is not
// there; a "registering" ID is checked on. A pending ID with no claim time (round 1) gets one now.
// A claim that never sent its request is made retryable. Never throws.
export function recheckValuId(ctx, deps = {}) {
  let accountHash;
  try {
    accountHash = ctx.getState().authentication.activeAccount?.accountHash;
  } catch (e) {
    return Promise.resolve(null);
  }
  if (!accountHash) return Promise.resolve(null);
  const busy = checking.get(accountHash);
  if (busy) return busy;
  const run = recheckOnce(accountHash, ctx, deps).finally(() => checking.delete(accountHash));
  checking.set(accountHash, run);
  return run;
}

async function recheckOnce(accountHash, {getState, now = Date.now}, deps) {
  try {
    const state = getState();
    let id = await readValuId(accountHash);
    if (!id || !needsCheck(id) || running.has(accountHash)) return id?.status ?? null;
    // Stopped before its request went out (no claim runs now): nothing to wait for.
    if (id.status === 'claiming' && !id.sent) return releaseUnsent(accountHash);
    // Linked already: only the cleanup is left.
    if (id.status === 'registered' && id.linked) {
      if (await finishLink(id, {sessionScope: captureSessionScope(state)}, deps)) await markValuIdRegistered(accountHash, id.identityAddress, {linked: true, cleanup: false});
      return 'registered';
    }
    if (id.claimedAt == null) {
      const seen = now();
      id = (await writeValuId(accountHash, cur => (cur && cur.identityAddress === id.identityAddress && cur.claimedAt == null ? {...cur, claimedAt: seen} : undefined))) ?? id;
    }
    const owner = ownerOf(state, id.network);
    if (!owner || !id.identityAddress) return id.status;
    const answer = await (deps.registration ?? idRegistration)(id, owner);
    // Only for the profile that was asked about.
    if (getState().authentication.activeAccount?.accountHash !== accountHash) return id.status;
    if (answer === 'registered') {
      const {linked, cleaned} = await linkToProfile(id, captureSessionScope(state), deps);
      await markValuIdRegistered(accountHash, id.identityAddress, {linked, cleanup: linked && !cleaned});
      return 'registered';
    }
    if (answer === 'absent' && id.status === 'claiming' && id.claimedAt != null && now() - id.claimedAt > PENDING_LIMIT_MS) {
      await writeValuId(accountHash, cur => (cur && cur.identityAddress === id.identityAddress && cur.status === 'claiming' ? {...cur, status: 'failed'} : undefined));
      return 'failed';
    }
    return id.status;
  } catch (e) {
    return null;
  }
}

// On each focus of the screen (also its first, at app start): a chain check of the open profile's
// pending ID, then one every RECHECK_MS while the screen keeps the focus and the ID is pending.
export function useValuIdRecheck() {
  const store = useStore();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const pending = valuIdNeedsCheck(useProfileLook(accountHash)?.valuId);
  const storeRef = useRef(store);
  storeRef.current = store;
  useFocusEffect(
    useCallback(() => {
      if (!accountHash || !pending) return undefined;
      let alive = true;
      let timer = null;
      const run = async () => {
        const after = await recheckValuId({getState: storeRef.current.getState});
        const id = await readValuId(accountHash);
        if (alive && (VALU_ID_PENDING.includes(after) || valuIdNeedsCheck(id))) timer = setTimeout(run, recheckDelay(id));
      };
      run();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [accountHash, pending]),
  );
}
