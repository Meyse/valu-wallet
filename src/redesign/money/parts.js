// Parts shared by the three Money screens (approved Money mockup, Figma "Screens V3").
import React, {useMemo, useRef, useState} from 'react';
import {PanResponder, Pressable, StyleSheet, Text, View} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop, SvgXml} from 'react-native-svg';
import {getSimpleLogo} from '../../utils/CoinData/Graphics';
import {assetPresentation} from '../logic/assetPresentation';
import {colors, fonts, type} from '../theme/tokens';
import {BAR_COUNT, BAR_MAX, CHART_RANGES} from './moneyLogic';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';

// ---------- icons (mockup source; Figma "Screens V3") ----------
const ROUND = 'stroke-linecap="round" stroke-linejoin="round" stroke="white"';
const svg24 = body => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
export const MONEY_ICONS = {
  receive: svg24(
    `<path d="M13.9 9.2C13.2754 9.03809 12.4075 8.8 11.7118 8.8C8.28109 8.8 5.5 10.9341 5.5 13.5666C5.5 15.0794 6.41835 16.4276 7.85059 17.3009L7.46254 18.5807C7.36908 18.889 7.59977 19.2 7.92189 19.2H9.33318C9.43708 19.2 9.53818 19.1663 9.62129 19.1039L10.737 18.2666H12.6865L13.8022 19.1039C13.8853 19.1663 13.9864 19.2 14.0903 19.2H15.5016C15.8237 19.2 16.0544 18.889 15.9609 18.5807L15.5729 17.3009C16.4262 16.7806 17.097 16.0918 17.5 15.3" ${ROUND}/>` +
      `<path d="M13.9 9.2L17.5 8L17.4328 10.9026L19.1 11.6V14.4L17.5593 15.2" ${ROUND}/>` +
      `<path d="M14.7 12.8C14.4791 12.8 14.3 12.6209 14.3 12.4C14.3 12.1791 14.4791 12 14.7 12C14.9209 12 15.1 12.1791 15.1 12.4C15.1 12.6209 14.9209 12.8 14.7 12.8Z" fill="black" ${ROUND}/>` +
      `<path d="M3.9 10.4C3.9 10.4 3.9 12.32 5.5 12.8" ${ROUND}/>` +
      '<path d="M12.5406 8.60237C12.6438 8.30505 12.7 7.98509 12.7 7.65178C12.7 6.07678 11.4464 4.8 9.9 4.8C8.3536 4.8 7.1 6.07678 7.1 7.65178C7.1 8.4051 7.38679 9.0902 7.85523 9.6" stroke-linejoin="round" stroke="white"/>',
  ),
  transfer: svg24(
    `<path d="M19.3392 8.8C18.1047 5.97455 15.2854 4 12.0049 4C7.8566 4 4.44576 7.15734 4.04438 11.2" ${ROUND}/>` +
      `<path d="M16.8049 8.8H19.5249C19.7901 8.8 20.0049 8.5851 20.0049 8.32V5.6" ${ROUND}/>` +
      `<path d="M4.71001 15.2C5.94451 18.0254 8.76383 20 12.0444 20C16.1926 20 19.6035 16.8426 20.0048 12.8" ${ROUND}/>` +
      `<path d="M7.24439 15.2H4.52438C4.25929 15.2 4.04438 15.4149 4.04438 15.68V18.4" ${ROUND}/>` +
      `<path d="M14.0049 14.4C14.2258 14.4 14.4049 14.2209 14.4049 14C14.4049 13.7791 14.2258 13.6 14.0049 13.6C13.7841 13.6 13.6049 13.7791 13.6049 14C13.6049 14.2209 13.7841 14.4 14.0049 14.4Z" fill="black" ${ROUND}/>` +
      `<path d="M10.0049 10.4C10.2258 10.4 10.4049 10.2209 10.4049 10C10.4049 9.77909 10.2258 9.6 10.0049 9.6C9.78402 9.6 9.60493 9.77909 9.60493 10C9.60493 10.2209 9.78402 10.4 10.0049 10.4Z" fill="black" ${ROUND}/>` +
      `<path d="M14.4049 9.6L9.60493 14.4" ${ROUND}/>`,
  ),
  buy: svg24(
    `<path d="M20 9.6V16C20 16.8837 19.2837 17.6 18.4 17.6H5.6C4.71634 17.6 4 16.8837 4 16V8C4 7.11634 4.71634 6.4 5.6 6.4H18.4C19.2837 6.4 20 7.11634 20 8V9.6ZM20 9.6H7.2" ${ROUND}/>` +
      `<path d="M15.6 13.1055C15.8123 12.9155 16.0926 12.8 16.4 12.8C17.0627 12.8 17.6 13.3373 17.6 14C17.6 14.6627 17.0627 15.2 16.4 15.2C16.0926 15.2 15.8123 15.0845 15.6 14.8945" ${ROUND}/>` +
      `<path d="M15.6 13.1055C15.3877 12.9155 15.1074 12.8 14.8 12.8C14.1373 12.8 13.6 13.3373 13.6 14C13.6 14.6627 14.1373 15.2 14.8 15.2C15.1074 15.2 15.3877 15.0845 15.6 14.8945" ${ROUND}/>`,
  ),
  sell: svg24(
    `<path d="M4 16V8C4 7.11634 4.71634 6.4 5.6 6.4H10.4H13.6H18.4C19.2837 6.4 20 7.11634 20 8V16C20 16.8837 19.2837 17.6 18.4 17.6H13.6H10.4H5.6C4.71634 17.6 4 16.8837 4 16Z" ${ROUND}/>` +
      `<path d="M12 14.4C10.6745 14.4 9.6 13.3255 9.6 12C9.6 10.6745 10.6745 9.6 12 9.6C13.3255 9.6 14.4 10.6745 14.4 12C14.4 13.3255 13.3255 14.4 12 14.4Z" ${ROUND}/>` +
      `<path d="M17.2 12.0081L17.208 11.9992" ${ROUND}/><path d="M6.8 12.0081L6.808 11.9992" ${ROUND}/>`,
  ),
  convert: svg24('<path d="M6 8.5h12l-3-3M18 15.5H6l3 3" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'),
  // "Total Balance" mark (#90F993).
  balanceArrow:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.11393 9.88551L9.88515 6.11426M9.88515 9.41411V6.11426H6.58534" stroke-linecap="round" stroke-linejoin="round" stroke="#90F993"/><path d="M8 14.6667C11.6819 14.6667 14.6667 11.6819 14.6667 8C14.6667 4.3181 11.6819 1.33333 8 1.33333C4.3181 1.33333 1.33333 4.3181 1.33333 8C1.33333 11.6819 4.3181 14.6667 8 14.6667Z" stroke-linecap="round" stroke-linejoin="round" stroke="#90F993"/></svg>',
  // "See details" pill chevron (20 box, 2 padding).
  pillChevron:
    '<svg width="24" height="24" viewBox="-2 -2 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7.5 15L12.5 10L7.5 5" stroke="#3D3D3D" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // Asset row chevron (16 x 24).
  rowChevron:
    '<svg width="16" height="24" viewBox="0 0 20 20" preserveAspectRatio="xMidYMid meet" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M14 15L19 10L14 5" stroke="white" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // "In N addresses" chevron.
  smallChevron:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 3.5L10.5 8 6 12.5" stroke="#EBEBEB" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  txOut:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 16V4M5 9l5-5 5 5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  txIn:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 4v12M5 11l5 5 5-5" stroke="#90F993" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  txFee:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="10" cy="10" r="6.5" stroke="white" stroke-width="1.5"/><path d="M10 6.5v4l2.5 1.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // "Copy address" (Figma: two overlapping rounded squares) and its "Copied" state.
  copy:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="7" y="7" width="9.5" height="9.5" rx="2" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 7V5.5C13 4.4 12.1 3.5 11 3.5H5.5C4.4 3.5 3.5 4.4 3.5 5.5V11C3.5 12.1 4.4 13 5.5 13H7" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copied:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4.5 10.5L8 14L15.5 6.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevronDown:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.5 6L8 10.5 12.5 6" stroke="#EBEBEB" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  history:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 4v4.5h4.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8v4.2l2.8 1.8" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export function MoneyIcon({name, width, height}) {
  const xml = MONEY_ICONS[name];
  const w = width ?? Number(/width="([\d.]+)"/.exec(xml)[1]);
  const h = height ?? Number(/height="([\d.]+)"/.exec(xml)[1]);
  return <SvgXml xml={xml} width={w} height={h} />;
}

