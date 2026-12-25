// Share pass and credentials (UserDataRequest), as the partial sharing contract sets it:
//  - ATTESTATION or CREDENTIAL requests, FULL_DATA or PARTIAL_DATA (the request validator);
//  - one stored credential or pass, as [MMRDescriptor, SignatureData] (the shape an issuer hosts).
//    FULL_DATA: the stored descriptor unchanged. PARTIAL_DATA: the same root and the full vector of
//    salted leaf hashes (the proof), with only the leaves of the requested keys; the issuer signature
//    record rebuilt from its parsed parts, which must equal the stored bytes. Rule: every byte that
//    leaves is a value the sheet shows or one of a fixed, known set of values. This is Monkins's format (docs/userdatatestmobile.md section 6, and
//    createAttestationResponseBuffer of the old Valu screens). Contract: docs/partial-sharing-contract.md.
//  - The sheet lists the leaves of sharedMmrDescriptor(), and the response is built from the same
//    function: what the user reviews is what is sent.
// Delivery uses the old complete screen's steps: encrypt to the request's address, sign with the
// chosen ID, verify, then POST or redirect to the request's response URI.
import {
  ATTESTATION_NAME,
  DataDescriptor,
  DataDescriptorKey,
  DataResponseDetails,
  DataResponseOrdinalVDXFObject,
  GenericResponse,
  MMRDescriptor,
  MMRDescriptorKey,
  ResponseURI,
  SignatureData,
  SignatureDataKey,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
  VectorUint256Key,
  fromBase58Check,
} from 'verus-typescript-primitives';
import bufferutils from 'verus-typescript-primitives/dist/utils/bufferutils';
import varuint from 'verus-typescript-primitives/dist/utils/varuint';
import {parseStoredAttestationHex} from '../../utils/attestations/serializedAttestation';
import {findMatchingAttestations} from '../../utils/deeplink/userData/matchAttestations';
import {
  appEncryptionIdentityMatchesConstraints,
  getAppEncryptionIdentityConstraints,
} from '../../utils/deeplink/validator/appEncryptionIdentityConstraints';
import {everyLeaf, isExpired, readLeaf, shareLabel} from './credentialFormat';

export const userDataDetailOf = request =>
  (request?.details || []).find(d => d instanceof UserDataRequestOrdinalVDXFObject)?.data ?? null;

export const isPartialAsk = detail => detail?.dataType?.eq?.(UserDataRequestDetails.PARTIAL_DATA) ?? false;
const isCollectionAsk = detail => detail?.dataType?.eq?.(UserDataRequestDetails.COLLECTION) ?? false;
// ATTESTATION, or CREDENTIAL with the same meaning (the request validator); CLAIM is not answered.
const answerableType = detail =>
  !!(detail?.requestType?.eq?.(UserDataRequestDetails.ATTESTATION) || detail?.requestType?.eq?.(UserDataRequestDetails.CREDENTIAL));
export const requestedKeysOf = detail =>
  isPartialAsk(detail) && detail.hasRequestedKeys?.() && Array.isArray(detail.requestedKeys) ? [...detail.requestedKeys] : [];

// A search value the user can read: UTF-8 text without control characters, else null.
const readableSearchText = value => {
  if (!Buffer.isBuffer(value) && !(value instanceof Uint8Array)) return null;
  const bytes = Buffer.from(value);
  if (!bytes.length) return null;
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) && !/[\u0000-\u001f\u007f\ufffd]/.test(text) ? text : null;
};

// What the request asks, for the share sheet. `labels`: the fields asked for (PARTIAL_DATA: the
// requested keys, the only fields sent; FULL_DATA: the search keys). `criteria`: the search entries
// ({key, label, text, shared}): text is the value the credential must hold (null: any value); shared
// is false for a PARTIAL_DATA search key that is not sent. A match on such a key still tells the
// requester something (the value, or that the field exists): the sheet says so before Send.
// A search value that is not readable text makes the request unsupported: the user could not see
// what a match confirms.
export function describeAsk(detail) {
  const keys = (detail.searchDataKey || []).map(entry => Object.keys(entry)[0]).filter(k => typeof k === 'string');
  const requested = requestedKeysOf(detail);
  const partial = isPartialAsk(detail);
  let unreadable = false;
  const criteria = (detail.searchDataKey || [])
    .map(entry => {
      const key = Object.keys(entry || {})[0];
      if (!key) return null;
      const value = entry[key];
      const text = value && value.length ? readableSearchText(value) : null;
      if (value && value.length && text == null) unreadable = true;
      const label = shareLabel(key);
      return {key, label, known: label !== key, text, shared: !partial || requested.includes(key)};
    })
    .filter(Boolean);
  return {
    keys,
    requested,
    labels: [...new Set(partial ? requested : keys)].map(shareLabel),
    criteria,
    partial,
    supported: !unreadable && answerableType(detail) && !isCollectionAsk(detail) && (!partial || requested.length > 0),
    // The User Data `signer`: the issuer the credential must be signed by. It filters credentials,
    // not the answering ID.
    issuerID: detail.hasSigner?.() && detail.signer ? detail.signer.toIAddress() : null,
  };
}

