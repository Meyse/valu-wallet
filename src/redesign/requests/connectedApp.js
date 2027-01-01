// A request that a phone of a connected app signs (the phone cara.valuchat@ for the app valuchat@), after the user
// connected it (types/connectApp.js). Which types may come this way: DELEGATED_DETAIL_KEYS in
// utils/appAuthorization/enabled.js, with the rules of the reply. The reply path is in ./delivery.js.
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';

// The app a phone asks for: {id, name}. The name is display only; the address is in the signed request.
export async function appOf(request) {
  const id = request.appOrDelegatorID.toIAddress();
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  try {
    const found = await getIdentity(request.getDelegatorSystemID(), id);
    const fqn = found?.error ? null : found?.result?.fullyqualifiedname;
    return {id, name: fqn && found.result.identity?.identityaddress === id ? convertFqnToDisplayFormat(fqn) : id};
  } catch (e) {
    return {id, name: id};
  }
}

// An ID like this cannot hold an approval that this profile can answer with: a connection is saved encrypted for the
// private address of the profile, and the profile signs alone. Another try gives the same, so it is no failed check.
const CANNOT_HOLD = new Set(['CREDENTIAL_NO_PRIVATE_ADDRESS', 'CREDENTIAL_PRIVATE_ADDRESS_MISMATCH', 'IDENTITY_KEYS_UNAVAILABLE', 'IDENTITY_CONTROL_UNAVAILABLE']);

// The IDs that approved this very phone: only these may answer it. An ID whose approval could not be read is
// `unchecked`. The engine checks the chosen ID again before it signs and before the reply leaves.
export async function approvedIdentities(request, {ids, unchecked}, sessionScope) {
  const {captureAuthorizationContext} = require('../../utils/appAuthorization/jobs');
  const {findCurrentAppApproval} = require('../../utils/deeplink/validator/appEncryptionAuthorization');
  const context = captureAuthorizationContext(sessionScope ? {sessionScope} : {});
  const approved = [];
  const unread = [...unchecked];
  // One by one: each check opens the keys of its ID.
  for (const id of ids) {
    try {
      if (await findCurrentAppApproval(request, {identityID: id.iAddress, systemID: id.systemID}, context)) approved.push(id);
    } catch (e) {
      if (e?.code === 'SESSION_CHANGED') throw e;
      if (!CANNOT_HOLD.has(e?.code)) unread.push(id);
    }
  }
  return {ids: approved, unchecked: unread};
}
