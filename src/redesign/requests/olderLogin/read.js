// What an older login link (LoginConsentRequest) asks for, as plain values, by the rules of the old
// screens (containers/DeepLink/LoginRequestInfo). No network.
import {
  ATTESTATION_VIEW_REQUEST_MULTIPLEATTESTATIONS,
  IDENTITY_AGREEMENT,
  IDENTITY_SIGNDATA_REQUEST,
  IDENTITY_VIEW,
  LOGIN_CONSENT_PERSONALINFO_WEBHOOK_VDXF_KEY,
  LOGIN_CONSENT_REDIRECT_VDXF_KEY,
  LOGIN_CONSENT_WEBHOOK_VDXF_KEY,
  PROFILE_DATA_VIEW_REQUEST,
} from 'verus-typescript-primitives';
import {checkIfAttestationProvision} from '../../../utils/attestations/downloadAttestation';
import {NETWORK_SYSTEM} from '../../credentials/credentialOffer';
import {destinationHost} from '../delivery';

// The library has no name for this key; the old screens set it by hand (DeepLink.js).
export const ATTESTATION_READ_REQUEST = {vdxfid: 'iNqLaiDJjcADGCvXcQZnPqwTqMXzQbDCFu'};

// The keys that an older login may ask for (DeepLink.js, authorizedPermissions).
export const KNOWN_ACCESS = [
  IDENTITY_VIEW,
  IDENTITY_AGREEMENT,
  ATTESTATION_READ_REQUEST,
  PROFILE_DATA_VIEW_REQUEST,
  LOGIN_CONSENT_PERSONALINFO_WEBHOOK_VDXF_KEY,
  IDENTITY_SIGNDATA_REQUEST,
  ATTESTATION_VIEW_REQUEST_MULTIPLEATTESTATIONS,
].map(k => k.vdxfid);

export const hasContext = request => Object.keys(request.challenge.context?.kv ?? {}).length > 0;

// The parts that only the old screens take. A request with one of them goes there as a whole:
//   signData      signs endorsements: the class that reads them (Endorsement) is not in the library now.
//   share         sends stored credentials: the function that makes that answer is not in the app now.
//   personalData  sends the personal data of the old profile: it can only be typed in on the old screens.
//   download      fetches credentials from an address, with no sign-in: a request with no ID to answer with.
//   otherChain    a login on another chain than Verus: the old screens add that chain to the wallet first.
export function oldScreenParts(request) {
  const {challenge, system_id: systemID} = request;
  const parts = [];
  if (!Object.values(NETWORK_SYSTEM).includes(systemID)) parts.push('otherChain');
  if (checkIfAttestationProvision(challenge)) return [...parts, 'download'];
  const access = (challenge.requested_access || []).map(a => a.vdxfkey);
  // The old screens look at the rest only when more than the ID is asked for.
  const only = access.length === 1 && access[0] === IDENTITY_VIEW.vdxfid;
  const asks = only ? [] : [...access, ...(challenge.subject || []).map(s => s.vdxfkey)];
  if (asks.includes(IDENTITY_SIGNDATA_REQUEST.vdxfid)) parts.push('signData');
  if (asks.includes(ATTESTATION_READ_REQUEST.vdxfid)) parts.push('share');
  if (asks.includes(PROFILE_DATA_VIEW_REQUEST.vdxfid)) parts.push('personalData');
  return parts;
}

// Where the answer goes: the redirect address first, else the webhook, as LoginRequestComplete.js.
export function addressOfLogin(request) {
  const uris = request.challenge.redirect_uris || [];
  const last = key => uris.filter(u => u.vdxfkey === key.vdxfid).pop()?.uri || null;
  const redirect = last(LOGIN_CONSENT_REDIRECT_VDXF_KEY);
  if (redirect) return {kind: 'redirect', uri: redirect};
  const webhook = last(LOGIN_CONSENT_WEBHOOK_VDXF_KEY);
  return webhook ? {kind: 'post', uri: webhook} : {kind: 'none', uri: null};
}
export const destinationOfLogin = request => {
  const {kind, uri} = addressOfLogin(request);
  return {kind, host: uri ? destinationHost(uri) : null};
};

export function readLogin(request) {
  const {challenge} = request;
  const access = (challenge.requested_access || []).map(a => a.vdxfkey);
  const only = access.length === 1 && access[0] === IDENTITY_VIEW.vdxfid;
  return {
    // What the user agrees to by signing in, in the words of the requester.
    agreements: (challenge.subject || []).filter(s => s.vdxfkey === IDENTITY_AGREEMENT.vdxfid && s.data).map(s => s.data),
    // Credentials that come with the request (base64). The old screens take them only next to a plain login.
    credentials: only ? (challenge.attestations || []).map(a => a.data) : [],
    // Next to more questions the old screens leave them out, but the answer holds the whole request.
    unusedCredentials: !only && (challenge.attestations || []).length > 0,
    // Asked for with no word on which ones: the old screens leave it out of the answer.
    asksCredentials: access.includes(ATTESTATION_VIEW_REQUEST_MULTIPLEATTESTATIONS.vdxfid),
  };
}
