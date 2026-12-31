// Parts shared by the three Money screens (approved Money mockup, Figma "Screens V3").
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {PanResponder, Pressable, StyleSheet, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import Svg, {Defs, LinearGradient, Rect, Stop, SvgXml} from 'react-native-svg';
import {getSimpleLogo} from '../../utils/CoinData/Graphics';
import {assetPresentation} from '../logic/assetPresentation';
import {fonts, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {BAR_COUNT, BAR_MAX, CHART_RANGES} from './moneyLogic';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {COPIED_ICON, COPY_ICON} from '../components/CopyButton';
import {themedSvg} from '../theme/themedSvg';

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
  copy: COPY_ICON,
  copied: COPIED_ICON,
  // "View in explorer": the link leaves the app (a box with an arrow out of its corner). Link blue, as
  // the label of its action row.
  external:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.5 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h8a1.5 1.5 0 0 0 1.5-1.5v-2.5M11.5 4.5h4v4M15.5 4.5L9.5 10.5" stroke="#6DB4FF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // Status of a transaction (16 x 16): confirmed (green check), pending (yellow clock).
  statusOk:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.5 8.5l3 3 6-6.5" stroke="#90F993" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  statusPending:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="5.75" stroke="#FFD56F" stroke-width="1.5"/><path d="M8 5v3.25l2 1.25" stroke="#FFD56F" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // Action row chevron (20 x 20).
  actionChevron:
    '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 5l5 5-5 5" stroke="#EBEBEB" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevronDown:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3.5 6L8 10.5 12.5 6" stroke="#EBEBEB" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // "Previous point" and "Next point" of the chart (16 x 16, white, as the copy icon).
  stepBack:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 3.5L5.5 8 10 12.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  stepNext:
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 3.5L10.5 8 6 12.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  history:
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 4v4.5h4.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8v4.2l2.8 1.8" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// onFill: on a coloured disc or button, where the icon stays white in both sets.
export function MoneyIcon({name, width, height, onFill = false}) {
  const colors = useColors();
  const xml = themedSvg(MONEY_ICONS[name], colors, {onFill});
  const w = width ?? Number(/width="([\d.]+)"/.exec(xml)[1]);
  const h = height ?? Number(/height="([\d.]+)"/.exec(xml)[1]);
  return <SvgXml xml={xml} width={w} height={h} />;
}

// ---------- gradient stroke ----------
// Figma stroke of the Money cards: 1 px inside, white 8 % to 0 over black 0 to 8 %, top to bottom.
export function GradientStroke({radius}) {
  const colors = useColors();
  const [size, setSize] = useState(null);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={e => setSize(e.nativeEvent.layout)}>
      {size && size.width > 1 && size.height > 1 ? (
        <Svg width={size.width} height={size.height}>
          <Defs>
            <LinearGradient id="moneyStrokeLight" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.cardStrokeTop} stopOpacity={colors.cardStrokeOpacity} />
              <Stop offset="1" stopColor={colors.cardStrokeTop} stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id="moneyStrokeDark" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.cardStrokeBottom} stopOpacity="0" />
              <Stop offset="1" stopColor={colors.cardStrokeBottom} stopOpacity={colors.cardStrokeOpacity} />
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

// look: {logoId, badgeTicker} of a currency that is no coin of the wallet (transfer/).
export function CoinAvatar({coin, look = null, size = 40, ringColor, badge = true}) {
  const colors = useColors();
  const styles = useStyles();
  const {logoId, badgeTicker} = look ?? assetPresentation(coin);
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
            {width: outer, height: outer, borderRadius: outer / 2, right: -offset, bottom: -offset, backgroundColor: ringColor ?? colors.surfaceCard},
          ]}>
          <Badge width={inner} height={inner} />
        </View>
      ) : null}
    </View>
  );
}

// ---------- action cards ----------
// Receive, Transfer, Send and Convert respond. Buy and Sell stay plain views, with no press state and
// no disabled look (Max).
// color: a token name.
export const ACTIONS = {
  receive: {title: 'Receive', body: 'Get your personal QR code to receive Verus', color: 'actionReceive', icon: 'receive'},
  transfer: {title: 'Transfer', body: 'Send or convert your coins', color: 'actionTransfer', icon: 'transfer'},
  // The coin page has Send and Convert next to each other (Max, 2026-12-31).
  send: {title: 'Send', body: null, color: 'actionTransfer', icon: 'transfer'},
  buy: {title: 'Buy', body: 'Purchase Verus from our trusted exchange', color: 'actionBuy', icon: 'buy'},
  sell: {title: 'Sell', body: 'Cash out in your preferred currency', color: 'actionSell', icon: 'sell'},
  // Convert has no Figma colour: it borrows the Buy violet (mockup).
  convert: {title: 'Convert', body: null, color: 'actionBuy', icon: 'convert'},
};

