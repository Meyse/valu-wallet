/* eslint-disable no-bitwise */
// Every change an identity update makes, in plain words, for ../types/changeId.js. No network, no React.
// The control fields are compared between the ID as it is on the chain and the ID in the bytes of the
// transaction that gets signed. A difference this file has no words for shows as "Other change".
// The content comes from the request: in the transaction it can be encrypted already.
// What is high risk comes from the old screen (classifyChanges.js, buildIdentityStateChange.js).
import BigNumber from 'bignumber.js';
import {ContentMultiMapRemove, ContentMultiMapRemoveKey, DATA_TYPE_DEFINEDKEY, DataStringKey, fromBase58Check, IDENTITY_CREDENTIAL, Identity} from 'verus-typescript-primitives';
import {buildIdentityStateChange} from '../../../containers/DeepLink/IdentityUpdateRequestInfo/utils/buildIdentityStateChange';
import {classifyChanges} from '../../../containers/DeepLink/IdentityUpdateRequestInfo/utils/classifyChanges';
import {buildContentMultiMapRemoveUi, normalizeContentMultiMapValues} from '../../../containers/DeepLink/IdentityUpdateRequestInfo/utils/contentMultiMapRemoveUi';
import {splitContentMultiMapUpdates} from '../../../containers/DeepLink/IdentityUpdateRequestInfo/utils/contentMultiMapUpdates';
import {
  VERUSID_AUTH_INFO,
  VERUSID_CMM_DATA,
  VERUSID_CMM_INFO,
  VERUSID_PRIMARY_ADDRESS,
  VERUSID_PRIVATE_ADDRESS,
  VERUSID_PRIVATE_INFO,
  VERUSID_RECOVERY_AUTH,
  VERUSID_REVOCATION_AUTH,
} from '../../../utils/constants/verusidObjectData';
import {buildContentReview} from '../../../utils/identityUpdate/contentReview';
import {identityToDisplayJson} from '../../../utils/identityUpdate/identityDisplay';
import {capitalizeString} from '../../../utils/stringUtils';
import {getVDXFKeyLabel} from '../../../utils/vdxf/vdxfTypeLabels';

