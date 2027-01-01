// Transaction details: the sheet that a row of the coin's transaction list opens (design option
// "A · Ledger", Max 2026-12-12: the layout of the Verus Mobile redesign in the Valu tokens).
// Header: "Transaction", the date, the status. Then the amount line with the coin, then one plain
// row per fact with the label above the value: From, To, Network fee, Message, Transaction ID.
// An address, the message and the id have the copy button (components/CopyButton.js). The last row
// opens the transaction in the block explorer of the chain (the phone's browser).
// Addresses and ids are sensitive: nothing here logs them.
import React from 'react';
import {View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import {explorers} from '../../utils/CoinData/CoinData';
import {SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import {formatCrypto} from '../logic/balances';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {CoinAvatar, MoneyIcon} from './parts';
import {explorerUrl, fiatText, STATUS_TEXT, txDateTime, txSides} from './moneyLogic';
import {ExplorerRow, TxRow, txidRow} from './TxRows';

function StatusBadge({status}) {
  const colors = useColors();
  const styles = useStyles();
  const pending = status !== 'confirmed';
  return (
    <View style={[styles.badge, {backgroundColor: pending ? colors.fillPending : colors.fillConfirmed}]} testID="money-tx-sheet-status">
      <MoneyIcon name={pending ? 'statusPending' : 'statusOk'} />
      <Text style={[type.labelSmall, {color: pending ? colors.highlight : colors.successSoft}]}>{STATUS_TEXT[status]}</Text>
    </View>
  );
}

// tx: a row of coinTransactions (moneyLogic.js). detail: the coin detail (useCoinDetail).
// A payment that was sent just now (transfer/DoneHost.js) and a conversion in the history (conversionRows.js) add: tx.gets (what a conversion gives, in place of
// the value), tx.facts (rows {id, label, value} after To), tx.note (a line at the end), tx.fees (rows
// {id, label, value}, in place of tx.fee) and tx.amountText: the amounts as its review showed them, to the last digit.
export default function TxSheet({visible, onClose, tx, detail}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  // Large system text: the status under the title, the amount under its label (no column too
  // narrow for a word; accessibility rule 6).
  const stacked = useStacked();
  if (!tx) return null;
  const ticker = tx.ticker ?? detail.ticker;
  const hidden = !detail.showBalance;
  // A fee paid in another currency (gas) has no price and no logo here.
  const priced = tx.ticker == null || tx.ticker === detail.ticker;
  const fiat = detail.rate != null ? tx.amount.multipliedBy(detail.rate) : null;
  const incoming = tx.kind === 'received' || tx.kind === 'interest';
  const {from, to, own} = txSides(tx);
  const time = txDateTime(tx.timestamp);
  const url = explorerUrl(detail.coin, tx.txid, explorers, detail.explorerSystemId);
  const side = (label, list, isOwn) =>
    list.map((address, i) => ({
      id: `${label}-${i}`,
      label,
      value: address,
      // The own place is a name ("Transparent", "alice@"), not an address.
      copy: isOwn ? null : address,
      copyLabel: 'address',
      mono: !isOwn && !address.includes('@'),
    }));

  const rows = [
    ...side('From', from, own === 'from'),
    ...side('To', to, own === 'to'),
    ...(tx.facts ?? []),
    ...(tx.fees ?? (tx.fee ? [{id: 'fee', label: 'Network fee', value: `${formatCrypto(tx.fee)} ${tx.feeTicker ?? detail.ticker}`}] : [])).map(f => (hidden ? {...f, value: '***'} : f)),
    tx.memo ? {id: 'message', label: 'Message', value: tx.memo, copy: tx.memo, copyLabel: 'message'} : null,
    tx.txid ? {id: 'txid', ...txidRow(tx.txid)} : null,
  ].filter(Boolean);

  return (
    <SheetFrame visible={visible} onClose={onClose} grabber fit cardStyle={styles.sheet} testID="money-tx-sheet">
      <SheetDragArea style={[styles.header, stacked && styles.stacked]}>
        <View style={styles.headerText}>
          <Text style={[type.titleSmall, styles.white]} accessibilityRole="header">
            Transaction
          </Text>
          {time ? <Text style={[type.body, styles.quiet]}>{time}</Text> : null}
        </View>
        {tx.status ? <StatusBadge status={tx.status} /> : null}
      </SheetDragArea>
      <SheetScroll style={styles.shrink} plain showsVerticalScrollIndicator={false}>
        <View style={[styles.amount, stacked && styles.amountStacked]}>
          {priced ? <CoinAvatar coin={detail.coin} size={40} ringColor={colors.sheet} /> : null}
          <Text style={[type.body, styles.quiet, !stacked && styles.amountLabel]}>{tx.label}</Text>
          <View style={[styles.amountRight, stacked && styles.amountRightStacked]}>
            <Text selectable={!hidden} style={[type.titleSmall, {color: incoming ? colors.successSoft : colors.text}]} testID="money-tx-sheet-amount">
              {hidden ? '***' : `${tx.sign}${tx.amountText ?? formatCrypto(tx.amount)} ${ticker}`}
            </Text>
            {tx.gets ? <Text style={[type.body, styles.quiet, !stacked && styles.gets]}>{hidden ? '***' : tx.gets}</Text> : priced && (hidden || fiat) ? <Text style={[type.body, styles.quiet]}>{hidden ? '***' : fiatText(detail.symbol, fiat)}</Text> : null}
          </View>
        </View>
        {rows.map(({id, ...row}) => (
          <TxRow key={id} {...row} testID={`money-tx-sheet-${id}`} />
        ))}
        {tx.note ? <Text style={[type.body, styles.quiet, styles.note]}>{tx.note}</Text> : null}
        <ExplorerRow url={url} testID="money-tx-sheet-explorer" />
      </SheetScroll>
    </SheetFrame>
  );
}

const useStyles = themedStyles(colors => ({
  white: {color: colors.text},
  quiet: {color: colors.textSecondary, opacity: 0.8},
  shrink: {flexShrink: 1},
  // As the "Where your <coin> is" sheet: padding 8 20 24, the title 12 under the handle.
  sheet: {paddingTop: 8, paddingHorizontal: 20, paddingBottom: 24},
  header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, paddingBottom: 20},
  headerText: {flexShrink: 1, gap: 2},
  stacked: {flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start'},
  amountStacked: {flexDirection: 'column', alignItems: 'flex-start'},
  amountRightStacked: {alignItems: 'flex-start'},
  // minHeight: the badge grows with the system text size (accessibility rule 6).
  badge: {flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30, paddingVertical: 4, paddingLeft: 10, paddingRight: 12, borderRadius: 15},
  amount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderSubtle,
  },
  // The label keeps its line; a long amount next to it wraps.
  amountLabel: {flexGrow: 1},
  amountRight: {alignItems: 'flex-end', gap: 2, flexShrink: 1},
  gets: {textAlign: 'right'},
  note: {paddingTop: 12},
}));
