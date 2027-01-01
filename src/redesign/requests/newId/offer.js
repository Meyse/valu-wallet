// What a request says about the ID that its maker can make (provisioning), as plain values. No network.
//   {webhook, systemID, parentID, identityID, fqn, ownIDs, challengeID, signerID, only}
//   webhook      the address of the requester that takes the order.
//   systemID, parentID, identityID, fqn    what the request fixes, or null.
//   ownIDs       the IDs the request is about: a profile that has one of them needs no new one.
//   only         true: the request asks for no answer (an older link with no response address): it is only
//                there to give the user an ID.
// null: no offer, or one that no wallet can use (no address or no request ID, as the old screens).
import {
  ID_ADDRESS_VDXF_KEY,
  ID_FULLYQUALIFIEDNAME_VDXF_KEY,
  ID_PARENT_VDXF_KEY,
  ID_SYSTEMID_VDXF_KEY,
  LOGIN_CONSENT_ID_PROVISIONING_WEBHOOK_VDXF_KEY,
  PROVISION_IDENTITY_DETAILS_VDXF_KEY,
} from 'verus-typescript-primitives';

const usable = offer => (offer.webhook && offer.challengeID && offer.signerID ? offer : null);
const addressOf = id => (id ? id.toIAddress() : null);

export function offerOfRequest(request) {
  const details = (request?.details || []).find(d => d.getIAddressKey() === PROVISION_IDENTITY_DETAILS_VDXF_KEY.vdxfid)?.data;
  if (!details) return null;
  return usable({
    webhook: details.uri?.getUriString() ?? null,
    systemID: addressOf(details.systemID),
    parentID: addressOf(details.parentID),
    identityID: addressOf(details.identityID),
    fqn: details.identityID?.isFQN() ? details.identityID.address : null,
    ownIDs: details.identityID ? [addressOf(details.identityID)] : [],
    // The ID of the envelope only, as the old screens (AuthenticationRequestIdentity.js).
    challengeID: request.hasRequestID() ? request.requestID.toIAddress() : null,
    signerID: request.signature?.identityID?.toIAddress() ?? null,
    only: false,
  });
}

// The older login link: the same facts in its provisioning_info.
export function offerOfLogin(request, {answers}) {
  const info = request?.challenge?.provisioning_info || [];
  const value = key => info.find(i => i.vdxfkey === key.vdxfid)?.data || null;
  return usable({
    webhook: value(LOGIN_CONSENT_ID_PROVISIONING_WEBHOOK_VDXF_KEY),
    systemID: value(ID_SYSTEMID_VDXF_KEY),
    parentID: value(ID_PARENT_VDXF_KEY),
    identityID: value(ID_ADDRESS_VDXF_KEY),
    fqn: value(ID_FULLYQUALIFIEDNAME_VDXF_KEY),
    ownIDs: [...info, ...(request.challenge.subject || [])].filter(i => i.vdxfkey === ID_ADDRESS_VDXF_KEY.vdxfid).map(i => i.data),
    challengeID: request?.challenge?.challenge_id || null,
    signerID: request?.signing_id || null,
    only: !answers,
  });
}
