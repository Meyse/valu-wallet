// Coin detail (approved Money mockup, screen 3; Figma has no frame for it): header with the coin's
// fiat total, amount, "In N addresses" (read-only sheet "Where your <coin> is"), pending line and the
// "Bridged from Ethereum" pill, the coin chart, the actions on one row (Receive opens the Receive
// sheet for this coin; Send and Convert open transfer/ with it), and the coin's transactions. A row opens
// the transaction's details (TxSheet.js). Before its launch a coin has "Convert at launch" in place of the
// chart and the actions (transfer/LaunchPanel.js).
import React, {useEffect, useRef, useState} from 'react';
import {FlatList, Platform, Pressable, View, useWindowDimensions} from 'react-native';
import {Text, stackStyles, useStacked} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import {BackdropSourceContext, SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import {formatCrypto} from '../logic/balances';
import {fonts, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {ActionRow, BalanceBlock, BarChart, useChartPoint, CoinAvatar, MoneyIcon, RangeRow, chartWidth} from './parts';
import {fiatText, flatSeries, fundedPlaces, sampleSeries, scrubLabel, STATUS_TEXT, txTime} from './moneyLogic';
import {useSampleChart} from './moneyPreview';
import {useCoinDetail} from './useMoneyData';
import ReceiveSheet from './ReceiveSheet';
import TxSheet from './TxSheet';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {MODE, useTransferAvailability} from '../transfer/engine';
import LaunchPanel, {useLaunch} from '../transfer/LaunchPanel';
import NothingSheet from '../transfer/NothingSheet';
import {openTransfer, transferRuns} from '../transfer/openTransfer';
import {pressedStyle, rippleClip, useRipples} from '../components/press';

// Sell exists for USDC on Verus only (the Valu off-ramp sells vUSDC.vETH).
const SELLS = new Set(['vUSDC.vETH']);

// iOS: the glass back button floats over the scrolling content. Android: the back arrow has no
// fill, so the list ends under the top bar; a row or the "Transactions" heading under the arrow
// was not readable.
const BAR_COVERS = Platform.OS === 'ios';

// On a narrower window half a row is too little for "Conversion", or for an amount with 8 decimals and its coin.
const SIDE_BY_SIDE_WIDTH = 390;

const placesLabel = n => `In ${n} ${n === 1 ? 'address' : 'addresses'}`;

function PlaceRow({place, detail}) {
  const styles = useStyles();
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
  const styles = useStyles('sheet');
  return (
    <SheetFrame visible={visible} onClose={onClose} grabber fit cardStyle={styles.sheet} testID="money-places-sheet">
      <SheetDragArea>
        <Text style={[type.titleSmall, styles.white, styles.sheetTitle]} accessibilityRole="header">
          {`Where your ${detail.name} is`}
        </Text>
      </SheetDragArea>
      <SheetScroll style={styles.shrink} contentContainerStyle={styles.placeList} plain>
        {places.map(place => (
          <PlaceRow key={place.key} place={place} detail={detail} />
        ))}
      </SheetScroll>
    </SheetFrame>
  );
}

function TxRow({tx, detail, first, last, onPress}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  // A fee paid in another currency (gas) has no price here: no fiat line.
  const otherCurrency = tx.ticker != null && tx.ticker !== detail.ticker;
  const fiat = detail.rate != null && !otherCurrency ? tx.amount.multipliedBy(detail.rate) : null;
  const incoming = tx.kind === 'received' || tx.kind === 'interest';
  const icon = incoming ? 'txIn' : tx.kind === 'self' || tx.label === 'Network fee' ? 'txFee' : 'txOut';
  const time = txTime(tx.timestamp);
  const amount = detail.showBalance ? `${tx.sign}${formatCrypto(tx.amount)} ${tx.ticker ?? detail.ticker}` : '***';
  // Large system text or a narrow phone: the amount under the title, so neither column is too narrow for a word.
  // Else the three parts are side by side in the row.
  const {width} = useWindowDimensions();
  const largeText = useStacked();
  const stacked = largeText || width < SIDE_BY_SIDE_WIDTH;
  // The row says what it is as soon as the chain does. A conversion has a line for its coin and its receiver (conversionRows.js).
  const {onRow} = detail;
  useEffect(() => {
    if (tx.transfer) onRow?.(tx);
  }, [tx, onRow]);
  const waits = tx.pending ? STATUS_TEXT.pending : tx.status === 'block' ? STATUS_TEXT.block : null;
  const mid = (
    <View style={[styles.txMid, stacked && stackStyles.part]}>
      <Text style={[type.label, styles.white]} numberOfLines={tx.transfer ? 3 : 1}>
        {tx.title}
      </Text>
      {tx.sub ? <Text style={[styles.small, styles.quiet]}>{tx.sub}</Text> : null}
      {time ? <Text style={[styles.small, styles.quiet]}>{time}</Text> : null}
    </View>
  );
  const right = (
    <View style={[styles.txRight, stacked && [stackStyles.part, stackStyles.start]]}>
      <Text style={[styles.smallStrong, {color: incoming ? colors.successSoft : colors.text}]} numberOfLines={stacked ? undefined : 1}>
        {amount}
      </Text>
      {waits ? (
        <Text style={[styles.smallStrong, {color: colors.highlight}]}>{waits}</Text>
      ) : otherCurrency ? null : (
        <Text style={[styles.small, styles.quiet]}>{detail.showBalance ? fiatText(detail.symbol, fiat) : '***'}</Text>
      )}
    </View>
  );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[tx.spoken ?? tx.title, time, amount, waits].filter(Boolean).join(', ')}
      accessibilityHint="Shows the details"
      testID="money-tx-row"
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.listPart, first && styles.listTop, last && styles.listBottom, pressedStyle(pressed, styles.listPressed)]}>
      <View style={[styles.tx, !last && styles.divider]}>
        <View style={styles.txIcon}>
          <MoneyIcon name={icon} />
        </View>
        {stacked ? (
          <View style={[styles.txPair, styles.txPairStacked]}>
            {mid}
            {right}
          </View>
        ) : (
          <>
            {mid}
            {right}
          </>
        )}
      </View>
    </Pressable>
  );
}

