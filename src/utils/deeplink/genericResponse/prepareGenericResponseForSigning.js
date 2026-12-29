import {
  BigNumber,
  CompactIAddressObject,
  EHashTypes,
} from "verus-typescript-primitives";
import {isAppAuthorizationEnabled} from '../../appAuthorization/enabled';

export const prepareGenericResponseForSigning = ({
  request,
  response,
  handledBy,
  createdAtSeconds = (Date.now() / 1000).toFixed(0),
}) => {
  if (request.isTestnet()) response.setIsTestnet();
  response.requestID = request.requestID;
  response.requestHash = request.getRawDataSha256();
  response.requestHashType = new BigNumber(EHashTypes.HASH_SHA256);
  response.createdAt = new BigNumber(createdAtSeconds);
  response.handledBy = handledBy;
  // The app that a delegate represents is part of the signed reply.
  if (isAppAuthorizationEnabled() && request.hasAppOrDelegatorID()) {
    response.appOrDelegatorID = CompactIAddressObject.fromAddress(
      request.appOrDelegatorID.toIAddress(),
    );
    response.delegatorSystemID = request.delegatorSystemID;
  }
  response.setFlags();
  return response;
};