// The sheet's sentences for a search entry ({key, label, known, text}). The credential title reads
// "named"; a known key by its label in lower case; an unknown key as it is.
const isTitleKey = c => c.key === ATTESTATION_NAME.vdxfid;
const fieldWords = c => (c.known ? `the ${c.label.toLowerCase()}` : c.label);
export const criterionSentence = c =>
  isTitleKey(c) ? `From a credential named “${c.text}”` : `From a credential where ${fieldWords(c)} is “${c.text}”`;
// What else a matching answer reveals, or null when the sheet shows it already: a search on the
// credential's own name says nothing the credential row does not show (Max 2026-12-17: no "Sending
// also confirms that this pass is named “HumanPass”.").
export const confirmSentence = (c, kindWord) => {
  if (c.text != null) {
    return isTitleKey(c) ? null : `Sending also confirms that ${fieldWords(c)} is “${c.text}”.`;
  }
  const article = /^[aeiou]/i.test(c.label) ? 'an' : 'a';
  return `Sending also confirms that this ${kindWord} has ${c.known ? `${article} ${c.label.toLowerCase()}` : `the field ${c.label}`}.`;
};

// A delivery error as the sheet shows it: plain words, never the library's text. HTTP 409 from the
// response address: the request has an answer already. A refused address keeps its own sentence.
export const deliveryErrorMessage = e => {
  if (e?.isResponsePostError && typeof e.message === 'string') return e.message;
  if (e?.response?.status === 409) return 'This request was already answered.';
  return 'The answer was not delivered. Try again.';
};

const CANNOT_SPLIT = 'This credential cannot share single fields safely.';

// The smallest salt that keeps a hidden leaf's hash from being guessed (the daemon writes 32 bytes).
const MIN_SALT_BYTES = 16;
// The largest: the 32 bytes the daemon writes (every lab credential). A longer salt could carry data.
const MAX_SALT_BYTES = 32;
const saltOf = d => (d?.salt ? Buffer.from(d.salt) : Buffer.alloc(0));

// The mimetypes a shared leaf may carry: the sheet shows text as text and an image as an image. Any
// other mimetype is data the user does not see.
export const SHAREABLE_MIMETYPES = ['text/plain', 'image/png', 'image/jpeg'];
const knownMimetype = m => typeof m === 'string' && SHAREABLE_MIMETYPES.includes(m);

// Only the bytes a verifier needs, each one shown or of a known set. The root: its object data. The
// hash vector: rebuilt from the parsed hashes. A leaf: object data and salt (the hashed bytes), and
// for a flat leaf its label (the field name the verifier reads) and a known mimetype (so text shows as
// text). Descriptor versions are the default one; other labels and mimetypes never go out.
const bareDescriptor = d => new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, objectdata: Buffer.from(d.objectdata)});
const sharedLeaf = (d, labelSigned) =>
  new DataDescriptor({
    version: DataDescriptor.DEFAULT_VERSION,
    objectdata: Buffer.from(d.objectdata),
    salt: saltOf(d),
    ...(labelSigned ? {} : {label: d.label, ...(knownMimetype(d.mimeType) ? {mimeType: d.mimeType} : {})}),
  });

// True when the signed bytes of a leaf hold more than its key, a known mimetype and its value (which
// the sheet shows). Nested leaf: its object data must be exactly the bytes rebuilt from that key,
// mimetype and value. Such a leaf cannot be cut down without breaking its proof, so it is not shared
// alone.
const valueHasExtra = data => data != null && typeof data === 'object' && Object.keys(data).some(k => k !== 'message');
const leafHasHiddenData = descriptor => {
  const json = descriptor.toJson();
  const nested = json?.objectdata?.[DataDescriptorKey.vdxfid];
  if (!nested) return valueHasExtra(json?.objectdata);
  if (Object.keys(json.objectdata).length !== 1 || !knownMimetype(nested.mimetype)) return true;
  if (nested.mimetype.startsWith('text/') && typeof nested.objectdata?.message !== 'string') return true;
  if (valueHasExtra(nested.objectdata)) return true;
  try {
    const rebuilt = new VdxfUniValue({
      values: [
        {
          [DataDescriptorKey.vdxfid]: DataDescriptor.fromJson({
            version: DataDescriptor.DEFAULT_VERSION.toNumber(),
            label: nested.label,
            mimetype: nested.mimetype,
            objectdata: nested.objectdata,
          }),
        },
      ],
    }).toBuffer();
    return !rebuilt.equals(Buffer.from(descriptor.objectdata));
  } catch (e) {
    return true;
  }
};

// The signature bytes of an identity signature (version, hash type in version 2, block height, then
// one 65-byte signature). null when a byte is left over, a part is malformed, or there is not exactly
// one signature.
const SIGNATURE_BYTES = 65;
const identitySignatureParts = vch => {
  try {
    const bytes = Buffer.from(vch);
    let at = 0;
    const version = bytes.readUInt8(at++);
    if (version !== 1 && version !== 2) return null;
    if (version === 2) at += 1;
    at += 4;
    // One entry only: the check at Send proves that entry; with more, one could be data that does
    // not verify, and the record cannot drop it.
    const count = bytes.readUInt8(at++);
    if (count !== 1) return null;
    for (let i = 0; i < count; i++) {
      if (bytes.readUInt8(at++) !== SIGNATURE_BYTES) return null;
      at += SIGNATURE_BYTES;
    }
    return at === bytes.length ? bytes : null;
  } catch (e) {
    return null;
  }
};

