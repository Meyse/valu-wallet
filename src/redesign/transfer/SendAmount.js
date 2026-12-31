// Send, page 2: how much, from which address, and on which network it arrives.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useWindowDimensions, View} from 'react-native';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {amountText, currencyDisplay, shortAddress} from './engine';
import {isName, MemoSheet} from './addressSheets';
import Keypad, {AmountField} from './Keypad';
import {ROUTES} from './routes';
import {advancedMenu, wide} from './SendRecipient';
import {CoinSheet, NetworkSheet} from './sheets';
import TransferPage, {useCompact, useCramped, useLowKeys} from './TransferPage';
import {useTransfer} from './TransferContext';
import {Card, Chip, HIDDEN, Line, Logo, Message, RecipientPill} from './ui';
import LineIcon from './icons';
import {briefText, coinText, sourceTitle} from './words';

// The entry in the other unit, under the big amount: "$228.52", "1093.99 VRSC".
export const otherUnit = ({check, fiat, source, money, hidden}) => {
  if (!source) return '';
  if (fiat) return money.rate(source.coin.id) == null ? `Enter in ${source.coin.display_ticker}` : `${amountText(check.amount || 0)} ${source.coin.display_ticker}`;
  return money.textOf(check.amount || 0, source.coin.id) ?? (hidden ? '' : 'No price');
};