const LOCKED = 2;
const REVOKED = 0x8000;
// An unlock waits for the delay and for the time the transaction may take (the library's default).
const EXPIRY_WINDOW = 20;
const TRUST = 'Continue only if you know and trust this ID.';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const entries = n => (n ? plural(n, 'entry', 'entries') : 'empty');
const nowNew = (now, next) => `Now: ${now}\nNew: ${next}`;
const short = text => (text.length > 24 ? `${text.slice(0, 10)}…${text.slice(-8)}` : text);
// A name that somebody else chose: control and direction characters show as codes.
const visible = text => String(text).replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`); // eslint-disable-line no-control-regex

// "about 3 hours"
export function timeOf(blocks, secondsPerBlock) {
  const seconds = Math.max(0, blocks) * (secondsPerBlock || 60);
  const [unit, size] = seconds >= 172800 ? ['day', 86400] : seconds >= 7200 ? ['hour', 3600] : ['minute', 60];
  return `about ${plural(Math.max(1, Math.round(seconds / size)), unit)}`;
}

// ---- Control: who can use, stop and recover the ID, and its lock ---------------------------------

function authorityChange({kind, now, next, self, nameOf}) {
  const recovery = kind === 'recovery';
  const label = recovery ? 'Recovery ID' : 'Revocation ID';
  const risk = recovery
    ? next === self.address
      ? `Only the keys of ${self.name} can then recover it. If you lose them, nobody can help.`
      : `${nameOf(next)} can then take control of ${self.name}. ${TRUST}`
    : next === self.address
      ? `Only the keys of ${self.name} can then stop it. If somebody steals them, no other ID can help.`
      : `${nameOf(next)} can then stop ${self.name} from working. ${TRUST}`;
  return {
    id: kind,
    icon: recovery ? 'rowRefresh' : 'rowWarning',
    label,
    now: nameOf(now),
    next: nameOf(next),
    question: recovery ? 'Change who can recover your ID?' : 'Change who can stop your ID?',
    risk,
    rows: [
      {label: `${label} now`, value: nameOf(now), sub: now},
      {label: `New ${recovery ? 'recovery' : 'revocation'} ID`, value: nameOf(next), sub: next},
    ],
  };
}

function addressChanges({current, updated, wallet, self, height}) {
  const before = current.primaryAddresses.map(a => a.toAddress());
  const after = updated.primaryAddresses.map(a => a.toAddress());
  const minBefore = current.minSigs.toNumber();
  const minAfter = updated.minSigs.toNumber();
  const mine = after.filter(a => wallet.includes(a)).length;
  const others = after.length - mine;
  // Two separate facts: can this wallet still sign alone, and can the others sign without it.
  // A revoked or locked ID cannot spend now, whoever has its keys.
  const locked = updated.isLocked() || updated.unlockAfter.toNumber() > height;
  const without = id => (locked ? `Other addresses can then use ${id} without you, and spend from it when it is not locked.` : `Other addresses can then use ${id} and spend from it without you.`);
  const control = updated.isRevoked()
    ? `The new addresses do nothing while ${self.name} is revoked. They count only after a recovery.`
    : mine < minAfter
      ? `This profile can then no longer use ${self.name}${mine ? ' alone' : ''}. ${others >= minAfter ? without('it') : 'It also needs signatures from other addresses.'}`
      : others >= minAfter
        ? without(self.name)
        : others
          ? `Other addresses can then sign for ${self.name} together with you.`
          : `Only the addresses in this profile can then use ${self.name}.`;
  const where = a => (wallet.includes(a) ? 'In this profile' : 'Not in this profile');
  const out = [];
  if (before.join() !== after.join()) {
    const added = after.filter(a => !before.includes(a));
    const removed = before.filter(a => !after.includes(a));
    const words = [added.length ? `${added.length} added` : null, removed.length ? `${removed.length} removed` : null].filter(Boolean).join(', ') || 'another order';
    out.push({
      id: 'primary',
      icon: 'rowKey',
      label: 'Primary addresses',
      now: plural(before.length, 'address', 'addresses'),
      next: `${plural(after.length, 'address', 'addresses')} (${words})`,
      question: 'Change who controls your ID?',
      risk: control,
      rows: [
        ...after.map((a, i) => ({label: `New address ${i + 1}`, value: a, sub: `${before.includes(a) ? 'As now' : 'Added'}. ${where(a)}.`})),
        ...before.map((a, i) => ({label: `Address ${i + 1} now`, value: a, sub: `${after.includes(a) ? 'Stays' : 'Removed'}. ${where(a)}.`})),
      ],
      notes: ['The primary addresses sign for this ID and spend from it.'],
    });
  }
  if (minBefore !== minAfter) {
    out.push({
      id: 'signatures',
      icon: 'rowPencil',
      label: 'Signatures needed',
      now: `${minBefore} of ${before.length}`,
      next: `${minAfter} of ${after.length}`,
      question: 'Change how many signatures your ID needs?',
      risk: `${minAfter} of ${plural(after.length, 'address', 'addresses')} must then sign for ${self.name}.${minAfter < minBefore ? ' Fewer signatures protect it.' : ''} ${control}`,
    });
  }
  return out;
}

function privateChange({current, updated, self}) {
  const list = id => (id.privateAddresses || []).map(a => a.toAddressString());
  const [before, after] = [list(current), list(updated)];
  if (before.join() === after.join()) return [];
  const words = all => (all.length ? all.map(short).join(', ') : 'none');
  return [{
    id: 'private',
    icon: 'rowEye',
    label: 'Private address',
    now: words(before),
    next: words(after),
    question: after.length ? 'Change the private address of your ID?' : 'Remove the private address of your ID?',
    risk: after.length ? `Private payments to ${self.name} then go to the new address. Continue only if it is yours.` : `${self.name} can then not receive private payments.`,
    rows: [
      ...(before.length ? before : ['None']).map((a, i) => ({label: `Private address now${i ? ` (${i + 1})` : ''}`, value: a})),
      ...(after.length ? after : ['None']).map((a, i) => ({label: `New private address${i ? ` (${i + 1})` : ''}`, value: a})),
    ],
  }];
}

const lockWords = (flags, timelock, height, blockSeconds) =>
  flags & LOCKED
    ? `locked, an unlock takes ${timeOf(timelock + EXPIRY_WINDOW, blockSeconds)}`
    : timelock > height
      ? `locked until block ${timelock}, ${timeOf(timelock - height, blockSeconds)} from now`
      : 'not locked';

function stateChanges({currentJson, updatedJson, height, blockSeconds, self, nameOf}) {
  const state = buildIdentityStateChange({currentIdentity: currentJson, updatedIdentity: updatedJson, chainHeight: height, secondsPerBlock: blockSeconds});
  if (!state) return [];
  const [oldFlags, flags] = [Number(currentJson.flags ?? 0), Number(updatedJson.flags ?? 0)];
  const [oldLock, lock] = [Number(currentJson.timelock ?? 0), Number(updatedJson.timelock ?? 0)];
  const stillLocked = !!(flags & LOCKED) || lock > height;
  const technical = [
    {label: 'Flags now', value: state.before.flags},
    {label: 'New flags', value: state.after.flags},
    {label: 'Timelock now', value: state.before.timelock},
    {label: 'New timelock', value: state.after.timelock},
  ];
  const [wasRevoked, revoked] = [!!(oldFlags & REVOKED), !!(flags & REVOKED)];
  const out = [];
  if (wasRevoked !== revoked) {
    out.push({
      id: 'revoked',
      icon: revoked ? 'rowWarning' : 'rowRefresh',
      label: revoked ? 'Revoke this ID' : 'Recover this ID',
      now: revoked ? 'works' : 'revoked',
      next: revoked ? 'revoked' : 'works again',
      question: revoked ? 'Revoke your ID?' : 'Recover your ID?',
      risk: revoked
        ? `${self.name} then stops working. It cannot sign or spend. Only its recovery ID, ${nameOf(updatedJson.recoveryauthority)}, can bring it back.`
        : `${self.name} then works again, for everybody who has its primary addresses.${stillLocked ? ' Its money stays locked.' : ''}`,
      rows: technical,
    });
  }
  if ((oldFlags & LOCKED) !== (flags & LOCKED) || oldLock !== lock) {
    const locked = !!(flags & LOCKED);
    const counting = !locked && lock > height;
    out.push({
      id: 'timelock',
      icon: 'rowClock',
      label: 'Time lock',
      now: lockWords(oldFlags, oldLock, height, blockSeconds),
      next: lockWords(flags, lock, height, blockSeconds),
      question: locked ? 'Lock the money on your ID?' : counting ? 'Change when your ID unlocks?' : 'Remove the time lock?',
      // A revoked ID cannot spend, whatever its lock says.
      risk: revoked
        ? `The time lock changes, but the ID stays revoked: nobody can spend from ${self.name} until its recovery ID brings it back.`
        : locked
        ? `Nobody can spend from ${self.name} until it is unlocked and ${timeOf(lock + EXPIRY_WINDOW, blockSeconds)} have passed.`
        : counting
          ? `The money on ${self.name} can be spent after block ${lock}, ${timeOf(lock - height, blockSeconds)} from now. Whoever has its keys can spend it then.`
          : `The money on ${self.name} can then be spent at once, by whoever has its keys.`,
      rows: technical,
      notes: ['A lock stops spending from this ID on this network. The ID can still sign and change.'],
    });
  }
  if ((oldFlags ^ flags) & ~(LOCKED | REVOKED)) out.push(otherChange({id: 'flags', now: state.before.flags, next: state.after.flags}));
  return out;
}

// ---- Content -------------------------------------------------------------------------------------

// Plain words for two known keys with a technical name.
const PLAIN_KEYS = {[DataStringKey.vdxfid]: 'Text', [DATA_TYPE_DEFINEDKEY.vdxfid]: 'Names of content'};
// The words are what the request asks. What is left after it is known only on the network.
const PUBLIC_NOTE = 'Everybody can read this on the network, also after it is removed.';

// The readable fields of one value (contentReview.js), as rows. No field is left out.
function contentRows(value, {isUpload = false, prefix = ''} = {}) {
  const label = isUpload ? 'Upload' : 'Content';
  const {fields, warnings} = buildContentReview(value, {isUpload, label});
  return {
    rows: fields.map(f => {
      const path = f.path ? f.path.split(' › ') : [];
      if (path[0] === label) path.shift();
      return {label: `${prefix}${[...path, f.label].join(' › ')}`, value: f.value};
    }),
    notes: warnings,
  };
}

function valuesOf(values, options = {}) {
  const parts = values.map((value, i) => contentRows(value, {...options, prefix: values.length > 1 ? `${i + 1}. ` : ''}));
  return {rows: parts.flatMap(p => p.rows), notes: [...new Set(parts.flatMap(p => p.notes))]};
}

// A value under the removal key as JSON, also when the request has it as bytes. The network reads the
// first object and ignores what follows, so this does too.
const removeValuesOf = details =>
  details.identity.containsContentMultiMap() ? [...(details.identity.contentMultiMap.kvContent.getByAddress(ContentMultiMapRemoveKey.vdxfid) ?? [])] : [];
const REMOVAL_HASH = fromBase58Check(ContentMultiMapRemoveKey.vdxfid).hash;
export function removalIn(given) {
  let value = given;
  if (!Buffer.isBuffer(value)) {
    try {
      const json = value.toJson();
      if (typeof json !== 'string') return json;
      value = Buffer.from(json, 'hex');
    } catch (e) {
      value = value.toBuffer();
    }
  }
  if (!value.subarray(0, 20).equals(REMOVAL_HASH)) return null;
  try {
    // After the key: a version and a length, one byte each for a removal (54 bytes at most).
    if (value[20] !== 1 || value[21] > 54 || value.length < 22 + value[21]) return null;
    const removal = new ContentMultiMapRemove();
    removal.fromBuffer(value.subarray(22, 22 + value[21]));
    return {[ContentMultiMapRemoveKey.vdxfid]: removal.toJson()};
  } catch (e) {
    return null;
  }
}

function contentChanges({details, content, keyNames, self}) {
  const requested = identityToDisplayJson(details.identity).contentmultimap || {};
  const uploads = new Map(details.containsSignData() ? [...details.signDataMap.entries()].map(([key, upload]) => [key.toIAddress(), upload]) : []);
  const labelOf = key => {
    const known = getVDXFKeyLabel(key, true);
    return PLAIN_KEYS[key] ?? visible(known ? capitalizeString(known) : keyNames[key]?.label ?? 'Unknown content');
  };
  const count = key => normalizeContentMultiMapValues(content[key]).length;
  const keyRow = key => ({label: 'Content key', value: key});
  const removeUpdates = normalizeContentMultiMapValues(requested[ContentMultiMapRemoveKey.vdxfid]);
  const {removeEntries} = splitContentMultiMapUpdates(ContentMultiMapRemoveKey.vdxfid, removeValuesOf(details).map(removalIn));
  const added = [...new Set([...Object.keys(requested), ...uploads.keys()])].filter(key => key !== ContentMultiMapRemoveKey.vdxfid);
  const out = [];
  // "Remove all under a key" next to new values under it: one row, "replaced".
  const replaced = new Map();

  for (const {removeMeta, index} of removeEntries) {
    const ui = buildContentMultiMapRemoveUi({removeMeta, fallbackKey: null, currentContentMultiMap: content, getKeyLabel: labelOf, definedKeyVdxfId: DATA_TYPE_DEFINEDKEY.vdxfid});
    const raw = valuesOf([removeUpdates[index]]);
    const key = removeMeta.entryKey;
    const rows = [
      ...(key ? [keyRow(key)] : []),
      ...(removeMeta.valueHash ? [{label: 'Only values with this hash', value: removeMeta.valueHash}] : []),
      ...raw.rows,
    ];
    const notes = ['Older versions stay public on the network.', ...(ui.metadataNote ? ['Apps use this content to name other content of this ID.'] : []), ...raw.notes];
    // Only next to a row for the same key, which then shows both. Not for credentials: the new ones go
    // under another, encrypted key.
    if (removeMeta.action === 3 && key !== IDENTITY_CREDENTIAL.vdxfid && added.includes(key) && (normalizeContentMultiMapValues(requested[key]).length || uploads.has(key)) && !replaced.has(key)) {
      replaced.set(key, {rows: rows.map(r => ({...r, label: `Removes: ${r.label}`})), notes});
      continue;
    }
    const all = removeMeta.action === 4;
    out.push({
      id: `remove:${index}`,
      icon: 'rowDocument',
      label: all ? 'All content of this ID' : `Remove: ${labelOf(key)}`,
      now: entries(ui.currentValueCount),
      next: removeMeta.action >= 3 ? 'remove all' : removeMeta.action === 2 ? 'remove entries that match' : 'remove one entry that matches',
      clears: all,
      question: 'Remove all content of your ID?',
      risk: `Apps can then no longer see the content of ${self.name}, such as a profile or credentials.`,
      rows,
      notes,
    });
  }
  // Under the removal key, and not a removal this app can read.
  const recognized = new Set(removeEntries.map(e => e.index));
  const strange = removeUpdates.filter((_, i) => !recognized.has(i));
  if (strange.length) {
    const raw = valuesOf(strange);
    out.push(otherChange({id: 'removal', now: 'not known', next: entries(strange.length), risk: `This can remove content of ${self.name}, also all of it. ${UNKNOWN_RISK}`, rows: [keyRow(ContentMultiMapRemoveKey.vdxfid), ...raw.rows], notes: [PUBLIC_NOTE, ...raw.notes]}));
  }
  if (uploads.has(ContentMultiMapRemoveKey.vdxfid)) {
    const upload = uploads.get(ContentMultiMapRemoveKey.vdxfid);
    const raw = contentRows(upload, {isUpload: true});
    out.push(otherChange({id: 'removal-upload', now: 'not known', next: `1 upload, ${upload.encryptToAddress ? 'encrypted' : 'public'}`, rows: [keyRow(ContentMultiMapRemoveKey.vdxfid), ...raw.rows], notes: raw.notes}));
  }

  for (const key of added) {
    const swap = replaced.get(key);
    const say = words => (swap ? `remove all, add ${words}` : count(key) ? `${words} added` : words);
    const values = normalizeContentMultiMapValues(requested[key]);
    const extra = swap ? ['The removal can also take away what this request adds.', ...swap.notes] : [];
    if (values.length) {
      const secret = key === IDENTITY_CREDENTIAL.vdxfid;
      const {rows, notes} = valuesOf(values);
      out.push({
        id: `add:${key}`,
        icon: secret ? 'rowKey' : 'rowDocument',
        tone: secret ? 'key' : 'action',
        label: secret ? 'Credentials' : labelOf(key),
        // The credentials on the ID are encrypted, also their number.
        now: secret && !count(key) ? 'the ones you have' : entries(count(key)),
        next: secret ? `${plural(values.length, 'credential')} added, encrypted` : say(entries(values.length)),
        rows: [keyRow(key), ...rows, ...(swap?.rows ?? [])],
        notes: [secret ? 'Valu Wallet encrypts this before it goes on your ID. Only you can read it there.' : PUBLIC_NOTE, ...notes, ...extra],
      });
    }
    if (uploads.has(key)) {
      const upload = uploads.get(key);
      const to = upload.encryptToAddress?.toAddressString();
      const {rows, notes} = contentRows(upload, {isUpload: true});
      out.push({
        id: `upload:${key}`,
        icon: 'rowDocument',
        label: values.length ? `${labelOf(key)} (upload)` : labelOf(key),
        now: entries(count(key)),
        next: `${say('1 upload')}, ${to ? 'encrypted' : 'public'}`,
        rows: [keyRow(key), ...rows, ...(values.length ? [] : swap?.rows ?? [])],
        notes: [to ? 'Only the owner of the encryption address can read this.' : PUBLIC_NOTE, ...notes, ...extra],
      });
    }
  }
  // The keys whose content has a row: the number of values in it, and if an upload adds its own.
  const shown = new Map();
  for (const key of new Set([...Object.keys(requested), ...uploads.keys()])) {
    const size = normalizeContentMultiMapValues(requested[key]).length;
    if (size || uploads.has(key)) shown.set(key, {size, upload: uploads.has(key)});
  }
  return {rows: out, shown};
}

// ---- What this file has no words for -------------------------------------------------------------

const UNKNOWN_RISK = 'Valu Wallet cannot say what one of these changes does. Continue only if you know it.';
function otherChange({id, now, next, rows, notes = [], risk = UNKNOWN_RISK}) {
  return {
    id: `other:${id}`,
    icon: 'rowWarning',
    other: true,
    label: 'Other change',
    now: short(now),
    next: short(next),
    question: 'Make a change Valu Wallet does not know?',
    risk,
    rows: [{label: 'What changes', value: id}, ...(rows ?? [{label: 'Now', value: now}, {label: 'New', value: next}])],
    notes,
  };
}

const KNOWN_FIELDS = new Set(['flags', 'timelock', 'primaryaddresses', 'minimumsignatures', 'recoveryauthority', 'revocationauthority', 'privateaddress', 'contentmultimap']);

function otherChanges({current, updated, currentJson, updatedJson, shown}) {
  const out = [];
  const raw = value => (value === undefined ? 'none' : typeof value === 'string' ? value : JSON.stringify(value));
  for (const field of new Set([...Object.keys(currentJson), ...Object.keys(updatedJson)])) {
    if (!KNOWN_FIELDS.has(field) && raw(currentJson[field]) !== raw(updatedJson[field])) out.push(otherChange({id: field, now: raw(currentJson[field]), next: raw(updatedJson[field])}));
  }
  // The bytes, with every field that was compared above made equal.
  const rest = id => {
    const copy = new Identity();
    copy.fromBuffer(id.toBuffer());
    copy.clearContentMultiMap();
    for (const field of ['version', 'flags', 'unlockAfter', 'primaryAddresses', 'minSigs', 'recoveryAuthority', 'revocationAuthority', 'privateAddresses', 'contentMap', 'systemId']) copy[field] = current[field];
    return copy.toBuffer().toString('hex');
  };
  const [before, after] = [rest(current), rest(updated)];
  if (before !== after) out.push(otherChange({id: 'ID data', now: before, next: after}));
  // Content in the transaction that has no row of its own.
  for (const [key, values] of updated.contentMultiMap.kvContent.entries()) {
    const row = shown.get(key.toIAddress());
    if (row && (row.upload ? values.length > row.size : values.length === row.size)) continue;
    const {rows, notes} = valuesOf([...values]);
    out.push(otherChange({id: `content ${key.toIAddress()}`, now: 'not known', next: entries(values.length), rows: [{label: 'Content key', value: key.toIAddress()}, ...rows], notes}));
  }
  return out;
}

// ---- All of them ---------------------------------------------------------------------------------

// The old classification, by its own keys. A state change and a new number of signatures are always
// high risk there; so is, here, a change without a known meaning.
function isHighRisk(change) {
  const old = {
    recovery: [VERUSID_AUTH_INFO, VERUSID_RECOVERY_AUTH.key],
    revocation: [VERUSID_AUTH_INFO, VERUSID_REVOCATION_AUTH.key],
    primary: [VERUSID_AUTH_INFO, `${VERUSID_PRIMARY_ADDRESS.key}:0`],
    signatures: [VERUSID_AUTH_INFO, 'minimumsignatures', true],
    private: [VERUSID_PRIVATE_INFO, VERUSID_PRIVATE_ADDRESS.key],
    revoked: [VERUSID_AUTH_INFO, 'identity-state', true],
    timelock: [VERUSID_AUTH_INFO, 'identity-state', true],
  }[change.id] ?? [VERUSID_CMM_INFO, `${VERUSID_CMM_DATA.key}:${change.id}`, change.clears === true || change.other === true];
  const [group, key, highRisk = false] = old;
  return classifyChanges({[group.key]: {[key]: {data: change.next, highRisk}}}).highRiskChanges.length > 0;
}

// current, updated: Identity objects (on the chain; in the transaction). details: the request.
// content: all content of the ID now. names: {i-address: name}. keyNames: {content key: {label}}.
// encryptedKey: the content key that the encrypted credentials go under, or null. wallet: the addresses of this wallet.
// Returns [{id, icon, tone, label, now, next, value, high, question, risk, rows, notes}].
export function identityChanges({current, updated, details, content, names, keyNames, encryptedKey, wallet, height, blockSeconds, name}) {
  const [currentJson, updatedJson] = [identityToDisplayJson(current), identityToDisplayJson(updated)];
  const nameOf = address => visible(names[address] ?? address);
  const self = {address: current.getIdentityAddress(), name};
  const contents = contentChanges({details, content: content || {}, keyNames: keyNames || {}, self});
  // The credentials have a row under their own key.
  const shown = new Map(contents.shown);
  if (encryptedKey && shown.has(IDENTITY_CREDENTIAL.vdxfid)) {
    shown.set(encryptedKey, shown.get(IDENTITY_CREDENTIAL.vdxfid));
    shown.delete(IDENTITY_CREDENTIAL.vdxfid);
  }
  // And the other way round: what has a row is in the transaction.
  for (const [key, {size, upload}] of shown) {
    const sent = updated.contentMultiMap.kvContent.getByAddress(key)?.length ?? 0;
    if (upload ? sent <= size : sent !== size) throw new Error('Content of this request is not in the transaction.');
  }
  const list = [
    ...stateChanges({currentJson, updatedJson, height, blockSeconds, self, nameOf}),
    ...['recovery', 'revocation']
      .map(kind => ({kind, now: currentJson[`${kind}authority`], next: updatedJson[`${kind}authority`], self, nameOf}))
      .filter(a => a.now !== a.next)
      .map(authorityChange),
    ...addressChanges({current, updated, wallet, self, height}),
    ...privateChange({current, updated, self}),
    ...otherChanges({current, updated, currentJson, updatedJson, shown}),
    ...contents.rows,
  ];
  const seen = {};
  return list.map(change => {
    const high = isHighRisk(change);
    seen[change.label] = (seen[change.label] ?? 0) + 1;
    return {
      notes: [],
      rows: [{label: `${change.label} now`, value: change.now}, {label: 'New', value: change.next}],
      ...change,
      // Two rows never have the same name.
      label: seen[change.label] > 1 ? `${change.label} (${seen[change.label]})` : change.label,
      value: nowNew(change.now, change.next),
      tone: high ? 'warning' : change.tone ?? 'action',
      high,
    };
  });
}

export const coinsOf = satoshis => new BigNumber(satoshis).shiftedBy(-8).toFixed();