// The issuer signs the MMR root: the signed hash must be this root (as the offer check requires).
const signatureCoversRoot = (signatureData, mmrDescriptor) => {
  const root = Buffer.from(mmrDescriptor?.mmrRoot?.objectdata ?? []);
  return root.length === 32 && Buffer.from(signatureData?.signatureHash ?? []).equals(root);
};

// The issuer signature record of a partial share. It is signed, so nothing in it can be dropped:
// refused when it carries data beyond the signature itself (key names, bound hashes, bytes past the
// declared signatures, a signature hash that is not the root). Returns the record rebuilt from its
// parsed parts.
const SHA256_HASH_TYPE = 5;
// The record values the contract permits: hash type 1 (BLAKE2b, what the daemon writes for the lab
// credentials) or 5 (SHA-256), signature type 1 (the default). They are not signed, so any other
// value could carry data.
const SIGNATURE_HASH_TYPES = new Set([1, SHA256_HASH_TYPE]);
const SIGNATURE_TYPE = 1;
const sharedSignatureData = (signatureData, mmrDescriptor) => {
  if (!signatureData) throw new Error(CANNOT_SPLIT);
  if (['vdxfKeys', 'vdxfKeyNames', 'boundHashes'].some(f => Array.isArray(signatureData[f]) && signatureData[f].length > 0)) {
    throw new Error(CANNOT_SPLIT);
  }
  const vch = identitySignatureParts(signatureData.signatureAsVch);
  if (!vch || !signatureCoversRoot(signatureData, mmrDescriptor)) throw new Error(CANNOT_SPLIT);
  if (!SIGNATURE_HASH_TYPES.has(Number(signatureData.hashType)) || Number(signatureData.sigType) !== SIGNATURE_TYPE) {
    throw new Error(CANNOT_SPLIT);
  }
  const rebuilt = new SignatureData({
    version: signatureData.version,
    systemID: signatureData.systemID,
    hashType: signatureData.hashType,
    signatureHash: Buffer.from(signatureData.signatureHash),
    identityID: signatureData.identityID,
    sigType: signatureData.sigType,
    signatureAsVch: vch,
  });
  if (!rebuilt.toBuffer().equals(signatureData.toBuffer())) throw new Error(CANNOT_SPLIT);
  return rebuilt;
};
const {BufferWriter} = bufferutils;

// The MMR descriptor numbers a partial share keeps (the verifier needs them): version 1, SHA-256 leaf
// hashes (the contract), and an MMR hash type the library knows.
const MMR_VERSION = 1;
const KNOWN_HASH_TYPES = new Set([1, 2, 3, 4, 5]);
const knownMmrTypes = m =>
  Number(m?.version) === MMR_VERSION && Number(m?.objectHashType) === SHA256_HASH_TYPE && KNOWN_HASH_TYPES.has(Number(m?.mmrHashType));

// The VDXF VectorUint256 the daemon writes for the leaf hashes (key, version 1, then the hashes), built
// from the parsed hashes only.
const hashVectorBytes = hashes => {
  const payload = new BufferWriter(Buffer.alloc(varuint.encodingLength(hashes.length) + 32 * hashes.length));
  payload.writeCompactSize(hashes.length);
  hashes.forEach(h => payload.writeSlice(h));
  const body = payload.buffer;
  const out = new BufferWriter(Buffer.alloc(20 + 1 + varuint.encodingLength(body.length) + body.length));
  out.writeSlice(fromBase58Check(VectorUint256Key.vdxfid).hash);
  out.writeUInt8(1);
  out.writeVarSlice(body);
  return out.buffer;
};


/**
 * The MMR descriptor that leaves the wallet for this request. FULL_DATA: the stored one. PARTIAL_DATA:
 * the stored root and leaf-hash vector (their object data only), with only the leaves of the requested
 * keys, in their stored order. Throws when the credential cannot answer: a requested key that it lacks
 * or holds more than once, or a leaf without its own salt (the hash of a hidden leaf would then show
 * its value, or let a verifier compare two leaves).
 */
