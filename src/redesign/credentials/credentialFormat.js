// PROVISIONAL credential and pass format (no agreed format with the Valu team yet). Everything
// about what makes a pass, and how a card looks (colour, logo, photo, dates), is read here only.
// The test tool defines the same keys: ~/dev/credential-lab/src/pass-format.ts and visuals.ts.
//  - A pass is a credential with a signed `pass.kind` leaf. Everything else is a credential.
//  - Card colour, logo text, logo image, photo, issue and expiry dates are signed leaves. Without
//    them the card gets a neutral default.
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
  // "visual.issuerlogoimage" (credential-lab src/logos.ts): a 96 x 96 PNG, a white mark on transparent.
  issuerLogoImage: 'iLNTBi8h6Zr97hK7hSfP53iysUxCYhMpib',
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

// Leaves of the identity check (the full Valu credential): plain labels, never the last word of
// the key ("Createdat", "Status"). Their values show in plain words (shownValue).
const CHECK_LEAF_LABELS = {
  [IDENTITY_KEYS.IDENTITY_ACCOUNT_ID.vdxfid]: 'Valu account',
  [IDENTITY_KEYS.IDENTITY_ACCOUNT_CREATEDAT.vdxfid]: 'Account created',
  [IDENTITY_KEYS.IDENTITY_ACCOUNT_COMPLETEDAT.vdxfid]: 'Checked on',
  [IDENTITY_KEYS.IDENTITY_VERIFICATION_STATUS.vdxfid]: 'Identity check',
  [IDENTITY_KEYS.IDENTITY_IDNUMBER_VALUE.vdxfid]: 'Document number',
  [IDENTITY_KEYS.IDENTITY_IDNUMBER_TYPE.vdxfid]: 'Document type',
};
const DATE_KEYS = new Set([IDENTITY_KEYS.IDENTITY_ACCOUNT_CREATEDAT.vdxfid, IDENTITY_KEYS.IDENTITY_ACCOUNT_COMPLETEDAT.vdxfid]);
const STATUS_KEY = IDENTITY_KEYS.IDENTITY_VERIFICATION_STATUS.vdxfid;
const DOCUMENT_TYPE_KEY = IDENTITY_KEYS.IDENTITY_IDNUMBER_TYPE.vdxfid;
const GENDER_KEY = IDENTITY_KEYS.IDENTITY_GENDER.vdxfid;
// The check's answer (Sumsub reviewAnswer) and document types (Sumsub idDocType) in plain words.
const STATUS_WORDS = {GREEN: 'Verified', RED: 'Not verified'};
const DOCUMENT_TYPE_WORDS = {PASSPORT: 'Passport', ID_CARD: 'ID card', DRIVERS: 'Driving licence', RESIDENCE_PERMIT: 'Residence permit'};
const GENDER_WORDS = {M: 'Male', F: 'Female'};
// Country leaves (Sumsub gives ISO 3166 alpha-3 codes, "DEU"): the country's name.
const COUNTRY_KEYS = new Set([IDENTITY_KEYS.IDENTITY_NATIONALITY.vdxfid, IDENTITY_KEYS.IDENTITY_HOMEADDRESS_COUNTRY.vdxfid]);
let countryNames = null;
const countryName = code => {
  if (!countryNames) {
    countryNames = {};
    const {ISO_3166_COUNTRIES} = require('../../utils/constants/iso3166');
    Object.values(ISO_3166_COUNTRIES).forEach(c => {
      if (typeof c?.name !== 'string') return;
      if (c['alpha-2']) countryNames[c['alpha-2']] = c.name;
      if (c['alpha-3']) countryNames[c['alpha-3']] = c.name;
    });
  }
  return ownLabel(countryNames, code) ?? null;
};

// The HumanPass leaf "Real human": a plain yes/no fact, shown as Yes / No (the pass and Receive do too).
const REAL_HUMAN_KEY = 'iEZpGqf2LPJhsJ9F8gktPb1iNR7ttAHUdJ';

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

// The HumanPass as Valu issues it (server buildHumanPassDescriptors): name "HumanPass", type
// "pass/humanpass". A described card (or a stored entry with a name) is the HumanPass when its name
// or its type says so.
export const HUMANPASS_NAME = 'HumanPass';
export const HUMANPASS_TYPE = 'pass/humanpass';
export const isHumanPassCard = card => card?.name === HUMANPASS_NAME || card?.type === HUMANPASS_TYPE;

