import {
  fromBase58Check,
  nameAndParentAddrToIAddr,
  NULL_I_ADDR,
  toIAddress,
} from "verus-typescript-primitives";
import { I_ADDRESS_VERSION } from "../../../../constants/constants";

const ROOT_SYSTEM_NAMES = {
  i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV: "VRSC",
  iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq: "VRSCTEST",
};

const getRootSystemName = systemId => {
  return ROOT_SYSTEM_NAMES[systemId] || null;
};

const getAddressVersion = value => {
  try {
    return fromBase58Check(value).version;
  } catch (e) {
    return null;
  }
};

const getExpectedLookupAddress = (systemId, lookup) => {
  if (typeof lookup !== "string" || lookup.trim().length === 0) {
    throw new Error("Invalid lookup identifier.");
  }

  const normalizedLookup = lookup.trim();
  const addressVersion = getAddressVersion(normalizedLookup);

  if (addressVersion != null) {
    if (addressVersion !== I_ADDRESS_VERSION) {
      throw new Error("Lookup identifier is not an identity address.");
    }

    return normalizedLookup;
  }

  const rootSystemName = getRootSystemName(systemId);

  if (rootSystemName != null) {
    return toIAddress(normalizedLookup, rootSystemName);
  }

  const cleanLookup = normalizedLookup
    .split("@")
    .filter(part => part.length > 0)
    .join("@");

  if (!cleanLookup.includes(".")) {
    throw new Error(
      "Cannot securely resolve an unqualified name for this system. Use an identity address or fully qualified name.",
    );
  }

  return toIAddress(normalizedLookup);
};

const getResponseAddressCandidates = (systemId, fullyQualifiedName) => {
  if (
    typeof fullyQualifiedName !== "string" ||
    fullyQualifiedName.trim().length === 0
  ) {
    throw new Error("Response is missing a fully qualified name.");
  }

  const candidates = new Set();
  const normalizedName = fullyQualifiedName.trim();
  let rootSystemName = getRootSystemName(systemId);

  if (rootSystemName == null) {
    try {
      // PBaaS responses can omit the global root (e.g. CHIPS instead of
      // CHIPS.VRSC). Read local metadata lazily to avoid the directory's RPC
      // initialization cycle; no additional network request is needed.
      const { CoinDirectory } = require("../../../../CoinData/CoinDirectory");
      const system = CoinDirectory.getBasicCoinObj(systemId);
      if (system.system_id === systemId) {
        rootSystemName = system.testnet ? "VRSCTEST" : "VRSC";
      }
    } catch (_) {} // Unknown systems still require a fully qualified response.
  }

  candidates.add(toIAddress(normalizedName));

  if (rootSystemName != null) {
    candidates.add(toIAddress(normalizedName, rootSystemName));
  }

  return candidates;
};

// The address of an identity is the hash of its name and the address of its parent. So the
// definition must give its own address, and that address must be the one that was asked for.
export const validateIdentityDefinition = (systemId, lookup, identity) => {
  const { name, parent, identityaddress } = identity ?? {};
  if (typeof name !== "string" || typeof parent !== "string") {
    throw new Error("Response is missing the name or the parent of the identity.");
  }

  // A chain such as VRSC has no parent.
  const derived = nameAndParentAddrToIAddr(name, parent === NULL_I_ADDR ? null : parent);
  if (derived !== identityaddress) {
    throw new Error("Unable to parse response identityaddress.");
  }

  if (getExpectedLookupAddress(systemId, lookup) !== identityaddress) {
    throw new Error("RPC identity response does not match the requested identifier.");
  }
};

export const validateLookupBinding = (
  systemId,
  lookup,
  responseAddress,
  fullyQualifiedName,
  responseType,
) => {
  if (typeof responseAddress !== "string") {
    throw new Error(`Response is missing a ${responseType} address.`);
  }

  const responseCandidates = getResponseAddressCandidates(
    systemId,
    fullyQualifiedName,
  );

  if (!responseCandidates.has(responseAddress)) {
    throw new Error(`Unable to parse response ${responseType} address.`);
  }

  const expectedAddress = getExpectedLookupAddress(systemId, lookup);

  if (expectedAddress !== responseAddress) {
    throw new Error(
      `RPC ${responseType} response does not match the requested identifier.`,
    );
  }
};
