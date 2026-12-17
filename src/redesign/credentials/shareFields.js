// How the Share Request sheet orders the fields it sends (no React Native imports: unit tested).
// Presentation only: the fields themselves come from sharedFields() in shareResponse.js, which
// builds the response from the same list. Every field shows on the first page or on "All fields".
import {ATTESTATION_ID, ATTESTATION_TYPE, IDENTITY_ATTESTOR} from 'verus-typescript-primitives';
import * as IDENTITY_KEYS from 'verus-typescript-primitives/dist/vdxf/identitydatakeys';
import {DERIVED_KEYS, RECIPIENT_KEY, leafValueKind} from './credentialFormat';

// The most fields the first page shows with their values (decision of 2026-12-15).
export const FIRST_PAGE_MAX = 5;

// "vrsc::identity.passport.idnumber" -> ["passport", "idnumber"], by vdxfid.
const NAME_PARTS = {};
Object.values(IDENTITY_KEYS).forEach(entry => {
  const name = entry?.qualifiedname?.name;
  if (entry?.vdxfid && typeof name === 'string') NAME_PARTS[entry.vdxfid] = name.replace(/^vrsc::identity\./, '').split('.');
});
const partsOf = key => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(NAME_PARTS, key) ? NAME_PARTS[key] : null);
const lastPart = key => partsOf(key)?.slice(-1)[0] ?? null;

// The plain personal attributes a person knows by heart: names, date of birth, document number,
// nationality.
const FIRST_PAGE_WORDS = new Set(['firstname', 'middlename', 'lastname', 'dateofbirth', 'nationality', 'idnumber']);
const isFirstPageAttribute = key => FIRST_PAGE_WORDS.has(lastPart(key)) || partsOf(key)?.join('.') === 'idnumber.value';

// The fields of the first page: the ones the card front shows (a pass shows its first four fields,
// CredentialCard.js) and the plain personal attributes, in the order they are sent, at most
// FIRST_PAGE_MAX. Text fields only: a picture or other data shows on "All fields".
export function firstPageFields(sentFields, card, max = FIRST_PAGE_MAX) {
  // The front's fields one by one: a key the front shows once matches one leaf, the first of that key.
  // A later leaf of the same key is no front field (it stays on "All fields").
  const frontLeft = {};
  if (card?.kind === 'pass') (card.fields || []).slice(0, 4).forEach(f => (frontLeft[f.key] = (frontLeft[f.key] || 0) + 1));
  const onFront = leafKey => {
    if (!Object.prototype.hasOwnProperty.call(frontLeft, leafKey) || frontLeft[leafKey] < 1) return false;
    frontLeft[leafKey] -= 1;
    return true;
  };
  return (sentFields || [])
    .filter(f => f.bytes === undefined && f.leafKey && (onFront(f.leafKey) || isFirstPageAttribute(f.leafKey)))
    .slice(0, max);
}

// Groups of "All fields".
const PERSONAL_WORDS = new Set(['firstname', 'middlename', 'lastname', 'dateofbirth', 'nationality', 'gender', 'height', 'eyecolor', 'ethnicity', 'weight', 'email', 'phonenumber', 'face']);
const PLACE_OF_BIRTH = 'iGmZifMfogBC8y8TKSvmUebuXjdBJJtMnS';
const isPersonal = key => {
  if (key === PLACE_OF_BIRTH || key === DERIVED_KEYS.photo) return true;
  const parts = partsOf(key);
  if (!parts || parts[0] === 'account' || parts[0] === 'verification') return false;
  // email.isdeliverable and the other checks of an address are about the check, not the person.
  if (parts[0] === 'email' && parts.length > 1) return false;
  return PERSONAL_WORDS.has(parts[parts.length - 1]) || parts[0] === 'homeaddress' || parts.includes('address');
};
// The long IDs and the type: last of all.
const IDS_AND_TYPE = [ATTESTATION_TYPE.vdxfid, ATTESTATION_ID.vdxfid, IDENTITY_ATTESTOR.vdxfid, RECIPIENT_KEY, 'receiving_identity'];
const TECHNICAL = new Set([
  ...IDS_AND_TYPE,
  DERIVED_KEYS.templateId,
  DERIVED_KEYS.passKind,
  DERIVED_KEYS.cardColour,
  DERIVED_KEYS.issuerLogo,
  DERIVED_KEYS.issuerLogoImage,
  DERIVED_KEYS.issuerName,
]);
const isTechnical = key => !key || TECHNICAL.has(key) || ['account', 'verification'].includes(partsOf(key)?.[0]) || (partsOf(key)?.[0] === 'email' && partsOf(key).length > 1);

// The row under "Technical data" when every sent field carries its own salt (sentLeavesCarrySalts in
// shareResponse.js). Not a field: it is not counted.
export const SALT_NOTE = 'Each field also carries a random salt';