function Disc({action}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={[styles.disc, {backgroundColor: colors[action.color]}]}>
      <MoneyIcon name={action.icon} onFill />
    </View>
  );
}

// A card that responds when it has onPress (a Pressable), else a plain view.
function CardShell({onPress, style, testID, label, children}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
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
  const styles = useStyles();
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
  const styles = useStyles();
  const action = ACTIONS[kind];
  return (
    <CardShell onPress={onPress} style={[styles.card, styles.tile]} testID={testID} label={action.title}>
      <Disc action={action} />
      {/* a11y-reason: a one-word title that shrinks a little to fit its tile; at large text the
          tiles take two columns (ActionRow), so it keeps its size there. */}
      <Text style={[styles.tileTitle, styles.white]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
        {action.title}
      </Text>
      <GradientStroke radius={24} />
    </CardShell>
  );
}

// Money tab: two columns, 16 apart; cards of one row take the height of the taller one.
// Large system text (components/Text.js, STACK_SCALE): one column, so a title keeps whole words.
// handlers: {[kind]: onPress} for the cards that respond.
export function ActionGrid({kinds, handlers = {}, testID}) {
  const styles = useStyles();
  const per = useStacked() ? 1 : 2;
  const rows = [];
  for (let i = 0; i < kinds.length; i += per) rows.push(kinds.slice(i, i + per));
  return (
    <View style={styles.grid} testID={testID}>
      {rows.map(row => (
        <View key={row.join('-')} style={styles.gridRow}>
          {row.map(kind => (
            <View key={kind} style={styles.gridCell}>
              <ActionCard kind={kind} onPress={handlers[kind]} testID={testID ? `${testID}-${kind}` : undefined} />
            </View>
          ))}
          {row.length < per ? <View style={styles.gridCell} /> : null}
        </View>
      ))}
    </View>
  );
}

// Coin detail: every action on one row, in equal columns 8 apart (3 or 4 fit a 360 wide phone).
// Large system text (components/Text.js, STACK_SCALE): two columns, rows 8 apart.
export function ActionRow({kinds, handlers = {}, testID}) {
  const styles = useStyles();
  const stacked = useStacked();
  const rows = [];
  if (stacked) for (let i = 0; i < kinds.length; i += 2) rows.push(kinds.slice(i, i + 2));
  else rows.push(kinds);
  const cell = kind => (
    <View key={kind} style={styles.gridCell}>
      <ActionTile kind={kind} onPress={handlers[kind]} testID={testID ? `${testID}-${kind}` : undefined} />
    </View>
  );
  if (!stacked) {
    return (
      <View style={styles.actionRow} testID={testID}>
        {kinds.map(cell)}
      </View>
    );
  }
  return (
    <View style={styles.actionRows} testID={testID}>
      {rows.map(row => (
        <View key={row.join('-')} style={styles.actionRow}>
          {row.map(cell)}
          {row.length < 2 ? <View style={styles.gridCell} /> : null}
        </View>
      ))}
    </View>
  );
}

// ---------- balance block ----------
// Label row (text and an optional leading or trailing mark), then the 48 / 58 amount on one line.
// step: {onPrevious, onNext, canPrevious}: a bar of the chart is pinned (useChartPoint), so the row
// has a round button on each side of its time label (accessibility rule 12: no hold, no drag).
export function BalanceBlock({label, leading, trailing = 'balanceArrow', amount, scrubLabel, step, children, style, testID}) {
  const styles = useStyles();
  return (
    <View style={[styles.balance, style]} testID={testID}>
      <View style={styles.balanceLabel}>
        {scrubLabel ? (
          <>
            {step ? (
              <StepButton icon="stepBack" label="Previous point" onPress={step.onPrevious} disabled={!step.canPrevious} testID={testID ? `${testID}-previous` : undefined} />
            ) : null}
            <Text
              style={[type.body, styles.white, step && styles.stepLabel]}
              numberOfLines={1}
              accessibilityLiveRegion={step ? 'polite' : undefined}
              testID={testID ? `${testID}-label` : undefined}>
              {scrubLabel}
            </Text>
            {step ? <StepButton icon="stepNext" label="Next point" onPress={step.onNext} testID={testID ? `${testID}-next` : undefined} /> : null}
          </>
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
      {/* a11y-reason: an amount is one number on one line: it shrinks to fit rather than wrap digits. */}
      <Text
        style={[type.display, styles.white]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        accessibilityLiveRegion={step ? 'polite' : undefined}
        testID={testID ? `${testID}-amount` : undefined}>
        {amount}
      </Text>
      {children}
    </View>
  );
}

// The round button of the label row: the form of the copy button (components/CopyButton.js), a 30
// circle with a 48 touch area (hitSlop). Press feedback as the copy button: the ripple on Android, a
// dimmed circle on iOS. A disabled one is dimmed and says so.
function StepButton({icon, label, onPress, disabled, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{disabled: !!disabled}}
      testID={testID}
      hitSlop={9}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.step, disabled && styles.stepDisabled, pressedStyle(pressed, styles.pressed)]}>
      <MoneyIcon name={icon} />
    </Pressable>
  );
}

// The point of the chart a person reads, on both screens that show it. A drag shows a point while the
// finger is down (drag). A tap pins a point (pin): it stays until "Next" on the newest point, a new
// range, a drag, or leaving the screen (navigation: the stack screen's `blur`). shown: the point the
// label row and the amount use (the drag first, else the pin); -1: none.
export function useChartPoint(range, navigation) {
  const [drag, setDrag] = useState(-1);
  const [pinned, setPinned] = useState({range, index: -1});
  const pin = pinned.range === range ? pinned.index : -1;
  const setPin = index => setPinned({range, index});
  useEffect(() => navigation?.addListener?.('blur', () => setPinned({range: null, index: -1})), [navigation]);
  const last = BAR_COUNT - 1;
  return {
    drag,
    pin,
    shown: drag >= 0 ? drag : pin,
    dragging: drag >= 0,
    setPin,
    onScrub: i => setDrag(i),
    step: pin < 0 ? null : {
      canPrevious: pin > 0,
      onPrevious: () => setPin(Math.max(0, pin - 1)),
      onNext: () => setPin(pin >= last ? -1 : pin + 1),
    },
  };
}

// ---------- chart ----------
// 24 bars, 8 wide, 114 high at most. series.values == null: the flat empty form (no scrub).
// describe(i, value): one point in words ("Mon 3:00 PM, $12.40"), for screen readers. The chart is
// one adjustable element (accessibility rule 12, the touch scrub has a second way): its value is a
// summary of the range (first, last, low, high); swipe up or down moves point by point.
// Movement (points) up to which a touch is a tap.
const TAP_SLOP = 8;

export function BarChart({series, width, onScrub, pin = -1, onPin, testID, label, describe}) {
  const styles = useStyles();
  const step = (width - 8) / (BAR_COUNT - 1);
  const [selected, setSelected] = useState(-1);
  const scrubbable = series.values != null;
  const latest = useRef({series, step, onScrub, onPin, scrubbable});
  latest.current = {series, step, onScrub, onPin, scrubbable};
  const current = useRef(-1);
  // The point the screen reader is on (-1: the summary). New values (a new range) start at the
  // summary; a parent render with the same values keeps the point.
  const [spoken, setSpoken] = useState(-1);
  const values = scrubbable ? series.values : null;
  const valuesKey = values ? values.join(',') : '';
  useEffect(() => setSpoken(-1), [valuesKey, pin]);
  const say = i => (describe ? describe(i, values[i]) : String(values[i]));
  let summary;
  if (values?.length) {
    const low = values.indexOf(Math.min(...values));
    const high = values.indexOf(Math.max(...values));
    summary = `From ${say(0)}, to ${say(values.length - 1)}. Low ${say(low)}. High ${say(high)}`;
  }
  const onAction = e => {
    const last = values.length - 1;
    const later = e.nativeEvent.actionName === 'increment';
    // From the summary: the pinned point and one step, else the first or the last point.
    setSpoken(i => {
      const from = i >= 0 ? i : pin;
      if (from < 0) return later ? 0 : last;
      return Math.max(0, Math.min(last, from + (later ? 1 : -1)));
    });
  };

  const responder = useMemo(() => {
    const select = x => {
      const {step: s, series: data, onScrub: cb} = latest.current;
      const i = Math.max(0, Math.min(BAR_COUNT - 1, Math.round((x - 4) / s)));
      if (current.current === i) return;
      current.current = i;
      setSelected(i);
      cb?.(i, data.values?.[i]);
    };
    // A touch that never moves more than TAP_SLOP is a tap: it pins the bar under the finger. A
    // move past it is a drag: it replaces the pin, and the value goes away on release.
    let dragged = false;
    const end = pinIt => {
      const i = current.current;
      current.current = -1;
      setSelected(-1);
      latest.current.onScrub?.(-1, null);
      if (pinIt && !dragged && i >= 0) latest.current.onPin?.(i);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.scrubbable,
      onMoveShouldSetPanResponder: () => latest.current.scrubbable,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        dragged = false;
        select(e.nativeEvent.locationX);
      },
      onPanResponderMove: (e, g) => {
        if (!dragged && Math.hypot(g.dx, g.dy) > TAP_SLOP) {
          dragged = true;
          latest.current.onPin?.(-1);
        }
        select(e.nativeEvent.locationX);
      },
      onPanResponderRelease: () => end(true),
      onPanResponderTerminate: () => end(false),
    });
  }, []);

  return (
    <View
      style={[styles.chart, {width}]}
      testID={testID}
      accessible
      accessibilityLabel={label}
      accessibilityRole={scrubbable ? 'adjustable' : undefined}
      accessibilityValue={{text: !scrubbable ? 'No balance history' : spoken >= 0 ? say(spoken) : pin >= 0 && values[pin] != null ? say(pin) : summary}}
      accessibilityActions={scrubbable ? [{name: 'increment'}, {name: 'decrement'}] : undefined}
      onAccessibilityAction={scrubbable ? onAction : undefined}
      {...(scrubbable ? responder.panHandlers : null)}>
      {series.heights.map((h, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={[styles.bar, {left: i * step, height: h}, i === (selected >= 0 ? selected : pin) && styles.barSelected]}
        />
      ))}
    </View>
  );
}

