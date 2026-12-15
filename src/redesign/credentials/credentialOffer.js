// A credential offer (a Data Packet request "for transmittal to the user" with a download URL) and
// the checks the wallet makes before it offers Accept: the download hash, the MMR (every leaf hash
// and the root), the issuer signature over the root, the recipient and the expiry date.
// Pure: the download and the issuer signature check come in as functions (issuerSignature.js).
import {
  AuthenticationRequestOrdinalVDXFObject,
  CrossChainDataRefKey,
  DataDescriptor,
  URLRef,
  DataPacketRequestDetails,
  DataPacketRequestOrdinalVDXFObject,
  MMRDescriptorKey,
  RecipientConstraint,
  SignatureDataKey,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
  ATTESTATION_ID,
  ATTESTATION_NAME,
  ATTESTATION_TYPE,
  IDENTITY_ATTESTATION_RECIPIENT,
  IDENTITY_ATTESTOR,
} from 'verus-typescript-primitives';
import {BN} from 'bn.js';
import createHash from 'create-hash';
import {validateMMRfromMmrDatadescriptor} from '../../utils/attestations/validateMmr';
import {ACCEPT_UNSIGNED_FIELD_NAMES, describeCredential, isExpired} from './credentialFormat';

export const REQUEST_KIND = {offer: 'offer', share: 'share', other: 'other'};

const REQUIRED_LABELS = [
  ATTESTATION_NAME.vdxfid,
  ATTESTATION_TYPE.vdxfid,
  ATTESTATION_ID.vdxfid,
  IDENTITY_ATTESTOR.vdxfid,
  IDENTITY_ATTESTATION_RECIPIENT.vdxfid,
];

const hasFlag = (flags, flag) => flags != null && flags.and(flag).gt(new BN(0));

const findDetail = (request, Type) => (request?.details || []).find(d => d instanceof Type);

// What a parsed GenericRequest asks the wallet: receive a credential, share data, or something else
// (that goes to the old request screens with their gate). The new sheets take only the exact shapes
// they handle: one User Data detail, or one Data Packet offer, each with at most one Authentication
// detail. A request with any other detail next to them (for example an Identity Update) is "other":
// the wallet would sign a response bound to the whole request.
export function classifyRequest(request) {
  const details = request?.details || [];
  const auth = details.filter(d => d instanceof AuthenticationRequestOrdinalVDXFObject);
  const rest = details.filter(d => !(d instanceof AuthenticationRequestOrdinalVDXFObject));
  if (auth.length > 1 || rest.length !== 1) return REQUEST_KIND.other;
  const [only] = rest;
  if (only instanceof UserDataRequestOrdinalVDXFObject) return REQUEST_KIND.share;
  const packet = only instanceof DataPacketRequestOrdinalVDXFObject ? only.data : null;
  if (
    packet &&
    hasFlag(packet.flags, DataPacketRequestDetails.FLAG_FOR_TRANSMITTAL_TO_USER) &&
    hasFlag(packet.flags, DataPacketRequestDetails.FLAG_HAS_URL_FOR_DOWNLOAD) &&
    !hasFlag(packet.flags, DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE)
  ) {
    return REQUEST_KIND.offer;
  }
  return REQUEST_KIND.other;
}

// System IDs of the two networks (CoinsList.js VRSC and VRSCTEST). A request on testnet is a
// VRSCTEST request; a credential for it must be signed on VRSCTEST.
export const NETWORK_SYSTEM = {mainnet: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV', testnet: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq'};

const asBuffer = value => {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'hex');
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
};

const urlRefHasHash = ref => {
  const version = BN.isBN(ref?.version) ? ref.version : new BN(ref?.version ?? 0);
  return version.gte(URLRef.HASHDATA_VERSION) && hasFlag(BN.isBN(ref?.flags) ? ref.flags : new BN(ref?.flags ?? 0), URLRef.FLAG_HAS_HASH);
};

