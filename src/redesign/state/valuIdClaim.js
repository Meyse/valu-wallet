// The free ValuID of "I'm new to Valu" after Create your Valu ID (Max, 2026-12-15): the claim runs
// at Creating, once the wallet's keys exist, in the background while the user goes on (identity
// check intro, Customize your profile, Welcome to Valu Wallet). Then the chain is checked until the ID is
// registered or failed: on Welcome to Valu Wallet, at app start and on each focus of Home and of the
// Profile tab (Astra review finding 5: an ID left at "Registering" must not stay so for ever).
// The ID record (state/profileLook.js writeValuId) holds the status:
//   claiming -> registering -> registered      (the chain has it; then linked to the profile)
//            -> refused {refusal}              (Customize your profile offers another name)
//   claiming -> failed                         (the chain says "absent" PENDING_LIMIT_MS after the claim)
//   claiming (never sent) -> refused 'failed'  (retryable: Customize your profile offers it again)
// The server's transient failure of a claim (two claims at the same moment) is tried again with the
// same label, up to 3 times, while the record stays "claiming" (freeValuIdRetry.js).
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
// The Valu server's job (QA 2, Max 2026-12-15; valuapi cff4cef): while a claim whose request went
// out is pending and the chain does not have the ID, the check also reads the provisioning job of
// the profile (POST /attestation-status, data.identity.provisioning: null (no job) | committed |
// registered | failed; readProvisioning), at most every SERVER_READ_MS:
//   failed (a job older than 30 min, or an error of registeridentity) with the chain's conclusive
//     "absent" -> failed: Home shows "not made" and another Valu ID can be claimed. The reply names
//     no claim: it is the profile's latest job. It counts for a claim the server confirmed
//     ("registering": its job is the latest), and for an unconfirmed one ("claiming") only from
//     SERVER_FAIL_GRACE_MS after the claim, when a request that reached the server has its own job
//     (Astra review: an earlier failed job must not fail a new claim at once);
//   null (no job) -> kept pending as server 'none': Home says it takes longer, the checks go on;
//   committed, registered -> kept pending (the chain decides "registered").
// A read that fails or answers something else changes nothing.
// Never shows or logs a key, a signature or a token.
import {useCallback, useRef, useSyncExternalStore} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {serverTextOf} from '../credentials/serverText';
import {checkFreeId, freeIdAddress, freeIdFqn, idRegistration} from '../credentials/freeValuId';
import {claimFreeValuIdRetrying} from '../credentials/freeValuIdRetry';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope, scopeSessionAction, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {deleteProvisionedIds, linkVerusId} from '../../actions/actions/services/dispatchers/verusid/verusid';
import {updatePendingVerusIds, updateVerusIdWallet} from '../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {dispatchRemoveNotification} from '../../actions/actions/notifications/dispatchers/notifications';
import {requestServiceStoredData} from '../../utils/auth/authBox';
import {NOTIFICATION_TYPE_VERUSID_FAILED, VERUSID_SERVICE_ID} from '../../utils/constants/services';
import {VALU_ID_PENDING, markValuIdRegistered, readValuId, readValuIdStrict, useProfileLook, writeValuId} from './profileLook';
import ValuProvider from '../../utils/services/ValuProvider';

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
// The record of a claim from the moment it starts (memory, per account hash), until the claim ends:
// Home shows "Making your Valu ID" at once (state/oneIdPerApp.js shownLook), not the old offer row
// while the record is still being stored (QA r12: about 2 seconds after Continue).
const starts = new Map();
const startListeners = new Set();
const setStart = (accountHash, pending) => {
  if (pending) starts.set(accountHash, pending);
  else starts.delete(accountHash);
  startListeners.forEach(fn => fn());
};
export const claimStartOf = accountHash => (accountHash ? starts.get(accountHash) ?? null : null);
const subscribeStarts = fn => {
  startListeners.add(fn);
  return () => startListeners.delete(fn);
};
export const useClaimStart = accountHash => useSyncExternalStore(subscribeStarts, () => claimStartOf(accountHash));

