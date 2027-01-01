// The reply to a request: where it goes, and the one path that encrypts, signs, verifies and delivers
// it (POST, redirect, or no address given). Every request sheet uses it (Share Request under its old
// names in credentials/shareResponse.js). The steps are the ones of the old complete screen
// (GenericRequestComplete.js).
import {ResponseURI} from 'verus-typescript-primitives';
import {withNewestBlock} from '../credentials/credentialRequests';

// A delivery error as the sheet shows it: plain words, never the library's text. HTTP 409 from the
// response address: the request has an answer already. A refused address keeps its own sentence.
export const deliveryErrorMessage = e => {
  if (e?.isResponsePostError && typeof e.message === 'string') return e.message;
  if (e?.response?.status === 409) return 'This request was already answered.';
  return 'The answer was not delivered. Try again.';
};

// Before the confirm step: a POST address the wallet cannot send to refuses the request.
export function assertResponseDestination(request) {
  const uri = responseUriOf(request);
  if (uri && uriIs(uri, ResponseURI.TYPE_POST)) {
    const {assertSecurePostResponseUri} = require('../../utils/deeplink/genericResponse/responseDeliverySecurity');
    assertSecurePostResponseUri(uri.getUriString());
  }
}

// Where the response goes, for the review: {kind: 'post' | 'redirect' | 'none', host}.
export function describeDestination(request) {
  const uri = responseUriOf(request);
  if (!uri) return {kind: 'none', host: null};
  return {kind: uriIs(uri, ResponseURI.TYPE_POST) ? 'post' : 'redirect', host: destinationHost(uri.getUriString())};
}

// The place a response address names, for the review: the host (and port) as the delivery's own URL
// parser reads it, never the user information, the path or the query. An address without a host (an
// app callback such as "requesterapp:answer") names the app by its scheme.
export function destinationHost(text) {
  const {URL} = require('react-native-url-polyfill');
  try {
    const url = new URL(text);
    if (url.host) return url.host;
    const scheme = url.protocol.replace(/:$/, '');
    return scheme ? `the app ${scheme}` : 'an address Valu Wallet cannot read';
  } catch (e) {
    return 'an address Valu Wallet cannot read';
  }
}

function uriIs(uri, type) {
  return uri?.type != null && (uri.type.eq ? uri.type.eq(type) : Number(uri.type) === type.toNumber());
}
export function responseUriOf(request) {
  const uris = request.responseURIs || [];
  return uris.find(u => uriIs(u, ResponseURI.TYPE_POST)) || uris.find(u => uriIs(u, ResponseURI.TYPE_REDIRECT)) || null;
}

// The requester as a time-out message names it: the host name of the response address only, never
// the user information of the address or the full address. null when the address has no host.
export function requesterHostOf(request) {
  const text = responseUriOf(request)?.getUriString?.() ?? '';
  const authority = (/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(text) || [])[1] || '';
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  const host = hostPort.startsWith('[') ? hostPort.slice(0, hostPort.indexOf(']') + 1) : hostPort.split(':')[0];
  return host || null;
}

// The wait after Sign. A normal run takes about 4 s; on Android some runs took 31-32 s and still
// signed, and some never ended (an RPC call has no time limit of its own). 45 s lets the slow runs
// end and stops the ones that hang.
export const SEND_TIME_LIMIT_MS = 45000;

const sendFailure = (message, code) => Object.assign(new Error(message), {code});
const TOO_LONG = 'This took too long. Nothing was sent. Try again.';

// The deadline of one Send, set at Sign. Every step after Sign shares it: the issuer signature check
// of the sheet (which has its own, shorter limit, CHECK_TIME_LIMIT_MS) and the delivery below.
export const sendDeadlineFromNow = () => Date.now() + SEND_TIME_LIMIT_MS;

