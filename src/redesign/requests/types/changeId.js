// Change an ID (IdentityUpdateRequest; mock-ups update, update-confirm). The page lists every change,
// the confirm sheet says what a high-risk change can do, one transaction goes out, and the reply holds
// its ID. ../changeId/changes.js: the changes in words. ../changeId/update.js: the transaction.
// The contract is at the top of ../registry.js.
import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {
  ContentMultiMapRemoveKey,
  CredentialKey,
  FqnVdxfUniValue,
  fromBase58Check,
  IDENTITY_CREDENTIAL,
  IDENTITY_UPDATE_REQUEST_VDXF_KEY,
  IdentityUpdateResponseDetails,
  IdentityUpdateResponseOrdinalVDXFObject,
} from 'verus-typescript-primitives';
import {localIdentityUploadItems} from 'verusid-ts-client/lib/identity/localUpdateData';
import {assertRequestTimesValid} from '../../credentials/credentialRequests';
import {Choice, FactsCard, InfoRow, LoadingState, Notice, RowsCard} from '../parts';
import {PROBLEM, problemError} from '../problems';
import {sentToLine} from '../words';
import {cloneIdentityUpdateRequest} from '../../../utils/identityUpdate/cloneRequest';
import {removalIn, timeOf} from '../changeId/changes';
import {loadUpdate, sendUpdate, updateOf} from '../changeId/update';

const styles = StyleSheet.create({choices: {gap: 12}});
const SOURCE = 'source';
const CREDENTIAL_HASH = fromBase58Check(CredentialKey.vdxfid).hash;
// Bytes inside a value can hold the key by its name instead ("vrsc::data.type.object.credential").
const CREDENTIAL_NAME = CredentialKey.qualifiedname.name.slice(CredentialKey.qualifiedname.name.indexOf('::')).toLowerCase();
// As a key it is a namespace and a name, after its own length, with its value behind it. In a sentence it
// is not.
const namesCredential = bytes => {
  const text = bytes.toString('latin1').toLowerCase();
  for (let at = text.indexOf(CREDENTIAL_NAME); at >= 0; at = text.indexOf(CREDENTIAL_NAME, at + 1)) {
    const end = at + CREDENTIAL_NAME.length;
    if (end === bytes.length) continue;
    for (let start = at; start > 0 && end - start < 253; start--) {
      if (start < at && !/[a-z0-9.@]/.test(text[start])) break;
      if (bytes[start - 1] === end - start) return true;
    }
  }
  return false;
};
// The credentials in a request. 'public': one is outside the place that gets encrypted, at any depth (its
// key is in the bytes). 'invalid': not in the one form that gets encrypted whole. 'encrypted': all well.
function credentialsIn(data) {
  try {
    // A copy in the form that goes on the chain: there a key is never written by its name.
    const plain = cloneIdentityUpdateRequest(data);
    const {identity} = plain;
    const lists = identity.containsContentMultiMap() ? [...identity.toContentMultiMap().kvContent.entries()] : [];
    const isPublic = ({value, key}) => {
      const bytes = Buffer.isBuffer(value) ? value : value.toBuffer();
      if (namesCredential(bytes)) return true;
      const at = bytes.indexOf(CREDENTIAL_HASH);
      if (at < 0) return false;
      // A removal may name that key, once.
      const removal = key === ContentMultiMapRemoveKey.vdxfid ? [removalIn(value)].flat()[0]?.[ContentMultiMapRemoveKey.vdxfid] : null;
      return removal?.entrykey !== CredentialKey.vdxfid || bytes.indexOf(CREDENTIAL_HASH, at + 1) >= 0;
    };
    const values = lists.flatMap(([key, list]) => (key.toIAddress() === IDENTITY_CREDENTIAL.vdxfid ? [] : list.map(value => ({value, key: key.toIAddress()}))));
    const uploads = [...(plain.signDataMap?.entries() ?? [])].map(([, upload]) => upload).filter(upload => upload.encryptToAddress == null);
    if (values.some(isPublic) || uploads.some(upload => localIdentityUploadItems(upload).some(({bytes}) => bytes.includes(CREDENTIAL_HASH) || namesCredential(bytes)))) return 'public';
    const secret = (identity.containsContentMultiMap() && identity.contentMultiMap.kvContent.getByAddress(IDENTITY_CREDENTIAL.vdxfid)) || [];
    // The encryption (encryptCredentials.js) takes named entries only, and passes over anything else.
    const whole = entry => entry instanceof FqnVdxfUniValue && entry.values.length === 1 && [...entry.entries()].length === 1 && [...entry.entries()][0][0].toAddress() === CredentialKey.vdxfid;
    if (!secret.every(whole)) return 'invalid';
    return secret.length ? 'encrypted' : null;
  } catch (e) {
    return 'invalid';
  }
}
// Kept nowhere: a request that holds something private in readable form, or that cannot be read here.
const holdsReadable = data => credentialsIn(data) != null || [...(data?.signDataMap?.entries() ?? [])].some(([, upload]) => upload.encryptToAddress != null);
const howMany = n => `${n} ${n === 1 ? 'change' : 'changes'}`;
const changesOf = a => updateOf(a)?.changes ?? [];
const NO_CHANGE = 'This request changes nothing on this ID. It still costs the fee.';