// The full credential of the identity check (server /get-attestation without `credential`; the old
// UI's proof). Its signed name stays as it is (stored, matched, shared); the wallet shows it as
// "Identity credential" (Max, 2026-12-17), and the credential view keeps the real name in its rows.
export const IDENTITY_CREDENTIAL_NAME = 'Valu Proof of Personhood';
export const IDENTITY_CREDENTIAL_SHOWN_NAME = 'Identity credential';
export const isIdentityCredentialCard = card =>
  !!card && card.name === IDENTITY_CREDENTIAL_NAME && card.kind !== 'pass' && !isHumanPassCard(card);
// The name a screen shows for a card (the card's own name for any other card).
export const shownName = card => (isIdentityCredentialCard(card) ? IDENTITY_CREDENTIAL_SHOWN_NAME : card?.name);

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
  nationality: 'Nationality', gender: 'Sex', over18: 'Age', over21: 'Age', over25: 'Age',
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
export const fieldLabel = key =>
  ownLabel(DERIVED_FIELD_LABELS, key) || ownLabel(CHECK_LEAF_LABELS, key) || ownLabel(STANDARD_LABELS, key) || String(key ?? '');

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

// Issuer logo image. The card shows it only when all of these hold, else it shows the logo text:
//  - the leaf has the nested shape, so its key and mimetype are inside the signed bytes;
//  - the mimetype is image/png or image/jpeg, and the bytes start with the signature of that type;
//  - the bytes are at most LOGO_IMAGE_MAX_BYTES (the test tool's own limit).
// The card draws the mark in its text colour, so a white mark also reads on a pale card.
export const LOGO_IMAGE_MAX_BYTES = 4096;
const IMAGE_SIGNATURES = {
  'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': Buffer.from([0xff, 0xd8, 0xff]),
};
export function readLogoImage(leaves) {
  const leaf = leaves.find(l => l.key === DERIVED_KEYS.issuerLogoImage);
  if (!leaf || !leaf.labelSigned || !Buffer.isBuffer(leaf.bytes)) return null;
  const magic =
    typeof leaf.mimetype === 'string' && Object.prototype.hasOwnProperty.call(IMAGE_SIGNATURES, leaf.mimetype)
      ? IMAGE_SIGNATURES[leaf.mimetype]
      : null;
  if (!magic || leaf.bytes.length > LOGO_IMAGE_MAX_BYTES || leaf.bytes.length <= magic.length) return null;
  if (!leaf.bytes.subarray(0, magic.length).equals(magic)) return null;
  return {mimetype: leaf.mimetype, base64: leaf.bytes.toString('base64'), transparent: hasAlpha(leaf.mimetype, leaf.bytes)};
}

// Only an image with transparency is drawn as a mark in the card text colour (tintColor recolours
// every opaque pixel, so an opaque image would become a solid rectangle). JPEG has no alpha. A PNG
// has it for IHDR colour type 4 (grey + alpha) and 6 (RGBA); any other type (grey, RGB, palette) or
// an unreadable header counts as opaque.
function hasAlpha(mimetype, bytes) {
  if (mimetype !== 'image/png' || bytes.length < 26) return false;
  if (bytes.toString('latin1', 12, 16) !== 'IHDR') return false;
  const colourType = bytes[25];
  return colourType === 4 || colourType === 6;
}

// Everything the wallet shows of one credential or pass, from its signed leaves.
export function describeCredential(mmrDescriptor) {
  const leaves = readLeaves(mmrDescriptor);
  const text = key => leaves.find(l => l.key === key && typeof l.text === 'string')?.text;
  // Any other image leaf counts as the photo, but never the logo image.
  const photoLeaf =
    leaves.find(l => l.key === DERIVED_KEYS.photo && l.bytes) ||
    leaves.find(l => l.key !== DERIVED_KEYS.issuerLogoImage && l.mimetype?.startsWith('image/') && l.bytes);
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
    // The type leaf ("pass/humanpass"), or null.
    type: text(ATTESTATION_TYPE.vdxfid) || null,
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
    logoImage: readLogoImage(leaves),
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
  [DERIVED_KEYS.issuerLogoImage]: 'Logo image',
  [DERIVED_KEYS.photo]: 'Photo',
};

