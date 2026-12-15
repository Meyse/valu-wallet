// The free ValuID of "I'm new to Valu" after Create your Valu ID (Max, 2026-12-15): the claim runs
// at Creating, once the wallet's keys exist, in the background while the user goes on (identity
// check intro, Customize your profile, Welcome to ValuMe). Then the chain is checked until the ID is
// registered or failed: on Welcome to ValuMe, at app start and on each focus of Home and of the
// Profile tab (Astra review finding 5: an ID left at "Registering" must not stay so for ever).
// The ID record (state/profileLook.js writeValuId) holds the status:
//   claiming -> registering -> registered      (the chain has it; then linked to the profile)
//            -> refused {refusal}              (Customize your profile offers another name)
//   claiming | registering -> failed           (the chain says "absent" PENDING_LIMIT_MS after the claim)
// A claim whose outcome the app does not know (closed, another profile opened after the request
// went out, the answer lost or unusable) stays "claiming": its ID address is known before the claim
// (freeIdAddress), so the chain check decides it as well. No second claim while one is pending.
// Auto-link (Max, 2026-12-15): once the chain shows the ID as the profile's (active, in ValuID@,
// the profile's key its one primary address, minimumsignatures 1: freeValuId.js idRegistration),
// it is linked to the profile with the old UI's Link step (linkVerusId, as ValuAttestation.js does
// for a pending ID), its pending entry and its notification are removed, and Receive pass and
// Share request see it. No tap. Once: the ID record keeps `linked`; linking again is harmless (the
// same key in linked_ids).
// Never shows or logs a key, a signature or a token.
import {useCallback, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {checkFreeId, claimFreeValuId, freeIdAddress, freeIdFqn, idRegistration} from '../credentials/freeValuId';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {deleteProvisionedIds, linkVerusId} from '../../actions/actions/services/dispatchers/verusid/verusid';
import {updatePendingVerusIds} from '../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {dispatchRemoveNotification} from '../../actions/actions/notifications/dispatchers/notifications';
import {requestServiceStoredData} from '../../utils/auth/authBox';
import {VERUSID_SERVICE_ID} from '../../utils/constants/services';
import {VALU_ID_PENDING, markValuIdRegistered, readValuId, readValuIdStrict, useProfileLook, writeValuId} from './profileLook';

// A pending ID that the chain does not show after a day is failed (VRSCTEST registers in about 5
// minutes; a mainnet registration takes longer, never a day).
export const PENDING_LIMIT_MS = 24 * 60 * 60 * 1000;
// How often a focused screen asks the chain again while the ID is pending.
export const RECHECK_MS = 30000;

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
    let claimed;
    try {
      claimed = await (deps.claim ?? claimFreeValuId)(label, {getState, sessionScope});
    } catch (e) {
      // The request may have gone out: the chain decides (the derived address is in the record).
      if (e?.code === 'SESSION_CHANGED' || e?.outcomeUnknown) return 'claiming';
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

// A pending ID, or a registered one not linked yet (a link that failed, or an ID of round 1).
const needsCheck = id => VALU_ID_PENDING.includes(id.status) || (id.status === 'registered' && !id.linked);
export const valuIdNeedsCheck = id => !!id && needsCheck(id);

// Links a registered ID to the open profile (the old UI's Link step), then removes its pending
// entry and its notification. Resolves to true when linked. Never throws.
export async function linkToProfile(id, sessionScope, deps = {}) {
  const context = {sessionScope};
  try {
    await (deps.link ?? linkVerusId)(id.identityAddress, id.fqn, id.network, context);
  } catch (e) {
    return false;
  }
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
    // The pending entry stays; the old ID screens remove a linked one themselves.
  }
  if (notificationUid != null) {
    try {
      (deps.removeNotification ?? dispatchRemoveNotification)(notificationUid);
    } catch (e) {
      // Only a stale notification stays.
    }
  }
  return true;
}

// The owner address of the open profile on a network (the profile's one key), or null.
const ownerOf = (state, network) => state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;

// One chain check of the open profile's pending ID. Resolves to its status after the check (or null
// with no ID). Expires a pending ID only on a conclusive answer of the chain ("absent"), never when
// the chain did not answer or the key is not there. A pending ID with no claim time (round 1) gets
// one now. Never throws.
export async function recheckValuId({getState, now = Date.now}, deps = {}) {
  try {
    const state = getState();
    const accountHash = state.authentication.activeAccount?.accountHash;
    if (!accountHash) return null;
    let id = await readValuId(accountHash);
    if (!id || !needsCheck(id) || running.has(accountHash)) return id?.status ?? null;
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
      const linked = await linkToProfile(id, captureSessionScope(state), deps);
      await markValuIdRegistered(accountHash, id.identityAddress, {linked});
      return 'registered';
    }
    if (answer === 'absent' && id.claimedAt != null && now() - id.claimedAt > PENDING_LIMIT_MS) {
      await writeValuId(accountHash, cur =>
        cur && cur.identityAddress === id.identityAddress && VALU_ID_PENDING.includes(cur.status) ? {...cur, status: 'failed'} : undefined,
      );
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
        if (alive && (VALU_ID_PENDING.includes(after) || valuIdNeedsCheck(id))) timer = setTimeout(run, RECHECK_MS);
      };
      run();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [accountHash, pending]),
  );
}