function Page(a) {
  const {loaded, destination, view, openDetail} = a;
  const {changes, fee, card} = updateOf(a);
  const has = id => changes.some(c => c.id === id);
  const removes = changes.some(c => c.id.startsWith('remove:'));
  const adds = changes.some(c => /^(add|upload):/.test(c.id));
  const {expiresIn} = loaded;
  return (
    <>
      {changes.length ? (
        <RowsCard testID="change-rows">
          {changes.map(c => (
            <InfoRow
              key={c.id}
              icon={c.icon}
              tone={c.tone}
              label={c.label}
              value={c.value}
              word={c.high ? 'High risk' : undefined}
              wordTone="warning"
              onPress={() => openDetail({id: c.id, title: c.label})}
              testID={`change-${c.id}`}
            />
          ))}
        </RowsCard>
      ) : (
        <Notice testID="change-none" text={NO_CHANGE} />
      )}
      {removes && adds ? <Notice testID="change-mixed" text="This request removes and adds content. A removal can also take away what it adds." /> : null}
      <RowsCard testID="change-cost">
        <InfoRow
          icon="rowCoin"
          tone="quiet"
          label="Network fee"
          value={`${fee} from ${card.name}`}
          whole
          onPress={loaded.cards.length > 1 ? () => openDetail({id: SOURCE, title: 'Pay the fee from'}) : undefined}
          hint="Shows what else can pay"
          testID="change-fee"
        />
      </RowsCard>
      <FactsCard
        testID="change-facts"
        rows={[
          has('primary') || has('signatures') ? null : {label: 'Keys', value: 'Not changed'},
          expiresIn ? {label: 'Expires', value: `In ${timeOf(expiresIn.blocks, expiresIn.blockSeconds)}`} : null,
          {label: 'Answer', value: destination.kind === 'none' ? 'No answer goes to the requester' : sentToLine(destination, view)},
        ]}
      />
    </>
  );
}

// What pays the fee. A pick builds the transaction again, so the page changes only when it is there.
function SourcePage({loaded, choice, setChoice, back}) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  // The last pick wins, and only while this page is open.
  const wanted = useRef(null);
  useEffect(() => () => { wanted.current = null; }, []);
  const chosen = busy ?? updateOf({loaded, choice}).card.key;
  const pick = async key => {
    wanted.current = key;
    setError(null);
    setBusy(key);
    try {
      await loaded.prepare(key);
      if (wanted.current !== key) return;
      setChoice({source: key, load: loaded.id});
      back();
    } catch (e) {
      if (wanted.current !== key) return;
      setBusy(null);
      setError(e?.problem?.text ?? PROBLEM.offline.text);
    }
  };
  return (
    <>
      <View accessibilityRole="radiogroup" style={styles.choices} testID="change-sources">
        {loaded.cards.map(c => (
          <Choice key={c.key} label={c.name} detail={c.balance} selected={c.key === chosen} onPress={() => pick(c.key)} testID={`change-source-${c.address}`} />
        ))}
      </View>
      {busy ? <LoadingState testID="change-source-loading" /> : null}
      {error ? <Notice testID="change-source-error" text={error} /> : null}
    </>
  );
}

function DetailPage(a) {
  if (a.param?.id === SOURCE) return <SourcePage {...a} />;
  const change = changesOf(a).find(c => c.id === a.param?.id);
  if (!change) return null;
  return (
    <>
      {change.risk && change.high ? <Notice testID="change-risk" text={change.risk} /> : null}
      <RowsCard testID="change-values">
        {change.rows.map((r, i) => (
          <InfoRow key={`${i}-${r.label}`} icon={change.icon} tone={change.tone} label={r.label} value={r.value} sub={r.sub === r.value ? undefined : r.sub} whole copy testID={`change-value-${i}`} />
        ))}
      </RowsCard>
      {change.notes.map(note => (
        <Notice key={note} testID="change-note" text={note} />
      ))}
    </>
  );
}