// The label of a key wherever a share names it (the request, the Home card, the sent fields): a known
// key by its label, an unknown key as it is.
// An age key names its threshold here ("Over 21"), so an ask or a "Sending also confirms" sentence
// says which age; the field itself shows as "Age" / "21+".
export const shareLabel = key =>
  ownLabel(META_LABELS, key) ||
  (typeof key === 'string' && Object.prototype.hasOwnProperty.call(AGE_OF_KEY, key) ? `Over ${AGE_OF_KEY[key]}` : null) ||
  fieldLabel(key);

// How the share list shows a leaf value: 'type' (the attestation type, as a plain word), 'identity'
// (an i-address, shown by its on-chain name), 'age' (an age leaf, "21+": shownValue) or 'plain'.
export const leafValueKind = leafKey =>
  typeof leafKey === 'string' && Object.prototype.hasOwnProperty.call(AGE_OF_KEY, leafKey)
    ? 'age'
    : leafKey === REAL_HUMAN_KEY
    ? 'fact'
    : leafKey === ATTESTATION_TYPE.vdxfid
    ? 'type'
    : leafKey === IDENTITY_ATTESTATION_RECIPIENT.vdxfid || leafKey === IDENTITY_ATTESTOR.vdxfid || leafKey === 'receiving_identity'
      ? 'identity'
      : 'plain';

// The age leaves (label "Age"): the age each one is about.
const AGE_OF_KEY = {
  [IDENTITY_KEYS.IDENTITY_OVER18.vdxfid]: 18,
  [IDENTITY_KEYS.IDENTITY_OVER21.vdxfid]: 21,
  [IDENTITY_KEYS.IDENTITY_OVER25.vdxfid]: 25,
};

// A signed yes/no value as the wallet shows it (the data itself is not changed). key (optional): the
// leaf key; an age leaf reads "21+" for "true" and "Under 21" for "false" (HumanPass: "Age: 21+").
// The leaves of the identity check read in plain words: the check's answer ("GREEN" -> "Verified";
// another answer is "Not verified"), its dates ("17 Dec 2026"), the document type and the sex.
export const shownValue = (value, key) => {
  const age = typeof key === 'string' && Object.prototype.hasOwnProperty.call(AGE_OF_KEY, key) ? AGE_OF_KEY[key] : null;
  if (age && value === 'true') return `${age}+`;
  if (age && value === 'false') return `Under ${age}`;
  if (typeof value === 'string') {
    const word = checkLeafWord(value, key);
    if (word != null) return word;
  }
  return value === 'true' ? 'Yes' : value === 'false' ? 'No' : value;
};

