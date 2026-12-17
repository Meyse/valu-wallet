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
// failed step logs its step, the HTTP status, an error code and a local reason (reasonOf; never a
// server text, token, key or signed body), so QA can see where a claim failed.
// The reply's signature: every network requires a valid signature of Valu on the reply (the
// VRSCTEST server bug that made it fail, decision.result.parent, is fixed and deployed: valuapi
// cff4cef, verified 2026-12-15). The app never reads result.parent: the fully qualified name
// carries the parent.
// After the provisioning request has gone out, an answer the app cannot use (no reply, a server
// error, a reply that does not verify) is no refusal: the server may be registering the ID. Such an
// error has `outcomeUnknown`; the caller keeps the ID pending and the chain decides (its address
// is known before the claim, freeIdAddress).
// The reply's signature is checked before anything in it is used (a FAILED state too): an
// unverified reply changes nothing. An empty answer after the request went out is no refusal
// either (unknown outcome). A signed reply whose ID address is not the derived address of the
// label (freeIdAddress) is not used (unknown outcome: the derived address stays tracked).
// onSend (optional): called and awaited right before the provisioning request goes out; the caller
// records that the request was sent (a claim stopped before it can be retried). A stop by the
// session guard after it (SESSION_CHANGED with no reply: ValuService checks it before the request
// leaves) has `notSent`: nothing went out.
// Signed requests go out only for the profile and session the claim started for (valuGuard).
// Before the wallet exists ("I'm new to Valu", Create your Valu ID): the public name check
// (GET /checkvaluname, no account; ban list and a chain lookup of the name). The signed check and
// the claim run at Creating, once the keys exist (state/valuIdClaim.js).
import {serverTextOf} from './serverText';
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
import getUid from '../../utils/uid';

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

// "_" and "-" in a row become the first of them: never a double separator (iOS QA of mockup v2:
// "mira_" showed as "mira__7832").
const oneSeparator = text => text.replace(/[_-]{2,}/g, run => run[0]);

// The ID label of a name: spaces become "_", other characters outside [A-Za-z0-9_-] are left out,
// separators in a row become one, lower case (Verus names ignore case), the name part cut so that
// "<name>_<4 digits>" is at most 33 characters. A name that ends with "_" or "-" joins the digits
// with that one ("mira_" -> "mira_7832", "mira-" -> "mira-7832"), so the field shows the exact
// label (freeIdTail). null when no character of the name is left (no ID can be made from it).
// "Bob Stones" + "4821" -> "bob_stones_4821"
export const freeIdLabel = (name, digits) => {
  const cut = oneSeparator(
    String(name ?? '')
      .trim()
      .replace(/\s+/g, '_')
      .replace(/[^A-Za-z0-9_-]/g, ''),
  )
    .toLowerCase()
    .slice(0, FREE_ID.labelMax - FREE_ID.digits - 1);
  const part = cut.replace(/[_-]+$/, '');
  if (!part.replace(/[_-]/g, '') || !/^[1-9][0-9]{3}$/.test(String(digits ?? ''))) return null;
  const separator = cut.length > part.length ? cut[part.length] : '_';
  return `${part}${separator}${digits}`;
};

// What the name field shows after the typed name part: the rest of the label, so the name and it
// read as the exact address that is checked and claimed (no "__" for a name that ends with "_").
// "mira" + "7832" -> "_7832.valuid@", "mira_" + "7832" -> "7832.valuid@"
export const freeIdTail = (part, digits) => {
  const ns = `.${FREE_ID.namespace}`;
  if (!digits) return ns;
  return /[_-]$/.test(String(part ?? '')) ? `${digits}${ns}` : `_${digits}${ns}`;
};

// The longest name part: "<name>_<4 digits>" is at most FREE_ID.labelMax characters (28).
export const FREE_ID_NAME_MAX = FREE_ID.labelMax - FREE_ID.digits - 1;

// Accents come off before the label rules (a decomposed letter keeps its base: "Zoë" -> "zoe"); the
// marks are then other characters, left out as in freeIdLabel.
const plainLetters = text => {
  const s = String(text ?? '');
  try {
    return s.normalize('NFD');
  } catch (e) {
    return s;
  }
};

// The name part that Create a Valu@ address starts with, from the profile name (the same rules as
// freeIdLabel: spaces become "_", other characters are left out, lower case, cut to
// FREE_ID_NAME_MAX, no "_" or "-" at the end). "" when no letter or number is left (an emoji-only
// name): the screen then opens with an empty field.
// "Bob Stones" -> "bob_stones"
export const freeIdNameFrom = name => {
  const part = oneSeparator(
    plainLetters(name)
      .trim()
      .replace(/\s+/g, '_')
      .replace(/[^A-Za-z0-9_-]/g, ''),
  )
    .toLowerCase()
    .slice(0, FREE_ID_NAME_MAX)
    .replace(/[_-]+$/, '');
  return part.replace(/[_-]/g, '') ? part : '';
};

