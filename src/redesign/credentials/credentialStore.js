// Accepted credentials and passes live in the existing encrypted attestation store
// (ATTESTATIONS_PROVISIONED), in the same entry format as the old Data Packet and LoginConsent
// screens write, so the old screens and old wallets read them too.
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {parseStoredAttestationHex, serializeStoredAttestation} from '../../utils/attestations/serializedAttestation';
import {describeCredential, isExpired} from './credentialFormat';

// The store key: the MMR root, byte-reversed hex (LoginReceiveAttestation.extractMmrHash).
export const storeKeyOf = mmrDescriptor => Buffer.from(mmrDescriptor.mmrRoot.objectdata).reverse().toString('hex');

export function buildStoreEntry({mmrDescriptor, signatureData, card, signer, recipientId, now = Date.now()}) {
  return {
    [storeKeyOf(mmrDescriptor)]: {
      name: card.name,
      signer: signer || card.attestor || signatureData.identityID || 'Unknown Signer',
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

// The decrypted store as cards, newest first. An entry that does not parse is left out.
export function listCredentials(storeData, now = new Date()) {
  return Object.entries(storeData || {})
    .map(([id, entry]) => {
      try {
        const {mmrDescriptor, signatureData} = parseStoredAttestationHex(entry?.data);
        const card = describeCredential(mmrDescriptor);
        return {
          id,
          entry,
          card,
          signatureData,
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
