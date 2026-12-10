// PROVISIONAL credential and pass format (no agreed format with the Valu team yet). Everything
// about what makes a pass, and how a card looks (colour, logo, photo, dates), is read here only.
// The test tool defines the same keys: ~/dev/credential-lab/src/pass-format.ts and visuals.ts.
//  - A pass is a credential with a signed `pass.kind` leaf. Everything else is a credential.
//  - Card colour, logo text, photo, issue and expiry dates are signed leaves. Without them the card
//    gets a neutral default.
//  - Leaves: the nested shape (vdxfdata DataDescriptor with label, mimetype, objectdata) first,
//    the flat shape ({label, objectdata}) as the old code reads it.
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

const toBuffer = value => {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === 'string') return Buffer.from(value, 'hex');
  if (value?.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
};

// One leaf of an MMR descriptor as {key, mimetype, text?, bytes?}. Nested shape first, then flat.
export function readLeaf(descriptor) {
  const json = typeof descriptor?.toJson === 'function' ? descriptor.toJson() : descriptor;
  const nested = json?.objectdata?.[DataDescriptorKey.vdxfid];
  const node = nested?.label ? nested : json;
  if (!node?.label) return null;
  const mimetype = node.mimetype || node.mimeType || null;
  const data = node.objectdata;
  if (data && typeof data === 'object' && typeof data.message === 'string') {
    return {key: node.label, mimetype, text: data.message, nested: node === nested};
  }
  return {key: node.label, mimetype, bytes: toBuffer(data), nested: node === nested};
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
    last === 'idnumber' && DOCUMENT_WORDS[parts[0]]
      ? `${DOCUMENT_WORDS[parts[0]]} number`
      : WORDS[last] || last.charAt(0).toUpperCase() + last.slice(1);
  STANDARD_LABELS[entry.vdxfid] = label;
});

export const fieldLabel = key => DERIVED_FIELD_LABELS[key] || STANDARD_LABELS[key] || key;

const isHexColour = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

// "2026-12-31" -> Date at the end of that day (UTC); a full ISO time is read as it is.
export const parseLeafDate = value => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59Z` : value;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
};

export const isExpired = (card, now = new Date()) =>
  card.expiryDate != null && card.expiryDate.getTime() < now.getTime();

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
    .map(l => ({key: l.key, label: fieldLabel(l.key), value: l.text}));
  return {
    kind: text(DERIVED_KEYS.passKind) != null ? 'pass' : 'credential',
    name: text(ATTESTATION_NAME.vdxfid) || 'Credential',
    attestationId: text(ATTESTATION_ID.vdxfid) || null,
    attestor: text(IDENTITY_ATTESTOR.vdxfid) || null,
    issuerName: text(DERIVED_KEYS.issuerName) || text(IDENTITY_ATTESTOR.vdxfid) || null,
    recipient: text(RECIPIENT_KEY) || text('receiving_identity') || null,
    colour: isHexColour(colour) ? colour : NEUTRAL_CARD_COLOUR,
    hasVisuals: isHexColour(colour),
    logo: (text(DERIVED_KEYS.issuerLogo) || '').slice(0, 3) || null,
    photo: photoLeaf ? {mimetype: photoLeaf.mimetype || 'image/png', base64: photoLeaf.bytes.toString('base64')} : null,
    issueDate: parseLeafDate(text(DERIVED_KEYS.issueDate)),
    expiryDate: parseLeafDate(text(DERIVED_KEYS.expiryDate)),
    fields,
    leafKeys: leaves.map(l => l.key),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Figma card dates: "Mar 27" (month and two-digit year).
export const shortDate = date =>
  date ? `${MONTHS[date.getUTCMonth()]} ${String(date.getUTCFullYear()).slice(2)}` : null;
