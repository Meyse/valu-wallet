// The page of a claim link (mock-up claim): what you receive after the fee, where it goes, and the IDs on
// the key. A key with a password asks for it first, on the same page.
import React from 'react';
import {View} from 'react-native';
import ValuButton from '../../components/ValuButton';
import {PasswordField} from '../../components/PasswordFields';
import {themedStyles} from '../../theme/theme';
import {FieldGroup} from '../../credentials/sheetKeyboard';
import {ErrorText} from '../../components/Layout';
import {Amount, Choice, FactsCard, InfoRow, Notice, RowsCard, useOpenProfile} from '../parts';
import {amountText, sumText} from '../amounts';
import {fundText} from './claim';
import ScanPassword from './ScanPassword';
import {TxList} from '../../money/TxRows';

// The password stays in the memory of the open sheet (loaded.key), never in `choice`: choice can be kept.
const setPassword = ({loaded, choice, setChoice}, text) => {
  loaded.key.password = text;
  setChoice({edits: (choice.edits ?? 0) + 1, wrong: null, stopped: null});
};

function Locked(a) {
  const {loaded, choice, openDetail} = a;
  const styles = useStyles();
  return (
    <View style={styles.locked}>
      <FieldGroup style={styles.locked}>
        <PasswordField label="Password of the link" value={loaded.key.password ?? ''} onChangeText={text => setPassword(a, text)} error={!!choice.wrong} returnKeyType="done" testID="claim-password" />
        <ErrorText>{choice.wrong}</ErrorText>
      </FieldGroup>
      {choice.stopped ? <Notice text={choice.stopped.text} testID="claim-stopped" /> : null}
      {choice.stopped?.transactions.length ? <TxList list={choice.stopped.transactions} /> : null}
      <ValuButton label="Scan the password" variant="subtle" onPress={() => openDetail('scan')} disabled={!!choice.busy} testID="claim-scan" />
    </View>
  );
}

const PRIVATE = {mine: 'Use the one of this profile', keep: 'Keep the one it has'};

function Open({loaded, choice, openDetail, step}) {
  const profile = useOpenProfile();
  const {funds, fees, onLink, ids, names, networks, to} = loaded.key.model;
  const nameOf = id => names[id] ?? id;
  const [first, ...rest] = funds;
  const several = networks.length > 1;
  const others = ids.flatMap(i => i.others.map(o => ({...o, id: i.name})));
  const canChoose = ids.some(i => i.hasPrivate);
  const losesPrivate = ids.some(i => i.losesPrivate);
  // Only for a profile that can have one: it is free, and the ID then gets it with the claim.
  const canAdd = step?.phase === 'offer';
  return (
    <>
      {first ? <Amount label="You receive" value={amountText(first.sats)} unit={first.name} note={first.on ? `On ${first.on}, which becomes yours` : null} testID="claim-amount" /> : null}
      <RowsCard testID="claim-rows">
        {rest.map(f => (
          <InfoRow key={f.key} icon="rowCoin" label={fundText(f)} value={f.on ? `You receive this too, on ${f.on}` : 'You receive this too'} testID={`claim-fund-${f.currencyId}`} />
        ))}
        {ids.map(i => (
          <InfoRow key={i.address} icon="rowPerson" label={i.name} value="This ID becomes yours" sub={i.address} testID={`claim-id-${i.address}`} />
        ))}
        <InfoRow key="to" icon="rowKey" tone="key" label="To your profile" value={profile?.name ?? 'This profile'} sub={to.length === 1 ? to[0] : null} testID="claim-to" />
        {canChoose ? (
          <InfoRow key="private" icon="rowEye" label="Private address of the ID" value={PRIVATE[choice.privateAddress ?? 'mine']} onPress={() => openDetail('private')} hint="Shows the choices" testID="claim-private" />
        ) : null}
      </RowsCard>
      {others.length ? (
        <RowsCard testID="claim-others">
          {others.map(o => (
            <InfoRow key={`${o.id}|${o.role}`} icon="rowWarning" tone="warning" label={`${o.role} of ${o.id}`} value={o.name} word="Not you" wordTone="warning" testID="claim-other" />
          ))}
        </RowsCard>
      ) : null}
      {others.length ? <Notice testID="claim-control" text="Somebody else can still take back or stop this ID after you claim it. Keep funds on it only if you trust them." /> : null}
      {losesPrivate || canAdd ? (
        <Notice
          testID="claim-private-removed"
          text={`This profile has no private address. ${losesPrivate ? 'The claim removes the private address that the ID has now.' : 'Without one, the ID gets none.'}${step?.error ? ` ${step.error.text}` : ''}`}
          action={canAdd ? {label: step.label, onPress: step.tap, testID: 'claim-private-add'} : null}
        />
      ) : null}
      <FactsCard
        testID="claim-facts"
        rows={[
          !several && first && funds.every(f => f.currencyId === f.systemId) ? {label: 'Balance on the link', value: sumText(onLink, nameOf)} : null,
          {label: 'Network fee', value: sumText(fees, nameOf)},
          several ? {label: 'Networks', value: networks.join(', ')} : null,
        ]}
      />
    </>
  );
}

export function ClaimPage(a) {
  return a.loaded.locked ? <Locked {...a} /> : <Open {...a} />;
}

export function ClaimDetailPage(a) {
  const styles = useStyles();
  const {param, choice, setChoice, back} = a;
  if (param === 'scan') {
    return (
      <ScanPassword
        onText={text => {
          setPassword(a, text);
          back();
        }}
      />
    );
  }
  return (
    <>
      <View accessibilityRole="radiogroup" style={styles.list} testID="claim-private-choices">
        {Object.entries(PRIVATE).map(([key, label]) => (
          <Choice
            key={key}
            label={label}
            selected={(choice.privateAddress ?? 'mine') === key}
            onPress={() => {
              setChoice({privateAddress: key});
              back();
            }}
            testID={`claim-private-${key}`}
          />
        ))}
      </View>
      <Notice text="Private payments to the ID go to this address. If the ID keeps the one it has, the person who made the link can read them and take them." />
    </>
  );
}

const useStyles = themedStyles(() => ({
  locked: {gap: 16},
  list: {gap: 12},
}));
