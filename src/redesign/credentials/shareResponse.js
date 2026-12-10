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
import {fieldLabel} from './credentialFormat';

export const userDataDetailOf = request =>
  (request?.details || []).find(d => d instanceof UserDataRequestOrdinalVDXFObject)?.data ?? null;

// What the request asks, for the share sheet.
export function describeAsk(detail) {
  const keys = (detail.searchDataKey || []).map(entry => Object.keys(entry)[0]);
  const requested = detail.hasRequestedKeys?.() ? detail.requestedKeys || [] : [];
  const partial = detail.dataType?.eq?.(UserDataRequestDetails.PARTIAL_DATA) ?? false;
  return {
    keys,
    labels: [...new Set([...keys, ...requested])].map(fieldLabel),
    partial,
    supported: !partial,
    signerID: detail.hasSigner?.() && detail.signer ? detail.signer.toIAddress() : null,
  };
}

// Stored items that answer the request: matched on its first search key (the old matcher), only
// for the chosen ID when the store knows the recipient, newest first.
export function shareCandidates({detail, storeData, items, identityID}) {
  const ask = describeAsk(detail);
  const isCollection = detail.dataType?.eq?.(UserDataRequestDetails.COLLECTION) ?? false;
  const matchIds = new Set(findMatchingAttestations(detail.searchDataKey, ask.signerID, isCollection, storeData).map(m => m.id));
  return items.filter(
    item => matchIds.has(item.id) && !item.expired && (!identityID || item.entry.recipientId == null || item.entry.recipientId === identityID),
  );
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

const uriIs = (uri, type) => uri?.type != null && (uri.type.eq ? uri.type.eq(type) : Number(uri.type) === type.toNumber());

export const responseUriOf = request => {
  const uris = request.responseURIs || [];
  return uris.find(u => uriIs(u, ResponseURI.TYPE_POST)) || uris.find(u => uriIs(u, ResponseURI.TYPE_REDIRECT)) || null;
};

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
  const {openUrl} = require('../../utils/linking');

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
    openUrl(url.toString());
    return 'redirect';
  });
}
