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

/**
 * A search value matches any leaf value when it is empty ("" or an empty Buffer). The request
 * validator requires a Buffer: a non-empty Buffer matches the leaf text of the same UTF-8 bytes.
 */
export const searchValueMatches = (sdkValue, message) => {
  if (sdkValue == null || sdkValue === "") return true;
  if (Buffer.isBuffer(sdkValue) || sdkValue instanceof Uint8Array) {
    const bytes = Buffer.from(sdkValue);
    return bytes.length === 0 || (typeof message === "string" && bytes.toString("utf8") === message);
  }
  return message === sdkValue;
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
      if (signerIAddress && signatureData.identityID !== signerIAddress) continue;

      let matchFound = false;
      let matchingDescriptors = [];

      if (isCollection) {
        // COLLECTION: match ANY of the searchDataKey entries
        for (const searchEntry of searchDataKey) {
          const sdkKey = Object.keys(searchEntry)[0];
          const sdkValue = searchEntry[sdkKey];

          for (const dataDescriptor of mmrDescriptor.dataDescriptors) {
            const { label, message } = getDescriptorLabelAndMessage(dataDescriptor);
            const keyMatches = label === sdkKey;
            const valueMatches = searchValueMatches(sdkValue, message);

            if (keyMatches && valueMatches) {
              matchFound = true;
              matchingDescriptors.push(dataDescriptor);
              break;
            }
          }
        }
      } else {
        // FULL_DATA / PARTIAL_DATA: match the first searchDataKey entry
        const sdkKey = Object.keys(searchDataKey[0])[0];
        const sdkValue = searchDataKey[0][sdkKey];

        for (const dataDescriptor of mmrDescriptor.dataDescriptors) {
          const { label, message } = getDescriptorLabelAndMessage(dataDescriptor);
          if (label === sdkKey && searchValueMatches(sdkValue, message)) {
            matchFound = true;
            break;
          }
        }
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

