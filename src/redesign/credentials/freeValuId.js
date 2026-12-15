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
// Never shows a server text: refusals map to fixed plain texts (ID_REFUSALS). In a dev build each
// failed step logs the server's reason (step, HTTP status, code, the server's error text; never a
// token, key or signed body), so QA can see why a claim failed.
// The reply's signature (Android QA 2026-12-15, reproduced from Node the same day): the VRSCTEST
// server accepts the claim and starts the registration, but its signature on the reply does not
// verify (verifyIdProvisioningResponse false; the daemon's verifyhash false too). The old UI never
// checks it. So on VRSCTEST only, a reply that fails the check does not refuse the claim (the
// server is making the ID, and a second claim is refused as "already running"), when its ID address
// is the one the app derives itself from the label and the ValuID@ parent: the reply then decides
// nothing the app did not know. Its status URL (info_uri) is not kept. The ID stays "registering"
// until the chain has it (isIdRegistered). On VRSC the reply must verify.
// Cause (server team 2026-12-15): the server put `parent` in decision.result, and
// verus-typescript-primitives drops result.parent when it rebuilds the reply from JSON, so the
// signed hash differs. Fixed in valuapi cff4cef, not deployed yet. After the deploy, set
// ACCEPT_UNSIGNED_VRSCTEST_REPLY to false (one place). The app never reads result.parent: the fully
// qualified name carries the parent.
// Before the wallet exists ("I'm new to Valu", Create your Valu ID): the public name check
// (GET /checkvaluname, no account; ban list and a chain lookup of the name). The signed check and
// the claim run at Creating, once the keys exist (state/valuIdClaim.js).
import axios from 'axios';
import {primitives} from 'verusid-ts-client';
import {nameAndParentAddrToIAddr} from 'verus-typescript-primitives';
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
import {VALU_URL} from '../../utils/constants/constants';
import {VALU_NETWORK_HEADER} from '../../utils/services/ValuService';
import {DEV_MAINNET_BLOCK, blocksMainnetInDev, valuNetworkOf} from './devNetworkGuard';

// The VRSCTEST stopgap above. false once valuapi cff4cef is live.
export const ACCEPT_UNSIGNED_VRSCTEST_REPLY = true;