function confirm(a) {
  const {requester, identity} = a;
  const {changes, fee} = updateOf(a);
  const risks = changes.filter(c => c.high);
  const rest = changes.filter(c => !c.high);
  const also = rest.length ? {label: risks.length ? 'Also changes' : 'Changes', value: rest.map(c => c.label).join(', ')} : null;
  const cost = {label: 'Network fee', value: fee};
  if (!risks.length) {
    return {title: 'Change your ID?', body: changes.length ? `${howMany(changes.length)} to ${identity.name}.` : NO_CHANGE, facts: [also, cost], button: 'Change ID'};
  }
  if (risks.length === 1) {
    const [risk] = risks;
    return {
      title: risk.question,
      body: risk.risk,
      facts: [{label: `${risk.label} now`, value: risk.now}, {label: 'New', value: risk.next}, also, cost],
      button: 'Change ID',
      warning: true,
    };
  }
  // Each risk is one row: what it is, the new value, the old value and what can happen.
  return {
    title: `Make ${risks.length} high-risk changes?`,
    body: `Read what each one does to ${identity.name}. Continue only if you trust ${requester.name}.`,
    facts: [...risks.map(c => ({label: c.label, value: c.next, sub: `Now: ${c.now}`, note: c.risk})), also, cost],
    button: 'Change ID',
    warning: true,
  };
}

export default {
  id: 'changeId',
  status: 'ready',
  detailKeys: [IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid],
  title: 'Change ID',
  // A credential, or an upload that gets encrypted: the request holds it readable.
  secret: ({data}) => holdsReadable(data),
  needsId: true,
  idVerb: 'Change',
  verb: 'change your ID',

  read: ({request, detail}) => {
    const {assertSupportedIdentityUploads} = require('../../../utils/identityUpdate/uploadPolicy');
    const {CoinDirectory} = require('../../../utils/CoinData/CoinDirectory');
    const {data} = detail;
    try {
      assertSupportedIdentityUploads(data);
    } catch (e) {
      throw problemError(PROBLEM.unsupported);
    }
    if (data.containsSignData() && data.signDataMap.hasAddress(IDENTITY_CREDENTIAL.vdxfid)) throw problemError(PROBLEM.unsupported);
    const credentials = credentialsIn(data);
    if (credentials === 'invalid') throw problemError(PROBLEM.invalid);
    if (credentials === 'public') {
      throw problemError({title: 'This would make a credential public', text: 'This request puts a credential on the network that everybody can read. Valu Wallet stopped it and sent nothing.'});
    }
    return {
      identityAddress: data.getIdentityAddress(request.isTestnet()),
      systemID: CoinDirectory.getBasicCoinObj(data.containsSystem() ? data.systemID.toAddress() : request.isTestnet() ? 'VRSCTEST' : 'VRSC').system_id,
      requestID: data.containsRequestID() ? data.requestID : null,
      encrypted: request.hasEncryptResponseToAddress(),
    };
  },
  // The ID it changes signs the answer, as on the old screen.
  allowsId: ({view, identity}) => identity.iAddress === view.identityAddress && identity.systemID === view.systemID,
  needs: view => [{label: 'The ID to change', iAddress: view.identityAddress}],
  load: loadUpdate,

  topic: () => 'Change your ID',
  summary: a => `${a.requester.name} asks for ${howMany(changesOf(a).length)} to this ID.`,
  step: a => {
    const changes = changesOf(a);
    const risky = changes.some(c => c.high);
    return {
      icon: 'rowDocument',
      tone: risky ? 'warning' : 'action',
      label: 'Change your ID',
      value: changes.length ? `${howMany(changes.length)}. You see ${changes.length === 1 ? 'it' : 'them'} before you confirm.` : 'You see it before you confirm.',
      ...(risky ? {word: 'High risk', wordTone: 'warning'} : null),
    };
  },
  Page,
  DetailPage,
  detailTitle: param => param?.title,
  button: () => 'Continue',
  confirm,

  answer: async ({request, view, loaded, choice, broadcast, assertActive}) => {
    const update = updateOf({loaded, choice});
    // Written down before the last checks and the handover, so the page can name it when the result is not known.
    const {txid} = await broadcast(({keep}) =>
      sendUpdate({update, assertActive, assertInTime: () => assertRequestTimesValid(request), onTxid: id => keep({txid: id, systemId: view.systemID})}).then(sent => ({...sent, systemId: view.systemID})),
    );
    return {
      value: {txid, systemId: view.systemID},
      details: [
        new IdentityUpdateResponseOrdinalVDXFObject({
          data: new IdentityUpdateResponseDetails({requestID: view.requestID ?? undefined, txid: Buffer.from(txid, 'hex').reverse()}),
        }),
      ],
    };
  },

  transactions: ({txid, systemId}) => (txid ? [{txid, systemId}] : []),
  result: ({identity, delivered, destination}) => {
    const sent = `The change of ${identity.name} is on its way. The network confirms it in a few minutes.`;
    return {
      title: 'Change sent',
      body: delivered === 'post' ? `${sent} The answer went to:` : delivered === 'redirect' ? `${sent} Finish on ${destination.host}. The request was from:` : sent,
    };
  },
  homeLine: () => 'Asks you to change your ID',
  doneLine: ({identity}) => `The change of ${identity.name} is on its way`,
  activityLine: ({identity}) => `You changed ${identity.name}`,
};