export function sharedMmrDescriptor(detail, mmrDescriptor, signatureData = null) {
  if (!isPartialAsk(detail)) return mmrDescriptor;
  if (signatureData) sharedSignatureData(signatureData, mmrDescriptor);
  if (!knownMmrTypes(mmrDescriptor)) throw new Error(CANNOT_SPLIT);
  const requested = requestedKeysOf(detail);
  if (!requested.length) throw new Error('This request names no fields.');
  const leaves = Array.isArray(mmrDescriptor?.dataDescriptors) ? mmrDescriptor.dataDescriptors : [];
  const read = leaves.map(d => {
    try {
      return readLeaf(d);
    } catch (e) {
      return null;
    }
  });
  const keyAt = read.map(l => l?.key ?? null);
  const salts = leaves.map(d => saltOf(d).toString('hex'));
  if (salts.some(salt => salt.length < MIN_SALT_BYTES * 2 || salt.length > MAX_SALT_BYTES * 2) || new Set(salts).size !== salts.length) {
    throw new Error(CANNOT_SPLIT);
  }
  // The hash vector exactly as declared (no trailing bytes), one hash per leaf.
  let hashes;
  try {
    hashes = mmrDescriptor.mmrHashes.decodeHashVector(true);
  } catch (e) {
    throw new Error(CANNOT_SPLIT);
  }
  if (hashes.length !== leaves.length) throw new Error(CANNOT_SPLIT);
  // The stored vector must be exactly the daemon's bytes for these hashes (wrapper version 1).
  if (!hashVectorBytes(hashes).equals(Buffer.from(mmrDescriptor.mmrHashes.objectdata))) throw new Error(CANNOT_SPLIT);
  const count = key => keyAt.filter(k => k === key).length;
  for (const key of requested) {
    if (count(key) !== 1) throw new Error(count(key) ? 'This credential holds an asked field more than once.' : 'This credential does not hold every asked field.');
  }
  const keep = new Set(requested);
  if (leaves.some((d, i) => keep.has(keyAt[i]) && leafHasHiddenData(d))) throw new Error(CANNOT_SPLIT);
  return new MMRDescriptor({
    version: mmrDescriptor.version,
    objectHashType: mmrDescriptor.objectHashType,
    mmrHashType: mmrDescriptor.mmrHashType,
    mmrRoot: bareDescriptor(mmrDescriptor.mmrRoot),
    mmrHashes: new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, objectdata: hashVectorBytes(hashes)}),
    dataDescriptors: leaves.map((d, i) => (keep.has(keyAt[i]) ? sharedLeaf(d, read[i].labelSigned) : null)).filter(Boolean),
  });
}

// True when the stored item can answer this request (PARTIAL_DATA: it holds each asked field once).
const answersRequest = (detail, storedHex) => {
  try {
    const stored = parseStoredAttestationHex(storedHex);
    sharedMmrDescriptor(detail, stored.mmrDescriptor, stored.signatureData);
    return true;
  } catch (e) {
    return false;
  }
};

// A whole-credential response sends the stored root and hash-list descriptors unchanged, so a value
// in their metadata (label, mimetype, key, salt, keys) leaves too. One row for each populated value
// (no leafKey: "Technical data" on All fields). What the wallet rebuilds itself is not a value: the
// 32-byte root hash, and a hash list that is exactly the hashes of the leaves. When those differ,
// a row names the data and its size.
const TEXT_PARTS = [
  ['label', 'label'],
  ['mimeType', 'MIME type'],
  ['vdxfKey', 'key'],
];
const BYTE_PARTS = [
  ['salt', 'salt'],
  ['epk', 'public key'],
  ['ivk', 'viewing key'],
  ['ssk', 'secret key'],
];
function descriptorRows(descriptor, prefix, name, ownBytesAreExpected) {
  if (!descriptor) return [];
  const rows = [];
  for (const [part, word] of TEXT_PARTS) {
    const value = descriptor[part];
    if (typeof value === 'string' && value !== '') rows.push({key: `${prefix}-${part}`, label: `${name} ${word}`, value});
  }
  const bytesRow = (part, word, bytes) =>
    rows.push({key: `${prefix}-${part}`, label: `${name} ${word}`, value: `Data (${bytes.length} bytes)`, bytes, mimetype: null});
  for (const [part, word] of BYTE_PARTS) {
    const value = descriptor[part];
    if (value && value.length) bytesRow(part, word, Buffer.from(value));
  }
  const data = Buffer.from(descriptor.objectdata ?? []);
  if (data.length && !ownBytesAreExpected(data)) bytesRow('objectdata', 'data', data);
  return rows;
}
export function wholeCredentialExtras(mmrDescriptor) {
  const hashesAreTheLeaves = data => {
    try {
      const hashes = mmrDescriptor.mmrHashes.decodeHashVector(true);
      return hashes.length === (mmrDescriptor.dataDescriptors || []).length && hashVectorBytes(hashes).equals(data);
    } catch (e) {
      return false;
    }
  };
  return [
    ...descriptorRows(mmrDescriptor?.mmrRoot, 'root', 'Credential root', data => data.length === 32),
    ...descriptorRows(mmrDescriptor?.mmrHashes, 'hashes', 'Leaf hash list', hashesAreTheLeaves),
  ];
}

// The fields that leave the wallet for this request, as the sheet lists them: every leaf, and for a
// whole credential the populated metadata of its root and hash list.
export const sharedFields = (detail, storedHex) => {
  const stored = parseStoredAttestationHex(storedHex);
  const sent = sharedMmrDescriptor(detail, stored.mmrDescriptor, stored.signatureData);
  return [...everyLeaf(sent), ...(isPartialAsk(detail) ? [] : wholeCredentialExtras(sent))];
};