// The statuses that block a new claim for the profile (one ID per profile). A "claiming" record that
// never sent its request holds nothing once no claim runs (the app stopped during it).
const HELD = ['claiming', 'registering', 'registered'];
const holds = id => !!id && HELD.includes(id.status) && !(id.status === 'claiming' && id.sent === false);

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
  setStart(accountHash, pending);
  try {
    let before;
    try {
      before = await readValuIdStrict(accountHash);
    } catch (e) {
      return null;
    }
    if (holds(before)) return null;
    try {
      await writeValuId(accountHash, cur => (holds(cur) ? undefined : pending));
    } catch (e) {
      return null;
    }
    // Nothing was sent yet: a refusal here is final ('failed' when the profile changed).
    const refuse = (refusal, cause = null) =>
      writeValuId(accountHash, id => (id?.label === label && id.status === 'claiming' ? {...id, status: 'refused', refusal, ...(cause ? {cause} : {})} : undefined))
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
    // Before the wait of a retry (freeValuIdRetry.js): the server refused the last request with its
    // transient failure and holds no job, so no request is out. The record says so (sent: false)
    // while the claim waits; it stays "claiming" (the ID is shown as being made). An app closed
    // during the wait then finds an unsent claim and makes it retryable (releaseUnsent). The next
    // try marks it sent again (onSend).
    const beforeRetry = async () => {
      const id = await writeValuId(accountHash, cur => (cur?.label === label && cur.status === 'claiming' ? {...cur, sent: false} : undefined));
      if (!(id?.label === label && id.status === 'claiming' && id.sent === false)) throw new Error('not recorded');
    };
    let claimed;
    try {
      claimed = await claimFreeValuIdRetrying(
        label,
        {getState, sessionScope, onSend, beforeRetry},
        {...(deps.claim ? {claimOnce: deps.claim} : {}), ...(deps.wait ? {wait: deps.wait} : {}), ...(deps.random ? {random: deps.random} : {})},
      );
    } catch (e) {
      // The request may have gone out: the chain decides (the derived address is in the record).
      // If it never went out, the claim can be tried again.
      // A stop before the request left (notSent): nothing went out, as without the sent mark.
      if (e?.notSent) return releaseClaim(accountHash, label);
      if (e?.code === 'SESSION_CHANGED' || e?.outcomeUnknown) return releaseUnsent(accountHash, label);
      return refuse(e?.refusal ?? 'failed', e?.serverError);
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
    setStart(accountHash, null);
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

// A claim of `label` whose request never left (stopped before it went out): refused ('failed'),
// whatever its sent mark says.
const releaseClaim = (accountHash, label) =>
  writeValuId(accountHash, id => (id && id.status === 'claiming' && id.label === label ? {...id, status: 'refused', refusal: 'failed'} : undefined))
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
  let done = true;
  // The notification first: its uid is kept only in the pending entry.
  if (notificationUid != null) {
    try {
      await (deps.removeNotification ?? dispatchRemoveNotification)(notificationUid);
    } catch (e) {
      done = false;
    }
  }
  if (done) {
    try {
      await (deps.deletePending ?? deleteProvisionedIds)(id.identityAddress, id.network, context);
      await (deps.updatePending ?? updatePendingVerusIds)(context);
    } catch (e) {
      // The pending entry stays: done again at the next check.
      done = false;
    }
  }
  // The linked ID reaches the wallet (Receive pass, Share request) even when the cleanup failed.
  try {
    await (deps.refreshWallet ?? refreshVerusIdWallet)(id.network, context);
  } catch (e) {
    done = false;
  }
  return done;
}

// Links a registered ID to the open profile (the old UI's Link step), then removes its pending
// entry and its notification and refreshes the VerusID wallet. Resolves to {linked, cleaned}.
// Never throws.
export async function linkToProfile(id, sessionScope, deps = {}) {
  const context = {sessionScope};
  try {
    // False: a connected app uses this ID as its shared storage. It is not linked then, and the next check
    // tries again: the ID links once the user takes it back (Profile, Connected apps).
    const linked = await (deps.link ?? linkVerusId)(id.identityAddress, id.fqn, id.network, context);
    if (linked === false) return {linked: false, cleaned: false};
  } catch (e) {
    return {linked: false, cleaned: false};
  }
  return {linked: true, cleaned: await finishLink(id, context, deps)};
}

// The owner address of the open profile on a network (the profile's one key), or null.
const ownerOf = (state, network) => state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;

// Whether the pending entry of the ID says the service failed it (verified by the old poller,
// verusid.js checkVerusIdNotificationsForUpdates). false on any error.
async function serviceSaysFailed(id, deps) {
  try {
    const data = await (deps.readService ?? (() => requestServiceStoredData(VERUSID_SERVICE_ID)))();
    return data?.pending_ids?.[id.network]?.[id.identityAddress]?.status === NOTIFICATION_TYPE_VERUSID_FAILED;
  } catch (e) {
    return false;
  }
}

// The least time between two reads of the server's provisioning job for one profile.
export const SERVER_READ_MS = 60000;
// An unconfirmed claim: the server's "failed" counts from this long after the claim.
export const SERVER_FAIL_GRACE_MS = 5 * 60 * 1000;
const jobCauses = new Map(); // accountHash -> the server's text of a failed job (sanitized)
const serverReadAt = new Map(); // accountHash -> time of the last read

// The provisioning job the Valu server reports for the open profile: null (no job), 'committed',
// 'registered', 'failed', or undefined when the read failed or the answer is none of these (then
// nothing changes). sessionScope: the profile the read is for. Never throws.
export async function readProvisioning(sessionScope, deps = {}) {
  try {
    const {reply} = await (deps.attestationStatus ?? (opts => ValuProvider.checkAttestationStatus(opts)))({sessionScope});
    if (!reply || reply.success !== true || !reply.data || typeof reply.data !== 'object') return undefined;
    const identity = reply.data.identity;
    if (!identity || typeof identity !== 'object' || !('provisioning' in identity)) return undefined;
    const job = identity.provisioning;
    if (job === null) return null;
    const state = typeof job === 'string' ? job : job && typeof job === 'object' ? job.status ?? job.state : undefined;
    if (state === 'failed') {
      const why = serverTextOf(job && typeof job === 'object' ? job.error ?? job.error_desc ?? job.message : null);
      if (why) jobCauses.set(sessionScope?.accountHash ?? '', why);
    }
    return ['committed', 'registered', 'failed'].includes(state) ? state : undefined;
  } catch (e) {
    return undefined;
  }
}

// The server's job, read for a pending ID whose request went out, at most every SERVER_READ_MS per
// profile. undefined when not read.
async function serverJobOf(accountHash, id, sessionScope, now, deps) {
  if (!VALU_ID_PENDING.includes(id.status) || id.sent === false) return undefined;
  const last = serverReadAt.get(accountHash);
  if (last != null && now - last < SERVER_READ_MS) return undefined;
  serverReadAt.set(accountHash, now);
  return readProvisioning(sessionScope, deps);
}
// Tests: forget the read times.
export const resetServerReads = () => {
  serverReadAt.clear();
  jobCauses.clear();
};

// The check running per profile (account hash): a second caller gets it, so an ID is never linked
// twice by two checks at once.
const checking = new Map();

// Runs task as the profile's chain check: a recheckValuId that starts meanwhile gets this run (it
// resolves to null) instead of checking and linking by itself; the task waits for a check that runs.
// Used by the chain search of a restored profile (valuIdSearch.js) while it writes and links a found
// ID. Resolves or rejects as task.
export function holdValuIdCheck(accountHash, task) {
  const before = checking.get(accountHash) ?? Promise.resolve();
  const run = before.catch(() => null).then(task);
  const held = run.then(
    () => null,
    () => null,
  );
  checking.set(accountHash, held);
  held.finally(() => {
    if (checking.get(accountHash) === held) checking.delete(accountHash);
  });
  return run;
}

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
    // A record of an earlier version can hold an address that the server named and that is not
    // the label's own: the derived address is tracked instead, as a claim not confirmed.
    const derived = id.label ? freeIdAddress(id.label, id.network) : null;
    if (derived && derived !== id.identityAddress && VALU_ID_PENDING.includes(id.status)) {
      const stored = id.identityAddress;
      id =
        (await writeValuId(accountHash, cur =>
          cur && cur.identityAddress === stored && VALU_ID_PENDING.includes(cur.status) ? {...cur, identityAddress: derived, status: 'claiming', sent: true} : undefined,
        )) ?? id;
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
    // The Valu server's job for the profile (see the top of the file).
    const job = await serverJobOf(accountHash, id, captureSessionScope(state), now(), deps);
    if (getState().authentication.activeAccount?.accountHash !== accountHash) return id.status;
    const failedIsOurs = id.status === 'registering' || (id.claimedAt != null && now() - id.claimedAt >= SERVER_FAIL_GRACE_MS);
    if (job === 'failed' && answer === 'absent' && failedIsOurs) {
      const cause = jobCauses.get(accountHash);
      if (cause && typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[free ValuID] provisioning job failed', JSON.stringify({serverError: cause}));
      await writeValuId(accountHash, cur =>
        cur && cur.identityAddress === id.identityAddress && VALU_ID_PENDING.includes(cur.status) ? {...cur, status: 'failed', ...(cause ? {cause} : {})} : undefined,
      );
      return 'failed';
    }
    const server = job === null ? 'none' : job === 'committed' || job === 'registered' ? job : undefined;
    if (server !== undefined && server !== id.server) {
      id =
        (await writeValuId(accountHash, cur =>
          cur && cur.identityAddress === id.identityAddress && VALU_ID_PENDING.includes(cur.status) ? {...cur, server} : undefined,
        )) ?? id;
    }
    // A job the service reports as failed (a verified reply, saved on the pending entry by the old
    // provisioning poller) and that the chain does not have: failed, so another name can be tried.
    if (answer === 'absent' && (await serviceSaysFailed(id, deps))) {
      await writeValuId(accountHash, cur => (cur && cur.identityAddress === id.identityAddress && VALU_ID_PENDING.includes(cur.status) ? {...cur, status: 'failed'} : undefined));
      return 'failed';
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
