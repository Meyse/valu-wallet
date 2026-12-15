// The free ValuID of "I'm new to Valu" after Create your Valu ID (Max, 2026-12-15): the claim runs
// at Creating, once the wallet's keys exist, in the background while the user goes on (identity
// check intro, Customize your profile, Welcome to ValuMe). Then the chain is checked until the ID is
// registered or failed: on Welcome to ValuMe, at app start and on each focus of Home and of the
// Profile tab (Astra review finding 5: an ID left at "Registering" must not stay so for ever).
// The ID record (state/profileLook.js writeValuId) holds the status:
//   claiming -> registering -> registered      (the chain has it)
//            -> refused {refusal}              (Customize your profile offers another name)
//   claiming | registering -> failed           (not on chain PENDING_LIMIT_MS after the claim)
// A claim that the app could not finish (closed, or another profile opened) stays "claiming": its
// ID address is known before the claim (freeIdAddress), so the chain check decides it as well.
// Never shows or logs a key, a signature or a token.
import {useCallback, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {useSelector, useStore} from 'react-redux';
import {checkFreeId, claimFreeValuId, freeIdAddress, freeIdFqn, isIdRegistered} from '../credentials/freeValuId';
import {valuNetworkOf} from '../credentials/devNetworkGuard';
import {captureSessionScope} from '../../actions/actions/updates/sessionRequests';
import {VALU_ID_PENDING, markValuIdRegistered, readValuId, useProfileLook, writeValuId} from './profileLook';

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
// 'claiming' when the profile changed during the claim) or null when nothing was started (no
// profile, a claim running, or the profile has an ID already). Never throws.
export async function startValuIdClaim(label, {getState, now = Date.now}, deps = {}) {
  const state = getState();
  const account = state.authentication.activeAccount;
  const accountHash = account?.accountHash;
  if (!accountHash || !label || running.has(accountHash)) return null;
  running.add(accountHash);
  try {
    const before = await readValuId(accountHash);
    if (before && HELD.includes(before.status)) return null;
    const network = valuNetworkOf(account);
    const sessionScope = captureSessionScope(state);
    const claimedAt = now();
    await writeValuId(accountHash, {
      fqn: freeIdFqn(label),
      label,
      identityAddress: freeIdAddress(label, network) ?? '',
      network,
      status: 'claiming',
      claimedAt,
    });
    try {
      await (deps.check ?? checkFreeId)(label);
      const claimed = await (deps.claim ?? claimFreeValuId)(label, {getState, sessionScope});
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
      // The profile changed: the request may have gone out. The chain check decides.
      if (e?.code === 'SESSION_CHANGED') return 'claiming';
      await writeValuId(accountHash, id => (id?.label === label && id.status === 'claiming' ? {...id, status: 'refused', refusal: e?.refusal ?? 'failed'} : undefined));
      return 'refused';
    }
  } catch (e) {
    return null;
  } finally {
    running.delete(accountHash);
  }
}

// The owner address of the open profile on a network (the profile's one key), or null.
const ownerOf = (state, network) => state.authentication.activeAccount?.keys?.[network]?.vrpc?.addresses?.[0] ?? null;

// One chain check of the open profile's pending ID. Resolves to its status after the check (or null
// with no ID). Never throws.
export async function recheckValuId({getState, now = Date.now}, deps = {}) {
  try {
    const state = getState();
    const accountHash = state.authentication.activeAccount?.accountHash;
    if (!accountHash) return null;
    const id = await readValuId(accountHash);
    if (!id || !VALU_ID_PENDING.includes(id.status) || running.has(accountHash)) return id?.status ?? null;
    const owner = ownerOf(state, id.network);
    if (owner && id.identityAddress && (await (deps.isRegistered ?? isIdRegistered)(id, owner))) {
      // Only for the profile that was asked about.
      if (getState().authentication.activeAccount?.accountHash !== accountHash) return id.status;
      await markValuIdRegistered(accountHash, id.identityAddress);
      return 'registered';
    }
    if (id.claimedAt != null && now() - id.claimedAt > PENDING_LIMIT_MS) {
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
  const status = useProfileLook(accountHash)?.valuId?.status ?? null;
  const pending = VALU_ID_PENDING.includes(status);
  const storeRef = useRef(store);
  storeRef.current = store;
  useFocusEffect(
    useCallback(() => {
      if (!accountHash || !pending) return undefined;
      let alive = true;
      let timer = null;
      const run = async () => {
        const after = await recheckValuId({getState: storeRef.current.getState});
        if (alive && VALU_ID_PENDING.includes(after)) timer = setTimeout(run, RECHECK_MS);
      };
      run();
      return () => {
        alive = false;
        clearTimeout(timer);
      };
    }, [accountHash, pending]),
  );
}