// Display only: reads the descriptor that will be sent, changes nothing in it.
// True when every leaf (field) of the sent MMR descriptor carries its own salt that looks random by
// the rule a partial share already enforces (sharedMmrDescriptor): 16 to 32 bytes, no two leaves the
// same. A partial share always passes (it is refused otherwise); a whole credential is sent as
// stored, so its leaves are checked here. False for no leaves, or any leaf without such a salt.
export const leavesCarrySalts = mmrDescriptor => {
  const leaves = Array.isArray(mmrDescriptor?.dataDescriptors) ? mmrDescriptor.dataDescriptors : [];
  if (!leaves.length) return false;
  const salts = leaves.map(d => saltOf(d));
  if (salts.some(s => s.length < MIN_SALT_BYTES || s.length > MAX_SALT_BYTES)) return false;
  return new Set(salts.map(s => s.toString('hex'))).size === salts.length;
};
// The same for the answer to this request ("All fields": the salt row). False when the wallet cannot
// build the answer.
export const sentLeavesCarrySalts = (detail, storedHex) => {
  try {
    const stored = parseStoredAttestationHex(storedHex);
    return leavesCarrySalts(sharedMmrDescriptor(detail, stored.mmrDescriptor, stored.signatureData));
  } catch (e) {
    return false;
  }
};

// Display only: reads the descriptor that will be sent, changes nothing in it.
// The key data a field (leaf) can carry next to its value, as the DataDescriptor of the library has
// it, in this order: the VDXF key (vdxfKey), the encryption public key (epk), the incoming viewing key
// (ivk) and the symmetric encryption key (ssk). A whole credential is sent as stored, so a key the
// issuer put on a leaf, or on the descriptor nested in its object data, leaves too. A partial share
// never carries one (sharedLeaf drops them; a nested one is refused by leafHasHiddenData).
export const KEY_DATA_PARTS = ['vdxfKey', 'epk', 'ivk', 'ssk'];
// A VDXF key is written only when it is not all zero (DataDescriptor.calcFlags).
const hasVdxfKey = d => {
  try {
    return typeof d?.hasNonzeroVDXFKey === 'function' ? d.hasNonzeroVDXFKey() : typeof d?.vdxfKey === 'string' && d.vdxfKey !== '';
  } catch (e) {
    return typeof d?.vdxfKey === 'string' && d.vdxfKey !== '';
  }
};
const keyPartsOf = d => KEY_DATA_PARTS.filter(part => (part === 'vdxfKey' ? hasVdxfKey(d) : !!d?.[part]?.length));
// The key data parts found in a leaf's descriptor and in every descriptor nested in its value, to any
// depth. The data model nests a descriptor in a field's value in these places: a DataDescriptor's
// object data (a VdxfUniValue: a list of entries, an entry holding a DataDescriptor or an
// MMRDescriptor, or a list of them) and an MMRDescriptor's mmrRoot, mmrHashes and dataDescriptors.
// Read only; never throws. Past MAX_KEY_DATA_DEPTH (far above any real credential) the field counts as
// carrying key data instead of passing as clean.
const MAX_KEY_DATA_DEPTH = 32;
const MAX_KEY_DATA_NODES = 10000;
const keyDataOf = (root, parts = new Set()) => {
  const budget = {nodes: 0, tooDeep: false};
  const visit = (d, depth) => {
    if (budget.tooDeep) return;
    if (depth > MAX_KEY_DATA_DEPTH || ++budget.nodes > MAX_KEY_DATA_NODES) {
      budget.tooDeep = true;
      return;
    }
    if (Array.isArray(d)) {
      d.forEach(x => visit(x, depth + 1));
    } else if (d instanceof DataDescriptor) {
      keyPartsOf(d).forEach(p => parts.add(p));
      visitObjectData(d, depth);
    } else if (d instanceof MMRDescriptor) {
      [d.mmrRoot, d.mmrHashes, d.dataDescriptors].forEach(x => visit(x, depth + 1));
    }
  };
  const visitObjectData = (d, depth) => {
    let values;
    try {
      const uni = new VdxfUniValue();
      uni.fromBuffer(Buffer.from(d?.objectdata ?? []));
      values = uni.values || [];
    } catch (e) {
      return;
    }
    for (const entry of values) {
      if (entry && typeof entry === 'object') Object.values(entry).forEach(x => visit(x, depth + 1));
    }
  };
  try {
    visit(root, 0);
  } catch (e) {
    budget.tooDeep = true;
  }
  return {parts, tooDeep: budget.tooDeep};
};
// {count, kinds}: the number of leaves that carry key data, and the parts present, in KEY_DATA_PARTS order.
// A leaf nested too deep to read counts as carrying key data (no kind is named for it).
export const leavesKeyData = mmrDescriptor => {
  const leaves = Array.isArray(mmrDescriptor?.dataDescriptors) ? mmrDescriptor.dataDescriptors : [];
  const found = new Set();
  let count = 0;
  for (const d of leaves) {
    const {parts, tooDeep} = keyDataOf(d);
    if (parts.size || tooDeep) count += 1;
    parts.forEach(p => found.add(p));
  }
  return {count, kinds: KEY_DATA_PARTS.filter(p => found.has(p))};
};
// The same for the answer to this request ("All fields": the key data row). None when the wallet
// cannot build the answer.
export const sentLeavesKeyData = (detail, storedHex) => {
  try {
    const stored = parseStoredAttestationHex(storedHex);
    return leavesKeyData(sharedMmrDescriptor(detail, stored.mmrDescriptor, stored.signatureData));
  } catch (e) {
    return {count: 0, kinds: []};
  }
};

