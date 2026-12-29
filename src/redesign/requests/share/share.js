// The work and the page of ../types/shareCredential.js. See there.
import React, {useMemo} from 'react';
import createHash from 'create-hash';
import {useIdentityNamesOn} from '../../credentials/identityNames';
import {assertRequestTimesValid, isNetworkFailure} from '../../credentials/credentialRequests';
import {isExpired, leafValueKind} from '../../credentials/credentialFormat';
import {listCredentials} from '../../credentials/credentialStore';
import {firstPageFields, fieldsWord, groupSentFields, keyDataNote, nextStepLine, orderAskedFields, requestTopic} from '../../credentials/shareFields';
import {AlsoConfirms, CredentialRows, FieldGroups, FirstFields} from '../../credentials/shareParts';
import {
  buildShareDetail,
  describeAsk,
  issuerSignsStoredItem,
  itemsAnsweringAsk,
  recipientNamesToResolve,
  recipientOf,
  sentLeavesCarrySalts,
  sentLeavesKeyData,
  shareableBy,
  sharedFields,
} from '../../credentials/shareResponse';
import {resolveIdentityName} from '../identity';
import {PROBLEM, problemError} from '../problems';
import {inSendTime} from '../requestFacts';

const plain = message => Object.assign(new Error(message), {plain: true});
const wordOf = item => (item?.card.kind === 'pass' ? 'pass' : 'credential');
// The credential and the ID that it was stored for: both are what the user approved.
const digestOf = item => createHash('sha256').update(JSON.stringify([item.entry?.data ?? null, item.entry?.recipientId ?? null])).digest('hex');

// The profile's credentials, read from its encrypted store now.
async function storedItems() {
  const {requestAttestationData} = require('../../../utils/auth/authBox');
  const {ATTESTATIONS_PROVISIONED} = require('../../../utils/constants/attestations');
  const {[ATTESTATIONS_PROVISIONED]: encrypted} = require('../../../store').default.getState().attestation ?? {};
  return encrypted == null ? [] : listCredentials(await requestAttestationData(ATTESTATIONS_PROVISIONED));
}

export function read({detail}) {
  const ask = describeAsk(detail.data);
  if (!ask.supported) throw problemError(PROBLEM.unsupported);
  return {ask};
}

// After the signature check: the credentials that answer, whoever they were issued to. Its result is part of
// the view. Only the names of their recipients are looked up: nothing else of the store goes to the network.
export async function check({detail}) {
  let items;
  try {
    items = await storedItems();
  } catch (e) {
    throw problemError({kind: 'refused', final: false, retry: true, title: 'Could not read your credentials', text: 'Valu Wallet could not read your credentials and passes. Try again.'});
  }
  const storeData = Object.fromEntries(items.map(i => [i.id, i.entry]));
  const found = itemsAnsweringAsk({detail: detail.data, storeData, items});
  if (!found.length) {
    throw problemError({final: false, title: 'No credential for this request', text: 'No credential or pass in this profile answers this request. Nothing was sent.'});
  }
  const names = Object.create(null);
  for (const {name, systemID, key} of recipientNamesToResolve(found)) {
    try {
      names[key] = await resolveIdentityName(systemID, name);
    } catch (e) {
      throw problemError(PROBLEM.offline);
    }
  }
  return {items: found, names};
}

// By the recipient alone: check() left out what had expired, and answer() looks at the clock again. A list that
// changes with the time could put another credential in the place of the one that the user confirmed.
const matching = ({view, identity}) => (identity ? (view.items ?? []).filter(i => recipientOf(i, view.names) === identity.iAddress) : []);
// No items: the page of a request that ended, which only finishes what went out before.
export const allowsId = ({view, identity}) => !view.items || matching({view, identity}).length > 0;

// The credential of the page: the one that the user picked, else the first.
const chosenOf = a => {
  const list = matching(a);
  return list.find(i => i.id === a.choice.credential) ?? list[0] ?? null;
};
const fieldsOf = ({detail}, item) => (item ? sharedFields(detail.data, item.entry.data) : []);

export const topic = a => requestTopic(a.view.ask, chosenOf(a)?.card.name ?? null);
export const step = a => {
  const item = chosenOf(a);
  const {ask} = a.view;
  return {
    icon: 'rowDocument',
    tone: 'share',
    label: item ? `Share ${item.card.name}` : 'Share a credential',
    value: ask.partial ? ask.labels.join(', ') : item ? `All ${fieldsWord(fieldsOf(a, item).length)}` : ask.labels.join(', '),
  };
};

function useNames(item, sent, candidates) {
  const system = item?.signatureData?.systemID ?? null;
  const lookupName = useIdentityNamesOn([
    ...candidates.map(c => ({iAddress: c.card.issuer?.iAddress, systemId: c.signatureData?.systemID})),
    ...sent.filter(f => leafValueKind(f.leafKey) === 'identity').map(f => ({iAddress: f.value, systemId: system})),
  ]);
  // The lookup, else a name the wallet checked when it accepted the item, else the i-address.
  const nameOf = (iAddress, systemId, checkedName) => {
    const looked = lookupName(iAddress, systemId);
    return looked !== iAddress ? looked : checkedName && checkedName !== iAddress ? checkedName : iAddress;
  };
  return {nameOf, system};
}