// Signs and delivers, within SEND_TIME_LIMIT_MS. Returns 'post', 'redirect' or 'none' (the request
// names no response URI: the response is signed, but there is nowhere to send it).
// At the limit: before the send starts, the run stops at its next step (it never sends) and the
// error says nothing was sent. After the send started, the POST is cancelled, but it may have
// arrived, so the error says the result is not known. A late result of a run is always dropped.
// Each step also checks the clock against the deadline set at Sign: a timer can fire late (a busy or
// paused JS thread), and a run that resumes after the deadline must not send before it fires.
// `deadline`: the one set at Sign (sendDeadlineFromNow), when steps ran before this one; the delivery
// gets only the time that is left.
export const deliverReply = ({request, response, sessionScope, assertActive, deadline}) =>
  sendInTime({assertActive, deadline, host: requesterHostOf(request)}, guards => signAndDeliver({request, response, sessionScope, ...guards}));

// The time limit itself, shared with the older login (olderLogin/deliver.js). send({assertActive, signal,
// onSendStart}): signs and sends; it calls assertActive after each await and onSendStart right before
// something leaves the phone. host: who should answer, for the message.
export function sendInTime({assertActive, deadline = sendDeadlineFromNow(), host}, send) {
  let timedOut = false;
  let sendStarted = false;
  const abort = new AbortController();
  const assertInTime = () => {
    if (timedOut || Date.now() >= deadline) throw sendFailure(TOO_LONG, 'SEND_TIMEOUT');
    assertActive();
  };
  const run = send({
    assertActive: assertInTime,
    signal: abort.signal,
    onSendStart: () => (sendStarted = true),
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      timedOut = true;
      if (!sendStarted) return reject(sendFailure(TOO_LONG, 'SEND_TIMEOUT'));
      abort.abort();
      reject(sendFailure(`${host || 'The requester'} did not answer in time. The answer may have arrived. Send it again only if it did not arrive.`, 'SEND_RESULT_UNKNOWN'));
    }, Math.max(0, deadline - Date.now()));
    run.then(
      value => {
        clearTimeout(timer);
        if (!timedOut) resolve(value);
      },
      error => {
        clearTimeout(timer);
        if (!timedOut) reject(error);
      },
    );
  });
}

