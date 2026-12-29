import { primitives, requestsStorageIdentities } from "verusid-ts-client";
import { Buffer } from "buffer";
import { IdentitySignature, networks } from "@bitgo/utxo-lib";
import { AppEncryptionRequestOrdinalVDXFObject, EHashTypes } from "verus-typescript-primitives";
import VrpcProvider from "../../../../vrpc/vrpcInterface";
import { requestPrivKey } from "../../../../auth/authBox";
import { VRPC } from "../../../../constants/intervalConstants";
import { assertAuthenticationRequestsNotExpired } from "../../../../deeplink/validator/authenticationRequestValidator";
import { withAppEncryptionSigningKeys } from "../../../../deeplink/validator/appEncryptionAuthorization";
import { saveDelegatedResponse } from "../../../../appAuthorization/delegatedOperations";
import { isAppAuthorizationEnabled } from "../../../../appAuthorization/enabled";
import {
  IDENTITY_SIGNATURE_VERSION,
  IDENTITY_SIGNATURE_HEADER_BYTES,
  IDENTITY_COMPACT_SIGNATURE_BYTES,
} from "../../../../appAuthorization/constants";

export const signGenericResponse = async (coinObj, response, context = {}) => {
  const genericResponse = new primitives.GenericResponse(response);
  const client = VrpcProvider.getVerusIdInterface(coinObj.system_id);

  const appAuthorization = isAppAuthorizationEnabled();

  if (
    (appAuthorization && context.request?.hasAppOrDelegatorID?.()) ||
    context.request?.details.some(detail => detail instanceof AppEncryptionRequestOrdinalVDXFObject)
  ) {
    const signature = genericResponse.signature;

    if (
      !signature || signature.systemID.toIAddress() !== coinObj.system_id ||
      signature.hasBoundHashes() || signature.hasStatements() ||
      signature.hasVdxfKeys() || signature.hasVdxfKeyNames()
    ) {
      throw new Error('Unsupported app encryption response signature.');
    }

    if (appAuthorization && !signature.version.eq(primitives.VerifiableSignatureData.DEFAULT_VERSION)) {
      throw new Error('Unsupported app encryption response signature version.');
    }

    context.assertActive();
    const height = await client.getCurrentHeight();
    context.assertActive();
    genericResponse.setSigned();
    const hash = genericResponse.getDetailsIdentitySignatureHash(height);
    const identityID = signature.identityID.toIAddress();
    const combined = new IdentitySignature(
      networks.verus, IDENTITY_SIGNATURE_VERSION, EHashTypes.HASH_SHA256, height, [], coinObj.system_id, identityID,
    );

    // The SDK's single-WIF signer replaces existing signatures. Accumulate the
    // fully controlled threshold over one response digest and block height.
    const selectedIdentity = {identityID, systemID: coinObj.system_id};

    // A storage lookup has no transaction to replay. Resolve its current list on every retry.
    const signingContext = appAuthorization
      ? {...context, executionStep: requestsStorageIdentities(context.request) ? undefined : 'response'}
      : context;

    const authorization = await withAppEncryptionSigningKeys(context.request, selectedIdentity, signingContext, key => {
      context.assertActive();
      combined.signHashOffline(hash, key);
    });
    context.assertActive();
    // Supply the full size: the library's allocator omits additional prefixes
    // for multisig (7-byte V2 header, then 1 + 65 bytes per compact signature).
    const signatureBytes = Buffer.alloc(
      IDENTITY_SIGNATURE_HEADER_BYTES + IDENTITY_COMPACT_SIGNATURE_BYTES * combined.signatures.length,
    );
    combined.toBuffer(signatureBytes);
    signature.signatureAsVch = signatureBytes;

    // A delegate's reply is saved before it leaves, so a retry sends the same bytes.
    if (authorization?.operation) {
      await saveDelegatedResponse(context.request, selectedIdentity, genericResponse, context);
      context.assertActive();
    }
    return genericResponse;
  }

  // The height and the identity come first, so nothing is awaited between the last check (the session,
  // the expiry of the request) and the signature.
  if (appAuthorization || context.assertActive || context.request) {
    const [height, identity] = await Promise.all([
      client.getCurrentHeight(),
      client.interface.getIdentity(genericResponse.signature.identityID.toIAddress()),
    ]);
    context.assertActive?.();

    if (identity?.error) throw new Error(identity.error.message);
    if (!identity?.result || !Number.isSafeInteger(height) || height < 0) {
      throw new Error('Unable to load the signing identity and block height.');
    }

    const keyContext = appAuthorization ? context : context.sessionScope ? {sessionScope: context.sessionScope} : null;
    const privateKey = await requestPrivKey(coinObj.id, VRPC, keyContext);
    context.assertActive?.();
    assertAuthenticationRequestsNotExpired(context.request);
    return client.signGenericResponse(genericResponse, privateKey, identity.result, height);
  }

  return client.signGenericResponse(
    genericResponse,
    await requestPrivKey(coinObj.id, VRPC)
  );
};