export default function SendAmount({navigation}) {
  const {send, onClose, entry, setJob, labelOf} = useTransfer();
  const {source, network, networks, route, recipient, check, money, hidden, fiat, maximum} = send;
  const styles = useStyles();
  const cramped = useCramped();
  const compact = useCompact();
  const lowKeys = useLowKeys();
  const {width} = useWindowDimensions();
  const field = useRef(null);
  const [sheet, setSheet] = useState(null);
  const close = useCallback(() => setSheet(null), []);
  const first = send.fixed;
  const asset = send.assets.find(a => a.id === source?.coin.id) ?? null;
  const ticker = source?.coin.display_ticker ?? '';
  const next = useAfterDismiss();

  // This page shows the coin: from now on it is the one of this payment (form.js).
  useEffect(() => {
    send.hold();
  }, [source?.channel, source?.coin.id]); // eslint-disable-line react-hooks/exhaustive-deps -- holds it once; a held one stays

  // The scanned coin is on several addresses: the sheet asks once.
  const asked = useRef(!first);
  useEffect(() => {
    if (asked.current || !asset) return;
    asked.current = true;
    if (asset.ready.length > 1) setSheet('address');
  }, [asset]);
  // The request names another network: the sheet asks once, after the one of the address.
  const askedNetwork = useRef(false);
  const {chooseNetwork} = send;
  const several = (asset?.ready.length ?? 0) > 1;
  useEffect(() => {
    if (askedNetwork.current || !chooseNetwork || !networks.loaded || !asked.current || sheet) return;
    askedNetwork.current = true;
    if (several) next.after('coin', () => setSheet('network'));
    else setSheet('network');
  }, [chooseNetwork, networks.loaded, several, sheet, next]);
  // "Arrives on" was tapped before the networks were known: the sheet opens when they are.
  const waiting = useRef(false);
  useEffect(() => {
    if (!waiting.current || networks.loading || !networks.loaded) return;
    waiting.current = false;
    if (networks.networks.length > 1) setSheet('network');
  }, [networks.loading, networks.loaded, networks.networks]);
  // Another coin that cannot go to this recipient: the page before asks for one again.
  useEffect(() => {
    if (!send.recipientText && !first && navigation.isFocused()) navigation.goBack();
  }, [send.recipientText, first, navigation]);

  const review = () => {
    setJob(send.job());
    navigation.navigate(ROUTES.REVIEW);
  };
  // A scan that names the coin and the amount goes on to Review, with this page under it (once). Not when something is
  // left to choose (the address, the network), nor after the user changed the request.
  const jumped = useRef(!(entry.request?.coinId && entry.request.amount && !entry.request.networkId));
  useEffect(() => {
    if (jumped.current || !send.asScanned || !asset || (asset.ready.length > 1 && !send.picked) || !send.canReview || !navigation.isFocused()) return;
    jumped.current = true;
    review();
  });

  const openNetworks = () => {
    if (networks.loaded && networks.networks.length > 1) setSheet('network');
    else {
      waiting.current = true;
      send.askNetworks();
      if (networks.problem) networks.retry();
    }
  };
  const single = networks.loaded && networks.networks.length < 2;
  const canLeave = source != null && /^(vrpc|eth|erc20)/.test(source.channel);
  const key = useCallback(name => field.current?.press(name), []);
  const takeAll = () => {
    send.takeMaximum();
    field.current?.toEnd();
  };
  const pad = <Keypad onKey={key} onPage={cramped} compact={lowKeys} />;
  const most = <Maximum row={cramped} maximum={maximum} balance={source ? coinText(source.balance, ticker, hidden) : ''} onPress={takeAll} />;
  const name = labelOf(send.recipientText, recipient.address) ?? recipient.name;
  const address = recipient.address ?? send.recipientText;
  const pill = (
    <RecipientPill
      title={name ?? shortAddress(address)}
      sub={first ? 'Scanned address' : name && !isName(name) ? shortAddress(recipient.name ?? address) : null}
      icon={first ? 'scan' : 'person'}
      verusId={isName(recipient.name)}
      spoken={name ? [name, address === name ? null : address].filter(Boolean).join(', ') : address}
      onPress={first ? undefined : () => navigation.goBack()}
      testID="transfer-amount-to"
    />
  );
  const coin = (
    <View style={styles.coinRow}>
      <Chip leading={source ? <Logo of={asset ?? {logoId: source.coin.id}} size={28} /> : null} label={ticker || 'Choose coin'} trailing={<LineIcon name="cd" size={18} />} onPress={() => setSheet('coin')} accessibilityLabel={`Coin, ${ticker}`} testID="transfer-amount-coin" />
    </View>
  );
  const usable = width - 56 - (cramped ? 0 : 128);
  return (
    <TransferPage
      title="Amount"
      onClose={first && navigation.getState?.()?.index === 0 ? onClose : undefined}
      more={first ? undefined : advancedMenu(source, () => navigation.navigate(ROUTES.ADVANCED))}
      tray={!cramped}
      footer={
        <>
          {cramped ? null : pad}
          <ValuButton label="Continue" onPress={review} disabled={!send.canReview} style={styles.button} testID="transfer-amount-continue" />
        </>
      }
      testID="transfer-amount">
      {cramped ? null : pill}
      <View style={[styles.big, cramped && styles.bigCramped, compact && styles.bigCompact]}>
        {cramped ? null : coin}
        <View style={styles.amountRow}>
          <AmountField ref={field} value={send.text} onChange={send.setText} maxDecimals={fiat ? 2 : send.decimals} size={cramped || compact ? 48 : 64} room={usable} prefix={fiat ? money.format(1)?.replace(/[\d.,\s]/g, '') ?? '' : ''} label={`Amount in ${fiat ? money.currency : ticker}`} testID="transfer-amount-field" />
          {cramped ? null : most}
        </View>
        {cramped ? null : <UnitSwitch form={send} field={field} />}
        <Message testID="transfer-amount-error">{briefText(check.problem, cramped || compact) ?? (recipient.checking ? null : recipient.problem?.message) ?? (send.fee.problem ? send.fee.problem.message : null)}</Message>
        <Message kind="info" testID="transfer-amount-waiting">{briefText(send.maximumUnknown ?? (check.problem ? null : send.waits), cramped || compact)}</Message>
        <Message kind="warning" testID="transfer-amount-notice">{send.notice}</Message>
        {/* Short phone or large text: the keys right under the amount, so both show at once; the rest follows. */}
        {cramped ? pad : null}
        {cramped ? (
          <View style={styles.under}>
            <UnitSwitch form={send} field={field} />
            {most}
          </View>
        ) : null}
        {cramped ? coin : null}
      </View>
      {cramped ? <View style={styles.below}>{pill}</View> : null}
      <Card>
        <Line first label="From" value={source ? sourceTitle(source) : ''} icon={(asset?.sources.length ?? 0) > 1 ? 'cd' : undefined} onPress={(asset?.sources.length ?? 0) > 1 ? () => setSheet('address') : undefined} testID="transfer-from" />
        {canLeave ? (
          <Line
            label="Arrives on"
            value={networks.problem ? 'Try again' : networks.loading ? '' : chooseNetwork ? 'Choose' : network?.networkName}
            busy={networks.loading}
            action={Boolean(networks.problem) || chooseNetwork}
            icon={single || networks.loading || networks.problem ? undefined : 'cd'}
            onPress={single || networks.loading ? undefined : openNetworks}
            testID="transfer-arrives-on"
          />
        ) : (
          <Line label="Arrives on" value={network?.networkName ?? ''} />
        )}
        {route?.crossChain ? <Line label="Bridge fee" busy={send.fee.loading} value={send.fee.fee ? `about ${amountText(send.fee.fee.amount)} ${currencyDisplay(send.fee.fee.currencyId).ticker}` : send.fee.problem ? 'Fee unavailable' : null} action={Boolean(send.fee.problem)} onPress={send.fee.problem ? send.fee.retry : undefined} /> : null}
        {send.hasMemo ? <Line label="Memo" value={send.memo || 'Add'} action={!send.memo} onPress={() => setSheet('memo')} testID="transfer-memo-row" /> : null}
      </Card>
      <CoinSheet visible={sheet === 'coin' || sheet === 'address'} first={sheet === 'address' ? 'address' : 'coin'} onClose={close} onDismiss={() => next.dismissed('coin')} title="Send" assets={send.fitting.length ? send.fitting : send.assets} current={source} hidden={hidden} money={money} onPick={send.pickSource} />
      <NetworkSheet visible={sheet === 'network'} onClose={close} networks={networks} current={chooseNetwork ? null : network} onPick={n => send.pickNetwork(n.networkId)} />
      <MemoSheet visible={sheet === 'memo'} onClose={close} memo={send.memo} onSave={send.setMemo} />
    </TransferPage>
  );
}

