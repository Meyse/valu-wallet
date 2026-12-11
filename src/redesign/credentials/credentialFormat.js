// PROVISIONAL credential and pass format (no agreed format with the Valu team yet). Everything
// about what makes a pass, and how a card looks (colour, logo, photo, dates), is read here only.
// The test tool defines the same keys: ~/dev/credential-lab/src/pass-format.ts and visuals.ts.
//  - A pass is a credential with a signed `pass.kind` leaf. Everything else is a credential.
//  - Card colour, logo text, photo, issue and expiry dates are signed leaves. Without them the card
//    gets a neutral default.
//  - Leaves: the nested shape (vdxfdata DataDescriptor with label, mimetype, objectdata) first,
//    the flat shape ({label, objectdata}) as the old code reads it.
//  - The issuer shown is never read from the leaves: it is the identity whose signature the wallet
//    checked (issuerSignature.js), or for a stored item the signer the wallet stored.
import {
  ATTESTATION_ID,
  ATTESTATION_NAME,
  ATTESTATION_TYPE,
  DataDescriptorKey,
  IDENTITY_ATTESTATION_RECIPIENT,
  IDENTITY_ATTESTOR,
} from 'verus-typescript-primitives';
import * as IDENTITY_KEYS from 'verus-typescript-primitives/dist/vdxf/identitydatakeys';

// getvdxfid "vrsc::credentiallab.test.<name>" (credential-lab README, "Derived test keys").
export const DERIVED_KEYS = {
  issueDate: 'i3xyz8HFPt16vF7DU7bftau5aHQE476KSD',
  expiryDate: 'iHBxcWSj7ayGcEjsiHAzycRxAJpdCAk2EL',
  issuerName: 'iBzCcruLKVKubVqSfv8R5M1f9Dd8KT5xnX',
  templateId: 'i5jdEbTuVP6hiVbof1kAEnsPz7dDcx7j5L',
  passKind: 'iDTZUXv3dpJMVPuuZ9dp5uixUSeLrzxkY9',
  cardColour: 'iAbuH3xyPkxu5jn1VbVdy83ZYQhD3RboNE',
  issuerLogo: 'iJfEpQS2WbSAmJ3JzGwznV8c66Yyuz1yJH',
  photo: 'i4tzv15EGw5pafsuFZdRMyYQ7R8jMneVcL',
};

// Labels of the derived field keys (the standard identity keys get theirs from IdentityVdxfidMap).
const DERIVED_FIELD_LABELS = {
  iGmZifMfogBC8y8TKSvmUebuXjdBJJtMnS: 'Place of birth',
  i6pcVDFK4UTYtXmB3YnL9ZFaEC6TkAGdsC: 'Issue number',
  iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR: 'Membership number',
  iENEJGWNwbYw9vDuTRoB6PswDnwNhs2oV6: 'Club',
  iCtbQJzjN58Z9hrcB6zeKz3Mydgk2a59R8: 'Tier',
  iJmk1bBw86UsBN1giVdUQfLEQdLAKcZpnu: 'Home branch',
  iFstmU5ZoLqy3kZAJck4Fzvc7Hg6UGtnot: 'Student number',
  iAdNenhqsHU3C9PHaLio6mvx1UCqzyxKMs: 'Institution',
  i5rwDWKY1Szi6cYhq4cWn8L6Cwbuqaa1cT: 'Course',
  iLZg9JZRq7MK4BnX9GnyYLt1wbNvHMRQAF: 'Year',
  iLk1hBpj8ucrhzjmeEG6MAgmuD1EwnsTgV: 'Railcard type',
  iHczT8r35abEJpJe21NVXD714YDK9EV38v: 'Railcard number',
  iEZpGqf2LPJhsJ9F8gktPb1iNR7ttAHUdJ: 'Real human',
  iMKqcJ4KM3qR4vkXm2UTpgNHxxKFZ6ZVTR: 'Valid for',
};

export const RECIPIENT_KEY = IDENTITY_ATTESTATION_RECIPIENT.vdxfid;

