// Coin detail (approved Money mockup, screen 3; Figma has no frame for it): header with the coin's
// fiat total, amount, "In N addresses" (read-only sheet "Where your <coin> is"), pending line and the
// "Bridged from Ethereum" pill, the coin chart, the actions (not tappable in this round), and the
// coin's transactions. Rows have no detail sheet in this round.
import React, {useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import {BackdropSourceContext, SheetDragArea, SheetFrame} from '../components/Sheet';
import {formatCrypto} from '../logic/balances';
import {colors, fonts, type} from '../theme/tokens';
import {ActionGrid, BalanceBlock, BarChart, CoinAvatar, MoneyIcon, RangeRow, chartWidth} from './parts';
import {fiatText, flatSeries, fundedPlaces, sampleSeries, scrubLabel, txTime} from './moneyLogic';
import {useSampleChart} from './moneyPreview';
import {useCoinDetail} from './useMoneyData';

// Sell exists for USDC on Verus only (the Valu off-ramp sells vUSDC.vETH).
const SELLS = new Set(['vUSDC.vETH']);

const placesLabel = n => `In ${n} ${n === 1 ? 'address' : 'addresses'}`;

function PlaceRow({place, detail}) {
  const fiat = detail.rate != null ? place.crypto.multipliedBy(detail.rate) : null;
  return (
    <View style={styles.place} testID={`money-place-${place.kind}`}>
      <View style={styles.placeLeft}>
        <Text style={[type.label, styles.white]} numberOfLines={1}>
          {place.title}
        </Text>
        {place.sub ? (
          <Text style={[type.caption, styles.quiet]} numberOfLines={1}>
            {place.sub}
          </Text>
        ) : null}
      </View>
      <View style={styles.placeRight}>
        <Text style={[type.label, styles.white]} numberOfLines={1}>
          {`${formatCrypto(place.crypto)} ${detail.ticker}`}
        </Text>
        <Text style={[type.caption, styles.quiet]}>{fiatText(detail.symbol, fiat)}</Text>
      </View>
    </View>
  );
}

function PlacesSheet({visible, onClose, detail, places}) {
  return (
    <SheetFrame visible={visible} onClose={onClose} grabber fit cardStyle={styles.sheet} testID="money-places-sheet">
      <SheetDragArea>
        <Text style={[type.titleSmall, styles.white, styles.sheetTitle]} accessibilityRole="header">
          {`Where your ${detail.name} is`}
        </Text>
      </SheetDragArea>
      <ScrollView style={styles.shrink} contentContainerStyle={styles.placeList}>
        {places.map(place => (
          <PlaceRow key={place.key} place={place} detail={detail} />
        ))}
      </ScrollView>
    </SheetFrame>
  );
}

function TxRow({tx, detail, divider}) {
  const fiat = detail.rate != null ? tx.amount.multipliedBy(detail.rate) : null;
  const incoming = tx.kind === 'received' || tx.kind === 'interest';
  const icon = incoming ? 'txIn' : tx.kind === 'self' ? 'txFee' : 'txOut';
  const time = txTime(tx.timestamp);
  const amount = detail.showBalance ? `${tx.sign}${formatCrypto(tx.amount)} ${detail.ticker}` : '***';
  return (
    <View
      style={[styles.tx, divider && styles.divider]}
      accessible
      accessibilityLabel={[tx.title, time, amount, tx.pending ? 'Pending' : null].filter(Boolean).join(', ')}
      testID="money-tx-row">
      <View style={styles.txIcon}>
        <MoneyIcon name={icon} />
      </View>
      <View style={styles.txMid}>
        <Text style={[type.label, styles.white]} numberOfLines={1}>
          {tx.title}
        </Text>
        {time ? <Text style={[styles.small, styles.quiet]}>{time}</Text> : null}
      </View>
      <View style={styles.txRight}>
        <Text style={[styles.smallStrong, {color: incoming ? colors.successSoft : colors.text}]} numberOfLines={1}>
          {amount}
        </Text>
        {tx.pending ? (
          <Text style={[styles.smallStrong, {color: colors.highlight}]}>Pending</Text>
        ) : (
          <Text style={[styles.small, styles.quiet]}>{detail.showBalance ? fiatText(detail.symbol, fiat) : '***'}</Text>
        )}
      </View>
    </View>
  );
}

function Transactions({detail}) {
  const list = detail.transactions;
  let body;
  if (list == null) {
    body = (
      <Text style={[type.body, styles.listNote]} testID="money-tx-status">
        {detail.transactionsError ? 'Unable to load transactions' : 'Loading transactions'}
      </Text>
    );
  } else if (!list.length) {
    body = (
      <View style={styles.empty} testID="money-tx-empty">
        <View style={styles.emptyIcon}>
          <MoneyIcon name="history" />
        </View>
        <Text style={[type.body, {color: colors.textSecondary}]}>No transactions yet</Text>
      </View>
    );
  } else {
    body = list.map((tx, i) => <TxRow key={tx.key} tx={tx} detail={detail} divider={i < list.length - 1} />);
  }
  return (
    <>
      <Text style={[type.label, styles.white, styles.h2]} accessibilityRole="header">
        Transactions
      </Text>
      <View style={styles.list}>{body}</View>
    </>
  );
}

export default function CoinDetailScreen({navigation, route}) {
  const insets = useSafeAreaInsets();
  const top = useTopBarTop();
  const {width} = useWindowDimensions();
  const detail = useCoinDetail(route.params?.coinId);
  const sample = useSampleChart();
  const [range, setRange] = useState('1D');
  const [scrub, setScrub] = useState(null);
  const [placesOpen, setPlacesOpen] = useState(false);
  const root = useRef(null);

  if (!detail) {
    return (
      <View style={styles.root}>
        <TopBar onBack={() => navigation.goBack()} />
      </View>
    );
  }

  const {showBalance} = detail;
  const places = fundedPlaces(detail.places);
  const fiatTotal = detail.fiat;
  const hasValue = fiatTotal != null && fiatTotal.isGreaterThan(0);
  // Mockup: a coin with no value draws the flat chart, also in the sample preview.
  const series = sample && showBalance && hasValue ? sampleSeries(range, fiatTotal.toNumber()) : flatSeries();
  const amount = !showBalance ? '***' : scrub ? fiatText(detail.symbol, scrub.value) : fiatText(detail.symbol, fiatTotal);
  const onScrub = (i, value) => setScrub(i < 0 ? null : {label: scrubLabel(range, i), value});
  const actions = ['receive', 'transfer', 'convert', ...(SELLS.has(detail.ticker) ? ['sell'] : [])];
  const pending = showBalance && detail.pending?.isGreaterThan(0) ? detail.pending : null;

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={styles.root} testID="money-coin">
        <ScrollView
          contentContainerStyle={{paddingTop: top + BACK_SIZE + 8, paddingBottom: insets.bottom + 40, paddingHorizontal: 20}}
          showsVerticalScrollIndicator={false}
          scrollEnabled={!scrub}>
          <BalanceBlock
            label={detail.name}
            leading={<CoinAvatar coin={detail.coin} size={20} badge={false} />}
            trailing={null}
            amount={amount}
            scrubLabel={scrub?.label}
            style={styles.header}
            testID="money-coin-total"
          />
          <View style={styles.headerSub}>
            <Text style={[type.body, styles.quiet]} testID="money-coin-amount">
              {showBalance ? `${detail.known ? formatCrypto(detail.crypto) : '—'} ${detail.ticker}` : `*** ${detail.ticker}`}
            </Text>
            {places.length > 0 && showBalance ? (
              <Pressable
                onPress={() => setPlacesOpen(true)}
                accessibilityRole="button"
                testID="money-coin-places"
                style={({pressed}) => [styles.placesLine, pressed && {backgroundColor: colors.borderSubtle}]}>
                <Text style={[styles.small, {color: colors.textSecondary}]}>{placesLabel(places.length)}</Text>
                <MoneyIcon name="smallChevron" />
              </Pressable>
            ) : null}
            {pending ? (
              <Text style={styles.pending} testID="money-coin-pending">
                {`+${formatCrypto(pending)} ${detail.ticker} pending`}
              </Text>
            ) : null}
            {detail.bridged ? (
              <View style={styles.pill} testID="money-coin-bridged">
                <Text style={styles.pillText}>Bridged from Ethereum</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.chart}>
            <BarChart series={series} width={chartWidth(width)} onScrub={onScrub} label="Value over time" testID="money-coin-chart" />
          </View>
          <View style={styles.ranges}>
            <RangeRow value={range} onChange={setRange} testID="money-coin-range" />
          </View>
          <View style={styles.actions}>
            <ActionGrid kinds={actions} compact testID="money-coin-action" />
          </View>
          <Transactions detail={detail} />
        </ScrollView>
        <TopBar onBack={() => navigation.goBack()} />
        <PlacesSheet visible={placesOpen} onClose={() => setPlacesOpen(false)} detail={detail} places={places} />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  white: {color: colors.text},
  quiet: {color: colors.textSecondary, opacity: 0.8},
  shrink: {flexShrink: 1},
  small: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16},
  smallStrong: {fontFamily: fonts.semibold, fontSize: 13, lineHeight: 16},
  // Mockup #s-coin .total: padding 24 0 20; the lines under it start 4 higher, 8 apart.
  header: {paddingTop: 24, paddingBottom: 20},
  headerSub: {alignItems: 'center', gap: 8, marginTop: -4},
  placesLine: {flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32, paddingLeft: 8, paddingRight: 4, borderRadius: 16},
  pending: {fontFamily: fonts.semibold, fontSize: 12, lineHeight: 15, color: colors.highlight},
  pill: {minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.primary, justifyContent: 'center'},
  pillText: {fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.textOnPrimary},
  chart: {marginTop: 22},
  ranges: {marginTop: 10},
  actions: {marginTop: 20},
  h2: {marginTop: 28, marginBottom: 12, marginHorizontal: 4},
  list: {backgroundColor: colors.fillSubtle, borderRadius: 24, paddingHorizontal: 16},
  listNote: {color: colors.textSecondary, paddingVertical: 24, textAlign: 'center'},
  tx: {flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14},
  divider: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  txIcon: {width: 40, height: 40, borderRadius: 20, backgroundColor: colors.fillIconButton, alignItems: 'center', justifyContent: 'center'},
  txMid: {flex: 1, minWidth: 0},
  txRight: {alignItems: 'flex-end', flexShrink: 1, maxWidth: '50%'},
  empty: {alignItems: 'center', gap: 12, paddingVertical: 36, paddingHorizontal: 16},
  emptyIcon: {width: 48, height: 48, borderRadius: 24, backgroundColor: colors.borderSubtle, alignItems: 'center', justifyContent: 'center'},
  // Mockup .sheet: padding 8 20 24; .plist gap 8, 16 under the title.
  sheet: {paddingTop: 8, paddingHorizontal: 20, paddingBottom: 24},
  sheetTitle: {marginTop: 12},
  placeList: {gap: 8, paddingTop: 16},
  place: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.fillSubtle,
  },
  placeLeft: {flex: 1, minWidth: 0, gap: 3},
  placeRight: {alignItems: 'flex-end', gap: 3, flexShrink: 0, maxWidth: '55%'},
});
