// Issuer signature over a credential's MMR root, checked the way verusid-ts-client does it (the
// same steps as credential-lab's library check): the signature info gives version, hash type and
// height; the identity hash is built from those; the issuer's primary addresses AT THAT HEIGHT must
// have signed it (the identity record comes from `getidentity <id> <height>`, so a key the issuer
// set later neither makes nor breaks the check).
import {convertFqnToDisplayFormat} from '../../utils/fullyqualifiedname';

const sigBase64 = signatureData => Buffer.from(signatureData.signatureAsVch).toString('base64');

// Parses the signature (no network): {version, hashtype, height, ...}.
export const readSignatureInfo = (signatureData, verusId) =>
  verusId.getSignatureInfo(signatureData.identityID, sigBase64(signatureData), signatureData.systemID);

// Offline with an identity record: verusId only parses the signature and checks it.
export async function checkIssuerSignature({signatureData, identityRecord, verusId, info}) {
  const issuer = signatureData.identityID;
  const systemId = signatureData.systemID;
  const sigInfo = info ?? (await readSignatureInfo(signatureData, verusId));
  const hash = signatureData.getIdentityHash({version: sigInfo.version, hash_type: sigInfo.hashtype, height: sigInfo.height});
  // verifyHash runs offline here (identity record and system given): an error is signature data it
  // cannot check (for example no signatures), so not valid, not "could not check".
  return !!(await verusId.verifyHash(issuer, sigBase64(signatureData), hash, identityRecord, systemId).catch(() => false));
}

// The checked signer as the wallet shows it: its on-chain name in friendly form.
export const issuerOf = (signatureData, identityRecord) => ({
  iAddress: signatureData.identityID,
  name:
    convertFqnToDisplayFormat(identityRecord?.fullyqualifiedname || identityRecord?.friendlyname) || signatureData.identityID,
});

/**
 * Signature check with an identity lookup at the signature height.
 * lookup(systemId, identityID, height) returns the `getidentity` result or throws.
 * @returns {Promise<{signed: boolean, issuer: {iAddress: string, name: string}}>}
 */
export async function verifyIssuerWith({signatureData, verusId, lookup}) {
  // Signature data that does not parse, or has no valid height, is not a valid signature: a refusal,
  // not "could not check" (readSignatureInfo parses locally; only the lookup below uses the network).
  const info = await readSignatureInfo(signatureData, verusId).catch(() => null);
  if (!Number.isInteger(Number(info?.height)) || Number(info.height) <= 0) return {signed: false, issuer: issuerOf(signatureData, null)};
  const identityRecord = await lookup(signatureData.systemID, signatureData.identityID, Number(info.height));
  const signed = await checkIssuerSignature({signatureData, identityRecord, verusId, info});
  return {signed, issuer: issuerOf(signatureData, identityRecord)};
}

// Wallet path: the issuer's identity record at the signature height comes from the network of the
// signature's system (verifyOffer has tied that system to the offer and the account network).
// Throws when the network gives no answer (the offer then shows "could not be checked").
export async function verifyIssuerSignature(signatureData) {
  // Late imports: these modules pull in the Redux store and native modules.
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getSystemNameFromSystemId} = require('../../utils/CoinData/CoinData');
  const systemName = getSystemNameFromSystemId(signatureData.systemID);
  if (!systemName) throw new Error('Unknown network of the issuer');
  const coin = CoinDirectory.getBasicCoinObj(systemName);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  return verifyIssuerWith({
    signatureData,
    verusId: VrpcProvider.getVerusIdInterface(coin.system_id),
    lookup: identityAtHeight,
  });
}

// The issuer's or signer's identity record at a height, from the network of its system. Throws when
// the network gives no answer.
async function identityAtHeight(systemId, identityID, height) {
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const identity = await getIdentity(systemId, identityID, height);
  if (identity?.error || !identity?.result) throw new Error('Signer identity not found');
  return identity.result;
}

// The optional signature inside a Data Packet request (DataPacketRequestDetails.signature), checked
// the way the old Data Packet screen does (dataPacketRequestDetailsHandler.js): the signed message
// is the details without the signature bytes (the flag stays set), hashed with SHA-256. The signer's
// primary addresses AT THE SIGNATURE HEIGHT must have signed it, as for the issuer signature.
// lookup(systemId, identityID, height) returns the `getidentity` result or throws; verusId parses
// the signature and checks it. Throws when the check cannot run.
export async function checkPacketSignature({details, verusId, lookup}) {
  const {DataPacketRequestDetails} = require('verus-typescript-primitives');
  const createHash = require('create-hash');
  const signature = details.signature;
  const unsigned = new DataPacketRequestDetails({
    version: details.version,
    flags: details.flags,
    signableObjects: details.signableObjects,
    statements: details.statements,
    requestID: details.requestID,
  });
  const dataHash = createHash('sha256').update(unsigned.toBuffer()).digest();
  const identityID = signature.identityID?.toIAddress?.();
  const systemID = signature.systemID?.toIAddress?.();
  if (!identityID || !systemID) return false;
  const base64 = Buffer.from(signature.signatureAsVch).toString('base64');
  // A signature that does not parse, or has no valid height, is not valid (a refusal, as for the issuer).
  const info = await verusId.getSignatureInfo(identityID, base64, systemID).catch(() => null);
  const height = Number(info?.height);
  if (!Number.isInteger(height) || height <= 0) return false;
  const identityRecord = await lookup(systemID, identityID, height);
  // Offline check, as for the issuer: an error here means the signature is not valid.
  return !!(await verusId.verifyHash(identityID, base64, signature.getIdentityHash(height, dataHash), identityRecord, systemID).catch(() => false));
}

// Wallet path of checkPacketSignature: the signer's network, the identity at the signature height.
export async function verifyPacketSignature(details) {
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getSystemNameFromSystemId} = require('../../utils/CoinData/CoinData');
  const systemID = details.signature?.systemID?.toIAddress?.();
  const systemName = systemID ? getSystemNameFromSystemId(systemID) : null;
  if (!systemName) throw new Error('Unknown network of the packet signer');
  const coin = CoinDirectory.getBasicCoinObj(systemName);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  return checkPacketSignature({details, verusId: VrpcProvider.getVerusIdInterface(coin.system_id), lookup: identityAtHeight});
}