// Leaves that describe the card or the attestation itself: not shown as fields.
const META_KEYS = new Set([
  ATTESTATION_NAME.vdxfid,
  ATTESTATION_TYPE.vdxfid,
  ATTESTATION_ID.vdxfid,
  IDENTITY_ATTESTOR.vdxfid,
  IDENTITY_ATTESTATION_RECIPIENT.vdxfid,
  'receiving_identity',
  ...Object.values(DERIVED_KEYS),
]);

export const NEUTRAL_CARD_COLOUR = '#3A3F52';

// Own-property lookup: a key from the data (for example "__proto__" or "constructor") never reads an
// inherited value. Returns a string or undefined.
export const ownLabel = (map, key) => {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(map, key)) return undefined;
  const value = map[key];
  return typeof value === 'string' ? value : undefined;
};

const toBuffer = value => {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'hex');
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
};

// FIELD NAMES OF FLAT LEAVES (open decision, keep it here only). The MMR hashes the object data
// of each leaf with its salt. In the nested shape the field name (label) is inside those bytes, so
// it is signed. In the flat shape the label is outside them: the issuer signature does not cover
// which field a value belongs to. The Valu generator makes flat leaves, so the wallet reads them;
// every leaf and field records `labelSigned`, and the card says `allLabelsSigned`.
// Set to false to refuse credentials with flat leaves.
export const ACCEPT_UNSIGNED_FIELD_NAMES = true;

// One leaf of an MMR descriptor as {key, mimetype, text?, bytes?, labelSigned}. Nested shape first,
// then flat.
export function readLeaf(descriptor) {
  const json = typeof descriptor?.toJson === 'function' ? descriptor.toJson() : descriptor;
  const nested = json?.objectdata?.[DataDescriptorKey.vdxfid];
  const node = nested?.label ? nested : json;
  if (!node?.label) return null;
  const mimetype = node.mimetype || node.mimeType || null;
  const data = node.objectdata;
  if (data && typeof data === 'object' && typeof data.message === 'string') {
    return {key: node.label, mimetype, text: data.message, labelSigned: node === nested};
  }
  return {key: node.label, mimetype, bytes: toBuffer(data), labelSigned: node === nested};
}

export const readLeaves = mmrDescriptor =>
  (mmrDescriptor?.dataDescriptors || []).map(readLeaf).filter(Boolean);

// Standard identity keys: a label from the last part of the key name
// ("vrsc::identity.drivinglicence.idnumber" -> "Licence number").
const WORDS = {
  firstname: 'First name', middlename: 'Middle name', lastname: 'Last name', dateofbirth: 'Date of birth',
  nationality: 'Nationality', gender: 'Sex', over18: 'Over 18', over21: 'Over 21', over25: 'Over 25',
  email: 'Email', phonenumber: 'Phone number', category: 'Categories', issuingcountry: 'Issuing country',
  issuingregion: 'Issuing region', expirationdate: 'Expiry date', street1: 'Address', street2: 'Address line 2',
  city: 'City', region: 'Region', postcode: 'Postcode', country: 'Country',
};
const DOCUMENT_WORDS = {drivinglicence: 'Licence', passport: 'Passport', residencepermit: 'Permit'};
const STANDARD_LABELS = {};
Object.values(IDENTITY_KEYS).forEach(entry => {
  const name = entry?.qualifiedname?.name;
  if (!entry?.vdxfid || typeof name !== 'string') return;
  const parts = name.replace(/^vrsc::identity\./, '').split('.');
  const last = parts[parts.length - 1];
  const label =
    last === 'idnumber' && ownLabel(DOCUMENT_WORDS, parts[0])
      ? `${ownLabel(DOCUMENT_WORDS, parts[0])} number`
      : ownLabel(WORDS, last) || last.charAt(0).toUpperCase() + last.slice(1);
  STANDARD_LABELS[entry.vdxfid] = label;
});

// Always a string.
export const fieldLabel = key => ownLabel(DERIVED_FIELD_LABELS, key) || ownLabel(STANDARD_LABELS, key) || String(key ?? '');

const isHexColour = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