export function Maximum({maximum, balance, onPress, row = false}) {
  const styles = useStyles();
  return (
    <View style={row ? styles.maximumRow : styles.maximum}>
      <Chip small label="MAX" disabled={maximum.disabled} onPress={onPress} accessibilityLabel={`Use the maximum, ${balance.startsWith(HIDDEN) ? 'balance hidden' : balance}`} testID="transfer-max" />
      <Text style={[type.bodySmall, styles.quiet]}>{balance}</Text>
    </View>
  );
}

// The same amount in the other unit; a tap changes the unit of the entry. Without a price only from money to the coin.
export function UnitSwitch({form, field}) {
  const styles = useStyles();
  const text = otherUnit(form);
  if (form.rate == null && !form.fiat) return text ? <Text style={[type.body, styles.quiet]}>{text}</Text> : null;
  const name = form.source.coin.display_ticker;
  const change = () => {
    const next = form.switchUnit();
    // The converted value is selected, so the next key replaces it.
    if (next != null) field.current?.selectAll(next);
  };
  return (
    <View style={styles.unit}>
      <Chip small label={text} trailing={<LineIcon name="swapv" size={16} color="textSecondary" />} onPress={change} accessibilityLabel={form.rate == null ? `Enter the amount in ${name}` : `${text}. Enter the amount in ${form.fiat ? name : form.money.currency}`} testID="transfer-unit" />
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  quiet: {color: colors.textSecondary},
  big: {flexGrow: 1, justifyContent: 'center', paddingVertical: 16, paddingHorizontal: 8, gap: 6},
  // Large text: the amount, what is wrong with it and the first keys show together.
  bigCramped: {justifyContent: 'flex-start', paddingVertical: 0, paddingHorizontal: 0},
  bigCompact: {paddingVertical: 8},
  coinRow: {alignItems: 'flex-start'},
  amountRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  maximum: {alignItems: 'flex-end', gap: 4, maxWidth: 160},
  maximumRow: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6},
  unit: {alignItems: 'flex-start'},
  below: {marginBottom: 14},
  under: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8},
  button: {...wide, marginHorizontal: 32},
}));