/**
 * The linked IDs that may answer: the Authentication detail's recipient constraints (required ID,
 * system, parent), the same rules as the old screens (appEncryptionIdentityConstraints.js).
 * systemOf(chainId) -> system i-address; parentOf(systemID, iAddress) -> parent i-address (only
 * called when the request names a required parent; it may use the network).
 * Returns {ids, unchecked}: `unchecked` are the IDs whose parent lookup failed (the sheet offers a
 * retry; they are not dropped for good).
 * Throws when the request has constraints the wallet does not support.
 */
export async function answeringIdentities({request, ids, systemOf, parentOf}) {
  const constraints = getAppEncryptionIdentityConstraints(request);
  const out = [];
  const unchecked = [];
  for (const id of ids) {
    const systemID = systemOf(id.chainId);
    if (!systemID) continue;
    let parentID = null;
    if (constraints.parentIDs.size) {
      try {
        parentID = await parentOf(systemID, id.iAddress);
      } catch (e) {
        unchecked.push(id);
        continue;
      }
    }
    if (appEncryptionIdentityMatchesConstraints(constraints, {identityID: id.iAddress, systemID, parentID})) out.push(id);
  }
  return {ids: out, unchecked};
}

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;

// The key of a resolved recipient name: the name on one system. A name resolves on the chain of the
// item's signature only; a result is never used for an item of another chain.
export const recipientNameKey = (systemID, name) => `${systemID}:${name}`;

// The recipient in the data as an i-address: as written, or a friendly name resolved through
// `names` ({[recipientNameKey(systemID, name)]: iAddress}, the legacy Data Packet screen resolves
// names the same way). undefined: a name the wallet has not resolved on the item's chain.
const signedRecipientOf = (item, names) => {
  const raw = item?.card?.recipient;
  if (typeof raw !== 'string' || raw === '') return null;
  if (I_ADDRESS.test(raw)) return raw;
  const systemID = item?.signatureData?.systemID;
  const key = systemID ? recipientNameKey(systemID, raw) : null;
  const resolved = key && names && Object.prototype.hasOwnProperty.call(names, key) ? names[key] : undefined;
  return typeof resolved === 'string' && I_ADDRESS.test(resolved) ? resolved : undefined;
};

// The ID a stored item was issued to: the entry's recipient and the recipient in the data must agree
// when both exist; one alone is used. null: no recipient, a name not resolved, or the two differ.
export const recipientOf = (item, names) => {
  const stored = typeof item?.entry?.recipientId === 'string' && item.entry.recipientId ? item.entry.recipientId : null;
  const signed = signedRecipientOf(item, names);
  if (signed === undefined) return null;
  if (stored && signed && stored !== signed) return null;
  return stored || signed || null;
};

// Recipients in the data written as friendly names, with the system to resolve them on (the
// signature's system). One entry per name and system: the same name on two chains is two lookups.
export const recipientNamesToResolve = items => {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const raw = item?.card?.recipient;
    const systemID = item?.signatureData?.systemID;
    if (typeof raw !== 'string' || raw === '' || I_ADDRESS.test(raw) || !systemID) continue;
    const key = recipientNameKey(systemID, raw);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({name: raw, systemID, key});
  }
  return out;
};

// A stored item may go out under an ID only when its MMR check holds, it was issued to that ID, and
// it has not expired (an unreadable expiry counts as expired). Checked for the list and again at Send.
export const shareableBy = (item, identityID, now = new Date(), names) =>
  !!identityID && item?.verified === true && recipientOf(item, names) === identityID && !isExpired(item.card, now);

// Stored items that answer the request: every search entry matches, the requested issuer signed it,
// it was issued to the chosen ID, and (PARTIAL_DATA) it holds each asked field once.
export function shareCandidates({detail, storeData, items, identityID, names, now = new Date()}) {
  return itemsAnsweringAsk({detail, storeData, items, now}).filter(item => shareableBy(item, identityID, now, names));
}

// Stored items that answer the request whatever ID answers: every search entry matches, the
// requested issuer signed it, its MMR check holds, it has not expired, and (PARTIAL_DATA) it holds each
// asked field once. The sheet looks up
// recipient names of these items only.
export function itemsAnsweringAsk({detail, storeData, items, now = new Date()}) {
  const ask = describeAsk(detail);
  if (!ask.supported) return [];
  const matchIds = new Set(findMatchingAttestations(detail.searchDataKey, ask.issuerID, false, storeData).map(m => m.id));
  return items.filter(
    item => matchIds.has(item.id) && item.verified === true && !isExpired(item.card, now) && answersRequest(detail, item.entry?.data),
  );
}

