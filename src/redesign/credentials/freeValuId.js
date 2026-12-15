// The free ValuID of "I'm new to Valu" (Max, 2026-12-15; team note: after the wallet is set up, a
// user with no ID is offered a free one, the chosen name with four digits at the end, gated by the
// server, which refuses the names of its ban list). The screen shows the exact full ID before the
// claim. The claim is the old UI's ValuID provisioning (ValuAttestation.js provisionNewIdentity,
// ValuChooseIdentity.js), moved here for the new UI; the old screens are unchanged.
// Server facts (valuapi source, read by the orchestrator 2026-12-15; not run live):
// - The server neither adds nor checks the four digits: the app makes them and sends the full label.
// - Provisioning takes only /^[A-Za-z0-9_-]+$/, at most 33 characters with the digits; the
//   availability check also takes spaces, so the label is made before the check.
// - Banned and taken give the same reply (available: false, HTTP 200): one message for both. The
//   ban list matches substrings, so a normal name can be refused.
// - The server uses its own parent ID (VALU_ID) and ignores the parent that the app sends.
// - One provisioning job per profile and per name at a time.
// Requests of a claim (Valu API, signed per request by ValuService; no secret in a body):
//   1. POST /check-identity-available {identityName: label}           -> data.available
//   2. POST /valu-id-deeplink {identityName: label, isNew: true}       -> LoginConsentRequest deep link
//   3. POST /provision-identity-request <signed LoginConsentProvisioningRequest>: signing address
//      (the profile's R-address), challenge {challenge_id, created_at, name: label, system_id,
//      parent}, signed with the profile's key on the phone  -> LoginConsentProvisioningResponse
//   4. the response is verified (Valu's signature and signer) and the ID is kept as pending in the
//      wallet (setRequestedVerusId, as the old UI) until the chain has it (about 4.5 min on
//      VRSCTEST). The chain is then read with getidentity (isIdRegistered).
// Never shows a server text: refusals map to fixed plain texts (ID_REFUSALS).
import {primitives} from 'verusid-ts-client';
import ValuProvider from '../../utils/services/ValuProvider';
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {signIdProvisioningRequest} from '../../utils/api/channels/vrpc/requests/signIdProvisioningRequest';
import {verifyIdProvisioningResponse} from '../../utils/api/channels/vrpc/requests/verifyIdProvisioningResponse';
import {getIdentity} from '../../utils/api/channels/verusid/callCreators';
import {setRequestedVerusId} from '../../actions/actions/services/dispatchers/verusid/verusid';
import {updatePendingVerusIds} from '../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager';
import {captureSessionScope, sessionScopeIsCurrent} from '../../actions/actions/updates/sessionRequests';
import {NOTIFICATION_TYPE_VERUSID_PENDING} from '../../utils/constants/services';
import {randomBytes} from '../../utils/crypto/randomBytes';

export const FREE_ID = {
  // The namespace text after the label (the old UI shows ".valuid@").
  namespace: 'valuid@',
  // Sent as the challenge parent, as the old UI (ValuAttestation.js:174); the server uses its own.
  parent: 'iQ2TqQot9W7mLrcCRJKnAZmaPTTY6sx4S4',
  digits: 4,
  // The whole label, digits included.
  labelMax: 33,
};