// ---------- gradient stroke ----------
// Figma stroke of the Money cards: 1 px inside, white 8 % to 0 over black 0 to 8 %, top to bottom.
export function GradientStroke({radius}) {
  const [size, setSize] = useState(null);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={e => setSize(e.nativeEvent.layout)}>
      {size && size.width > 1 && size.height > 1 ? (
        <Svg width={size.width} height={size.height}>
          <Defs>
            <LinearGradient id="moneyStrokeLight" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.08" />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id="moneyStrokeDark" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000000" stopOpacity="0" />
              <Stop offset="1" stopColor="#000000" stopOpacity="0.08" />
            </LinearGradient>
          </Defs>
          {['moneyStrokeLight', 'moneyStrokeDark'].map(id => (
            <Rect
              key={id}
              x={0.5}
              y={0.5}
              width={size.width - 1}
              height={size.height - 1}
              rx={Math.max(0, radius - 0.5)}
              fill="none"
              stroke={`url(#${id})`}
              strokeWidth={1}
            />
          ))}
        </Svg>
      ) : null}
    </View>
  );
}

// ---------- coin logo ----------
// The wallet's own logo, a hairline ring and the network badge, as Verus Mobile AssetCoinLogo (no
// logo: a "?" circle).
const logoFor = id => {
  try {
    return getSimpleLogo(id, 'dark').Logo ?? null;
  } catch (_) {
    return null;
  }
};