const DAY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function checkLeafWord(value, key) {
  if (key === STATUS_KEY) return ownLabel(STATUS_WORDS, value.trim().toUpperCase()) ?? 'Not verified';
  if (DATE_KEYS.has(key)) {
    // An ISO time or a date; a number of seconds or milliseconds since 1970.
    const n = /^\d{9,13}$/.test(value.trim()) ? Number(value.trim()) : null;
    const time = n != null ? (n < 1e11 ? n * 1000 : n) : Date.parse(value);
    if (Number.isNaN(time)) return null;
    const d = new Date(time);
    return `${d.getUTCDate()} ${DAY_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  if (key === DOCUMENT_TYPE_KEY) {
    const code = value.trim().toUpperCase();
    return ownLabel(DOCUMENT_TYPE_WORDS, code) ?? (/^[A-Z_]+$/.test(code) ? code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ') : null);
  }
  if (key === GENDER_KEY) return ownLabel(GENDER_WORDS, value.trim().toUpperCase()) ?? null;
  if (COUNTRY_KEYS.has(key) && /^[A-Za-z]{2,3}$/.test(value.trim())) return countryName(value.trim().toUpperCase());
  return null;
}

// The two plain facts of a HumanPass as the sheets show them ("Yes", "21+", "Under 21"), or null for any
// other leaf. Nothing else is shown under them: the sent bytes do not change.
export const plainFactShown = (value, leafKey) => {
  const kind = leafValueKind(leafKey);
  return kind === 'age' || kind === 'fact' ? shownValue(value, leafKey) : null;
};

// A leaf of the identity check whose value has a plain word ("Verified", "17 Dec 2026"), or null.
// The share list shows the word with the exact value sent under it.
export const checkLeafShown = (value, leafKey) => (typeof value === 'string' ? checkLeafWord(value, leafKey) : null);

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

// Card surface (Figma 2078:31530): a diagonal gradient from the signed colour to a darker, cooler
// shade (the Figma card goes from pink to violet). Text is dark or light, whichever reads better
// on the colour. Every step is checked: the text keeps at least MIN_CARD_CONTRAST on the colour
// and on the far end. When the full gradient breaks that, it gets weaker; a colour on which
// neither text colour reads is first made a little darker or lighter.
export const MIN_CARD_CONTRAST = 4.5;
const GRADIENT_SAMPLES = 256; // one per possible 8-bit step along the gradient
const COOL_DARK = '#2B2E5C';
const COOL_LIGHT = '#8B88C8';
const mix = (a, b, t) => {
  const p = parseInt(a.slice(1), 16);
  const q = parseInt(b.slice(1), 16);
  const c = shift => Math.round(((p >> shift) & 255) * (1 - t) + ((q >> shift) & 255) * t);
  return `#${[16, 8, 0].map(s => c(s).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
// A pale card can take a stronger gradient (Figma: pink to violet); a dark card stays close to its colour.
const GRADIENT_STEPS = {dark: [0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0], light: [0.5, 0.4, 0.3, 0.2, 0.1, 0]};

export function cardPalette(colour) {
  let start = isHexColour(colour) ? colour.toUpperCase() : NEUTRAL_CARD_COLOUR;
  const darkInk = contrastRatio(CARD_TEXT_DARK, start) > contrastRatio(CARD_TEXT_LIGHT, start);
  const ink = darkInk ? CARD_TEXT_DARK : CARD_TEXT_LIGHT;
  const reads = c => contrastRatio(ink, c) >= MIN_CARD_CONTRAST;
  // A middle colour on which neither text colour reads: move it away from the text colour.
  for (let k = 0.05; !reads(start) && k <= 1; k += 0.05) start = mix(start, darkInk ? '#FFFFFF' : '#000000', k);
  // The text must read along the whole gradient, not only at its two stops: the gradient renders in
  // sRGB, the same space as mix(), so the points between the stops are sampled with it.
  const readsAll = end => Array.from({length: GRADIENT_SAMPLES + 1}, (_, i) => mix(start, end, i / GRADIENT_SAMPLES)).every(reads);
  const end =
    GRADIENT_STEPS[darkInk ? 'dark' : 'light']
      .map(t => mix(start, darkInk ? COOL_LIGHT : COOL_DARK, t))
      .find(c => reads(c) && readsAll(c)) ?? start;
  return {ink, start, end};
}

// PROVISIONAL: what the QR of an open pass carries. Monkins has not decided between a fixed number
// and a fresh signed code, so this is the one place to swap it. Today: the pass's own number field
// (only the keys below: a field that only has "number" in its label can be a passport or a bank
// number, which a gate must never scan), else the attestation id. Returns {value, field} (field:
// the number field shown under the code, or null) or null when the pass has neither.
const PASS_NUMBER_KEYS = [
  'iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR', // Membership number
  'iHczT8r35abEJpJe21NVXD714YDK9EV38v', // Railcard number
  'iFstmU5ZoLqy3kZAJck4Fzvc7Hg6UGtnot', // Student number
];
export function passQrPayload(card) {
  const usable = (card?.fields || []).filter(f => typeof f.value === 'string' && f.value.trim() !== '');
  const number = PASS_NUMBER_KEYS.map(key => usable.find(f => f.key === key)).find(Boolean);
  if (number) return {value: number.value, field: number};
  if (typeof card?.attestationId === 'string' && card.attestationId) return {value: card.attestationId, field: null};
  return null;
}

// The QR error correction of a pass code, and the side of its symbol in modules (21 for version 1),
// or null when the value does not fit a QR code (too long). The tile keeps 4 modules of white
// around the symbol (the QR quiet zone).
export const PASS_QR_ECL = 'M';
export const PASS_QR_QUIET_MODULES = 4;
export function qrModuleCount(value) {
  if (typeof value !== 'string' || value === '') return null;
  try {
    // The matrix maker of react-native-qrcode-svg, so the count is the one the code draws.
    const genMatrix = require('react-native-qrcode-svg/src/genMatrix').default;
    return genMatrix(value, PASS_QR_ECL).length || null;
  } catch (e) {
    return null;
  }
}
