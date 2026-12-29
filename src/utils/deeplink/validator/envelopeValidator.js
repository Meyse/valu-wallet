// Updated invoice detail type checks to use VerusPayInvoiceDetailsOrdinalVDXFObject.
import { APP_AUTHORIZATION_REQUEST_VDXF_KEY, AUTHENTICATION_REQUEST_VDXF_KEY, GenericRequest, IDENTITY_UPDATE_REQUEST_VDXF_KEY, PROVISION_IDENTITY_DETAILS_VDXF_KEY, VERUSPAY_INVOICE_DETAILS_VDXF_KEY, APP_ENCRYPTION_REQUEST_VDXF_KEY, DATA_PACKET_REQUEST_VDXF_KEY, USER_DATA_REQUEST_VDXF_KEY, VerusPayInvoiceDetailsOrdinalVDXFObject , CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY, SPENDABLE_KEY_DETAILS_VDXF_KEY, SpendableKeyDetailsOrdinalVDXFObject,
  CreateWalletBackupDetailsOrdinalVDXFObject} from "verus-typescript-primitives"
import { validateAuthenticationRequestVDXFObject } from "./authenticationRequestValidator";
import { validateIdentityUpdateRequestVDXFObject } from "./identityUpdateRequestValidator";
import { validateProvisionIdentityDetailsVDXFObject } from "./provisionIdentityDetailsValidator";
import { validateVerusPayInvoiceVDXFObject } from "./verusPayInvoiceDetailsValidator";
import { validateAppEncryptionRequestVDXFObject } from "./appEncryptionRequestValidator";
import { assertSignedRequestAuthorization } from "./appEncryptionAuthorization";
import { validateCreateWalletBackupDetailsVDXFObject } from "./createWalletBackupDetailsValidator";
import { validateSpendableKeyDetailsVDXFObject } from "./spendableKeyDetailsValidator";
import { validateUserDataRequestVDXFObject } from "./userDataRequestValidator";
import { validateDataPacketRequestVDXFObject } from "./dataPacketRequestValidator";
import { validateAppAuthorizationRequestVDXFObject } from "./appAuthorizationRequestValidator";
import { isAppAuthorizationEnabled } from "../../appAuthorization/enabled";
import { createDelegatedSignerAccountError } from "../delegatedSignerGate";
import { validateGenericRequestGroupings } from "./allowedGenericRequestGroupings";
import { CoinDirectory } from "../../CoinData/CoinDirectory";
import VrpcProvider from '../../vrpc/vrpcInterface';
import store from "../../../store";
import { coinsList } from "../../CoinData/CoinsList";
import { VRPC } from "../../constants/intervalConstants";
import { VerusIdInterface } from "verusid-ts-client";

/**
 * Checks if a generic envelope has anything in its details that requires
 * a signature. Checks if entire details array contains only signature-optional
 * request types
 * @param {GenericRequest} request 
 */
export const isRequestRequiredSignature = (request) => {
  const details = request.details;

  return !details.every((detail) => {
    return detail instanceof VerusPayInvoiceDetailsOrdinalVDXFObject ||
      detail instanceof SpendableKeyDetailsOrdinalVDXFObject || 
      detail instanceof CreateWalletBackupDetailsOrdinalVDXFObject
  })
}

export const getValidatorForDetail = (detailKey) => {
  const detailValidators = {
    [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid]: validateAuthenticationRequestVDXFObject,
    [IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid]: validateIdentityUpdateRequestVDXFObject,
    [PROVISION_IDENTITY_DETAILS_VDXF_KEY.vdxfid]: validateProvisionIdentityDetailsVDXFObject,
    [VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid]: validateVerusPayInvoiceVDXFObject,
    [APP_ENCRYPTION_REQUEST_VDXF_KEY.vdxfid]: validateAppEncryptionRequestVDXFObject,
    [CREATE_WALLET_BACKUP_DETAILS_VDXF_KEY.vdxfid]: validateCreateWalletBackupDetailsVDXFObject,
    [SPENDABLE_KEY_DETAILS_VDXF_KEY.vdxfid]: validateSpendableKeyDetailsVDXFObject,
    [USER_DATA_REQUEST_VDXF_KEY.vdxfid]: validateUserDataRequestVDXFObject,
    [DATA_PACKET_REQUEST_VDXF_KEY.vdxfid]: validateDataPacketRequestVDXFObject,
    ...(isAppAuthorizationEnabled()
      ? {[APP_AUTHORIZATION_REQUEST_VDXF_KEY.vdxfid]: validateAppAuthorizationRequestVDXFObject}
      : {}),
  }

  if (Object.keys(detailValidators).includes(detailKey)) {
    return detailValidators[detailKey];
  } else {
    throw new Error("No validator function found for key " + detailKey)
  }
}

// The open profile does not hold the keys of the identity that signed the request.
const WALLET_CONTROL_ERROR =
  /^The active profile (must fully control (the identity signing threshold|every signing authority)|cannot use the required identity signing keys)/;

// The wallet admits an app on the signing chain only.
const assertAppOnSigningChain = (request) => {
  if (request.hasDelegatorSystemID()) {
    throw new Error('Requests for an app on another chain are unsupported.');
  }
}

/**
 * Rejects a decoded request that this wallet can never handle. Needs no profile
 * and no lookup, so callers can run it before they ask the user to unlock.
 * @param {GenericRequest} request 
 */
export const assertSupportedGenericRequest = (request) => {
  assertAppOnSigningChain(request);

  request.details.forEach(detail => getValidatorForDetail(detail.getIAddressKey()));
}

/**
 * Validates a generic request and all its details, 
 * throws on invalid and returns nothing.
 * @param {any} coinObj
 * @param {GenericRequest} request 
 */
export const validateGenericRequest = async (request) => {
  if (!request.isSigned() && (isRequestRequiredSignature(request) || request.hasAppOrDelegatorID())) {
    throw new Error("This type of request requires a signature")
  }

  // Validate detail grouping constraints (max counts, mutual exclusivity,
  // allowed companions) before running per-detail validators
  validateGenericRequestGroupings(request.details);

  // Validate detail grouping constraints (max counts, mutual exclusivity,
  // allowed companions) before running per-detail validators
  validateGenericRequestGroupings(request.details);

  // Reject missing or malformed fields before ownership checks open signing keys.
  for (let i = 0; i < request.details.length; i++) {
    const detail = request.getDetails(i);
    const detailKey = detail.getIAddressKey();
    const validator = getValidatorForDetail(detailKey);

    await validator(request, i);
  }

  if (request.isSigned()) {
    assertAppOnSigningChain(request);
    let authorization;

    try {
      authorization = await assertSignedRequestAuthorization(request);
    } catch (error) {
      // The code lets a caller offer another wallet (delegatedSignerGate.js). The message stays.
      if (isAppAuthorizationEnabled() && request.hasAppOrDelegatorID() && WALLET_CONTROL_ERROR.test(error.message)) {
        throw createDelegatedSignerAccountError(error.message);
      }
      throw error;
    }

    // An approved app instance can ask for replies. A payment or an identity change on its word needs
    // the recorded one-time approval around the broadcast, which the payment and update flows lack.
    if (authorization?.delegated && request.details.some(detail => [
      VERUSPAY_INVOICE_DETAILS_VDXF_KEY.vdxfid,
      IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid,
    ].includes(detail.getIAddressKey()))) {
      throw new Error('A connected app cannot request a payment or an identity change.');
    }
  } else if (!VerusIdInterface.validateUnsignedGenericRequest(request)) {
    throw new Error("Failed to verify request")
  }
}
