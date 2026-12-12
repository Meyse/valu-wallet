import {
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
} from "verus-typescript-primitives";
import {
  getRequestScope,
  getSignedRequestDisplayProps,
} from "./requestDisplayUtils";
import { getUserDataRequestedSignerID } from "../userData/requestedSigner";

export const handleUserDataRequestVDXFObject = async (request, response, detailIndex) => {
  const detail = request.getDetails(detailIndex);

  if (!detail || !(detail instanceof UserDataRequestOrdinalVDXFObject)) {
    throw new Error("Invalid UserDataRequest detail at index " + detailIndex);
  }

  const requestDetail = detail.data;
  // The old screens answer with login credentials from the identity (CREDENTIAL + FULL_DATA). The
  // request validator also accepts ATTESTATION and PARTIAL_DATA for the redesigned share sheet;
  // those never reach this answer.
  if (
    !requestDetail.requestType.eq(UserDataRequestDetails.CREDENTIAL) ||
    !requestDetail.dataType.eq(UserDataRequestDetails.FULL_DATA)
  ) {
    throw new Error("This screen answers full credential requests only.");
  }
  const displayProps = await getSignedRequestDisplayProps(request);
  const credentialRequests = requestDetail.searchDataKey.map(item => {
    const key = Object.keys(item)[0];
    return {
      key,
      label: key,
    };
  });

  return {
    displayProps: {
      ...displayProps,
      detailsBufferString: requestDetail.toBuffer().toString("hex"),
      credentialRequests,
      requestedKeys: requestDetail.requestedKeys || [],
      requestScope: getRequestScope(request),
      requestedSignerID: getUserDataRequestedSignerID(requestDetail),
      hasRequestID: requestDetail.hasRequestID(),
      requestID: requestDetail.requestID
        ? requestDetail.requestID.toIAddress()
        : null,
    },
    response,
    handledIndices: [],
  };
};

export default {
  handleUserDataRequestVDXFObject,
};