// URL, data hash and the required recipient of an offer. Throws when the offer has no URL.
export function readOffer(request) {
  const packet = findDetail(request, DataPacketRequestOrdinalVDXFObject)?.data;
  const auth = findDetail(request, AuthenticationRequestOrdinalVDXFObject)?.data;
  const descriptor = packet?.signableObjects?.[0];
  const bytes = asBuffer(descriptor?.objectdata);
  let ref = null;
  if (bytes && bytes.length) {
    const uni = new VdxfUniValue();
    uni.fromBuffer(bytes);
    ref = (uni.values || []).find(v => v?.[CrossChainDataRefKey.vdxfid])?.[CrossChainDataRefKey.vdxfid]?.ref;
  }
  if (!ref?.url) throw new Error('This offer has no download address.');
  const constraint = (auth?.recipientConstraints || []).find(c => c.type === RecipientConstraint.REQUIRED_ID);
  const isTestnet = !!request.isTestnet?.();
  return {
    url: ref.url,
    // Null when the issuer named no hash: without FLAG_HAS_HASH (or before URLRef version 2) the
    // parser leaves dataHash at 32 zero bytes, which is not a hash of anything.
    dataHash: urlRefHasHash(ref) ? asBuffer(ref.dataHash ?? ref.data_hash) : null,
    requiredRecipient: constraint?.identity?.toIAddress?.() ?? null,
    requestSignerID: request.signature?.identityID?.toIAddress?.() ?? null,
    isTestnet,
    // The network the offer was reviewed on: its signature system, else its testnet flag.
    systemID: request.signature?.systemID?.toIAddress?.() ?? NETWORK_SYSTEM[isTestnet ? 'testnet' : 'mainnet'],
    // The Data Packet's own (optional) signature: checked by verifyOffer when present.
    packet: packet?.hasSignature?.() && packet.signature ? packet : null,
  };
}

// The hosted data: one DataDescriptor (no mimetype) whose object data is a VdxfUniValue with an
// MMRDescriptor and a SignatureData. Throws on any other shape.
export function decodeHostedPacket(bytes) {
  const descriptor = new DataDescriptor();
  descriptor.fromBuffer(bytes);
  const uni = new VdxfUniValue();
  uni.fromBuffer(Buffer.from(descriptor.objectdata));
  let mmrDescriptor = null;
  let signatureData = null;
  for (const value of uni.values || []) {
    if (!mmrDescriptor && value?.[MMRDescriptorKey.vdxfid]) mmrDescriptor = value[MMRDescriptorKey.vdxfid];
    if (mmrDescriptor && !signatureData && value?.[SignatureDataKey.vdxfid]) signatureData = value[SignatureDataKey.vdxfid];
  }
  if (!mmrDescriptor || !signatureData) throw new Error('The data has no signed credential.');
  return {mmrDescriptor, signatureData};
}

// The hosted data is hex text (Valu's generator and credential-lab), either bare or as exactly one
// JSON string of hex digits (Valu's GET /attestations/dl/:id answers with res.json(hex), so the body
// is `"0a1b..."` with its double quotes). Any other body (a quoted string that is not hex, a JSON
// object, hex with extra text) is read as the exact bytes received, so a hash over it fails.
// Takes a string, a Buffer, an ArrayBuffer or a typed array.
export function hostedBytes(body) {
  let bytes;
  if (Buffer.isBuffer(body)) bytes = body;
  else if (body instanceof ArrayBuffer) bytes = Buffer.from(body);
  else if (ArrayBuffer.isView(body)) bytes = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  else return hostedBytes(Buffer.from(String(body ?? ''), 'utf8'));
  // Hex text: ASCII hex digits only, bare or inside one pair of double quotes (whitespace around it
  // is allowed).
  const text = bytes.toString('latin1').trim();
  const hex = /^(?:([0-9a-fA-F]{2})+|"(([0-9a-fA-F]{2})+)")$/.exec(text);
  if (!hex) return bytes;
  return Buffer.from(hex[2] ?? text, 'hex');
}

// Why an offer is refused. Each has its own message on the review sheet.
export const OFFER_PROBLEM = {
  wrongHash: 'wrong-hash',
  noHash: 'no-hash',
  invalid: 'invalid',
  badSignature: 'bad-signature',
  unverified: 'unverified',
  wrongRecipient: 'wrong-recipient',
  notMine: 'not-mine',
  expired: 'expired',
  badExpiry: 'bad-expiry',
  wrongNetwork: 'wrong-network',
  badPacketSignature: 'bad-packet-signature',
};

