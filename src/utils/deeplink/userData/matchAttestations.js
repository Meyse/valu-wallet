// Finds stored attestations that answer a UserDataRequest (moved out of
// handlers/userDataRequestDetailsHandler.js so it can be tested without the wallet store).
import { parseStoredAttestationHex } from '../../attestations/serializedAttestation';
import * as VDXF_Data from "verus-typescript-primitives/dist/vdxf/vdxfdatakeys";

/**
 * Extract label and message from a DataDescriptor, handling both nested and
 * flat serialization formats.
 *   Nested: toJson().objectdata[DataDescriptorKey] → { label, objectdata: { message } }
 *   Flat:   toJson() → { label, objectdata: { message } }
 */
const getDescriptorLabelAndMessage = (descriptor) => {
  const json = descriptor.toJson();
  const descriptorKeyId = VDXF_Data.DataDescriptorKey?.vdxfid;
  const nested = json?.objectdata?.[descriptorKeyId];
  if (nested?.label) {
    return { label: nested.label, message: nested?.objectdata?.message };
  }
  return { label: json?.label || null, message: json?.objectdata?.message || null };
};

// The issuer i-address of a stored signature: a string after SignatureData.fromBuffer, an address
// object in other library versions.
const signerIDOf = signatureData => {
  const id = signatureData?.identityID;
  if (typeof id === "string") return id;
  if (id && typeof id.toIAddress === "function") return id.toIAddress();
  if (id && typeof id.toAddress === "function") return id.toAddress();
  return null;
};

/**
 * A search value matches any leaf value when it is empty ("" or an empty Buffer). The request
 * validator requires a Buffer: a non-empty Buffer matches the leaf text of the same UTF-8 bytes
 * (Monkins's spec, docs/userdatatestmobile.md section 5). Hashed values are not matched: the share
 * sheet could not show the user which value a match confirms to the requester.
 */
export const searchValueMatches = (sdkValue, message) => {
  if (sdkValue == null || sdkValue === "") return true;
  if (Buffer.isBuffer(sdkValue) || sdkValue instanceof Uint8Array) {
    const bytes = Buffer.from(sdkValue);
    return bytes.length === 0 || (typeof message === "string" && bytes.equals(Buffer.from(message, "utf8")));
  }
  return message === sdkValue;
};

const entryMatches = (searchEntry, descriptors) => {
  if (searchEntry == null || typeof searchEntry !== "object") return null;
  const keys = Object.keys(searchEntry);
  if (keys.length !== 1) return null;
  const sdkValue = searchEntry[keys[0]];
  return descriptors.find(d => {
    const { label, message } = getDescriptorLabelAndMessage(d);
    return label === keys[0] && searchValueMatches(sdkValue, message);
  }) || null;
};

/**
 * Finds attestations matching the searchDataKey criteria from the stored attestation data.
 *
 * @param {Array<{[key:string]:string}>} searchDataKey
 * @param {string|null} signerIAddress - optional signer i-address filter
 * @param {boolean} isCollection
 * @param {object} attestationData - decrypted attestation store keyed by MMR hash
 * @returns {Array<{id: string, name: string, raw: object, attestationDetails: any, matchingDescriptors: any[]}>}
 */
export const findMatchingAttestations = (searchDataKey, signerIAddress, isCollection, attestationData) => {
  const matches = [];
  const attestationDataKeys = Object.keys(attestationData);
  const attestationDataValues = Object.values(attestationData);

  if (!searchDataKey || searchDataKey.length === 0) return matches;

  for (let i = 0; i < attestationDataKeys.length; i++) {
    const attestationId = attestationDataKeys[i];
    const att = attestationDataValues[i];
    try {
      const { mmrDescriptor, signatureData } = parseStoredAttestationHex(att.data);
      if (!mmrDescriptor) continue;

      // Filter by signer if specified (identityID is an i-address string after fromBuffer)
      if (signerIAddress && signerIDOf(signatureData) !== signerIAddress) continue;

      let matchFound = false;
      let matchingDescriptors = [];

      if (isCollection) {
        // COLLECTION: match ANY of the searchDataKey entries
        for (const searchEntry of searchDataKey) {
          const hit = entryMatches(searchEntry, mmrDescriptor.dataDescriptors);
          if (hit) {
            matchFound = true;
            matchingDescriptors.push(hit);
          }
        }
      } else {
        // FULL_DATA / PARTIAL_DATA: EVERY searchDataKey entry must match a leaf (Verus Mobile
        // matched only the first entry; a request for "name from Proof of personhood" must not
        // find a credential that has the name but another title).
        matchFound = searchDataKey.every(entry => entryMatches(entry, mmrDescriptor.dataDescriptors) != null);
      }

      if (!matchFound) continue;

      matches.push({
        id: attestationId,
        name: att?.name || "Attestation",
        raw: att,
        attestationDetails: { mmrDescriptor, signatureData },
        matchingDescriptors: isCollection ? matchingDescriptors : undefined,
      });
    } catch (e) {
      console.warn('Error parsing attestation while matching user data request:', e);
    }
  }

  return matches;
};

