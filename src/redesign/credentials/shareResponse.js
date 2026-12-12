// Share pass and credentials (UserDataRequest). What the wallet supports today:
//  - the request type and data type the request validator accepts (CREDENTIAL + FULL_DATA);
//  - one stored credential or pass, sent whole: the stored MMR descriptor and issuer signature,
//    the same [MMRDescriptor, SignatureData] value an issuer hosts. No partial data (one field with
//    its proof): createAttestationResponseBuffer can drop leaves, but no verifier format for a
//    partial proof is agreed, so the wallet does not offer it.
// Delivery uses the old complete screen's steps: encrypt to the request's address, sign with the
// chosen ID, verify, then POST or redirect to the request's response URI.
import {
  DataDescriptor,
  DataResponseDetails,
  DataResponseOrdinalVDXFObject,
  GenericResponse,
  MMRDescriptorKey,
  ResponseURI,
  SignatureDataKey,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
} from 'verus-typescript-primitives';
import {parseStoredAttestationHex} from '../../utils/attestations/serializedAttestation';
import {findMatchingAttestations} from '../../utils/deeplink/userData/matchAttestations';
import {
  appEncryptionIdentityMatchesConstraints,
  getAppEncryptionIdentityConstraints,
} from '../../utils/deeplink/validator/appEncryptionIdentityConstraints';
import {fieldLabel, isExpired} from './credentialFormat';

export const userDataDetailOf = request =>
  (request?.details || []).find(d => d instanceof UserDataRequestOrdinalVDXFObject)?.data ?? null;

// What the request asks, for the share sheet.
export function describeAsk(detail) {
  const keys = (detail.searchDataKey || []).map(entry => Object.keys(entry)[0]).filter(k => typeof k === 'string');
  const requested = detail.hasRequestedKeys?.() ? detail.requestedKeys || [] : [];
  const partial = detail.dataType?.eq?.(UserDataRequestDetails.PARTIAL_DATA) ?? false;
  return {
    keys,
    labels: [...new Set([...keys, ...requested])].map(fieldLabel),
    partial,
    supported: !partial,
    // The User Data `signer`: the issuer the credential must be signed by. It filters credentials,
    // not the answering ID.
    issuerID: detail.hasSigner?.() && detail.signer ? detail.signer.toIAddress() : null,
  };
}

/**
 * The linked IDs that may answer: the Authentication detail's recipient constraints (required ID,
 * system, parent), the same rules as the old screens (appEncryptionIdentityConstraints.js).
 * systemOf(chainId) -> system i-address; parentOf(systemID, iAddress) -> parent i-address (only
 * called when the request names a required parent; it may use the network).
 * Returns {ids, unchecked}: `unchecked` are the IDs whose parent lookup failed (the sheet offers a
 * retry; they are not dropped for good).
 * Throws when the request has constraints the wallet does not support.
 */
export async function answeringIdentities({request, ids, systemOf, parentOf}) {
  const constraints = getAppEncryptionIdentityConstraints(request);
  const out = [];
  const unchecked = [];
  for (const id of ids) {
    const systemID = systemOf(id.chainId);
    if (!systemID) continue;
    let parentID = null;
    if (constraints.parentIDs.size) {
      try {
        parentID = await parentOf(systemID, id.iAddress);
      } catch (e) {
        unchecked.push(id);
        continue;
      }
    }
    if (appEncryptionIdentityMatchesConstraints(constraints, {identityID: id.iAddress, systemID, parentID})) out.push(id);
  }
  return {ids: out, unchecked};
}

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;

// The key of a resolved recipient name: the name on one system. A name resolves on the chain of the
// item's signature only; a result is never used for an item of another chain.
export const recipientNameKey = (systemID, name) => `${systemID}:${name}`;

// The recipient in the data as an i-address: as written, or a friendly name resolved through
// `names` ({[recipientNameKey(systemID, name)]: iAddress}, the legacy Data Packet screen resolves
// names the same way). undefined: a name the wallet has not resolved on the item's chain.
const signedRecipientOf = (item, names) => {
  const raw = item?.card?.recipient;
  if (typeof raw !== 'string' || raw === '') return null;
  if (I_ADDRESS.test(raw)) return raw;
  const systemID = item?.signatureData?.systemID;
  const key = systemID ? recipientNameKey(systemID, raw) : null;
  const resolved = key && names && Object.prototype.hasOwnProperty.call(names, key) ? names[key] : undefined;
  return typeof resolved === 'string' && I_ADDRESS.test(resolved) ? resolved : undefined;
};

// The ID a stored item was issued to: the entry's recipient and the recipient in the data must agree
// when both exist; one alone is used. null: no recipient, a name not resolved, or the two differ.
export const recipientOf = (item, names) => {
  const stored = typeof item?.entry?.recipientId === 'string' && item.entry.recipientId ? item.entry.recipientId : null;
  const signed = signedRecipientOf(item, names);
  if (signed === undefined) return null;
  if (stored && signed && stored !== signed) return null;
  return stored || signed || null;
};

// Recipients in the data written as friendly names, with the system to resolve them on (the
// signature's system). One entry per name and system: the same name on two chains is two lookups.
export const recipientNamesToResolve = items => {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const raw = item?.card?.recipient;
    const systemID = item?.signatureData?.systemID;
    if (typeof raw !== 'string' || raw === '' || I_ADDRESS.test(raw) || !systemID) continue;
    const key = recipientNameKey(systemID, raw);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({name: raw, systemID, key});
  }
  return out;
};

// A stored item may go out under an ID only when its MMR check holds, it was issued to that ID, and
// it has not expired (an unreadable expiry counts as expired). Checked for the list and again at Send.
export const shareableBy = (item, identityID, now = new Date(), names) =>
  !!identityID && item?.verified === true && recipientOf(item, names) === identityID && !isExpired(item.card, now);

