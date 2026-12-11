// Share pass and credentials (UserDataRequest), as the partial sharing contract sets it:
//  - ATTESTATION or CREDENTIAL requests, FULL_DATA or PARTIAL_DATA (the request validator);
//  - one stored credential or pass, as [MMRDescriptor, SignatureData] (the shape an issuer hosts).
//    FULL_DATA: the stored descriptor unchanged. PARTIAL_DATA: the same root and the full vector of
//    salted leaf hashes (the proof), with only the leaves of the requested keys; the issuer signature
//    unchanged. This is Monkins's format (docs/userdatatestmobile.md section 6, and
//    createAttestationResponseBuffer of the old Valu screens). Contract: docs/partial-sharing-contract.md.
//  - The sheet lists the leaves of sharedMmrDescriptor(), and the response is built from the same
//    function: what the user reviews is what is sent.
// Delivery uses the old complete screen's steps: encrypt to the request's address, sign with the
// chosen ID, verify, then POST or redirect to the request's response URI.
import {
  DataDescriptor,
  DataResponseDetails,
  DataResponseOrdinalVDXFObject,
  GenericResponse,
  MMRDescriptor,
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
import {everyLeaf, fieldLabel, isExpired, readLeaf} from './credentialFormat';

export const userDataDetailOf = request =>
  (request?.details || []).find(d => d instanceof UserDataRequestOrdinalVDXFObject)?.data ?? null;

export const isPartialAsk = detail => detail?.dataType?.eq?.(UserDataRequestDetails.PARTIAL_DATA) ?? false;
const isCollectionAsk = detail => detail?.dataType?.eq?.(UserDataRequestDetails.COLLECTION) ?? false;
// ATTESTATION, or CREDENTIAL with the same meaning (the request validator); CLAIM is not answered.
const answerableType = detail =>
  !!(detail?.requestType?.eq?.(UserDataRequestDetails.ATTESTATION) || detail?.requestType?.eq?.(UserDataRequestDetails.CREDENTIAL));
export const requestedKeysOf = detail =>
  isPartialAsk(detail) && detail.hasRequestedKeys?.() && Array.isArray(detail.requestedKeys) ? [...detail.requestedKeys] : [];

// A search value the user can read: UTF-8 text without control characters, else null.
const readableSearchText = value => {
  if (!Buffer.isBuffer(value) && !(value instanceof Uint8Array)) return null;
  const bytes = Buffer.from(value);
  if (!bytes.length) return null;
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) && !/[\u0000-\u001f\u007f\ufffd]/.test(text) ? text : null;
};

// What the request asks, for the share sheet. `labels`: the fields asked for (PARTIAL_DATA: the
// requested keys, the only fields sent; FULL_DATA: the search keys). `criteria`: search entries with
// a value ({label, text}; text null when it is not readable), which only choose the credential.
export function describeAsk(detail) {
  const keys = (detail.searchDataKey || []).map(entry => Object.keys(entry)[0]).filter(k => typeof k === 'string');
  const requested = requestedKeysOf(detail);
  const partial = isPartialAsk(detail);
  const criteria = (detail.searchDataKey || [])
    .map(entry => {
      const key = Object.keys(entry || {})[0];
      const value = key ? entry[key] : null;
      if (!value || !value.length) return null;
      return {label: fieldLabel(key), text: readableSearchText(value)};
    })
    .filter(Boolean);
  return {
    keys,
    requested,
    labels: [...new Set(partial ? requested : keys)].map(fieldLabel),
    criteria,
    partial,
    supported: answerableType(detail) && !isCollectionAsk(detail) && (!partial || requested.length > 0),
    // The User Data `signer`: the issuer the credential must be signed by. It filters credentials,
    // not the answering ID.
    issuerID: detail.hasSigner?.() && detail.signer ? detail.signer.toIAddress() : null,
  };
}

// The smallest salt that keeps a hidden leaf's hash from being guessed (the daemon writes 32 bytes).
const MIN_SALT_BYTES = 16;
const saltOf = d => (d?.salt ? Buffer.from(d.salt) : Buffer.alloc(0));

// Only the bytes a verifier needs. A root or hash vector: its object data. A leaf: object data and salt
// (the hashed bytes), and for a flat leaf its label and mimetype (the field name the verifier reads).
// Labels, mimetypes and keys outside the hashed bytes of the stored descriptors never go out.
const bareDescriptor = d => new DataDescriptor({version: d.version, objectdata: Buffer.from(d.objectdata)});
const sharedLeaf = (d, labelSigned) =>
  new DataDescriptor({
    version: d.version,
    objectdata: Buffer.from(d.objectdata),
    salt: saltOf(d),
    ...(labelSigned ? {} : {label: d.label, ...(d.mimeType ? {mimeType: d.mimeType} : {})}),
  });

