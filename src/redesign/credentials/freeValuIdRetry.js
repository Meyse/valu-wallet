// The claim of a free ValuID, sent again after the server's transient failure (staging, measured
// 2026-12-18, 2 of 2 rounds): when two users claim at the same moment, the server answers the
// second /provision-identity-request with HTTP 200, no decision and {success: false, error: "The
// name commitment for <label>... failed: Unable to prepare offer tx: bad-txns-inputs-spent"}. It
// leaves no job behind, and the same claim sent again about a second later (same label, key and ID
// address; a fresh deep link and signature) succeeded. So the user keeps the chosen ID.
// Rules (Max, 2026-12-18):
// - Only that reply is tried again (freeValuId.js isTransientProvisionFailure, error.transient).
//   Never a refusal of the name, a 4xx, an unknown outcome (outcomeUnknown: the request may have
//   been accepted), or a profile change.
// - Each try is a whole claimFreeValuId of the same label for the same profile and session: a new
//   deep link, a new signature, the same key (the session's profile) and so the same ID address
//   (freeIdAddress of the label).
// - At most RETRY_DELAYS_MS.length (3) tries after the first. Waits: 1 s plus a random 0 to 4 s
//   (two phones that failed together do not try again together; a live test with three claims at
//   the same moment had two losers retry 2.8 s and 2.9 s after the failure and collide again), then
//   5 s plus a random 0 to 2 s, then 15 s plus a random 0 to 2 s.
// - The profile and session are checked before and after each wait: another one, a profile no
//   longer in the profile list (a removal in progress), or another network or signing address of
//   the profile than at the first try stops it (SESSION_CHANGED with notSent: nothing of the next
//   try went out).
// - beforeRetry (optional): awaited before each wait; the caller records that no request is out
//   (valuIdClaim.js clears the sent mark). When it throws, no more tries: the last error stands.
// - After the last try fails, its error stands (refusal 'failed').
// The caller (state/valuIdClaim.js startValuIdClaim) is the one claim path of Creating, "Choose
// another Valu ID" and the claim from Home.
import {claimFreeValuId} from './freeValuId';
import {valuNetworkOf} from './devNetworkGuard';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';

// The fixed part of each wait, and the random part added to it (0 to RETRY_JITTER_MS[retry]).
export const RETRY_DELAYS_MS = [1000, 5000, 15000];
export const RETRY_JITTER_MS = [4000, 2000, 2000];

// The wait before try number `retry` (0 for the first retry). random: a number in [0, 1).
export const retryDelay = (retry, random = Math.random) => {
  const r = Math.min(1, Math.max(0, Number(random()) || 0));
  return RETRY_DELAYS_MS[retry] + r * RETRY_JITTER_MS[retry];
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const sessionChanged = () => {
  const e = new Error('The profile changed.');
  e.code = 'SESSION_CHANGED';
  e.notSent = true;
  return e;
};

// Whether an error of claimFreeValuId may be tried again.
export const retryable = e => !!e && e.transient === true && !e.outcomeUnknown && !e.notSent && e.code !== 'SESSION_CHANGED' && e.refusal === 'failed';

// claimFreeValuId(label, {getState, sessionScope, onSend}), tried again after the server's
// transient failure. Same result and errors as claimFreeValuId. onSend is called before the request
// of each try. deps: claimOnce (one try, default claimFreeValuId), wait (ms -> Promise), random
// (-> [0, 1)), claimDeps (deps of claimFreeValuId).
export async function claimFreeValuIdRetrying(label, {getState, sessionScope: startScope = null, onSend = null, beforeRetry = null}, deps = {}) {
  // Every try is for the profile and session of the first one (captured once here when not given).
  const sessionScope = startScope ?? captureSessionScope(getState());
  const claimOnce = deps.claimOnce ?? claimFreeValuId;
  const wait = deps.wait ?? sleep;
  const random = deps.random ?? Math.random;
  // The network and the signing address of the first try: the same key and so the same ID address.
  const anchorOf = state => {
    const account = state?.authentication?.activeAccount;
    const network = valuNetworkOf(account);
    return `${network}|${account?.keys?.[network]?.vrpc?.addresses?.[0] ?? ''}`;
  };
  const anchor = anchorOf(getState());
  const current = () => {
    const state = getState();
    if (!sessionScopeIsCurrent(state, sessionScope)) return false;
    // A profile being removed leaves the list before the session changes.
    const accounts = state.authentication?.accounts;
    if (Array.isArray(accounts) && !accounts.some(a => a?.accountHash === sessionScope.accountHash)) return false;
    return anchorOf(state) === anchor;
  };
  for (let retry = 0; ; retry++) {
    try {
      return await claimOnce(label, {getState, sessionScope, onSend}, deps.claimDeps);
    } catch (e) {
      if (!retryable(e) || retry >= RETRY_DELAYS_MS.length) throw e;
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[free ValuID] provisioning failed for a moment; trying again', JSON.stringify({retry: retry + 1}));
      if (!current()) throw sessionChanged();
      if (beforeRetry) {
        try {
          await beforeRetry();
        } catch (recordError) {
          throw e;
        }
      }
      await wait(retryDelay(retry, random));
      if (!current()) throw sessionChanged();
    }
  }
}
