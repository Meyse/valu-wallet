// The items of a data packet (types/signData.js, types/readData.js) as plain values: what each one says, whether a person
// can read it, and the exact bytes that the signature covers. No React, no network.
import createHash from 'create-hash';
import {DataDescriptor} from 'verus-typescript-primitives';
import {exactParts, markedText, prettyJson, previewOf, textOfBytes, textRisk} from './exactText';

const signedBytes = item => {
  const {getSignableObjectBuffer} = require('../../utils/deeplink/dataPacket/signDataPacket');
  return getSignableObjectBuffer(item);
};

export const countOf = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Why the item is opened first, for its page.
const RISK = {
  unreadable: 'Valu Wallet cannot show what this data means. Sign it only if you trust the requester and know what it is.',
  hidden: 'This text has hidden characters. They can make a text look different from what you sign. Each one shows here as a mark such as [U+202E].',
  gaps: 'This text has large empty places. Scroll to the end before you sign.',
  long: 'This is a long text. Read it to the end before you sign.',
  empty: 'This text is empty.',
  extra: 'The name or type of this item has hidden characters. Each one shows here as a mark such as [U+202E].',
};
// The same for data that the user only reads.
const READ_RISK = {
  unreadable: 'Valu Wallet cannot show what this data means.',
  hidden: 'This text has hidden characters. They can make a text look different from what it is. Each one shows here as a mark such as [U+202E].',
  gaps: 'This text has large empty places. Scroll to the end to see all of it.',
  long: 'This is a long text. Scroll to the end to see all of it.',
  empty: RISK.empty,
  extra: RISK.extra,
};

// The other parts of a descriptor that the signature covers too.
function extrasOf(d) {
  const hex = v => (v?.length ? v.toString('hex') : null);
  return [
    {label: 'Version and flags', value: `${d.version.toString()}, ${d.flags.toString()}`},
    {label: 'Name', value: d.label},
    {label: 'Type', value: d.mimeType},
    {label: 'Data key', value: d.hasNonzeroVDXFKey() ? d.vdxfKey : null},
    {label: 'Salt', value: hex(d.salt)},
    {label: 'Encryption key', value: hex(d.epk)},
    {label: 'Viewing key', value: hex(d.ivk)},
    {label: 'Data password', value: hex(d.ssk)},
  ].filter(r => r.value).map(r => ({label: r.label, value: markedText(r.value), hidden: exactParts(r.value).some(p => p.mark)}));
}

// What the library can read in data that is no plain text (it refuses what it cannot give back byte for
// byte). A help for the reader; the item stays "unreadable".
function decodedOf(d) {
  try {
    return JSON.stringify(d.toJson(), null, 2);
  } catch (e) {
    return null;
  }
}

function describe(item, key, name, words) {
  const descriptor = item instanceof DataDescriptor ? item : null;
  const bytes = signedBytes(item);
  const text = !descriptor ? item : descriptor.hasEncryptedData() ? null : textOfBytes(Buffer.from(descriptor.objectdata));
  const readable = text != null;
  const json = readable ? prettyJson(text) : null;
  const extras = descriptor ? extrasOf(descriptor) : [];
  // The text as it came, and the JSON as it shows (without the indents that the wallet adds).
  const risk = !readable ? 'unreadable' : textRisk(text) ?? (json ? textRisk(json.replace(/^ +/gm, '')) : null) ?? (extras.some(r => r.hidden) ? 'extra' : null);
  const type = readable ? null : descriptor.mimeType && !descriptor.hasEncryptedData() ? 'File' : 'Unreadable data';
  return {
    key,
    title: type ?? (json ? 'JSON data' : name),
    text: json ?? text,
    // The wallet moved the spaces and line breaks of the JSON to make it easy to read.
    respaced: json != null && json !== text,
    summary: !readable ? 'Valu Wallet cannot show it' : json ? countOf(json.split('\n').length, 'line') : risk === 'empty' ? 'Empty text' : previewOf(text),
    // The row on the first page says all of it: a short plain text, and no descriptor around it. If not, the user opens the item before anything is signed
    // (the old screens ask for a check on every item).
    whole: risk == null && !json && !descriptor && previewOf(text) === text,
    // It can mislead, or the wallet cannot show it: this one opens first, with a warning.
    checkFirst: risk != null,
    warning: risk ? words[risk] : null,
    extras,
    decoded: readable ? null : decodedOf(descriptor),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    hex: bytes.toString('hex'),
  };
}

// Statements first, then the data, as the mock-up. Two items of one kind get a number.
// signed: false when the user only reads them.
export function itemsOf(packet, {signed = true} = {}) {
  const words = signed ? RISK : READ_RISK;
  const items = [
    ...(packet.statements || []).map((item, i) => describe(item, `statement-${i}`, 'Statement', words)),
    ...packet.signableObjects.map((item, i) => describe(item, `data-${i}`, typeof item === 'string' ? 'Message' : 'Text', words)),
  ];
  const all = items.map(i => i.title);
  return items.map((item, i) => (all.filter(t => t === item.title).length > 1 ? {...item, title: `${item.title} ${all.slice(0, i + 1).filter(t => t === item.title).length}`} : item));
}

// True while the request still holds exactly the bytes that the pages showed.
export function sameItems(packet, items) {
  const now = [...(packet.statements || []), ...packet.signableObjects].map(item => signedBytes(item).toString('hex'));
  return now.length === items.length && now.every((hex, i) => hex === items[i].hex);
}