// The row under "Technical data" when fields of the answer carry key data from the issuer
// (sentLeavesKeyData in shareResponse.js): the number of those fields, and a second line with the
// kinds present, in this order. The key values are not shown. Not a field: it is not counted.
const KEY_KIND_WORDS = [
  ['vdxfKey', 'Key'],
  ['epk', 'Public key'],
  ['ivk', 'Viewing key'],
  ['ssk', 'Secret key'],
];
export function keyDataNote({count, kinds} = {}) {
  if (!count) return null;
  const present = new Set(kinds || []);
  return {
    title: count === 1 ? '1 field also carries key data from the issuer' : `${count} fields also carry key data from the issuer`,
    kinds: KEY_KIND_WORDS.filter(([kind]) => present.has(kind))
      .map(([, word]) => word)
      .join(', '),
  };
}

// Every sent field in exactly one group: personal data, the document, technical data (the long IDs
// and the type at the end). Empty groups are left out. Within a group the fields keep their order.
// saltNote: the sent fields carry salts; "Technical data" then ends with SALT_NOTE as `note` (the
// group shows for the note alone when it has no field). keyNote: keyDataNote(); "Technical data"
// then ends with it as `keyNote`, after the salt row.
export function groupSentFields(sentFields, {saltNote = false, keyNote = null} = {}) {
  const personal = [];
  const document = [];
  const technical = [];
  for (const f of sentFields || []) {
    if (isTechnical(f.leafKey)) technical.push(f);
    else if (isPersonal(f.leafKey)) personal.push(f);
    else document.push(f);
  }
  const idRank = f => IDS_AND_TYPE.indexOf(f.leafKey);
  const technicalOrdered = [...technical.filter(f => idRank(f) < 0), ...technical.filter(f => idRank(f) >= 0).sort((a, b) => idRank(a) - idRank(b))];
  return [
    {title: 'Personal data', fields: personal},
    {title: 'Document', fields: document},
    {title: 'Technical data', fields: technicalOrdered, ...(saltNote ? {note: SALT_NOTE} : null), ...(keyNote ? {keyNote} : null)},
  ].filter(g => g.fields.length > 0 || g.note || g.keyNote);
}

// The fields of an open credential card in the same groups ({title, fields}): personal data, the
// document, technical data last. One group comes back without a title (the card then shows no
// headings, as before).
export function cardFieldGroups(fields) {
  const groups = groupSentFields((fields || []).map(f => ({...f, leafKey: f.key}))).map(g => ({title: g.title, fields: g.fields}));
  return groups.length > 1 ? groups : [{title: null, fields: fields || []}];
}

// What happens after Send, from the request's real response address (describeDestination).
export function nextStepLine(destination) {
  if (destination?.kind === 'post') return `ValuMe sends it to ${destination.host}.`;
  if (destination?.kind === 'redirect') return `Then ValuMe opens ${destination.host} to finish.`;
  return 'ValuMe only signs. Nothing is sent.';
}

// "1 field", "20 fields".
export const fieldsWord = n => `${n} ${n === 1 ? 'field' : 'fields'}`;

// What a request asks, after "Request: " in the first page heading (Figma "Share Request", Max
// 2026-12-17). An ask of only plain facts with an age among them (a HumanPass "over 21") is a "Proof
// of age"; else the name of the credential that answers; else the size of the ask. The request data
// has no title of its own (checked on 2026-12-15), so the wallet names it.
const isAgeFact = key => leafValueKind(key) === 'age';
const isPlainFact = key => isAgeFact(key) || leafValueKind(key) === 'fact';
export function requestTopic(ask, itemName = null) {
  const asked = ask?.partial ? ask.requested ?? [] : [];
  if (asked.length > 0 && asked.some(isAgeFact) && asked.every(isPlainFact)) return 'Proof of age';
  if (itemName) return itemName;
  return ask?.partial ? fieldsWord(asked.length) : 'A credential or pass';
}

// The asked rows of the first page in the order the person reads them: an age first (it names the
// request, "Proof of age"), then the rest in the order they are sent. Presentation only: the
// response is built from sharedFields() as before.
export const orderAskedFields = fields => [...fields.filter(f => isAgeFact(f.leafKey)), ...fields.filter(f => !isAgeFact(f.leafKey))];

// The line of the result sheet (Figma "Attributes shared"): "3 attributes have been shared with:".
export const sharedWithLine = n => `${n} ${n === 1 ? 'attribute has' : 'attributes have'} been shared with:`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The time of the block of the request signature (seconds), in the phone's time zone:
// "15 Dec 2026, 12:40". null when the wallet does not know it.
export function signedAtText(sigtime) {
  if (typeof sigtime !== 'number' || !Number.isFinite(sigtime) || sigtime <= 0) return null;
  const d = new Date(sigtime * 1000);
  const two = n => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}