// Stored items that answer the request: matched on its first search key (the old matcher) and the
// requested issuer, issued to the chosen ID, newest first.
export function shareCandidates({detail, storeData, items, identityID, names, now = new Date()}) {
  const ask = describeAsk(detail);
  const isCollection = detail.dataType?.eq?.(UserDataRequestDetails.COLLECTION) ?? false;
  const matchIds = new Set(findMatchingAttestations(detail.searchDataKey, ask.issuerID, isCollection, storeData).map(m => m.id));
  return items.filter(item => matchIds.has(item.id) && shareableBy(item, identityID, now, names));
}

// Where the response goes, for the review: {kind: 'post' | 'redirect' | 'none', host}.
export function describeDestination(request) {
  const uri = responseUriOf(request);
  if (!uri) return {kind: 'none', host: null};
  const text = uri.getUriString();
  const host = (/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(text) || [])[1] || text;
  return {kind: uriIs(uri, ResponseURI.TYPE_POST) ? 'post' : 'redirect', host};
}

// The DataResponse detail with one stored credential, whole.
export function buildShareDetail({detail, storedHex}) {
  const {mmrDescriptor, signatureData} = parseStoredAttestationHex(storedHex);
  const data = new DataDescriptor({
    version: DataDescriptor.DEFAULT_VERSION,
    objectdata: new VdxfUniValue({
      values: [{[MMRDescriptorKey.vdxfid]: mmrDescriptor}, {[SignatureDataKey.vdxfid]: signatureData}],
    }).toBuffer(),
  });
  return new DataResponseOrdinalVDXFObject({data: new DataResponseDetails({requestID: detail.requestID, data})});
}

export function buildShareResponse({request, storedHex, systemID, identityID}) {
  const {ensureGenericResponseSigner} = require('../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
  const response = new GenericResponse();
  if (request.isTestnet()) response.setIsTestnet();
  response.details = [buildShareDetail({detail: userDataDetailOf(request), storedHex})];
  ensureGenericResponseSigner({response, systemID, identityID});
  response.setFlags();
  return response;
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

// Signs and delivers, within SEND_TIME_LIMIT_MS. Returns 'post', 'redirect' or 'none' (the request
// names no response URI: the response is signed, but there is nowhere to send it).
// At the limit: before the send starts, the run stops at its next step (it never sends) and the
// error says nothing was sent. After the send started, the POST is cancelled, but it may have
// arrived, so the error says the result is not known. A late result of a run is always dropped.
// Each step also checks the clock against the deadline set at Sign: a timer can fire late (a busy or
// paused JS thread), and a run that resumes after the deadline must not send before it fires.
export function deliverShareResponse({request, response, sessionScope, assertActive}) {
  const deadline = Date.now() + SEND_TIME_LIMIT_MS;
  let timedOut = false;
  let sendStarted = false;
  const abort = new AbortController();
  const assertInTime = () => {
    if (timedOut || Date.now() >= deadline) throw sendFailure(TOO_LONG, 'SEND_TIMEOUT');
    assertActive();
  };
  const run = signAndDeliver({
    request,
    response,
    sessionScope,
    assertActive: assertInTime,
    signal: abort.signal,
    onSendStart: () => (sendStarted = true),
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      timedOut = true;
      if (!sendStarted) return reject(sendFailure(TOO_LONG, 'SEND_TIMEOUT'));
      abort.abort();
      reject(sendFailure(`${requesterHostOf(request) || 'The requester'} did not answer in time. The response may have arrived. Send it again only if it did not arrive.`, 'SEND_RESULT_UNKNOWN'));
    }, SEND_TIME_LIMIT_MS);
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
  const {assertSecurePostResponseUri} = require('../../utils/deeplink/genericResponse/responseDeliverySecurity');
  const {
    performAfterAuthenticationExpiryCheck,
    signAfterAuthenticationExpiryCheck,
  } = require('../../utils/deeplink/validator/authenticationRequestValidator');
  const {Linking} = require('react-native');

  await encryptGenericResponseDetails({request, response});
  assertActive();
  prepareGenericResponseForSigning({request, response, handledBy: VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID});
  const coinObj = CoinDirectory.getBasicCoinObj(response.signature.systemID.toIAddress());
  const signed = await signAfterAuthenticationExpiryCheck(request, () => {
    assertActive();
    return signGenericResponse(coinObj, response, {request, sessionScope, assertActive});
  });
  assertActive();
  if (!(await verifyGenericResponse(coinObj, signed))) {
    throw new Error('The signed response did not verify. Check that the chosen ID is still in this wallet.');
  }
  assertActive();
  const uri = responseUriOf(request);
  if (!uri) return 'none';
  return performAfterAuthenticationExpiryCheck(request, async () => {
    assertActive();
    if (uriIs(uri, ResponseURI.TYPE_POST)) {
      const target = assertSecurePostResponseUri(uri.getUriString());
      const body = signed.toBuffer();
      // The last check and the start of the send are in one synchronous turn: the time limit
      // cannot pass between them.
      assertActive();
      onSendStart();
      await axios.post(target, body, {headers: {'Content-Type': 'application/octet-stream'}, signal});
      return 'post';
    }
    const url = new URL(uri.getUriString());
    url.searchParams.set(GENERIC_RESPONSE_DEEPLINK_VDXF_KEY.vdxfid, base64url(signed.toBuffer()));
    assertActive();
    onSendStart();
    try {
      await Linking.openURL(url.toString());
    } catch (e) {
      throw new Error('No app on this phone opens the response address. Nothing was sent.');
    }
    return 'redirect';
  });
}