// "2026-12-31" -> Date at the end of that day (UTC); a full ISO time is read as it is.
export const parseLeafDate = value => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59Z` : value;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
};

// A present expiry value that does not read as a date counts as expired: the wallet does not treat
// it as "no expiry".
export const isExpired = (card, now = new Date()) =>
  card.expiryUnreadable === true || (card.expiryDate != null && card.expiryDate.getTime() < now.getTime());

// Everything the wallet shows of one credential or pass, from its signed leaves.
export function describeCredential(mmrDescriptor) {
  const leaves = readLeaves(mmrDescriptor);
  const text = key => leaves.find(l => l.key === key && typeof l.text === 'string')?.text;
  const photoLeaf =
    leaves.find(l => l.key === DERIVED_KEYS.photo && l.bytes) ||
    leaves.find(l => l.mimetype?.startsWith('image/') && l.bytes);
  const colour = text(DERIVED_KEYS.cardColour);
  const fields = leaves
    .filter(l => !META_KEYS.has(l.key) && l !== photoLeaf && typeof l.text === 'string')
    .map(l => ({key: l.key, label: fieldLabel(l.key), value: l.text, labelSigned: l.labelSigned}));
  // Every expiry leaf must read as a date (a leaf with binary data does not): else the expiry is
  // not valid. The earliest date counts.
  const expiryDates = leaves.filter(l => l.key === DERIVED_KEYS.expiryDate).map(l => parseLeafDate(l.text));
  const expiryUnreadable = expiryDates.some(d => d == null);
  const expiryDate = expiryUnreadable || !expiryDates.length ? null : new Date(Math.min(...expiryDates.map(d => d.getTime())));
  return {
    kind: text(DERIVED_KEYS.passKind) != null ? 'pass' : 'credential',
    name: text(ATTESTATION_NAME.vdxfid) || 'Credential',
    attestationId: text(ATTESTATION_ID.vdxfid) || null,
    // Claimed in the data, not checked: not shown as the issuer.
    attestor: text(IDENTITY_ATTESTOR.vdxfid) || null,
    claimedIssuerName: text(DERIVED_KEYS.issuerName) || text(IDENTITY_ATTESTOR.vdxfid) || null,
    // The checked signer {iAddress, name}: set by verifyOffer or listCredentials, never from leaves.
    issuer: null,
    recipient: text(RECIPIENT_KEY) || text('receiving_identity') || null,
    colour: isHexColour(colour) ? colour : NEUTRAL_CARD_COLOUR,
    hasVisuals: isHexColour(colour),
    logo: (text(DERIVED_KEYS.issuerLogo) || '').slice(0, 3) || null,
    photo: photoLeaf ? {mimetype: photoLeaf.mimetype || 'image/png', base64: photoLeaf.bytes.toString('base64')} : null,
    issueDate: parseLeafDate(text(DERIVED_KEYS.issueDate)),
    expiryDate,
    expiryUnreadable,
    fields,
    leafKeys: leaves.map(l => l.key),
    allLabelsSigned: leaves.every(l => l.labelSigned),
  };
}

// Labels of the leaves that describe the card or the attestation, for the list of what a share sends.
const META_LABELS = {
  [ATTESTATION_NAME.vdxfid]: 'Credential name',
  [ATTESTATION_TYPE.vdxfid]: 'Credential type',
  [ATTESTATION_ID.vdxfid]: 'Credential ID',
  [IDENTITY_ATTESTOR.vdxfid]: 'Issuer ID in the data',
  [IDENTITY_ATTESTATION_RECIPIENT.vdxfid]: 'Issued to',
  receiving_identity: 'Issued to',
  [DERIVED_KEYS.issueDate]: 'Issue date',
  [DERIVED_KEYS.expiryDate]: 'Expiry date',
  [DERIVED_KEYS.issuerName]: 'Issuer name in the data',
  [DERIVED_KEYS.templateId]: 'Template',
  [DERIVED_KEYS.passKind]: 'Pass type',
  [DERIVED_KEYS.cardColour]: 'Card colour',
  [DERIVED_KEYS.issuerLogo]: 'Logo text',
  [DERIVED_KEYS.photo]: 'Photo',
};

// The label of a key wherever a share names it (the request, the Home card, the sent fields): a known
// key by its label, an unknown key as it is.
export const shareLabel = key => ownLabel(META_LABELS, key) || fieldLabel(key);

// How the share list shows a leaf value: 'type' (the attestation type, as a plain word), 'identity'
// (an i-address, shown by its on-chain name) or 'plain'.
export const leafValueKind = leafKey =>
  leafKey === ATTESTATION_TYPE.vdxfid
    ? 'type'
    : leafKey === IDENTITY_ATTESTATION_RECIPIENT.vdxfid || leafKey === IDENTITY_ATTESTOR.vdxfid || leafKey === 'receiving_identity'
      ? 'identity'
      : 'plain';

// A signed yes/no value as the wallet shows it (the data itself is not changed).
export const shownValue = value => (value === 'true' ? 'Yes' : value === 'false' ? 'No' : value);

// "pass/humanpass" -> "Pass", "credential/..." -> "Credential"; anything else as it is.
export const plainTypeWord = value => {
  const head = typeof value === 'string' ? value.split('/')[0].trim() : '';
  return /^[a-z][a-z ]*$/i.test(head) ? head.charAt(0).toUpperCase() + head.slice(1).toLowerCase() : value;
};

// Every data descriptor of a credential as {key, label, value}: what a share sends, since it sends
// the whole MMR. One row per descriptor, so the count is the count sent. Binary leaves show as
// "Image" or "Data (N bytes)"; a descriptor without a label shows as "Unnamed data" with its type
// and size.
export function everyLeaf(mmrDescriptor) {
  return (mmrDescriptor?.dataDescriptors || []).map((descriptor, index) => {
    let l = readLeaf(descriptor);
    // A structured value (for example a cross-chain reference) decodes to an object, not bytes: the
    // row shows the descriptor's own bytes, which the share sends in full.
    if (l && typeof l.text !== 'string' && !l.bytes && Buffer.isBuffer(descriptor?.objectdata) && descriptor.objectdata.length) {
      l = {...l, bytes: descriptor.objectdata};
    }
    if (!l) {
      const json = typeof descriptor?.toJson === 'function' ? descriptor.toJson() : descriptor;
      const raw = Buffer.isBuffer(descriptor?.objectdata) ? descriptor.objectdata : toBuffer(json?.objectdata);
      const mimetype = json?.mimetype || json?.mimeType;
      return {
        key: `unnamed-${index}`,
        label: 'Unnamed data',
        value: `${typeof mimetype === 'string' && mimetype ? mimetype : 'Data'}, ${raw?.length ?? 0} bytes`,
        bytes: raw ?? null,
        mimetype: typeof mimetype === 'string' && mimetype ? mimetype : null,
        labelSigned: false,
      };
    }
    return {
      key: `${l.key}-${index}`,
      label: ownLabel(META_LABELS, l.key) || fieldLabel(l.key),
      leafKey: l.key,
      value:
        typeof l.text === 'string'
          ? l.text
          : l.mimetype?.startsWith('image/')
            ? 'Image'
            : `Data (${l.bytes?.length ?? 0} bytes)`,
      // Binary leaves: the exact bytes sent and their type, so the share list can show them.
      ...(typeof l.text === 'string' ? {} : {bytes: l.bytes ?? null, mimetype: l.mimetype}),
      labelSigned: l.labelSigned,
    };
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Card dates: "Mar 2027" (month and full year; a two-digit year read as a day of the month).
export const shortDate = date => (date ? `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}` : null);

// Relative luminance and contrast ratio (WCAG 2.x) of "#RRGGBB" colours.
const luminance = hex => {
  const n = parseInt(hex.slice(1), 16);
  const lin = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
export const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
export const CARD_TEXT_LIGHT = '#FFFFFF';
export const CARD_TEXT_DARK = '#141414';
// Text colour for a card: the one of light or dark with the higher worst-case contrast over the
// card's gradient (from its colour to its darker shade). An unreadable colour gets light text.
export const cardTextColour = (colour, darkerShade) => {
  if (typeof colour !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(colour)) return CARD_TEXT_LIGHT;
  const stops = [colour, darkerShade && /^#[0-9a-fA-F]{6}$/.test(darkerShade) ? darkerShade : colour];
  const worst = ink => Math.min(...stops.map(s => contrastRatio(ink, s)));
  return worst(CARD_TEXT_DARK) > worst(CARD_TEXT_LIGHT) ? CARD_TEXT_DARK : CARD_TEXT_LIGHT;
};
