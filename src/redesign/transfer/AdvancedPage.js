// The advanced form: every part of a transfer by hand. It ends in the same Review and the same send as the pages.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Keyboard, Switch, View} from 'react-native';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {selectAddressBlocklist} from '../../selectors/settings';
import {openUrl} from '../../utils/linking';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {advancedFields, advancedMaximum, advancedOwnAddresses, currentSource, emptyForm, FIELD, loadAdvancedOptions, MODE, ownNetworkSend, prepareAdvanced, prepareBurn, useMaximum, useSpendable} from './engine';
import {OwnRows, SavedRows} from './addressSheets';
import {isShown, moveAdvanced, visibleFields} from './form';
import PartSheet from './PartSheet';
import {ROUTES} from './routes';
import {wide} from './SendRecipient';
import {CoinSheet, Empty} from './sheets';
import TransferPage from './TransferPage';
import {useTransfer} from './TransferContext';
import {Card, Chip, IconButton, LabelField, ListRow, Logo, Message, Paragraph, SearchField, TextButton} from './ui';
import {coinText, sourceTitle} from './words';

const OPTIONAL = {
  [FIELD.CONVERT_TO]: 'Convert to',
  [FIELD.VIA]: 'Via',
  [FIELD.EXPORT_TO]: 'Export to',
  [FIELD.RECEIVE_AS]: 'Receive as',
};