export function SharePage(a) {
  const {view, setChoice, openDetail} = a;
  const candidates = matching(a);
  const item = chosenOf(a);
  const sent = fieldsOf(a, item);
  const {partial} = view.ask;
  const {nameOf, system} = useNames(item, sent, candidates);
  return (
    <>
      <CredentialRows candidates={candidates} chosen={item} onPick={id => setChoice({credential: id})} nameOf={nameOf} />
      <AlsoConfirms ask={view.ask} kindWord={wordOf(item)} />
      <FirstFields fields={orderAskedFields(partial || !item ? sent : firstPageFields(sent, item.card))} partial={partial} count={sent.length} onAll={() => openDetail('fields')} nameOf={nameOf} system={system} />
    </>
  );
}

export function ShareFieldsPage(a) {
  const {detail} = a;
  const item = chosenOf(a);
  const data = item?.entry.data;
  const groups = useMemo(
    () => (data ? groupSentFields(sharedFields(detail.data, data), {saltNote: sentLeavesCarrySalts(detail.data, data), keyNote: keyDataNote(sentLeavesKeyData(detail.data, data))}) : []),
    [detail, data],
  );
  const {nameOf, system} = useNames(item, fieldsOf(a, item), []);
  return <FieldGroups groups={groups} nameOf={nameOf} system={system} />;
}

// The words of the built confirm sheet. The answer goes out after the last step.
export function confirm(a) {
  const {view, destination, last} = a;
  const item = chosenOf(a);
  const signOnly = destination?.kind === 'none';
  return {
    title: signOnly ? 'Sign answer?' : 'Send selected attributes?',
    body: signOnly
      ? 'Are you sure you want to sign your selected data for:'
      : view.ask.partial
        ? 'Are you sure you want to send your selected data to:'
        : `Are you sure you want to send all ${fieldsWord(fieldsOf(a, item).length)} of your ${item.card.name} to:`,
    facts: [],
    note: last ? nextStepLine(destination) : 'It goes out after the last step of this request.',
    button: !last ? 'Continue' : signOnly ? 'Sign' : 'Send',
  };
}

// The credential that was approved, as the store has it now. shown: {id, digest, recipient}; recipient: the ID that
// it was approved for before, so its name needs no second lookup.
async function approved({shown, view, identity, guard}) {
  const item = (await storedItems()).find(i => i.id === shown?.id);
  guard();
  const word = wordOf(item);
  if (!item || digestOf(item) !== shown.digest) throw plain(`This ${word} changed or was removed. Nothing was sent.`);
  const theirs = shown.recipient ? shown.recipient === identity.iAddress && item.verified === true && !isExpired(item.card, new Date()) : shareableBy(item, identity.iAddress, new Date(), view.names);
  if (!theirs) throw plain(`This ${word} has expired or is not for ${identity.name}. Nothing was sent.`);
  return item;
}

// It can expire or go while the user is at the steps after it, or before a retry.
export async function release({view, choice, identity, assertActive}) {
  const item = await inSendTime(assertActive, guard => approved({shown: {id: choice.credential, digest: choice.digest, recipient: choice.recipient}, view, identity, guard}));
  return () => {
    if (isExpired(item.card, new Date())) throw plain(`This ${wordOf(item)} has expired. Nothing was sent.`);
  };
}

export async function answer(a) {
  const {request, detail, view, choice, identity, assertActive, resumed} = a;
  // What the page showed; after a restart, what was approved then.
  const shown = resumed ? {id: choice.credential, digest: choice.digest, recipient: choice.recipient} : (i => i && {id: i.id, digest: digestOf(i)})(chosenOf(a));
  return inSendTime(assertActive, async guard => {
    const item = await approved({shown, view, identity, guard});
    const word = wordOf(item);
    // The issuer signature of the item that goes out, checked now, as the built sheet does.
    const {verifyIssuerSignature} = require('../../credentials/issuerSignature');
    let signed;
    try {
      signed = await issuerSignsStoredItem(item.entry.data, verifyIssuerSignature);
    } catch (e) {
      throw plain(`Valu Wallet could not check the issuer signature of this ${word}. ${isNetworkFailure(e) ? 'Check your connection and try again' : 'Try again'}. Nothing was sent.`);
    }
    guard();
    if (!signed) throw plain(`The issuer signature of this ${word} does not verify. Nothing was sent.`);
    if (!resumed) assertRequestTimesValid(request);
    // The choice for a later look: never another credential than this one.
    return {details: [buildShareDetail({detail: detail.data, storedHex: item.entry.data})], choice: {...choice, credential: item.id, digest: shown.digest, recipient: identity.iAddress}};
  });
}