/**
 * The MMR descriptor that leaves the wallet for this request. FULL_DATA: the stored one. PARTIAL_DATA:
 * the stored root and leaf-hash vector (their object data only), with only the leaves of the requested
 * keys, in their stored order. Throws when the credential cannot answer: a requested key that it lacks
 * or holds more than once, or a leaf without its own salt (the hash of a hidden leaf would then show
 * its value, or let a verifier compare two leaves).
 */
export function sharedMmrDescriptor(detail, mmrDescriptor) {
  if (!isPartialAsk(detail)) return mmrDescriptor;
  const requested = requestedKeysOf(detail);
  if (!requested.length) throw new Error('This request names no fields.');
  const leaves = Array.isArray(mmrDescriptor?.dataDescriptors) ? mmrDescriptor.dataDescriptors : [];
  const read = leaves.map(d => {
    try {
      return readLeaf(d);
    } catch (e) {
      return null;
    }
  });
  const keyAt = read.map(l => l?.key ?? null);
  const salts = leaves.map(d => saltOf(d).toString('hex'));
  if (salts.some(salt => salt.length < MIN_SALT_BYTES * 2) || new Set(salts).size !== salts.length) {
    throw new Error('This credential cannot share single fields safely.');
  }
  const count = key => keyAt.filter(k => k === key).length;
  for (const key of requested) {
    if (count(key) !== 1) throw new Error(count(key) ? 'This credential holds an asked field more than once.' : 'This credential does not hold every asked field.');
  }
  const keep = new Set(requested);
  return new MMRDescriptor({
    version: mmrDescriptor.version,
    objectHashType: mmrDescriptor.objectHashType,
    mmrHashType: mmrDescriptor.mmrHashType,
    mmrRoot: bareDescriptor(mmrDescriptor.mmrRoot),
    mmrHashes: bareDescriptor(mmrDescriptor.mmrHashes),
    dataDescriptors: leaves.map((d, i) => (keep.has(keyAt[i]) ? sharedLeaf(d, read[i].labelSigned) : null)).filter(Boolean),
  });
}

// True when the stored item can answer this request (PARTIAL_DATA: it holds each asked field once).
const answersRequest = (detail, storedHex) => {
  try {
    sharedMmrDescriptor(detail, parseStoredAttestationHex(storedHex).mmrDescriptor);
    return true;
  } catch (e) {
    return false;
  }
};

// The fields that leave the wallet for this request, as the sheet lists them.
export const sharedFields = (detail, storedHex) => everyLeaf(sharedMmrDescriptor(detail, parseStoredAttestationHex(storedHex).mmrDescriptor));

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

// Stored items that answer the request: every search entry matches, the requested issuer signed it,
// it was issued to the chosen ID, and (PARTIAL_DATA) it holds each asked field once.
export function shareCandidates({detail, storeData, items, identityID, names, now = new Date()}) {
  const ask = describeAsk(detail);
  if (!ask.supported) return [];
  const matchIds = new Set(findMatchingAttestations(detail.searchDataKey, ask.issuerID, false, storeData).map(m => m.id));
  return items.filter(item => matchIds.has(item.id) && shareableBy(item, identityID, now, names) && answersRequest(detail, item.entry?.data));
}

// Where the response goes, for the review: {kind: 'post' | 'redirect' | 'none', host}.
export function describeDestination(request) {
  const uri = responseUriOf(request);
  if (!uri) return {kind: 'none', host: null};
  const text = uri.getUriString();
  const host = (/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(text) || [])[1] || text;
  return {kind: uriIs(uri, ResponseURI.TYPE_POST) ? 'post' : 'redirect', host};
}

// The DataResponse detail with one stored credential: whole, or (PARTIAL_DATA) the asked fields.
export function buildShareDetail({detail, storedHex}) {
  if (!detail || !describeAsk(detail).supported) throw new Error('The wallet cannot answer this request.');
  const stored = parseStoredAttestationHex(storedHex);
  const signatureData = stored.signatureData;
  const mmrDescriptor = sharedMmrDescriptor(detail, stored.mmrDescriptor);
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

// Signs and delivers. Returns 'post', 'redirect' or 'none' (the request names no response URI:
// the response is signed, but there is nowhere to send it).
export async function deliverShareResponse({request, response, sessionScope, assertActive}) {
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
      await axios.post(assertSecurePostResponseUri(uri.getUriString()), signed.toBuffer(), {
        headers: {'Content-Type': 'application/octet-stream'},
      });
      return 'post';
    }
    const url = new URL(uri.getUriString());
    url.searchParams.set(GENERIC_RESPONSE_DEEPLINK_VDXF_KEY.vdxfid, base64url(signed.toBuffer()));
    try {
      await Linking.openURL(url.toString());
    } catch (e) {
      throw new Error('No app on this phone opens the response address. Nothing was sent.');
    }
    return 'redirect';
  });
}