export function CoinAvatar({coin, size = 40, ringColor = colors.surfaceCard, badge = true}) {
  const {logoId, badgeTicker} = assetPresentation(coin);
  const Logo = logoFor(logoId);
  const Badge = badge && badgeTicker ? logoFor(badgeTicker) : null;
  const ring = size >= 32 ? 2 : 1;
  const inner = Math.max(Math.round(size * 0.44), 8);
  const outer = inner + 2 * ring;
  const offset = outer * 0.3;
  return (
    <View style={[styles.center, {width: size, height: size}]}>
      {Logo ? (
        <Logo width={size} height={size} />
      ) : (
        <View style={[styles.center, {width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surfaceRaised}]}>
          <Text style={[type.label, {color: colors.text}]}>?</Text>
        </View>
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ring, {borderRadius: size / 2}]} />
      {Badge ? (
        <View
          style={[
            styles.center,
            styles.badge,
            {width: outer, height: outer, borderRadius: outer / 2, right: -offset, bottom: -offset, backgroundColor: ringColor},
          ]}>
          <Badge width={inner} height={inner} />
        </View>
      ) : null}
    </View>
  );
}

// ---------- action cards ----------
// Only Receive responds (it opens the Receive sheet). The others stay plain views, with no press
// state and no disabled look (Max).
export const ACTIONS = {
  receive: {title: 'Receive', body: 'Get your personal QR code to receive Verus', color: colors.actionReceive, icon: 'receive'},
  transfer: {title: 'Transfer', body: 'Send Verus to another wallet user', color: colors.actionTransfer, icon: 'transfer'},
  buy: {title: 'Buy', body: 'Purchase Verus from our trusted exchange', color: colors.actionBuy, icon: 'buy'},
  sell: {title: 'Sell', body: 'Cash out in your preferred currency', color: colors.actionSell, icon: 'sell'},
  // Convert has no Figma colour: it borrows the Buy violet (mockup).
  convert: {title: 'Convert', body: null, color: colors.actionBuy, icon: 'convert'},
};