// The list when it has no rows: loading, error or "No transactions yet".
function HistoryNote({history}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={[styles.listPart, styles.listTop, styles.listBottom]}>
      {history === 'empty' ? (
        <View style={styles.empty} testID="money-tx-empty">
          <View style={styles.emptyIcon}>
            <MoneyIcon name="history" />
          </View>
          <Text style={[type.body, {color: colors.textSecondary}]}>No transactions yet</Text>
        </View>
      ) : (
        <Text style={[type.body, styles.listNote]} testID="money-tx-status">
          {history === 'error' ? 'Unable to load transactions' : 'Loading transactions'}
        </Text>
      )}
    </View>
  );
}

export default function CoinDetailScreen({navigation, route}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const top = useTopBarTop();
  const {width} = useWindowDimensions();
  const detail = useCoinDetail(route.params?.coinId);
  const sample = useSampleChart();
  const [range, setRange] = useState('1D');
  const point = useChartPoint(range, navigation);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  // The open transaction: its row at the press, and whether its sheet shows. The row stays while
  // the sheet slides away.
  const [txOpen, setTxOpen] = useState(false);
  const [txPicked, setTxPicked] = useState(null);
  const root = useRef(null);
  const launch = useLaunch(detail?.coin);
  const can = useTransferAvailability({coinId: route.params?.coinId});
  // null, or the side that has nothing to use: MODE.SEND or MODE.CONVERT. It stays while its sheet slides away.
  const [nothing, setNothing] = useState({open: false, mode: MODE.SEND});
  const next = useAfterDismiss();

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
  const scrub = point.shown >= 0 && series.values ? {label: scrubLabel(range, point.shown), value: series.values[point.shown]} : null;
  const amount = !showBalance ? '***' : scrub ? fiatText(detail.symbol, scrub.value) : fiatText(detail.symbol, fiatTotal);
  const actions = ['receive', 'send', 'convert', ...(SELLS.has(detail.ticker) ? ['sell'] : [])];
  const transfer = mode => {
    if ((mode === MODE.SEND ? can.canSend : can.canConvert) || transferRuns()) openTransfer(navigation, {mode, coinId: detail.coin.id});
    else setNothing({open: true, mode});
  };
  const pending = showBalance && detail.pending?.isGreaterThan(0) ? detail.pending : null;
  // The newest data of the open transaction (a pending one confirms while the sheet shows).
  const txShown = txPicked ? (detail.transactions.find(tx => tx.key === txPicked.key) ?? txPicked) : null;
  const openTx = tx => {
    setTxPicked(tx);
    setTxOpen(true);
  };

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={styles.root} testID="money-coin">
        {/* A long history renders as it scrolls: the header is the list's header. */}
        <FlatList
          data={detail.transactions}
          keyExtractor={tx => tx.key}
          renderItem={({item, index}) => (
            <TxRow
              tx={item}
              detail={detail}
              first={index === 0}
              last={index === detail.transactions.length - 1}
              onPress={() => openTx(item)}
            />
          )}
          ListHeaderComponent={
            <View>
              <BalanceBlock
                label={detail.name}
                leading={<CoinAvatar coin={detail.coin} size={20} badge={false} />}
                trailing={null}
                amount={amount}
                scrubLabel={scrub?.label}
                step={scrub ? point.step : undefined}
                style={styles.header}
                testID="money-coin-total"
              />
              <View style={styles.headerSub}>
                <Text style={[type.body, styles.quiet]} testID="money-coin-amount">
                  {showBalance ? `${detail.known ? formatCrypto(detail.crypto) : '—'} ${detail.ticker}` : `*** ${detail.ticker}`}
                </Text>
                {places.length > 0 && showBalance ? (
                  <Pressable
                    hitSlop={8}
                    onPress={() => setPlacesOpen(true)}
                    accessibilityRole="button"
                    testID="money-coin-places"
                    android_ripple={RIPPLE}
                    style={({pressed}) => [rippleClip, styles.placesLine, pressedStyle(pressed, {backgroundColor: colors.borderSubtle})]}>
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
              {launch ? (
                <LaunchPanel
                  coin={detail.coin}
                  launch={launch}
                  hidden={!showBalance}
                  onConvert={() => openTransfer(navigation, {mode: MODE.CONVERT, targetCurrencyId: launch.currencyId, payWith: launch.accepted})}
                />
              ) : (
              <>
              <View style={styles.chart}>
                <BarChart
                  series={series}
                  width={chartWidth(width)}
                  onScrub={point.onScrub}
                  pin={point.pin}
                  onPin={point.setPin}
                  label="Value over time"
                  describe={(i, value) => `${scrubLabel(range, i)}, ${fiatText(detail.symbol, value)}`}
                  testID="money-coin-chart"
                />
              </View>
              <View style={styles.ranges}>
                <RangeRow value={range} onChange={setRange} testID="money-coin-range" />
              </View>
              <View style={styles.actions}>
                <ActionRow kinds={actions} handlers={{receive: () => setReceiveOpen(true), send: () => transfer(MODE.SEND), convert: () => transfer(MODE.CONVERT)}} testID="money-coin-action" />
              </View>
              </>
              )}
              <Text style={[type.label, styles.white, styles.h2]} accessibilityRole="header">
                Transactions
              </Text>
            </View>
          }
          ListEmptyComponent={<HistoryNote history={detail.history} />}
          initialNumToRender={12}
          style={{marginTop: BAR_COVERS ? insets.top : top + BACK_SIZE}}
          contentContainerStyle={{
            paddingTop: BAR_COVERS ? top - insets.top + BACK_SIZE + 8 : 8,
            paddingBottom: insets.bottom + 40,
            paddingHorizontal: 20,
          }}
          showsVerticalScrollIndicator={false}
          scrollEnabled={!point.dragging}
        />
        <TopBar onBack={() => navigation.goBack()} />
        <PlacesSheet visible={placesOpen} onClose={() => setPlacesOpen(false)} detail={detail} places={places} />
        <TxSheet visible={txOpen} onClose={() => setTxOpen(false)} tx={txShown} detail={detail} />
        <ReceiveSheet visible={receiveOpen} onClose={() => setReceiveOpen(false)} coinId={detail.coin.id} />
        <NothingSheet
          visible={nothing.open}
          convert={nothing.mode === MODE.CONVERT}
          reason={can.reason ?? 'none'}
          ticker={detail.ticker}
          onClose={() => setNothing(n => ({...n, open: false}))}
          onDismiss={() => next.dismissed('nothing')}
          onReceive={() => {
            setNothing(n => ({...n, open: false}));
            next.after('nothing', () => setReceiveOpen(true));
          }}
        />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const useStyles = themedStyles(colors => ({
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
  // Mockup .list (#00000052, radius 24, padding 0 16), drawn per row so the list can virtualise.
  listPart: {backgroundColor: colors.fillSubtle, paddingHorizontal: 16},
  listTop: {borderTopLeftRadius: 24, borderTopRightRadius: 24},
  listBottom: {borderBottomLeftRadius: 24, borderBottomRightRadius: 24},
  listPressed: {opacity: 0.8},
  listNote: {color: colors.textSecondary, paddingVertical: 24, textAlign: 'center'},
  tx: {flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 14},
  divider: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  txIcon: {width: 40, height: 40, borderRadius: 20, backgroundColor: colors.fillIconButton, alignItems: 'center', justifyContent: 'center'},
  // Large text or a narrow phone: the title above the amount, next to the icon.
  txPair: {flex: 1, minWidth: 0},
  txPairStacked: {flexDirection: 'column', alignItems: 'flex-start', gap: 4},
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
}));
