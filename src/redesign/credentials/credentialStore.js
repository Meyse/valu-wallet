// Accepted credentials and passes live in the existing encrypted attestation store
// (ATTESTATIONS_PROVISIONED), in the same entry format as the old Data Packet and LoginConsent
// screens write, so the old screens and old wallets read them too.
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {parseStoredAttestationHex, serializeStoredAttestation} from '../../utils/attestations/serializedAttestation';
import {validateMMRfromMmrDatadescriptor} from '../../utils/attestations/validateMmr';
import {describeCredential, isExpired} from './credentialFormat';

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
export function buildStoreEntry({mmrDescriptor, signatureData, card, recipientId, now = Date.now()}) {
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
    },
  };
}

export async function saveCredential(entry, accountHash) {
  // Late import: the dispatcher pulls in the Redux store.
  const {modifyAttestationDataForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
  return modifyAttestationDataForUser(entry, ATTESTATIONS_PROVISIONED, accountHash);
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
