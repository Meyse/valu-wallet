// Accepted credentials and passes live in the existing encrypted attestation store
// (ATTESTATIONS_PROVISIONED), in the same entry format as the old Data Packet and LoginConsent
// screens write, so the old screens and old wallets read them too.
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {parseStoredAttestationHex, serializeStoredAttestation} from '../../utils/attestations/serializedAttestation';
import {validateMMRfromMmrDatadescriptor} from '../../utils/attestations/validateMmr';
import {describeCredential, isExpired} from './credentialFormat';
import {OFFER_PROBLEM} from './credentialOffer';
import {assertRequestTimesValid, parseRequestHex} from './credentialRequests';

// The field check of an offer (one hash per data descriptor, the hashes give the root), run again
// on every read: an entry that fails shows as not verified and is not offered for share.
const mmrHolds = mmrDescriptor => {
  try {
    return validateMMRfromMmrDatadescriptor(mmrDescriptor) === true;
  } catch (e) {
    return false;
  }
};

// The store key: the MMR root, byte-reversed hex (LoginReceiveAttestation.extractMmrHash).
export const storeKeyOf = mmrDescriptor => Buffer.from(mmrDescriptor.mmrRoot.objectdata).reverse().toString('hex');

// signer: the checked issuer's friendly name (card.issuer from verifyOffer), never a name from the
// credential data. signerID (an extra field; old screens ignore it) says which identity that name is
// for, so a stored item shows the name only when it belongs to the identity that signed the data.
// auto: the wallet stored it by itself, with no Accept (the HumanPass that Home fetched from Valu,
// humanPassOffer.js): the extra field autoStored (old screens ignore it) gives Activity "Pass
// received" and the Home ready row.
export function buildStoreEntry({mmrDescriptor, signatureData, card, recipientId, now = Date.now(), auto = false}) {
  return {
    [storeKeyOf(mmrDescriptor)]: {
      name: card.name,
      signer: card.issuer?.name || signatureData.identityID || 'Unknown Signer',
      signerID: signatureData.identityID,
      data: serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex'),
      timestamp: now,
      id: undefined,
      validated: true,
      internal_id: card.attestationId,
      recipientId: recipientId ?? null,
      ...(auto ? {autoStored: true} : null),
    },
  };
}

// True for a stored entry that the wallet stored by itself (buildStoreEntry auto).
export const isAutoStored = entry => entry?.autoStored === true;

// The last checks before a checked offer is stored, the same for Accept (ReceiveCredential.js) and
// the HumanPass that Home stores by itself (humanPassOffer.js): the request times are still valid
// and the credential has not expired (both can change after the check). hex: the offer request.
// Returns null, or the refusal {problem, reason?, card?}. "Not stored already" is the caller's
// check (the sheet reads the store as it shows; Home reads it before the write).
export function acceptRefusal({hex, card, now = new Date()}) {
  try {
    assertRequestTimesValid(parseRequestHex(hex));
  } catch (e) {
    return {problem: 'request', reason: e?.message};
  }
  if (isExpired(card, now)) return {problem: card.expiryUnreadable ? OFFER_PROBLEM.badExpiry : OFFER_PROBLEM.expired, card};
  return null;
}

export async function saveCredential(entry, accountHash) {
  // Late import: the dispatcher pulls in the Redux store.
  const {modifyAttestationDataForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
  return modifyAttestationDataForUser(entry, ATTESTATIONS_PROVISIONED, accountHash);
}

// The write of the HumanPass that Home stores by itself (humanPassOffer.js): the check "not stored
// already" and the caller's guard run again under the file lock, on the decrypted file itself (the
// Redux copy can be behind the file, for example after a failed read at sign-in), so no stored entry
// is replaced. held(existing): a pass of this kind is there. current(): the run may still write.
// Resolves 'stored', 'held' or 'stale' (nothing written); throws when the file cannot be read or
// written (nothing written).
const NOT_WRITTEN = Symbol('not written');
export async function saveCredentialOnce(entry, accountHash, {held, current}) {
  const {updateAttestationTypeForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
  let outcome = 'stored';
  try {
    await updateAttestationTypeForUser(accountHash, ATTESTATIONS_PROVISIONED, existing => {
      if (!current()) outcome = 'stale';
      else if (Object.keys(entry).some(key => key in existing) || held(existing)) outcome = 'held';
      if (outcome !== 'stored') throw NOT_WRITTEN;
      return {...existing, ...entry};
    });
  } catch (e) {
    if (e === NOT_WRITTEN) return outcome;
    throw e;
  }
  return outcome;
}

// The decrypted store as cards, newest first. An entry that does not parse is left out; an entry
// whose MMR check fails has verified: false.
export function listCredentials(storeData, now = new Date()) {
  return Object.entries(storeData || {})
    .map(([id, entry]) => {
      try {
        const {mmrDescriptor, signatureData} = parseStoredAttestationHex(entry?.data);
        const issuerID = signatureData.identityID;
        // Entries of the old screens store the request signer's name: show the signing ID instead.
        const issuerName = entry?.signerID === issuerID && typeof entry?.signer === 'string' ? entry.signer : issuerID;
        const card = {...describeCredential(mmrDescriptor), issuer: {iAddress: issuerID, name: issuerName}};
        return {
          id,
          entry,
          card,
          signatureData,
          verified: mmrHolds(mmrDescriptor),
          expired: isExpired(card, now),
          receivedAt: typeof entry?.timestamp === 'number' ? entry.timestamp : null,
        };
      } catch (e) {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0));
}