// The ID label of a name: spaces become "_", other characters outside [A-Za-z0-9_-] are left out,
// lower case (Verus names ignore case), the name part cut so that "<name>_<4 digits>" is at most
// 33 characters. null when no character of the name is left (no ID can be made from it).
// "Bob Stones" + "4821" -> "bob_stones_4821"
export const freeIdLabel = (name, digits) => {
  const part = String(name ?? '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .toLowerCase()
    .slice(0, FREE_ID.labelMax - FREE_ID.digits - 1)
    .replace(/[_-]+$/, '');
  if (!part.replace(/[_-]/g, '') || !/^[1-9][0-9]{3}$/.test(String(digits ?? ''))) return null;
  return `${part}_${digits}`;
};

// "bob_stones_4821" -> "bob_stones_4821.valuid@"
export const freeIdFqn = label => `${label}.${FREE_ID.namespace}`;

// Four random digits, 1000 to 9999, from the phone's secure random source.
export async function randomIdDigits(bytes = randomBytes) {
  for (;;) {
    const b = await bytes(2);
    const n = b[0] * 256 + b[1];
    // 63000 = 7 x 9000: no value is more likely than another.
    if (n < 63000) return String(1000 + (n % 9000));
  }
}

// Fixed plain texts. 'unavailable': banned and taken (the server says the same for both).
export const ID_REFUSALS = {
  unavailable: 'This name is not available. Try another name.',
  offline: 'You are offline. Connect to the internet and try again.',
  failed: 'Your ID was not made. Try again, or skip and get an ID later.',
};
export const ID_NAME_HINT = 'Use letters or numbers in your name to get a free ID.';

// What a failed step is, from the error or the reply. Never the server's own words.
export const refusalOf = errorOrReply => {
  // A server or transport failure is no refusal of the name (an HTTP 503 says "unavailable" too).
  const status = Number(errorOrReply?.status ?? 0);
  if (status >= 500) return 'failed';
  const text = `${errorOrReply?.code ?? ''} ${errorOrReply?.message ?? ''} ${errorOrReply?.error ?? ''}`.toLowerCase();
  if (/not available|unavailable|taken|already exists|banned|not allowed/.test(text)) return 'unavailable';
  if (/network error|offline|timeout|econn/.test(text)) return 'offline';
  return 'failed';
};

const refused = kind => {
  const e = new Error(ID_REFUSALS[kind] ?? ID_REFUSALS.failed);
  e.refusal = kind;
  return e;
};

const networkOf = account => (Object.keys(account?.testnetOverrides ?? {}).length > 0 ? 'VRSCTEST' : 'VRSC');

// Checks the label the user sees. No new digits here: the screen shows the exact ID it claims.
// Throws an error with `refusal` ('unavailable' | 'offline' | 'failed').
export async function checkFreeId(label, deps = {}) {
  const check = deps.checkAvailable ?? (name => ValuProvider.checkIdentityAvailable(name));
  let reply;
  try {
    reply = await check(label);
  } catch (e) {
    throw refused(refusalOf(e));
  }
  if (!reply?.success) throw refused(refusalOf(reply));
  if (reply.data?.available !== true) throw refused('unavailable');
}

// Claims the ID of `label` for the open profile (checkFreeId first). Returns {fqn, label,
// identityAddress, network}. Throws an error with `refusal`, or with code SESSION_CHANGED when the
// profile changed (nothing more is sent then). sessionScope: the profile and session the caller
// started for (captured before its first request); a claim for another one sends nothing.
export async function claimFreeValuId(label, {getState, sessionScope: startScope = null}, deps = {}) {
  const fqn = freeIdFqn(label);
  const valu = deps.valu ?? ValuProvider;
  const state = getState();
  const sessionScope = startScope ?? captureSessionScope(state);
  if (!sessionScopeIsCurrent(state, sessionScope)) {
    const e = new Error('The profile changed.');
    e.code = 'SESSION_CHANGED';
    throw e;
  }
  const account = state.authentication.activeAccount;
  const network = networkOf(account);
  const coinObj = (deps.findCoin ?? (id => CoinDirectory.findCoinObj(id)))(network);
  const requestContext = {sessionScope};
  const assertCurrent = () => {
    if (!sessionScopeIsCurrent(getState(), sessionScope)) {
      const e = new Error('The profile changed.');
      e.code = 'SESSION_CHANGED';
      throw e;
    }
  };
  const signingAddress = account?.keys?.[network]?.vrpc?.addresses?.[0];
  if (!signingAddress) throw refused('failed');

  const call = async fn => {
    try {
      return await fn();
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      throw refused(refusalOf(e));
    }
  };

  const link = await call(() => valu.getValuIdDeepLink({identityName: label, isNew: true}));
  assertCurrent();
  if (link?.success === false || !link?.data) throw refused(refusalOf(link));
  const loginRequest = primitives.LoginConsentRequest.fromWalletDeeplinkUri(link.data);
  const provisionRequest = new primitives.LoginConsentProvisioningRequest({
    signing_address: signingAddress,
    challenge: new primitives.LoginConsentProvisioningChallenge({
      challenge_id: loginRequest.challenge.challenge_id,
      created_at: Number((Date.now() / 1000).toFixed(0)),
      name: label,
      system_id: loginRequest.system_id,
      parent: FREE_ID.parent,
    }),
  });
  assertCurrent();
  const signed = await (deps.sign ?? signIdProvisioningRequest)(coinObj, provisionRequest, requestContext);
  // The claim is the one step that cannot be taken back: the check stays next to it.
  assertCurrent();
  const reply = await call(() => valu.provisionIdentityRequest(signed));
  assertCurrent();
  if (!reply || reply.error || reply.success === false) throw refused(refusalOf(reply));

  // Only a reply that Valu signed counts (as handleProvisioningResponse of the deep link flow).
  const verified = await call(() => (deps.verify ?? verifyIdProvisioningResponse)(coinObj, reply));
  assertCurrent();
  if (!verified) throw refused('failed');
  const response = new primitives.LoginConsentProvisioningResponse(reply);
  if (response.signing_id !== loginRequest.signing_id) throw refused('failed');
  const {result, request: answered} = response.decision;
  // The reply must answer this request: this challenge, this profile's address, this name.
  if (answered && (answered.signing_address !== signingAddress || answered.challenge?.challenge_id !== loginRequest.challenge.challenge_id)) {
    throw refused('failed');
  }
  if (result?.fully_qualified_name && !result.fully_qualified_name.toLowerCase().startsWith(`${label.toLowerCase()}.`)) {
    throw refused('failed');
  }
  if (!result) throw refused('failed');
  if (result.state === primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED.vdxfid) {
    throw refused(refusalOf({message: result.error_desc}));
  }
  const identityAddress = result.identity_address;
  if (!identityAddress) throw refused('failed');

  // Pending in the wallet, as the old UI keeps it (the old ID screens show it and link it).
  await (deps.setRequested ?? setRequestedVerusId)(
    identityAddress,
    {
      status: NOTIFICATION_TYPE_VERUSID_PENDING,
      fqn,
      signingId: loginRequest.signing_id,
      createdAt: Number((Date.now() / 1000).toFixed(0)),
      infoUri: result.info_uri,
      provisioningName: label,
    },
    coinObj.id,
    requestContext,
  );
  assertCurrent();
  await (deps.updatePending ?? updatePendingVerusIds)(requestContext).catch(() => {});
  return {fqn, label, identityAddress, network};
}

// Whether the chain has the ID now (the registration ended): an ID at that address with the
// claimed name, which the profile's address controls. false on any error or mismatch: the caller
// asks again later.
export async function isIdRegistered({identityAddress, network, label}, ownerAddress, deps = {}) {
  try {
    const coinObj = (deps.findCoin ?? (id => CoinDirectory.findCoinObj(id)))(network);
    const res = await (deps.getIdentity ?? getIdentity)(coinObj.system_id, identityAddress);
    const identity = res?.result?.identity;
    if (res?.error || !identity) return false;
    if (label && String(identity.name ?? '').toLowerCase() !== label.toLowerCase()) return false;
    return Array.isArray(identity.primaryaddresses) && identity.primaryaddresses.includes(ownerAddress);
  } catch (e) {
    return false;
  }
}