// A reply to a phone of a connected app (./connectedApp.js), as Verus Mobile's complete screen does it: a reply
// that was signed before goes out again as the same bytes, a storage list comes from the approval of the
// moment, and the approval is checked once more right before the reply leaves. Nothing here changes a reply to
// any other request. Returns null for those.
async function connectedAppReply({request, response, sessionScope, assertActive}) {
  const {isAppAuthorizationEnabled} = require('../../utils/appAuthorization/enabled');
  if (!isAppAuthorizationEnabled() || !request.hasAppOrDelegatorID()) return null;
  const {requestsStorageIdentities} = require('verusid-ts-client');
  const {AuthenticationResponseOrdinalVDXFObject} = require('verus-typescript-primitives');
  const {loadDelegatedResponse} = require('../../utils/appAuthorization/delegatedOperations');
  const {assertAppEncryptionSystem} = require('../../utils/appAuthorization/channelScope');
  const {
    assertAppEncryptionAuthorization,
    assertDelegatedResponseRelease,
    getStorageLoginResponse,
    scopedRequestContext,
  } = require('../../utils/deeplink/validator/appEncryptionAuthorization');
  const {getGenericResponseSigner} = require('../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
  const user = getGenericResponseSigner(response);
  const context = {...scopedRequestContext(request, user, {sessionScope, assertActive}), request};
  const saved = await loadDelegatedResponse(request, user, context);
  context.assertActive();
  const asksStorage = requestsStorageIdentities(request);
  let listed = null;
  if (!saved && asksStorage) {
    const [detail] = response.details;
    if (response.details.length !== 1 || !(detail instanceof AuthenticationResponseOrdinalVDXFObject)) throw new Error('Expected a sign-in answer for the storage list.');
    detail.data = await getStorageLoginResponse(request, user, context);
    context.assertActive();
    listed = detail.data.toSha256();
  }
  return {
    context,
    saved,
    // Right before the reply leaves, also on a retry: what the user disconnected meanwhile gets nothing.
    release: async () => {
      if (asksStorage) {
        const current = await getStorageLoginResponse(request, user, context);
        if (!current.toSha256().equals(listed)) throw new Error('The storage IDs changed. Open the request again.');
      } else if (saved || (await loadDelegatedResponse(request, user, context))) {
        await assertDelegatedResponseRelease(request, user, context);
      } else if (assertAppEncryptionSystem(request, user)) {
        await assertAppEncryptionAuthorization(request, user, context);
      }
      context.assertActive();
    },
  };
}

async function signAndDeliver({request, response, sessionScope, assertActive, signal, onSendStart}) {
  const axios = require('axios').default ?? require('axios');
  const base64url = require('base64url').default ?? require('base64url');
  const {URL} = require('react-native-url-polyfill');
  const {GENERIC_RESPONSE_DEEPLINK_VDXF_KEY, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} = require('verus-typescript-primitives');
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {signGenericResponse} = require('../../utils/api/channels/vrpc/callCreators');
  const {verifyGenericResponse} = require('../../utils/api/channels/vrpc/requests/verifyGenericResponse');
  const {prepareGenericResponseForSigning} = require('../../utils/deeplink/genericResponse/prepareGenericResponseForSigning');
  const {encryptGenericResponseDetails} = require('../../utils/deeplink/genericResponse/encryptGenericResponseDetails');
  const {assertNoPlaintextAppEncryptionResponse, assertSecurePostResponseUri} = require('../../utils/deeplink/genericResponse/responseDeliverySecurity');
  const {
    performAfterAuthenticationExpiryCheck,
    signAfterAuthenticationExpiryCheck,
  } = require('../../utils/deeplink/validator/authenticationRequestValidator');
  const {Linking} = require('react-native');

  // A run that starts after the deadline (the steps before it took the time) does no work.
  assertActive();
  const connected = await connectedAppReply({request, response, sessionScope, assertActive});
  assertActive();
  if (!connected?.saved) {
    await encryptGenericResponseDetails({request, response});
    assertActive();
    prepareGenericResponseForSigning({request, response, handledBy: VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID});
  }
  const coinObj = CoinDirectory.getBasicCoinObj(response.signature.systemID.toIAddress());
  const signed =
    connected?.saved ??
    (await signAfterAuthenticationExpiryCheck(request, () => {
      assertActive();
      return signGenericResponse(coinObj, response, connected?.context ?? {request, sessionScope, assertActive});
    }));
  assertActive();
  if (!(await withNewestBlock(() => verifyGenericResponse(coinObj, signed)))) {
    throw new Error('The signed answer did not verify. Check that the chosen ID is still in this profile.');
  }
  assertActive();
  const uri = responseUriOf(request);
  if (!uri) return 'none';
  // A viewing key in a reply never leaves in plain text.
  assertNoPlaintextAppEncryptionResponse(signed);
  await connected?.release();
  return performAfterAuthenticationExpiryCheck(request, async () => {
    assertActive();
    if (uriIs(uri, ResponseURI.TYPE_POST)) {
      const target = assertSecurePostResponseUri(uri.getUriString());
      const body = signed.toBuffer();
      // The last check and the start of the send are in one synchronous turn: the time limit
      // cannot pass between them.
      assertActive();
      onSendStart();
      try {
        await axios.post(target, body, {headers: {'Content-Type': 'application/octet-stream'}, signal});
      } catch (e) {
        throw Object.assign(new Error(deliveryErrorMessage(e)), e?.response?.status === 409 ? {code: 'ALREADY_ANSWERED'} : null);
      }
      return 'post';
    }
    const url = new URL(uri.getUriString());
    url.searchParams.set(GENERIC_RESPONSE_DEEPLINK_VDXF_KEY.vdxfid, base64url(signed.toBuffer()));
    assertActive();
    onSendStart();
    try {
      await Linking.openURL(url.toString());
    } catch (e) {
      throw new Error('No app on this phone opens the address for the answer. Nothing was sent.');
    }
    return 'redirect';
  });
}