export const FREE_ID = {
  // The namespace text after the label (the old UI shows ".valuid@").
  namespace: 'valuid@',
  // Sent as the challenge parent, as the old UI (ValuAttestation.js:174); the server uses its own.
  parent: 'iQ2TqQot9W7mLrcCRJKnAZmaPTTY6sx4S4',
  // The ValuID@ namespace that the server registers in, per network (VRSCTEST: the server's VALU_ID,
  // the ValuID identity on the testnet chain, the signer of its deep links; 2026-12-15).
  parents: {VRSCTEST: 'iBAkjbAzw9ruR4nRbud9UGzrPftmkpU4GQ', VRSC: 'iQ2TqQot9W7mLrcCRJKnAZmaPTTY6sx4S4'},
  digits: 4,
  // The whole label, digits included.
  labelMax: 33,
  // The name part (before "_<digits>"): at least 3 letters or numbers (Figma hint "Minimum 3
  // characters").
  nameMin: 3,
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

// The name part of a label ("bob_stones_4821" -> "bob_stones").
export const freeIdNamePart = label => String(label ?? '').replace(/_[1-9][0-9]{3}$/, '');

// Whether a name gives a label whose name part has at least FREE_ID.nameMin letters or numbers.
export const freeIdNameLongEnough = name => freeIdNamePart(freeIdLabel(name, '1000') ?? '').replace(/[_-]/g, '').length >= FREE_ID.nameMin;

// The ID address of a label in the ValuID@ namespace of a network (the address the server
// registers; the chain check reads it before the claim's reply is known). null on an error.
export const freeIdAddress = (label, network) => {
  try {
    const parent = FREE_ID.parents[network];
    return parent ? nameAndParentAddrToIAddr(label, parent) : null;
  } catch (e) {
    return null;
  }
};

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
// 'busy': the service is busy, or this profile has an ID being made already.
export const ID_REFUSALS = {
  unavailable: 'This name is not available. Try another name.',
  offline: 'You are offline. Connect to the internet and try again.',
  devMainnet: DEV_MAINNET_BLOCK.body,
  busy: 'The ID service is busy, or an ID for this profile is already being made. Try again in a few minutes, or skip.',
  failed: 'Your ID was not made. Try again, or skip and get an ID later.',
};
export const ID_NAME_HINT = 'Use letters or numbers in your name to get a free ID.';

// What a failed step is, from the error or the reply. Never the server's own words.
export const refusalOf = errorOrReply => {
  // A server or transport failure is no refusal of the name (an HTTP 503 says "unavailable" too).
  const status = Number(errorOrReply?.status ?? 0);
  if (status >= 500) return 'failed';
  const text = `${errorOrReply?.code ?? ''} ${errorOrReply?.message ?? ''} ${errorOrReply?.error ?? ''}`.toLowerCase();
  if (/already running|already registered|busy|try again in a minute/.test(text)) return 'busy';
  if (/not available|unavailable|taken|already exists|banned|not allowed|being registered|choose a different name/.test(text)) return 'unavailable';
  if (/network error|offline|timeout|econn/.test(text)) return 'offline';
  return 'failed';
};

// The server's reason of a failed step, for the dev log: no token, key, signature or body.
// Long runs of base64 or hex (a token or a signature a server text might echo) are cut out.
const scrub = text => (typeof text === 'string' ? text.replace(/[A-Za-z0-9+/=_-]{24,}/g, '[…]').slice(0, 200) : null);
export const reasonOf = errorOrReply => {
  if (errorOrReply == null) return {reason: 'no reply'};
  const text = errorOrReply.reason ?? errorOrReply.error ?? errorOrReply.message ?? errorOrReply.error_desc ?? null;
  const status = Number(errorOrReply.status);
  const code = errorOrReply.code;
  return {
    status: Number.isInteger(status) ? status : null,
    code: typeof code === 'string' && /^[A-Z_]{2,40}$/.test(code) ? code : null,
    reason: scrub(text),
  };
};

// Dev builds only.
export const devLog = (step, errorOrReply, log = console.warn) => {
  if (typeof __DEV__ !== 'undefined' && __DEV__) log(`[free ValuID] ${step}`, JSON.stringify(reasonOf(errorOrReply)));
};

const refused = (kind, step = null, cause = null) => {
  if (step) devLog(`${step}: ${kind}`, cause);
  const e = new Error(ID_REFUSALS[kind] ?? ID_REFUSALS.failed);
  e.refusal = kind;
  return e;
};

const networkOf = valuNetworkOf;

// Checks the label the user sees. No new digits here: the screen shows the exact ID it claims.
// Throws an error with `refusal` ('unavailable' | 'offline' | 'failed').
export async function checkFreeId(label, deps = {}) {
  const check = deps.checkAvailable ?? (name => ValuProvider.checkIdentityAvailable(name));
  let reply;
  try {
    reply = await check(label);
  } catch (e) {
    throw refused(refusalOf(e), 'check-identity-available', e);
  }
  if (!reply?.success) throw refused(refusalOf(reply), 'check-identity-available', reply);
  if (reply.data?.available !== true) throw refused('unavailable', 'check-identity-available', {reason: 'available: false'});
}

// The public name check (no account, before the wallet exists): GET /checkvaluname?name=<label>,
// with the network of the profile that will be made. Ban list and a chain lookup; the claim at
// Creating asks again with the signed check. Throws an error with `refusal` ('unavailable' |
// 'offline' | 'failed').
export async function checkFreeIdPublic(label, network, deps = {}) {
  const get =
    deps.get ??
    (name =>
      axios
        .get(`${VALU_URL}/checkvaluname`, {
          params: {name},
          headers: {[VALU_NETWORK_HEADER]: network === 'VRSCTEST' ? 'VRSCTEST' : 'VRSC'},
          timeout: 15000,
        })
        .then(r => r.data));
  let reply;
  try {
    reply = await get(label);
  } catch (e) {
    const status = e?.response?.status;
    throw refused(status ? refusalOf({status, message: e?.response?.data?.error}) : 'offline', 'checkvaluname', {status, reason: e?.message});
  }
  if (!reply?.success) throw refused(refusalOf(reply), 'checkvaluname', reply);
  if (reply.data?.allowed !== true) throw refused('unavailable', 'checkvaluname', {reason: 'allowed: false'});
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
  // A dev or QA build sends no mainnet claim (devNetworkGuard.js).
  if (blocksMainnetInDev(account, deps.dev)) throw refused('devMainnet', 'network', {reason: 'mainnet profile in a dev build'});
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
  if (!signingAddress) throw refused('failed', 'signing address', {reason: `no ${network} address`});

  const call = async (step, fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      throw refused(refusalOf(e), step, e);
    }
  };

  const link = await call('valu-id-deeplink', () => valu.getValuIdDeepLink({identityName: label, isNew: true}));
  assertCurrent();
  if (link?.success === false || !link?.data) throw refused(refusalOf(link), 'valu-id-deeplink', link);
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
  const reply = await call('provision-identity-request', () => valu.provisionIdentityRequest(signed));
  assertCurrent();
  if (!reply || reply.error || reply.success === false) throw refused(refusalOf(reply), 'provision-identity-request', reply);

  let response;
  try {
    response = new primitives.LoginConsentProvisioningResponse(reply);
  } catch (e) {
    throw refused('failed', 'reply', {reason: 'not a provisioning response'});
  }
  if (response.signing_id !== loginRequest.signing_id) throw refused('failed', 'reply', {reason: 'signer is not the deep link signer'});
  const {result, request: answered} = response.decision ?? {};
  // The reply must answer this request: this challenge, this profile's address, this name.
  if (answered && (answered.signing_address !== signingAddress || answered.challenge?.challenge_id !== loginRequest.challenge.challenge_id)) {
    throw refused('failed', 'reply', {reason: 'answers another request'});
  }
  if (result?.fully_qualified_name && !result.fully_qualified_name.toLowerCase().startsWith(`${label.toLowerCase()}.`)) {
    throw refused('failed', 'reply', {reason: 'another name'});
  }
  if (!result) throw refused('failed', 'reply', {reason: 'no result'});
  if (result.state === primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED.vdxfid) {
    throw refused(refusalOf({message: result.error_desc}), 'reply', {reason: result.error_desc ?? 'state failed'});
  }
  // Only a registration that runs or is done (as handleProvisioningResponse).
  const STARTED = [
    primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_PENDINGAPPROVAL?.vdxfid,
    primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_COMPLETE?.vdxfid,
  ];
  if (!STARTED.includes(result.state)) throw refused('failed', 'reply', {reason: 'state not pending or complete'});
  const identityAddress = result.identity_address;
  if (!identityAddress) throw refused('failed', 'reply', {reason: 'no identity address'});

  // Valu's signature on the reply: logged when it fails, never a refusal (see the top of the file).
  // The chain check decides whether the ID is made.
  let verified = false;
  try {
    verified = (await (deps.verify ?? verifyIdProvisioningResponse)(coinObj, reply)) === true;
  } catch (e) {
    devLog('reply signature: check failed', e);
  }
  assertCurrent();
  if (!verified) {
    if (network !== 'VRSCTEST' || !ACCEPT_UNSIGNED_VRSCTEST_REPLY) throw refused('failed', 'reply', {reason: 'signature does not verify'});
    let expected = null;
    try {
      expected = nameAndParentAddrToIAddr(label, FREE_ID.parents.VRSCTEST);
    } catch (e) {
      expected = null;
    }
    if (!expected || expected !== identityAddress) throw refused('failed', 'reply', {reason: 'unsigned reply names another ID address'});
    devLog('reply signature: does not verify (VRSCTEST); the ID address is the derived one, the chain check decides', {reason: 'unverified'});
  }

  // Pending in the wallet, as the old UI keeps it (the old ID screens show it and link it).
  await (deps.setRequested ?? setRequestedVerusId)(
    identityAddress,
    {
      status: NOTIFICATION_TYPE_VERUSID_PENDING,
      fqn,
      signingId: loginRequest.signing_id,
      createdAt: Number((Date.now() / 1000).toFixed(0)),
      // An unverified reply's URL is never fetched (the notification worker reads it later).
      infoUri: verified ? result.info_uri : undefined,
      provisioningName: label,
    },
    coinObj.id,
    requestContext,
  );
  assertCurrent();
  await (deps.updatePending ?? updatePendingVerusIds)(requestContext).catch(() => {});
  return {fqn, label, identityAddress, network, signatureVerified: verified === true};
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
    if (res.result.status != null && res.result.status !== 'active') return false;
    if (identity.identityaddress != null && identity.identityaddress !== identityAddress) return false;
    if (label && String(identity.name ?? '').toLowerCase() !== label.toLowerCase()) return false;
    // In the ValuID@ namespace of the network.
    const parent = FREE_ID.parents[network];
    if (parent && identity.parent !== parent) return false;
    // The profile's one key alone can sign for it.
    if (Number(identity.minimumsignatures ?? 1) !== 1) return false;
    return Array.isArray(identity.primaryaddresses) && identity.primaryaddresses.includes(ownerAddress);
  } catch (e) {
    return false;
  }
}