export default function AdvancedPage({navigation}) {
  const {mode, send, convert, setJob, hidden} = useTransfer();
  const styles = useStyles();
  const colors = useColors();
  const blocklist = useSelector(selectAddressBlocklist);
  const page = mode === MODE.CONVERT ? convert : send;
  const [chosen, setChosen] = useState(page.source);
  const spendable = useSpendable(useObjectSelector(state => (chosen ? currentSource(state, chosen) : null)) ?? chosen);
  const {source, checking} = spendable;
  const [form, setForm] = useState(emptyForm);
  const [burn, setBurn] = useState(false);
  const [problems, setProblems] = useState({});
  const [guide, setGuide] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(null);
  const close = () => setSheet(null);
  const run = useRef(0);
  useEffect(() => () => (run.current += 1), []);
  // The lists behind the currency fields. Without them the names can still be typed.
  const [options, setOptions] = useState({});
  const key = source ? `${source.coin.id}|${source.channel}` : null;
  const latest = useRef(source);
  latest.current = source;
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    setOptions({});
    loadAdvancedOptions(latest.current).then(found => alive && setOptions(found), () => {});
    return () => {
      alive = false;
    };
  }, [key]);
  const own = useObjectSelector(state => advancedOwnAddresses(state, {preconvert: form.preconvert}));
  const saved = useSelector(state => state.addressBook?.addresses) ?? [];
  const set = (name, value) => {
    run.current += 1;
    setBusy(false);
    setProblems(p => ({...p, [name]: undefined, form: undefined}));
    setForm(f => ({...f, [name]: value}));
  };
  const maximum = source ? advancedMaximum({source, form: visibleFields(form, advancedFields(source)), loading: checking}) : {amount: '0', disabled: true};
  const entry = useMemo(() => ({form, burn}), [form, burn]);
  const {press: takeMaximum, unknown: maximumUnknown} = useMaximum({spendable, entry, maximum, take: () => set('amount', maximum.amount)});
  if (!source) return <TransferPage title="Advanced" testID="transfer-advanced"><Empty>Choose a coin first.</Empty></TransferPage>;

  const fields = advancedFields(source);
  const ticker = source.coin.display_ticker;
  // What runs for the old values must not open Review.
  const drop = () => {
    run.current += 1;
    setBusy(false);
    setProblems({});
  };
  const switchBurn = value => {
    drop();
    setBurn(value);
  };
  const pickSource = next => {
    drop();
    const moved = moveAdvanced({form, burn}, source, next);
    setForm(moved.form);
    setBurn(moved.burn);
    setChosen(next);
  };
  const pickAddress = found => {
    set('address', found.address);
    close();
  };
  const openGuide = () => {
    openUrl(guide.guideUrl);
    setGuide(null);
  };
  // Balances are hidden: no sentence says how much there is.
  const shown = (found, problem) => (hidden && problem?.masked ? {...found, [problem.field ?? 'amount']: problem.masked} : hidden && found.amount && /available|up to/.test(found.amount) ? {...found, amount: `Not enough ${ticker} on this address.`} : found);
  const go = async () => {
    Keyboard.dismiss();
    run.current += 1;
    const mine = run.current;
    setBusy(true);
    setProblems({});
    // Only what shows counts: "Receive as" can hold a text that "Convert to" hides.
    const seen = visibleFields(form, fields);
    const ask = fee => (burn ? prepareBurn({source, amount: form.amount}) : prepareAdvanced({source, form: seen, blocklist, ...fee}));
    const result = await ask({});
    if (mine !== run.current) return;
    setBusy(false);
    if (!result.review) {
      if (result.problem?.guideUrl) setGuide(result.problem);
      else setProblems(shown(result.problems ?? {[result.problem.kind === 'amount' || result.problem.kind === 'funds' ? 'amount' : 'form']: result.problem.message}, result.problem));
      return;
    }
    // Review shows this one first; a new fee, or a second try, prepares it again.
    let first = result;
    const plain = !burn && !seen.convertTo && !seen.exportTo && !seen.receiveAs;
    setJob({
      advanced: true,
      source,
      ...(plain ? ownNetworkSend(source) : null),
      prepare: ({feeChoice, feeQuote}) => {
        const ready = first;
        first = null;
        return ready && !feeQuote ? ready : ask({feeChoice, feeQuote});
      },
    });
    navigation.navigate(ROUTES.REVIEW);
  };

  const currency = name => (
    <LabelField
      key={name}
      label={name === FIELD.CONVERT_TO && form.preconvert ? 'Convert at launch to' : OPTIONAL[name]}
      value={form[name]}
      onChangeText={value => set(name, value)}
      placeholder="Optional"
      inputProps={{editable: !busy}}
      end={options[name]?.length ? <IconButton icon="cd" label={`Choose ${OPTIONAL[name]}`} onPress={() => setSheet(name)} testID={`transfer-advanced-${name}-list`} /> : null}
      error={problems[name]}
      testID={`transfer-advanced-${name}`}
    />
  );

  return (
    <TransferPage
      title="Advanced"
      more={{icon: 'info', label: 'About this form', onPress: () => setSheet('info')}}
      footer={<ValuButton label="Continue" onPress={go} loading={busy} busyLabel="Preparing…" disabled={!form.amount || (!burn && !form.address)} style={wide} testID="transfer-advanced-continue" />}
      testID="transfer-advanced">
      <LabelField label="Send from" value={`${sourceTitle(source)}, ${coinText(source.balance, ticker, hidden)}`} end={<IconButton icon="cd" label="Choose another address" onPress={() => setSheet('source')} testID="transfer-advanced-source-choose" />} testID="transfer-advanced-source" />
      {burn ? null : (
        <LabelField
          label="Address"
          value={form.address}
          onChangeText={value => set('address', value)}
          placeholder="Address or VerusID"
          inputProps={{editable: !busy}}
          end={
            <>
              {own.length ? <Chip small label="Self" accessibilityLabel="Use an own address" onPress={() => (own.length === 1 ? set('address', own[0].address) : setSheet('self'))} testID="transfer-advanced-self" /> : null}
              {saved.length ? <IconButton icon="book" label="Saved addresses" onPress={() => setSheet('saved')} testID="transfer-advanced-book" /> : null}
            </>
          }
          error={problems.address}
          testID="transfer-advanced-address"
        />
      )}
      <LabelField
        label={burn ? 'Amount to burn' : 'Amount'}
        unit={ticker}
        value={form.amount}
        // A comma is a decimal point here, and the field shows it so.
        onChangeText={value => set('amount', value.replace(/,/g, '.'))}
        inputProps={{editable: !busy, keyboardType: 'decimal-pad', maxLength: 30}}
        end={<Chip small label="MAX" disabled={maximum.disabled || busy} onPress={takeMaximum} accessibilityLabel="Use the maximum" testID="transfer-advanced-max" />}
        error={problems.amount ?? maximumUnknown?.message}
        testID="transfer-advanced-amount"
      />
      {burn ? null : [FIELD.CONVERT_TO, FIELD.VIA, FIELD.EXPORT_TO, FIELD.RECEIVE_AS].filter(name => isShown(name, form, fields)).map(currency)}
      {fields.preconvert && !burn ? (
        <Toggle label="Convert at launch" value={form.preconvert} onChange={value => set('preconvert', value)} colors={colors} styles={styles} testID="transfer-advanced-preconvert" />
      ) : null}
      {fields.burn ? <Toggle label="Burn this amount" value={burn} onChange={switchBurn} colors={colors} styles={styles} testID="transfer-advanced-burn" /> : null}
      <Message testID="transfer-advanced-problem">{problems.form}</Message>

      <CoinSheet visible={sheet === 'source'} onClose={close} title="Send" assets={page.assets} current={source} hidden={hidden} money={page.money} onPick={pickSource} />
      <PartSheet visible={sheet === 'self'} onClose={close} title="Your addresses" testID="transfer-advanced-own">
        <OwnRows own={own} chosen={form.address} onPick={pickAddress} />
      </PartSheet>
      <PartSheet visible={sheet === 'saved'} onClose={close} title="Saved addresses" testID="transfer-advanced-saved">
        <SavedRows entries={saved} chosen={form.address} onPick={pickAddress} />
      </PartSheet>
      <OptionSheet
        visible={sheet in OPTIONAL}
        name={sheet}
        options={options}
        form={form}
        onClose={close}
        onPick={option => {
          set(sheet, option.currencyName);
          if (sheet === FIELD.CONVERT_TO) set('preconvert', option.preconvert === true);
          close();
        }}
      />
      <PartSheet visible={sheet === 'info'} onClose={close} title="Advanced form" buttons={[{label: 'Done', onPress: close}]} testID="transfer-advanced-info">
        <Paragraph title="Conversions and transfers">To convert to another coin, or to send to another network, fill in the matching fields.</Paragraph>
        <View style={styles.gap} />
        <Paragraph title="Timing">Conversions and transfers between networks can take a few minutes.</Paragraph>
      </PartSheet>
      <PartSheet
        visible={guide != null}
        onClose={() => setGuide(null)}
        title="Send from Verus Desktop"
        buttons={[
          {label: 'Open guide', onPress: openGuide},
          {label: 'Not now', onPress: () => setGuide(null)},
        ]}
        testID="transfer-advanced-guide">
        <Paragraph>{guide?.message ?? ''}</Paragraph>
      </PartSheet>
    </TransferPage>
  );
}

