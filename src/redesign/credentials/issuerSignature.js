// Issuer signature over a credential's MMR root, checked the way verusid-ts-client does it (the
// same steps as credential-lab's library check): the signature info gives version, hash type and
// height; the identity hash is built from those; the issuer's primary addresses must have signed it.

// Offline with an identity record: verusId only parses the signature and checks it.
export async function checkIssuerSignature({signatureData, identityRecord, verusId}) {
  const issuer = signatureData.identityID;
  const systemId = signatureData.systemID;
  const base64 = Buffer.from(signatureData.signatureAsVch).toString('base64');
  const info = await verusId.getSignatureInfo(issuer, base64, systemId);
  const hash = signatureData.getIdentityHash({version: info.version, hash_type: info.hashtype, height: info.height});
  return !!(await verusId.verifyHash(issuer, base64, hash, identityRecord, systemId));
}

// Wallet path: the issuer's identity record comes from the network of the signature's system.
// Throws when the network gives no answer (the offer then shows "could not be checked").
export async function verifyIssuerSignature(signatureData) {
  // Late imports: these modules pull in the Redux store and native modules.
  const VrpcProvider = require('../../utils/vrpc/vrpcInterface').default;
  const {getIdentity} = require('../../utils/api/channels/verusid/callCreators');
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {getSystemNameFromSystemId} = require('../../utils/CoinData/CoinData');
  const systemId = signatureData.systemID;
  const systemName = getSystemNameFromSystemId(systemId);
  if (!systemName) throw new Error('Unknown network of the issuer');
  const coin = CoinDirectory.getBasicCoinObj(systemName);
  VrpcProvider.initEndpoint(coin.system_id, coin.vrpc_endpoints[0]);
  const identity = await getIdentity(coin.system_id, signatureData.identityID);
  if (identity?.error || !identity?.result) throw new Error('Issuer identity not found');
  return checkIssuerSignature({
    signatureData,
    identityRecord: identity.result,
    verusId: VrpcProvider.getVerusIdInterface(coin.system_id),
  });
}
