// Money tab overview (Paper p-8-0, O00-O06): Total Balance with the hide button, the four actions,
// the Assets list and Recent activity. Balances, prices and the hide setting are the wallet's own
// (useMoneyData). Transfer, Buy and Sell open the screens the app has today, unchanged (Max,
// 2026-11-28). Recent activity is demo content (demoMoney.js): the wallet has no list for all assets.
import React, {useRef, useState} from 'react';
import {Platform, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useDispatch} from 'react-redux';
import {Canvas, LinearGradient, Rect, vec} from '@shopify/react-native-skia';
import BuySellSheet from '../../containers/Services/ServiceComponents/ValuService/BuySellSheet/BuySellSheet';
import {VALU_SERVICE_ID} from '../../utils/constants/services';
import Icon from '../components/Icon';
import {BackdropSourceContext} from '../components/Sheet';
import {formatFiat} from '../logic/balances';
import {formatAmount, formatUnitPrice} from '../logic/money';
import {colors, fonts, type} from '../theme/tokens';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';
import {CoinAvatar, ComingSheet} from './parts';
import {DEMO_ACTIVITY, DEMO_ACTIVITY_PENDING, DEMO_MONEY, useMoneyPreview} from './demoMoney';
import {useMoneyData} from './useMoneyData';

const HIDDEN_TOTAL = '••••••';
const HIDDEN = '••••';

const ACTIONS = [
  {key: 'receive', label: 'Receive', icon: 'arrowIn', color: colors.actionReceive},
  {key: 'transfer', label: 'Transfer', icon: 'arrowOut', color: colors.actionTransfer},
  {key: 'buy', label: 'Buy', icon: 'plus', color: colors.actionBuy},
  {key: 'sell', label: 'Sell', icon: 'minus', color: colors.actionSell},
];

const COMING = {
  manage: {
    title: 'Manage assets comes later',
    body: 'This build has no asset list to manage yet. To add or remove assets now, open the old wallet UI in Settings.',
  },
  activity: {
    title: 'All activity comes later',
    body: 'This build has no list of all transactions yet. The rows on Money are sample content.',
  },
};

function SectionHeader({title, link, onLink, testID}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={[type.label, styles.text]} accessibilityRole="header">
        {title}
      </Text>
      <Pressable onPress={onLink} hitSlop={12} accessibilityRole="button" testID={testID}>
        <Text style={styles.link}>{link}</Text>
      </Pressable>
    </View>
  );
}

function AssetRow({asset, symbol, hidden}) {
  const zero = asset.known && asset.crypto.isZero();
  const price = formatUnitPrice(asset.price);
  const fiat = formatFiat(asset.fiat);
  const valueColor = zero ? colors.textZero : colors.text;
  const amountColor = zero ? colors.textZero : colors.textTertiary;
  return (
    <View style={styles.row} testID={`money-asset-${asset.key}`}>
      <CoinAvatar coin={asset.coin} demo={asset.demo} />
      <View style={styles.rowMain}>
        <Text style={[type.label, styles.text]} numberOfLines={1}>
          {asset.name}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {price == null ? '—' : `${symbol}${price}`}
        </Text>
      </View>
      <View style={styles.rowEnd}>
        <Text style={[type.label, {color: hidden ? colors.text : valueColor}]} numberOfLines={1}>
          {hidden ? HIDDEN : !asset.known || fiat == null ? '—' : `${symbol}${fiat}`}
        </Text>
        <Text style={[styles.sub, {color: hidden ? colors.textTertiary : amountColor}]} numberOfLines={1}>
          {hidden ? HIDDEN : asset.known ? `${formatAmount(asset.crypto)} ${asset.ticker}` : '—'}
        </Text>
      </View>
    </View>
  );
}

function ActivityRow({row, hidden}) {
  const incoming = row.direction === 'in';
  return (
    <View style={styles.row} testID={`money-activity-${row.key}`}>
      <View style={styles.activityIcon}>
        <Icon name={incoming ? 'arrowIn' : 'arrowOut'} size={20} />
      </View>
      <View style={styles.rowMain}>
        <Text style={[type.label, styles.text]}>{row.title}</Text>
        <Text style={styles.sub} numberOfLines={1}>
          {row.pending ? <Text style={{color: colors.pending}}>Pending</Text> : null}
          {[row.pending ? '' : null, row.detail, row.time].filter(p => p != null).join(' · ')}
        </Text>
      </View>
      <View style={styles.rowEnd}>
        <Text style={[type.label, {color: incoming ? colors.successSoft : colors.text}]}>{hidden ? HIDDEN : row.amount}</Text>
        <Text style={styles.sub}>{hidden ? HIDDEN : row.fiat}</Text>
      </View>
    </View>
  );
}

// Paper "Scroll fade": 140 high, clear at the top, the surface colour from 55 % down.
function ScrollFade({width}) {
  return (
    <View pointerEvents="none" style={styles.fade}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Rect x={0} y={0} width={width} height={140}>
          <LinearGradient start={vec(0, 0)} end={vec(0, 140)} colors={['#29292900', colors.surface, colors.surface]} positions={[0, 0.55, 1]} />
        </Rect>
      </Canvas>
    </View>
  );
}

