import {
  GenericRequest,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
} from "verus-typescript-primitives";
import { getUserDataRequestedSignerID } from "../userData/requestedSigner";

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;

/**
 * @param {GenericRequest} request
 * @param {number} detailIndex
 */
export const validateUserDataRequestVDXFObject = (request, detailIndex) => {
  if (!request.isSigned()) {
    throw new Error("User data requests require a signed GenericRequest.");
  }

  const detailsObject = request.getDetails(detailIndex);

  if (!(detailsObject instanceof UserDataRequestOrdinalVDXFObject)) {
    throw new Error("User data request details not found at specified index");
  }

  const details = detailsObject.data;

  if (details == null || !details.isValid()) {
    throw new Error("Invalid user data request details.");
  }

  // ATTESTATION asks for a stored signed credential or pass (library meaning). CREDENTIAL is accepted
  // with the same meaning: the first Valu share requests use it. The old screens answer CREDENTIAL +
  // FULL_DATA only (userDataRequestHandler.js); see the partial sharing contract.
  if (
    !details.requestType.eq(UserDataRequestDetails.ATTESTATION) &&
    !details.requestType.eq(UserDataRequestDetails.CREDENTIAL)
  ) {
    throw new Error("Only credential user data requests are supported on mobile.");
  }

  if (!request.hasEncryptResponseToAddress() || request.encryptResponseToAddress == null) {
    throw new Error("Credential user data requests must specify encryptResponseToAddress.");
  }

  try {
    request.encryptResponseToAddress.toAddressString();
  } catch (e) {
    throw new Error("Invalid encryptResponseToAddress for credential user data request.");
  }

  const partial = details.dataType.eq(UserDataRequestDetails.PARTIAL_DATA);
  if (!details.dataType.eq(UserDataRequestDetails.FULL_DATA) && !partial) {
    throw new Error("Only full or partial credential data requests are supported on mobile.");
  }

  // PARTIAL_DATA names the fields that may leave the wallet; FULL_DATA names none. A request that
  // mixes the two is refused, so the wallet never has to guess what to send.
  const requestedKeys = details.hasRequestedKeys() ? details.requestedKeys : null;
  if (partial) {
    if (!Array.isArray(requestedKeys) || requestedKeys.length === 0) {
      throw new Error("A partial data request must name the fields it asks for.");
    }
    if (requestedKeys.some(key => typeof key !== "string" || !I_ADDRESS.test(key))) {
      throw new Error("A partial data request names a field that is not valid.");
    }
    if (new Set(requestedKeys).size !== requestedKeys.length) {
      throw new Error("A partial data request names the same field twice.");
    }
  } else if (details.hasRequestedKeys()) {
    throw new Error("A full data request must not name single fields.");
  }

  // The request ID is copied into the response: only an i-address, as the contract sets it.
  if (details.requestID != null) {
    const id = details.requestID;
    if (typeof id.isIaddress !== "function" || !id.isIaddress() || typeof id.address !== "string" || !I_ADDRESS.test(id.address)) {
      throw new Error("The request ID of a credential user data request must be an i-address.");
    }
  }

  getUserDataRequestedSignerID(details);

  if (!Array.isArray(details.searchDataKey) || details.searchDataKey.length === 0) {
    throw new Error("User data request must specify at least one credential key.");
  }

  const hasInvalidSearchDataKey = details.searchDataKey.some(item => {
    if (item == null || typeof item !== "object") return true;

    const keys = Object.keys(item);

    return keys.length !== 1 || !Buffer.isBuffer(item[keys[0]]);
  });

  if (hasInvalidSearchDataKey) {
    throw new Error("User data request credential search values must be binary hashes.");
  }
};
