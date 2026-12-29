// The ID that answers a request: the linked IDs that the request's constraints allow (required ID,
// system, parent), by the rules of the old screens (utils/deeplink/validator/
// appEncryptionIdentityConstraints.js). Shared with Share Request.
import {RecipientConstraint} from 'verus-typescript-primitives';

// One linked ID record: the same i-address linked on two chains is two records.
export const idKey = id => `${id.chainId}:${id.iAddress}`;

// The system ID of a linked ID's chain, or null.
export const systemOfChain = chainId => {
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  try {
    return CoinDirectory.findCoinObj(chainId)?.system_id ?? null;
  } catch (e) {
    return null;
  }
};

// The parent of an ID on its chain (only when the request names a required parent).
export const parentOfIdentity = async (systemID, iAddress) => {
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const res = await getIdentity(systemID, iAddress);
  if (res?.error || !res?.result?.identity?.parent) throw new Error('No identity');
  return res.result.identity.parent;
};

// A recipient of a credential written as a friendly name, as an i-address (the legacy Data Packet screen does
// the same).
export const resolveIdentityName = async (systemID, name) => {
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const res = await getIdentity(systemID, name);
  if (res?.error || !res?.result?.identity?.identityaddress) throw new Error('No identity');
  return res.result.identity.identityaddress;
};

const WORDS = {
  [RecipientConstraint.REQUIRED_ID]: 'This ID',
  [RecipientConstraint.REQUIRED_SYSTEM]: 'An ID on',
  [RecipientConstraint.REQUIRED_PARENT]: 'An ID under',
};

// What the request asks of the ID, for the "no fitting ID" page: [{label, iAddress}].
export const neededIds = request =>
  (request?.details || []).flatMap(d =>
    (d?.data?.recipientConstraints || []).map(c => {
      try {
        return {label: WORDS[c.type] ?? 'An ID with', iAddress: c.identity.toIAddress()};
      } catch (e) {
        return null;
      }
    }),
  ).filter(Boolean);