// What the name field keeps of typed text: the same rules, but an "_" at the end stays while the
// user types ("bob_" before "s"); freeIdLabel then joins the digits with it (no "__").
export const freeIdNameTyped = text =>
  oneSeparator(
    plainLetters(text)
      .replace(/\s+/g, '_')
      .replace(/[^A-Za-z0-9_-]/g, ''),
  )
    .toLowerCase()
    .slice(0, FREE_ID_NAME_MAX);

// "bob_stones_4821" -> "bob_stones_4821.valuid@"
export const freeIdFqn = label => `${label}.${FREE_ID.namespace}`;

// The name part of a label ("bob_stones_4821" -> "bob_stones"). A "-" before the digits belongs to
// the name part ("mira-7832" -> "mira-"), so freeIdLabel gives the same label again.
// Only the last separator and digits are the added part: a name with its own "-1234" keeps it
// ("ab-1234_4821" -> "ab-1234").
export const freeIdNamePart = label => String(label ?? '').replace(/([_-])[1-9][0-9]{3}$/, (m, separator) => (separator === '-' ? '-' : ''));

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

// The server's transient failure of a provisioning request (staging, measured 2026-12-18): two
// claims at the same moment, the second one answered with HTTP 200, no decision and
// {success: false, error: "The name commitment for <label>... failed: Unable to prepare offer tx:
// bad-txns-inputs-spent"}. The server leaves no job behind; the same request sent again (fresh
// deep link and signature) about a second later succeeded. Only a reply with no decision,
// success false, this error text and no real refusal in it (refusalOf 'failed').
export const TRANSIENT_PROVISION_ERROR = /name commitment .* failed|Unable to prepare offer tx|bad-txns-inputs-spent/i;
export const isTransientProvisionFailure = reply =>
  !!reply &&
  typeof reply === 'object' &&
  reply.decision == null &&
  reply.signing_id == null &&
  reply.signature == null &&
  reply.success === false &&
  typeof reply.error === 'string' &&
  TRANSIENT_PROVISION_ERROR.test(reply.error) &&
  // The name in the text is left out first: a label such as "taken_1234" is no refusal.
  // The reply's other fields (code, message) still count: a refusal in them is no transient failure.
  refusalOf({...reply, error: reply.error.replace(/name commitment for \S+/gi, 'name commitment')}) === 'failed';

// What a failed step logs in a dev build: the HTTP status, an error code of the allowed form and
// a local reason that this file wrote ({local}). Never a server text (it could echo a token), a
// key, a signature or a body.
export const reasonOf = errorOrReply => {
  if (errorOrReply == null) return {local: 'no reply'};
  const status = Number(errorOrReply.status);
  const code = errorOrReply.code;
  return {
    status: Number.isInteger(status) ? status : null,
    code: typeof code === 'string' && /^[A-Z_]{2,40}$/.test(code) ? code : null,
    local: typeof errorOrReply.local === 'string' ? errorOrReply.local.slice(0, 120) : null,
  };
};

// Dev builds only.
export const devLog = (step, errorOrReply, log = console.warn) => {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    const serverError = serverTextOf(errorOrReply?.serverError ?? errorOrReply?.error ?? (errorOrReply?.status != null ? errorOrReply?.message : null));
    log(`[free ValuID] ${step}`, JSON.stringify({...reasonOf(errorOrReply), ...(serverError ? {serverError} : {})}));
  }
};

export {serverTextOf};

const refused = (kind, step = null, cause = null) => {
  if (step) devLog(`${step}: ${kind}`, cause);
  const e = new Error(ID_REFUSALS[kind] ?? ID_REFUSALS.failed);
  e.refusal = kind;
  // The server's reason (sanitized), for the claim record.
  const serverError = serverTextOf(cause?.serverError ?? cause?.error ?? (cause?.status != null ? cause?.message : null));
  if (serverError) e.serverError = serverError;
  return e;
};

// After the provisioning request went out: the outcome is not known (see the top of the file).
const unknownOutcome = e => {
  e.outcomeUnknown = true;
  return e;
};

const networkOf = valuNetworkOf;