// True when a stored item matches the request's search and issuer, whatever fields it holds (the sheet
// then says "no match" or "a field is missing").
export const anyItemMatchesSearch = ({detail, storeData}) => {
  const ask = describeAsk(detail);
  return ask.supported && findMatchingAttestations(detail.searchDataKey, ask.issuerID, false, storeData).length > 0;
};

// Before Send: the issuer signature of the stored item that is about to go out. verify(signatureData)
// is the network check (issuerSignature.js); it throws when it cannot run. False when the signed hash
// is not the item's MMR root or the signature does not hold.
export async function issuerSignsStoredItem(storedHex, verify) {
  const {mmrDescriptor, signatureData} = parseStoredAttestationHex(storedHex);
  if (!signatureCoversRoot(signatureData, mmrDescriptor)) return false;
  return (await verify(signatureData))?.signed === true;
}

// Before the confirm step: a POST address the wallet cannot send to refuses the request.
export function assertResponseDestination(request) {
  const uri = responseUriOf(request);
  if (uri && uriIs(uri, ResponseURI.TYPE_POST)) {
    const {assertSecurePostResponseUri} = require('../../utils/deeplink/genericResponse/responseDeliverySecurity');
    assertSecurePostResponseUri(uri.getUriString());
  }
}

// Where the response goes, for the review: {kind: 'post' | 'redirect' | 'none', host}.
export function describeDestination(request) {
  const uri = responseUriOf(request);
  if (!uri) return {kind: 'none', host: null};
  return {kind: uriIs(uri, ResponseURI.TYPE_POST) ? 'post' : 'redirect', host: destinationHost(uri.getUriString())};
}

// The place a response address names, for the review: the host (and port) as the delivery's own URL
// parser reads it, never the user information, the path or the query. An address without a host (an
// app callback such as "requesterapp:answer") names the app by its scheme.
function destinationHost(text) {
  const {URL} = require('react-native-url-polyfill');
  try {
    const url = new URL(text);
    if (url.host) return url.host;
    const scheme = url.protocol.replace(/:$/, '');
    return scheme ? `the app ${scheme}` : 'an address Valu Wallet cannot read';
  } catch (e) {
    return 'an address Valu Wallet cannot read';
  }
}

// The DataResponse detail with one stored credential: whole, or (PARTIAL_DATA) the asked fields.
export function buildShareDetail({detail, storedHex}) {
  if (!detail || !describeAsk(detail).supported) throw new Error('Valu Wallet cannot answer this request.');
  const stored = parseStoredAttestationHex(storedHex);
  const mmrDescriptor = sharedMmrDescriptor(detail, stored.mmrDescriptor, stored.signatureData);
  // PARTIAL_DATA: the issuer record rebuilt from its parsed parts (refused when it holds more).
  const signatureData = isPartialAsk(detail) ? sharedSignatureData(stored.signatureData, stored.mmrDescriptor) : stored.signatureData;
  const data = new DataDescriptor({
    version: DataDescriptor.DEFAULT_VERSION,
    objectdata: new VdxfUniValue({
      values: [{[MMRDescriptorKey.vdxfid]: mmrDescriptor}, {[SignatureDataKey.vdxfid]: signatureData}],
    }).toBuffer(),
  });
  return new DataResponseOrdinalVDXFObject({data: new DataResponseDetails({requestID: detail.requestID, data})});
}

export function buildShareResponse({request, storedHex, systemID, identityID}) {
  const {ensureGenericResponseSigner} = require('../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
  const response = new GenericResponse();
  if (request.isTestnet()) response.setIsTestnet();
  response.details = [buildShareDetail({detail: userDataDetailOf(request), storedHex})];
  ensureGenericResponseSigner({response, systemID, identityID});
  response.setFlags();
  return response;
}

function uriIs(uri, type) {
  return uri?.type != null && (uri.type.eq ? uri.type.eq(type) : Number(uri.type) === type.toNumber());
}
export function responseUriOf(request) {
  const uris = request.responseURIs || [];
  return uris.find(u => uriIs(u, ResponseURI.TYPE_POST)) || uris.find(u => uriIs(u, ResponseURI.TYPE_REDIRECT)) || null;
}

// The requester as a time-out message names it: the host name of the response address only, never
// the user information of the address or the full address. null when the address has no host.
export function requesterHostOf(request) {
  const text = responseUriOf(request)?.getUriString?.() ?? '';
  const authority = (/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(text) || [])[1] || '';
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  const host = hostPort.startsWith('[') ? hostPort.slice(0, hostPort.indexOf(']') + 1) : hostPort.split(':')[0];
  return host || null;
}

// The wait after Sign. A normal run takes about 4 s; on Android some runs took 31-32 s and still
// signed, and some never ended (an RPC call has no time limit of its own). 45 s lets the slow runs
// end and stops the ones that hang.
export const SEND_TIME_LIMIT_MS = 45000;

const sendFailure = (message, code) => Object.assign(new Error(message), {code});
const TOO_LONG = 'This took too long. Nothing was sent. Try again.';

// The deadline of one Send, set at Sign. Every step after Sign shares it: the issuer signature check
// of the sheet (which has its own, shorter limit, CHECK_TIME_LIMIT_MS) and the delivery below.
export const sendDeadlineFromNow = () => Date.now() + SEND_TIME_LIMIT_MS;

// Signs and delivers, within SEND_TIME_LIMIT_MS. Returns 'post', 'redirect' or 'none' (the request
// names no response URI: the response is signed, but there is nowhere to send it).
// At the limit: before the send starts, the run stops at its next step (it never sends) and the
// error says nothing was sent. After the send started, the POST is cancelled, but it may have
// arrived, so the error says the result is not known. A late result of a run is always dropped.
// Each step also checks the clock against the deadline set at Sign: a timer can fire late (a busy or
// paused JS thread), and a run that resumes after the deadline must not send before it fires.
// `deadline`: the one set at Sign (sendDeadlineFromNow), when steps ran before this one; the delivery
// gets only the time that is left.
export function deliverShareResponse({request, response, sessionScope, assertActive, deadline = sendDeadlineFromNow()}) {
  let timedOut = false;
  let sendStarted = false;
  const abort = new AbortController();
  const assertInTime = () => {
    if (timedOut || Date.now() >= deadline) throw sendFailure(TOO_LONG, 'SEND_TIMEOUT');
    assertActive();
  };
  const run = signAndDeliver({
    request,
    response,
    sessionScope,
    assertActive: assertInTime,
    signal: abort.signal,
    onSendStart: () => (sendStarted = true),
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      timedOut = true;
      if (!sendStarted) return reject(sendFailure(TOO_LONG, 'SEND_TIMEOUT'));
      abort.abort();
      reject(sendFailure(`${requesterHostOf(request) || 'The requester'} did not answer in time. The response may have arrived. Send it again only if it did not arrive.`, 'SEND_RESULT_UNKNOWN'));
    }, Math.max(0, deadline - Date.now()));
    run.then(
      value => {
        clearTimeout(timer);
        if (!timedOut) resolve(value);
      },
      error => {
        clearTimeout(timer);
        if (!timedOut) reject(error);
      },
    );
  });
}