function Disc({action}) {
  return (
    <View style={[styles.disc, {backgroundColor: action.color}]}>
      <MoneyIcon name={action.icon} />
    </View>
  );
}

// A card that responds when it has onPress (a Pressable), else a plain view.
function CardShell({onPress, style, testID, label, children}) {
  if (!onPress) {
    return (
      <View style={style} testID={testID} accessible accessibilityLabel={label}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, style, pressedStyle(pressed, styles.pressed)]}>
      {children}
    </Pressable>
  );
}

// Money tab card: disc on top, title and description below.
export function ActionCard({kind, onPress, testID}) {
  const action = ACTIONS[kind];
  return (
    <CardShell onPress={onPress} style={styles.card} testID={testID} label={`${action.title}. ${action.body}`}>
      <Disc action={action} />
      <View style={styles.cardText}>
        <Text style={[type.label, styles.white]}>{action.title}</Text>
        <Text style={[styles.cardBody]}>{action.body}</Text>
      </View>
      <GradientStroke radius={24} />
    </CardShell>
  );
}

// Coin detail: the same card, compact: the disc above a one-line title.
export function ActionTile({kind, onPress, testID}) {
  const action = ACTIONS[kind];
  return (
    <CardShell onPress={onPress} style={[styles.card, styles.tile]} testID={testID} label={action.title}>
      <Disc action={action} />
      <Text style={[styles.tileTitle, styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {action.title}
      </Text>
      <GradientStroke radius={24} />
    </CardShell>
  );
}

// Money tab: two columns, 16 apart; cards of one row take the height of the taller one.
// handlers: {[kind]: onPress} for the cards that respond.
export function ActionGrid({kinds, handlers = {}, testID}) {
  const rows = [];
  for (let i = 0; i < kinds.length; i += 2) rows.push(kinds.slice(i, i + 2));
  return (
    <View style={styles.grid} testID={testID}>
      {rows.map(row => (
        <View key={row.join('-')} style={styles.gridRow}>
          {row.map(kind => (
            <View key={kind} style={styles.gridCell}>
              <ActionCard kind={kind} onPress={handlers[kind]} testID={testID ? `${testID}-${kind}` : undefined} />
            </View>
          ))}
          {row.length === 1 ? <View style={styles.gridCell} /> : null}
        </View>
      ))}
    </View>
  );
}

// Coin detail: every action on one row, in equal columns 8 apart (3 or 4 fit a 360 wide phone).
export function ActionRow({kinds, handlers = {}, testID}) {
  return (
    <View style={styles.actionRow} testID={testID}>
      {kinds.map(kind => (
        <View key={kind} style={styles.gridCell}>
          <ActionTile kind={kind} onPress={handlers[kind]} testID={testID ? `${testID}-${kind}` : undefined} />
        </View>
      ))}
    </View>
  );
}

// ---------- balance block ----------
// Label row (text and an optional leading or trailing mark), then the 48 / 58 amount on one line.
export function BalanceBlock({label, leading, trailing = 'balanceArrow', amount, scrubLabel, children, style, testID}) {
  return (
    <View style={[styles.balance, style]} testID={testID}>
      <View style={styles.balanceLabel}>
        {scrubLabel ? (
          <Text style={[type.body, styles.white]} numberOfLines={1}>
            {scrubLabel}
          </Text>
        ) : (
          <>
            {leading}
            <Text style={[type.body, styles.white]} numberOfLines={1}>
              {label}
            </Text>
            {trailing ? <MoneyIcon name={trailing} /> : null}
          </>
        )}
      </View>
      <Text style={[type.display, styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} testID={testID ? `${testID}-amount` : undefined}>
        {amount}
      </Text>
      {children}
    </View>
  );
}

// ---------- chart ----------
// 24 bars, 8 wide, 114 high at most. series.values == null: the flat empty form (no scrub).
export function BarChart({series, width, onScrub, testID, label}) {
  const step = (width - 8) / (BAR_COUNT - 1);
  const [selected, setSelected] = useState(-1);
  const scrubbable = series.values != null;
  const latest = useRef({series, step, onScrub, scrubbable});
  latest.current = {series, step, onScrub, scrubbable};
  const current = useRef(-1);

  const responder = useMemo(() => {
    const select = x => {
      const {step: s, series: data, onScrub: cb} = latest.current;
      const i = Math.max(0, Math.min(BAR_COUNT - 1, Math.round((x - 4) / s)));
      if (current.current === i) return;
      current.current = i;
      setSelected(i);
      cb?.(i, data.values?.[i]);
    };
    const end = () => {
      current.current = -1;
      setSelected(-1);
      latest.current.onScrub?.(-1, null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.scrubbable,
      onMoveShouldSetPanResponder: () => latest.current.scrubbable,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => select(e.nativeEvent.locationX),
      onPanResponderMove: e => select(e.nativeEvent.locationX),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, []);

  return (
    <View
      style={[styles.chart, {width}]}
      testID={testID}
      accessible
      accessibilityLabel={label}
      accessibilityValue={scrubbable ? undefined : {text: 'No balance history'}}
      {...(scrubbable ? responder.panHandlers : null)}>
      {series.heights.map((h, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={[styles.bar, {left: i * step, height: h}, i === selected && styles.barSelected]}
        />
      ))}
    </View>
  );
}

export function RangeRow({value, onChange, testID}) {
  return (
    <View style={styles.ranges} accessibilityRole="radiogroup" testID={testID}>
      {CHART_RANGES.map(r => {
        const on = r === value;
        return (
          <Pressable
            hitSlop={{top: 2, bottom: 2}}
            key={r}
            onPress={() => onChange(r)}
            accessibilityRole="radio"
            accessibilityState={{checked: on}}
            testID={testID ? `${testID}-${r}` : undefined}
            android_ripple={RIPPLE}
            style={[rippleClip, styles.range]}>
            <Text style={[type.caption, styles.rangeText, on && styles.rangeOn]}>{r}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Mockup: 330 wide (24 bars of 8, 14 apart); narrower phones keep 20 on each side.
export const chartWidth = screenWidth => Math.min(330, screenWidth - 40);

const styles = StyleSheet.create({
  center: {alignItems: 'center', justifyContent: 'center'},
  ring: {borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  badge: {position: 'absolute'},
  white: {color: colors.text},
  disc: {width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center'},
  // Mockup .acard: fill #00000052, radius 24, padding 12, shadow 0 4 16 #00000052, gradient stroke.
  card: {
    flex: 1,
    padding: 12,
    gap: 32,
    borderRadius: 24,
    backgroundColor: colors.fillSubtle,
    boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.32)',
  },
  cardText: {gap: 4, padding: 4},
  cardBody: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.text, opacity: 0.8},
  pressed: {opacity: 0.8},
  // Compact tile: 74 wide at 4 columns on a 360 phone; 13 / 16 SemiBold labels fit with 4 aside.
  tile: {alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 4},
  tileTitle: {fontFamily: fonts.semibold, fontSize: 13, lineHeight: 16, textAlign: 'center', alignSelf: 'stretch'},
  grid: {gap: 16},
  actionRow: {flexDirection: 'row', gap: 8},
  gridRow: {flexDirection: 'row', gap: 16},
  gridCell: {flex: 1},
  balance: {alignItems: 'center', gap: 12, paddingVertical: 24},
  balanceLabel: {flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 18},
  chart: {height: BAR_MAX, alignSelf: 'center'},
  bar: {position: 'absolute', bottom: 0, width: 8, borderRadius: 2, backgroundColor: colors.surfaceRaised},
  barSelected: {backgroundColor: colors.primary},
  ranges: {flexDirection: 'row', justifyContent: 'center'},
  range: {width: 57, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12},
  rangeText: {fontFamily: fonts.semibold, color: colors.textSecondary},
  // The selected range: the accent colour and an underline, a second sign (accessibility rule 3).
  rangeOn: {color: colors.accent, textDecorationLine: 'underline'},
});