/**
 * Checks downloaded offer data. Accept is offered only when `problem` is null.
 * verifyIssuer(signatureData, root) -> {signed, issuer: {iAddress, name}} checks the issuer
 * signature with the issuer identity at the signature height (issuerSignature.js).
 * verifyPacket(details) -> boolean checks the Data Packet's own signature when the offer has one.
 * accountIsTestnet: the network of the open account (the offer must be on the same one).
 * @param {{offer: ReturnType<typeof readOffer>, bytes: Buffer, verifyIssuer: Function, verifyPacket?: Function,
 *   ownIdentityIds?: string[], accountIsTestnet?: boolean, now?: Date}} input
 */
export async function verifyOffer({offer, bytes, verifyIssuer, verifyPacket, ownIdentityIds, accountIsTestnet, now = new Date()}) {
  const refuse = (problem, extra = {}) => ({problem, ...extra});
  if (accountIsTestnet != null && accountIsTestnet !== offer.isTestnet) return refuse(OFFER_PROBLEM.wrongNetwork);
  if (offer.packet) {
    let packetSigned = false;
    try {
      packetSigned = !!(verifyPacket && (await verifyPacket(offer.packet)));
    } catch (e) {
      return refuse(OFFER_PROBLEM.unverified);
    }
    if (!packetSigned) return refuse(OFFER_PROBLEM.badPacketSignature);
  }
  // The issuer must name the hash of the data. An offer without one is refused (the old page
  // accepted it and showed "Hash verified").
  if (!offer.dataHash) return refuse(OFFER_PROBLEM.noHash);
  if (!createHash('sha256').update(bytes).digest().equals(offer.dataHash)) {
    return refuse(OFFER_PROBLEM.wrongHash);
  }
  let decoded;
  let card;
  try {
    decoded = decodeHostedPacket(bytes);
    // Throws unless every data descriptor has its hash and the hashes give the root.
    if (!validateMMRfromMmrDatadescriptor(decoded.mmrDescriptor)) throw new Error('MMR root differs');
    card = describeCredential(decoded.mmrDescriptor);
    if (REQUIRED_LABELS.some(key => !card.leafKeys.includes(key))) throw new Error('Required labels missing');
    if (!ACCEPT_UNSIGNED_FIELD_NAMES && !card.allLabelsSigned) throw new Error('Field names not signed');
  } catch (e) {
    return refuse(OFFER_PROBLEM.invalid);
  }
  const {mmrDescriptor, signatureData} = decoded;
  // The credential must be signed on the network of the reviewed offer (and so of the account).
  const expectedSystem = NETWORK_SYSTEM[offer.isTestnet ? 'testnet' : 'mainnet'];
  if (signatureData.systemID !== expectedSystem || signatureData.systemID !== offer.systemID) {
    return refuse(OFFER_PROBLEM.wrongNetwork, {card});
  }
  const root = Buffer.from(mmrDescriptor.mmrRoot.objectdata);
  // The issuer signs the MMR root: the signed hash must be this root, and the signature must hold.
  if (!Buffer.from(signatureData.signatureHash || []).equals(root)) {
    return refuse(OFFER_PROBLEM.badSignature, {card});
  }
  let checked;
  try {
    checked = await verifyIssuer(signatureData, root);
  } catch (e) {
    return refuse(OFFER_PROBLEM.unverified, {card});
  }
  if (!checked?.signed) return refuse(OFFER_PROBLEM.badSignature, {card});
  card = {...card, issuer: checked.issuer};
  if (!offer.requiredRecipient || card.recipient !== offer.requiredRecipient) {
    return refuse(OFFER_PROBLEM.wrongRecipient, {card});
  }
  if (Array.isArray(ownIdentityIds) && !ownIdentityIds.includes(offer.requiredRecipient)) {
    return refuse(OFFER_PROBLEM.notMine, {card});
  }
  if (card.expiryUnreadable) return refuse(OFFER_PROBLEM.badExpiry, {card});
  if (isExpired(card, now)) return refuse(OFFER_PROBLEM.expired, {card});
  return {problem: null, card, mmrDescriptor, signatureData, issuerID: signatureData.identityID};
}