async function signAndDeliver({request, response, sessionScope, assertActive, signal, onSendStart}) {
  const axios = require('axios').default ?? require('axios');
  const base64url = require('base64url').default ?? require('base64url');
  const {URL} = require('react-native-url-polyfill');
  const {GENERIC_RESPONSE_DEEPLINK_VDXF_KEY, VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID} = require('verus-typescript-primitives');
  const {CoinDirectory} = require('../../utils/CoinData/CoinDirectory');
  const {signGenericResponse} = require('../../utils/api/channels/vrpc/callCreators');
  const {verifyGenericResponse} = require('../../utils/api/channels/vrpc/requests/verifyGenericResponse');
  const {prepareGenericResponseForSigning} = require('../../utils/deeplink/genericResponse/prepareGenericResponseForSigning');
  const {encryptGenericResponseDetails} = require('../../utils/deeplink/genericResponse/encryptGenericResponseDetails');
  const {assertSecurePostResponseUri} = require('../../utils/deeplink/genericResponse/responseDeliverySecurity');
  const {
    performAfterAuthenticationExpiryCheck,
    signAfterAuthenticationExpiryCheck,
  } = require('../../utils/deeplink/validator/authenticationRequestValidator');
  const {Linking} = require('react-native');

  // A run that starts after the deadline (the steps before it took the time) does no work.
  assertActive();
  await encryptGenericResponseDetails({request, response});
  assertActive();
  prepareGenericResponseForSigning({request, response, handledBy: VERUS_MOBILE_GENERIC_REQUEST_HANDLER_ID});
  const coinObj = CoinDirectory.getBasicCoinObj(response.signature.systemID.toIAddress());
  const signed = await signAfterAuthenticationExpiryCheck(request, () => {
    assertActive();
    return signGenericResponse(coinObj, response, {request, sessionScope, assertActive});
  });
  assertActive();
  if (!(await verifyGenericResponse(coinObj, signed))) {
    throw new Error('The signed response did not verify. Check that the chosen ID is still in this profile.');
  }
  assertActive();
  const uri = responseUriOf(request);
  if (!uri) return 'none';
  return performAfterAuthenticationExpiryCheck(request, async () => {
    assertActive();
    if (uriIs(uri, ResponseURI.TYPE_POST)) {
      const target = assertSecurePostResponseUri(uri.getUriString());
      const body = signed.toBuffer();
      // The last check and the start of the send are in one synchronous turn: the time limit
      // cannot pass between them.
      assertActive();
      onSendStart();
      try {
        await axios.post(target, body, {headers: {'Content-Type': 'application/octet-stream'}, signal});
      } catch (e) {
        throw Object.assign(new Error(deliveryErrorMessage(e)), e?.response?.status === 409 ? {code: 'ALREADY_ANSWERED'} : null);
      }
      return 'post';
    }
    const url = new URL(uri.getUriString());
    url.searchParams.set(GENERIC_RESPONSE_DEEPLINK_VDXF_KEY.vdxfid, base64url(signed.toBuffer()));
    assertActive();
    onSendStart();
    try {
      await Linking.openURL(url.toString());
    } catch (e) {
      throw new Error('No app on this phone opens the response address. Nothing was sent.');
    }
    return 'redirect';
  });
}