export function RangeRow({value, onChange, testID}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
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
            <View>
              <Text style={[type.caption, styles.rangeText, on && styles.rangeOn]}>{r}</Text>
              <View style={[styles.rangeLine, on && styles.rangeLineOn]} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// Mockup: 330 wide (24 bars of 8, 14 apart); narrower phones keep 20 on each side.
export const chartWidth = screenWidth => Math.min(330, screenWidth - 40);

const useStyles = themedStyles(colors => ({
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
    boxShadow: colors.cardShadow,
  },
  cardText: {gap: 4, padding: 4},
  cardBody: {fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.text, opacity: 0.8},
  pressed: {opacity: 0.8},
  // Compact tile: 74 wide at 4 columns on a 360 phone; 13 / 16 SemiBold labels fit with 4 aside.
  tile: {alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 4},
  tileTitle: {fontFamily: fonts.semibold, fontSize: 13, lineHeight: 16, textAlign: 'center', alignSelf: 'stretch'},
  grid: {gap: 16},
  actionRow: {flexDirection: 'row', gap: 8},
  actionRows: {gap: 8},
  gridRow: {flexDirection: 'row', gap: 16},
  gridCell: {flex: 1},
  balance: {alignItems: 'center', gap: 12, paddingVertical: 24},
  // Wraps when the label and its two buttons do not fit (large text, accessibility rule 6).
  balanceLabel: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 18},
  // The 30 circles overflow the 18 high row (negative margin) so the amount and the chart do not move.
  step: {width: 30, height: 30, marginVertical: -6, borderRadius: 15, backgroundColor: colors.fillGlass, alignItems: 'center', justifyContent: 'center'},
  stepDisabled: {opacity: 0.4},
  // A fixed minimum width: the buttons keep their place while the time label changes.
  stepLabel: {minWidth: 132, flexShrink: 1, textAlign: 'center'},
  chart: {height: BAR_MAX, alignSelf: 'center'},
  bar: {position: 'absolute', bottom: 0, width: 8, borderRadius: 2, backgroundColor: colors.chartBar},
  barSelected: {backgroundColor: colors.chartBarSelected},
  // The ranges grow with the system text size and wrap to a second line (accessibility rule 6).
  ranges: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center'},
  range: {minWidth: 57, minHeight: 44, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 12},
  rangeText: {fontFamily: fonts.semibold, color: colors.textSecondary},
  // The selected range: the accent colour and an underline, a second sign (accessibility rule 3).
  // The underline is a drawn line, not textDecorationLine: Android dropped a text underline after a
  // range change (emulator round 2026-12-15). The line is always there (transparent when off), so a
  // change moves nothing.
  rangeOn: {color: colors.accent},
  rangeLine: {height: 2, borderRadius: 1, marginTop: 1, backgroundColor: 'transparent'},
  rangeLineOn: {backgroundColor: colors.accent},
}));