// Checks the label the user sees. No new digits here: the screen shows the exact ID it claims.
// Throws an error with `refusal` ('unavailable' | 'offline' | 'failed').
// options (optional): request options of the signed check ({valuSessionScope, valuGuard}).
export async function checkFreeId(label, deps = {}, options = undefined) {
  const check = deps.checkAvailable ?? (name => ValuProvider.checkIdentityAvailable(name, options));
  let reply;
  try {
    reply = await check(label);
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') throw e;
    throw refused(refusalOf(e), 'check-identity-available', e);
  }
  if (!reply?.success) throw refused(refusalOf(reply), 'check-identity-available', reply);
  if (reply.data?.available !== true) throw refused('unavailable', 'check-identity-available', {local: 'available: false'});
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
    throw refused(status ? refusalOf({status, message: e?.response?.data?.error}) : 'offline', 'checkvaluname', {status});
  }
  if (!reply?.success) throw refused(refusalOf(reply), 'checkvaluname', reply);
  if (reply.data?.allowed !== true) throw refused('unavailable', 'checkvaluname', {local: 'allowed: false'});
}

// Claims the ID of `label` for the open profile (checkFreeId first). Returns {fqn, label,
// identityAddress, network}. Throws an error with `refusal`, or with code SESSION_CHANGED when the
// profile changed (nothing more is sent then). sessionScope: the profile and session the caller
// started for (captured before its first request); a claim for another one sends nothing.
export async function claimFreeValuId(label, {getState, sessionScope: startScope = null, onSend = null}, deps = {}) {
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
  if (blocksMainnetInDev(account, deps.dev)) throw refused('devMainnet', 'network', {local: 'mainnet profile in a dev build'});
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
  if (!signingAddress) throw refused('failed', 'signing address', {local: `no ${network} address`});

  // Request options of every signed request of the claim: signed for this profile and session,
  // and stopped before it leaves when another one is open (ValuService.signConfig).
  const options = {valuSessionScope: sessionScope, valuGuard: assertCurrent};

  const call = async (step, fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      throw refused(refusalOf(e), step, e);
    }
  };

  const link = await call('valu-id-deeplink', () => valu.getValuIdDeepLink({identityName: label, isNew: true}, options));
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
  // The claim is the one step that cannot be taken back: the check stays next to it, and the guard
  // runs again after the HTTP signing.
  assertCurrent();
  if (onSend) {
    try {
      await onSend();
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      throw refused('failed', 'record sent', {local: 'sent mark not saved'});
    }
    try {
      assertCurrent();
    } catch (e) {
      e.notSent = true;
      throw e;
    }
  }
  let reply;
  try {
    reply = await valu.provisionIdentityRequest(signed, options);
  } catch (e) {
    if (e?.code === 'SESSION_CHANGED') {
      if (e.response == null) e.notSent = true;
      throw e;
    }
    // A 4xx answer is the server's refusal; no answer or a server error leaves the outcome open.
    const status = Number(e?.status ?? 0);
    const answer = refused(refusalOf(e), 'provision-identity-request', e);
    throw status >= 400 && status < 500 ? answer : unknownOutcome(answer);
  }
  assertCurrent();
  // From here a reply the app cannot use leaves the outcome open (the chain decides).
  const unusable = local => unknownOutcome(refused('failed', 'reply', {local}));
  // An empty answer (no body) is no refusal: the server may be registering the ID.
  if (reply == null || typeof reply !== 'object' || Object.keys(reply).length === 0) throw unusable('empty reply');
  // A plain API refusal (no provisioning decision in it). A reply that carries a decision is
  // verified first, whatever else it says.
  const isDecision = reply.decision != null || reply.signing_id != null || reply.signature != null;
  if (!isDecision && (reply.error || reply.success === false)) {
    // The server's transient failure of its own name commitment (freeValuIdRetry.js): 'failed',
    // and the same claim can be sent again.
    const transient = isTransientProvisionFailure(reply);
    const e = refused(transient ? 'failed' : refusalOf(reply), 'provision-identity-request', reply);
    if (transient) e.transient = true;
    throw e;
  }

  // Valu's signature on the reply, required on every network, before any part of it is used (a
  // FAILED state included): an unverified reply changes nothing.
  let verified = false;
  try {
    verified = (await (deps.verify ?? verifyIdProvisioningResponse)(coinObj, reply)) === true;
  } catch (e) {
    verified = false;
  }
  assertCurrent();
  if (!verified) throw unusable('signature does not verify');

  let response;
  try {
    response = new primitives.LoginConsentProvisioningResponse(reply);
  } catch (e) {
    throw unusable('not a provisioning response');
  }
  if (response.signing_id !== loginRequest.signing_id) throw unusable('signer is not the deep link signer');
  const {result, request: answered} = response.decision ?? {};
  // The reply must answer this request: this challenge, this profile's address, this name.
  if (answered && (answered.signing_address !== signingAddress || answered.challenge?.challenge_id !== loginRequest.challenge.challenge_id)) {
    throw unusable('answers another request');
  }
  if (result?.fully_qualified_name && !result.fully_qualified_name.toLowerCase().startsWith(`${label.toLowerCase()}.`)) {
    throw unusable('another name');
  }
  if (!result) throw unusable('no result');
  if (result.state === primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED.vdxfid) {
    throw refused(refusalOf({message: result.error_desc}), 'reply', {local: 'state failed', serverError: result.error_desc});
  }
  // Only a registration that runs or is done (as handleProvisioningResponse).
  const STARTED = [
    primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_PENDINGAPPROVAL?.vdxfid,
    primitives.LOGIN_CONSENT_PROVISIONING_RESULT_STATE_COMPLETE?.vdxfid,
  ];
  if (!STARTED.includes(result.state)) throw unusable('state not pending or complete');
  const identityAddress = result.identity_address;
  if (!identityAddress) throw unusable('no identity address');
  // The ID address of this label in ValuID@ (known before the claim): another address is not used.
  const derived = freeIdAddress(label, network);
  if (!derived || identityAddress !== derived) throw unusable('another identity address');

  // Pending in the wallet, as the old UI keeps it (the old ID screens show it and link it), with
  // the uid of its notification (the "ready" notification and its removal use it). The server has
  // confirmed the claim with a verified reply: a pending entry that does not save does not undo
  // that (the claim is still registering; the chain check links it).
  try {
    await (deps.setRequested ?? setRequestedVerusId)(
      identityAddress,
      {
        status: NOTIFICATION_TYPE_VERUSID_PENDING,
        fqn,
        signingId: loginRequest.signing_id,
        createdAt: Number((Date.now() / 1000).toFixed(0)),
        infoUri: result.info_uri,
        provisioningName: label,
        notificationUid: (deps.uid ?? getUid)(),
      },
      coinObj.id,
      requestContext,
    );
  } catch (e) {
    devLog('pending record not saved', {local: e?.code === 'SESSION_CHANGED' ? 'profile changed' : 'write failed'});
    return {fqn, label, identityAddress, network};
  }
  await (deps.updatePending ?? updatePendingVerusIds)(requestContext).catch(() => {});
  return {fqn, label, identityAddress, network};
}