function Toggle({label, value, onChange, colors, styles, testID}) {
  return (
    <View style={styles.toggle}>
      <Text style={[type.bodyStrong, styles.toggleLabel]}>{label}</Text>
      <Switch style={styles.toggleSwitch} value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{true: colors.accentFill, false: colors.surfaceRaised}} thumbColor={colors.textOnAccent} testID={testID} />
    </View>
  );
}

function OptionSheet({visible, name, options, form, onClose, onPick}) {
  const [kept, setKept] = useState(name);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!visible) return;
    setKept(name);
    setQuery('');
  }, [visible, name]);
  const wanted = query.trim().toLowerCase();
  // A basket of another target does not help here.
  const goal = options[FIELD.CONVERT_TO]?.find(o => [o.currencyName, o.ticker, o.id].some(v => String(v).toLowerCase() === form.convertTo.trim().toLowerCase()))?.id;
  const list = [...new Map((options[kept] ?? []).filter(o => kept !== FIELD.VIA || !goal || o.target === goal).map(o => [o.id, o])).values()];
  const found = list.filter(o => !wanted || [o.name, o.ticker, o.currencyName].some(v => String(v ?? '').toLowerCase().includes(wanted)));
  return (
    <PartSheet visible={visible} onClose={onClose} title={OPTIONAL[kept] ?? ''} testID="transfer-advanced-options">
      {list.length > 6 ? <SearchField value={query} onChangeText={setQuery} label="Search currencies" /> : null}
      {found.length ? (
        <Card>
          {found.map((o, i) => (
            <ListRow key={o.id} first={i === 0} leading={<Logo of={o} />} title={o.name} sub={o.preconvert ? 'Before launch' : o.currencyName === o.name ? null : o.currencyName} onPress={() => onPick(o)} />
          ))}
        </Card>
      ) : (
        <Empty>No matching coins.</Empty>
      )}
      {form[kept] ? <TextButton center label="Clear this field" onPress={() => onPick({currencyName: ''})} /> : null}
    </PartSheet>
  );
}

const useStyles = themedStyles(colors => ({
  gap: {height: 14},
  toggle: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 56, borderWidth: 1, borderRadius: 20, borderColor: colors.borderField, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 8},
  toggleLabel: {flex: 1, color: colors.text},
  // The iOS switch puts itself at the top of its row.
  toggleSwitch: {alignSelf: 'center'},
}));
