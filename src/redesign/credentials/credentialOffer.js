// A credential offer (a Data Packet request "for transmittal to the user" with a download URL) and
// the checks the wallet makes before it offers Accept: the download hash, the MMR (every leaf hash
// and the root), the issuer signature over the root, the recipient and the expiry date.
// Pure: the download and the issuer signature check come in as functions (issuerSignature.js).
import {
  AuthenticationRequestOrdinalVDXFObject,
  CrossChainDataRefKey,
  DataDescriptor,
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
import {describeCredential, isExpired} from './credentialFormat';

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
// (that goes to the old request screens).
export function classifyRequest(request) {
  if (findDetail(request, UserDataRequestOrdinalVDXFObject)) return REQUEST_KIND.share;
  const packet = findDetail(request, DataPacketRequestOrdinalVDXFObject)?.data;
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

const asBuffer = value => {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'hex');
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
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
  return {
    url: ref.url,
    dataHash: asBuffer(ref.dataHash ?? ref.data_hash),
    requiredRecipient: constraint?.identity?.toIAddress?.() ?? null,
    requestSignerID: request.signature?.identityID?.toIAddress?.() ?? null,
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

// The hosted data is hex text (Valu's generator and credential-lab); raw bytes are read as they are.
export function hostedBytes(body) {
  if (Buffer.isBuffer(body)) return body;
  const text = String(body ?? '').trim();
  return /^([0-9a-fA-F]{2})+$/.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text, 'utf8');
}

// Why an offer is refused. Each has its own message on the review sheet.
export const OFFER_PROBLEM = {
  wrongHash: 'wrong-hash',
  invalid: 'invalid',
  badSignature: 'bad-signature',
  unverified: 'unverified',
  wrongRecipient: 'wrong-recipient',
  notMine: 'not-mine',
  expired: 'expired',
};

/**
 * Checks downloaded offer data. Accept is offered only when `problem` is null.
 * @param {{offer: ReturnType<typeof readOffer>, bytes: Buffer, verifyIssuer: (signatureData, root: Buffer) => Promise<boolean>,
 *   ownIdentityIds?: string[], now?: Date}} input
 */
export async function verifyOffer({offer, bytes, verifyIssuer, ownIdentityIds, now = new Date()}) {
  const refuse = (problem, extra = {}) => ({problem, ...extra});
  if (!offer.dataHash || !createHash('sha256').update(bytes).digest().equals(offer.dataHash)) {
    return refuse(OFFER_PROBLEM.wrongHash);
  }
  let decoded;
  let card;
  try {
    decoded = decodeHostedPacket(bytes);
    if (!validateMMRfromMmrDatadescriptor(decoded.mmrDescriptor)) throw new Error('MMR root differs');
    card = describeCredential(decoded.mmrDescriptor);
    if (REQUIRED_LABELS.some(key => !card.leafKeys.includes(key))) throw new Error('Required labels missing');
  } catch (e) {
    return refuse(OFFER_PROBLEM.invalid);
  }
  const {mmrDescriptor, signatureData} = decoded;
  const root = Buffer.from(mmrDescriptor.mmrRoot.objectdata);
  // The issuer signs the MMR root: the signed hash must be this root, and the signature must hold.
  if (!Buffer.from(signatureData.signatureHash || []).equals(root)) {
    return refuse(OFFER_PROBLEM.badSignature, {card});
  }
  let signed;
  try {
    signed = await verifyIssuer(signatureData, root);
  } catch (e) {
    return refuse(OFFER_PROBLEM.unverified, {card});
  }
  if (!signed) return refuse(OFFER_PROBLEM.badSignature, {card});
  if (!offer.requiredRecipient || card.recipient !== offer.requiredRecipient) {
    return refuse(OFFER_PROBLEM.wrongRecipient, {card});
  }
  if (Array.isArray(ownIdentityIds) && !ownIdentityIds.includes(offer.requiredRecipient)) {
    return refuse(OFFER_PROBLEM.notMine, {card});
  }
  if (isExpired(card, now)) return refuse(OFFER_PROBLEM.expired, {card});
  return {problem: null, card, mmrDescriptor, signatureData, issuerID: signatureData.identityID};
}