// What the chain says about the claimed ID: 'registered' (status 'active', the ID at that address
// with the claimed name, parent the ValuID@ namespace of the network, minimumsignatures 1 and the
// profile's address its only primary address: every field present), 'absent' (a conclusive
// answer: the daemon's "Identity not found", or an ID that is not the profile's), or 'unknown' (no
// answer: any other RPC error, offline, a reply without an identity or without one of the fields
// above). Only 'registered' links; only 'absent' counts toward
// the time limit of a pending ID.
export async function idRegistration({identityAddress, network, label}, ownerAddress, deps = {}) {
  try {
    const coinObj = (deps.findCoin ?? (id => CoinDirectory.findCoinObj(id)))(network);
    const res = await (deps.getIdentity ?? getIdentity)(coinObj.system_id, identityAddress);
    if (res?.error) {
      // Only the daemon's explicit "Identity not found" is a conclusive absence (not, say,
      // "Method getidentity not found").
      return /^\s*identity not found\b/i.test(String(res.error.message ?? '')) ? 'absent' : 'unknown';
    }
    const identity = res?.result?.identity;
    if (!identity || typeof identity !== 'object') return 'unknown';
    // An incomplete answer proves nothing either way: never linked, never expired.
    if (res.result.status == null || identity.identityaddress == null || identity.minimumsignatures == null || identity.parent == null || !Array.isArray(identity.primaryaddresses)) {
      return 'unknown';
    }
    if (res.result.status !== 'active') return 'absent';
    if (identity.identityaddress !== identityAddress) return 'absent';
    if (label && String(identity.name ?? '').toLowerCase() !== label.toLowerCase()) return 'absent';
    // In the ValuID@ namespace of the network.
    const parent = FREE_ID.parents[network];
    if (!parent || identity.parent !== parent) return 'absent';
    // The profile's one key alone can sign for it.
    if (identity.minimumsignatures !== 1 && identity.minimumsignatures !== '1') return 'absent';
    const primary = identity.primaryaddresses;
    return Array.isArray(primary) && primary.length === 1 && !!ownerAddress && primary[0] === ownerAddress ? 'registered' : 'absent';
  } catch (e) {
    return 'unknown';
  }
}

// Whether the chain has the ID now. false on any error or mismatch: the caller asks again later.
export const isIdRegistered = async (id, ownerAddress, deps = {}) => (await idRegistration(id, ownerAddress, deps)) === 'registered';
