import VrpcProvider from "../../../../vrpc/vrpcInterface"
import { validateIdentityDefinition } from "./lookupBinding";

export const getIdentityContent = async (systemId, iAddressOrName, heightStart, heightEnd, txProof, txProofHeight, vdxfKey) => {
  const res = await VrpcProvider.getEndpoint(systemId).getIdentityContent(
    iAddressOrName,
    heightStart,
    heightEnd,
    txProof,
    txProofHeight,
    vdxfKey
  );

  if (res.error) return res;
  else {
    try {
      // Not by its fullyqualifiedname: here the server leaves the chain out of the name of an ID
      // under a namespace ("a.Champions@", where getidentity says "a.Champions.VRSCTEST@").
      validateIdentityDefinition(systemId, iAddressOrName, res.result.identity);
    } catch(e) {
      return {
        id: 0,
        error: {
          message: e.message,
          code: -1
        }
      }
    }

    return res;
  }
}