export default function MoneyScreen({navigation}) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const root = useRef(null);
  const preview = useMoneyPreview();
  const {assets, total, symbol, showBalance} = useMoneyData(preview);
  const [buySell, setBuySell] = useState(false);
  const [coming, setComing] = useState(null);
  const [width, setWidth] = useState(0);

  const hidden = !showBalance;
  const empty = assets.every(a => a.known && a.crypto.isZero());
  const fiat = formatFiat(total);
  const activity = !DEMO_MONEY && preview === 'live' ? null : preview === 'empty' ? [] : preview === 'pending' ? DEMO_ACTIVITY_PENDING : DEMO_ACTIVITY;

  const onAction = key => {
    if (key === 'receive') navigation.navigate('RedesignReceive');
    // The screens of the old Home "Transfer > Send or convert" and "Buy & sell", unchanged.
    else if (key === 'transfer') navigation.navigate('SendWizard');
    else setBuySell(true);
  };

  // Same hand-off as the old Home (Home.js _handleBuySellComplete).
  const onBuySellComplete = ({action, address}) => {
    setBuySell(false);
    navigation.navigate('Service', {
      service: VALU_SERVICE_ID,
      subScreen: action === 'sell' ? 'offRamp' : 'onRamp',
      subScreenData: {initialAddress: address},
    });
  };

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={styles.root} onLayout={e => setWidth(e.nativeEvent.layout.width)} testID="money-screen">
        <ScrollView
          style={{marginTop: insets.top}}
          contentContainerStyle={{paddingTop: 30, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom + 24}}
          showsVerticalScrollIndicator={false}>
          <View style={styles.balance} testID="money-balance">
            <View style={styles.balanceHeader}>
              <Text style={[type.labelSmall, styles.text]}>Total Balance</Text>
              {/* Paper O01: an empty wallet has no hide button. Empty means no funds, not a zero
                  total: a funded wallet with no prices also totals zero. */}
              {empty && !hidden ? null : (
                <Pressable
                  onPress={() => dispatch({type: 'SET_BALANCE_SHOW'})}
                  accessibilityRole="button"
                  accessibilityLabel={hidden ? 'Show balances' : 'Hide balances'}
                  hitSlop={6}
                  testID="money-hide"
                  style={styles.eye}>
                  <Icon name={hidden ? 'eyeOff' : 'eyeOpen'} />
                </Pressable>
              )}
            </View>
            <Text style={[type.display, styles.text]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} testID="money-total">
              {hidden ? (
                HIDDEN_TOTAL
              ) : (
                <>
                  {symbol}
                  <Text style={{color: empty ? colors.textTotalZero : colors.text}}>{fiat}</Text>
                </>
              )}
            </Text>
          </View>

          <View style={styles.actions}>
            {ACTIONS.map(a => (
              <Pressable
                key={a.key}
                onPress={() => onAction(a.key)}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                testID={`money-${a.key}`}
                style={({pressed}) => [styles.action, pressed && styles.pressed]}>
                <View style={[styles.actionCircle, {backgroundColor: a.color}]}>
                  <Icon name={a.icon} />
                </View>
                <Text style={[type.labelSmall, styles.text]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.section}>
            <SectionHeader title="Assets" link="Manage" onLink={() => setComing(COMING.manage)} testID="money-manage" />
            {assets.map(asset => (
              <AssetRow key={asset.key} asset={asset} symbol={symbol} hidden={hidden} />
            ))}
          </View>

          {activity ? (
            <View style={[styles.section, styles.activitySection]}>
              <SectionHeader title="Recent activity" link="See all" onLink={() => setComing(COMING.activity)} testID="money-see-all" />
              {activity.length ? (
                activity.map(row => <ActivityRow key={row.key} row={row} hidden={hidden} />)
              ) : (
                <View style={styles.emptyActivity}>
                  <Text style={styles.emptyText}>No transactions yet</Text>
                </View>
              )}
            </View>
          ) : null}
        </ScrollView>
        {width ? <ScrollFade width={width} /> : null}

        {/* Mounted only while open, as the old Home (Home.render.js): the sheet returns early
            before a hook, so a hidden mount crashes when it opens. */}
        {buySell ? <BuySellSheet visible onClose={() => setBuySell(false)} onComplete={onBuySellComplete} /> : null}
        <ComingSheet topic={coming} onClose={() => setComing(null)} testID="money-coming-sheet" />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  text: {color: colors.text},
  balance: {paddingHorizontal: 16, gap: 2},
  balanceHeader: {height: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  eye: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fillIconButton},
  actions: {marginTop: 26, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between'},
  action: {width: 80, alignItems: 'center', gap: 8},
  actionCircle: {width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.7},
  section: {marginTop: 24, paddingHorizontal: 16},
  activitySection: {marginTop: 32},
  sectionHeader: {height: 24, marginBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  link: {fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18, color: colors.accent, ...(Platform.OS === 'android' ? {includeFontPadding: false} : null)},
  row: {height: 72, flexDirection: 'row', alignItems: 'center', gap: 12},
  rowMain: {flex: 1, gap: 3},
  rowEnd: {alignItems: 'flex-end', gap: 3, flexShrink: 0, maxWidth: '55%'},
  sub: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.textTertiary, ...(Platform.OS === 'android' ? {includeFontPadding: false} : null)},
  activityIcon: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fillIconButton},
  emptyActivity: {height: 96, alignItems: 'center', justifyContent: 'center'},
  emptyText: {...type.body, color: colors.textTertiary},
  fade: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 140},
});
