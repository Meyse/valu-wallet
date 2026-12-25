// Money details (Figma "Screens V3" > Money details, frames 2 and 3; approved Money mockup, screen 2):
// back, Total Balance, the bar chart with its range row, and the wallet's coins. A coin opens the
// coin detail.
import React, {useState} from 'react';
import {Platform, Pressable, ScrollView, View, useWindowDimensions} from 'react-native';
import {Text, stackStyles, useStacked} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import {formatCrypto} from '../logic/balances';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {BalanceBlock, BarChart, useChartPoint, CoinAvatar, MoneyIcon, RangeRow, chartWidth} from './parts';
import {fiatText, flatSeries, sampleSeries, scrubLabel} from './moneyLogic';
import {useSampleChart} from './moneyPreview';
import {useMoneyOverview} from './useMoneyData';
import {pressedStyle, rippleClip, useRipples} from '../components/press';

// Mockup: the balance block starts 27 under the back button; a small phone keeps that room.
const TALL = 740;

function AssetRow({asset, symbol, showBalance, divider, onPress}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const fiat = fiatText(symbol, asset.fiat);
  const amount = `${asset.known ? formatCrypto(asset.crypto) : '—'} ${asset.ticker}`;
  const funded = asset.fiat != null && asset.fiat.isGreaterThan(0);
  // Large system text: the value under the name, and the name wraps instead of shrinking (it would
  // get smaller while the values grow).
  const stacked = useStacked();
  const {fontScale} = useWindowDimensions();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={showBalance ? `${asset.name}, ${amount}, ${fiat}` : asset.name}
      testID={`money-asset-${asset.key}`}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, {opacity: 0.8})]}>
      <View style={styles.rowIcon}>
        <CoinAvatar coin={asset.coin} />
      </View>
      <View style={[styles.rowBody, divider && styles.divider]}>
        <View style={[styles.rowTop, stacked && stackStyles.column]}>
          {/* a11y-reason: shrinks to fit at the default text size only; larger text wraps the name. */}
          <Text style={[type.label, styles.white, styles.shrink]} numberOfLines={1} adjustsFontSizeToFit={fontScale <= 1} minimumFontScale={0.75}>
            {asset.name}
          </Text>
          <View style={[styles.rowRight, stacked && styles.rowRightStacked]}>
            <Text style={[styles.small, styles.shrink, {color: funded && showBalance ? colors.text : colors.textSecondary}]} numberOfLines={1}>
              {showBalance ? fiat : '***'}
            </Text>
            <MoneyIcon name="rowChevron" />
          </View>
        </View>
        <Text style={[styles.small, styles.quiet]} numberOfLines={1}>
          {showBalance ? amount : `*** ${asset.ticker}`}
        </Text>
      </View>
    </Pressable>
  );
}

// iOS: the glass back button floats over the scrolling content. Android: the back arrow has no
// fill, so the content ends under the top bar (as on the coin screen).
const BAR_COVERS = Platform.OS === 'ios';

export default function MoneyDetailsScreen({navigation}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const top = useTopBarTop();
  const {width, height} = useWindowDimensions();
  const {assets, total, symbol, showBalance} = useMoneyOverview();
  const sample = useSampleChart();
  const [range, setRange] = useState('1D');
  const point = useChartPoint(range, navigation);
  const series = sample && showBalance ? sampleSeries(range, total.toNumber()) : flatSeries();

  const amount = !showBalance ? '***' : scrub ? fiatText(symbol, scrub.value) : fiatText(symbol, total);
  const scrub = point.shown >= 0 && series.values ? {label: scrubLabel(range, point.shown), value: series.values[point.shown]} : null;

  return (
    <View style={styles.root} testID="money-details">
      <ScrollView
        style={{marginTop: BAR_COVERS ? insets.top : top + BACK_SIZE}}
        contentContainerStyle={{
          paddingTop: (BAR_COVERS ? top - insets.top + BACK_SIZE : 0) + (height >= TALL ? 32 : 0),
          paddingBottom: insets.bottom + 32,
          paddingHorizontal: 20,
        }}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!point.dragging}>
        <BalanceBlock label="Total Balance" amount={amount} scrubLabel={scrub?.label}
                step={scrub ? point.step : undefined} testID="money-details-total" />
        <View style={styles.chart}>
          <BarChart
            series={series}
            width={chartWidth(width)}
            onScrub={point.onScrub}
            pin={point.pin}
            onPin={point.setPin}
            label="Balance over time"
            describe={(i, value) => `${scrubLabel(range, i)}, ${fiatText(symbol, value)}`}
            testID="money-details-chart"
          />
        </View>
        <View style={styles.ranges}>
          <RangeRow value={range} onChange={setRange} testID="money-details-range" />
        </View>
        {assets.length ? (
          <View style={styles.list} testID="money-details-assets">
            {assets.map((asset, i) => (
              <AssetRow
                key={asset.key}
                asset={asset}
                symbol={symbol}
                showBalance={showBalance}
                divider={i < assets.length - 1}
                onPress={() => navigation.navigate('RedesignCoin', {coinId: asset.key})}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  white: {color: colors.text},
  shrink: {flexShrink: 1},
  // Mockup: chart 22 below the balance block, range row 10 below the chart, list 29 below that.
  chart: {marginTop: -2},
  ranges: {marginTop: 10, marginBottom: 29},
  // Mockup .list: #00000052, radius 24, padding 0 16.
  list: {backgroundColor: colors.fillSubtle, borderRadius: 24, paddingHorizontal: 16},
  row: {flexDirection: 'row', gap: 16, paddingTop: 16},
  rowIcon: {paddingBottom: 16},
  rowBody: {flex: 1, minWidth: 0, paddingBottom: 16},
  divider: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  rowTop: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, minHeight: 24},
  rowRight: {flexDirection: 'row', alignItems: 'center', flexShrink: 0, maxWidth: '60%', minHeight: 24},
  rowRightStacked: {maxWidth: '100%', flexShrink: 1},
  small: {fontFamily: type.body.fontFamily, fontSize: 13, lineHeight: 16},
  quiet: {color: colors.textSecondary, opacity: 0.8},
}));
