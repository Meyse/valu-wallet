// Convert: you pay, you receive, and to whom, on one page.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Platform, useWindowDimensions, View} from 'react-native';
import {Text, useStacked} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {SYSTEM_BAR} from '../components/nativeSheet';
import {useReduceMotion} from '../components/stackMotion';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {fonts, type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {amountText, currencyDisplay, estimateText, launchFacts, launchLine, recipientFromCode, shortAddress, chainHeight} from './engine';
import {ToSheet} from './addressSheets';
import Keypad, {AmountField} from './Keypad';
import {ROUTES} from './routes';
import {Maximum, UnitSwitch} from './SendAmount';
import {advancedMenu, wide} from './SendRecipient';
import {CoinSheet, EstimateSheet, priceOf, PriceSheet, TargetSheet} from './sheets';
import TransferPage, {useCompact, useCramped, useLowKeys} from './TransferPage';
import {useTransfer} from './TransferContext';
import {Card, Chip, IconButton, Line, Logo, Message, Skeleton, TextButton} from './ui';
import LineIcon from './icons';
import {ABOUT, briefText, ownTitle, sourceTitle} from './words';

// The space above the card (TransferPage.js: the content), so the scroll ends at the amount itself. iOS: less the space
// between the label and the amount, so "You pay" is gone and the amount does not touch the bar.
const CARD_GAP = 4;
const CONTENT_TOP = Platform.OS === 'android' ? 12 : (SYSTEM_BAR ? 8 : 12) - CARD_GAP;
const toneOf = level => (level === 'danger' ? 'danger' : level === 'warning' ? 'warning' : undefined);

export default function ConvertPage({navigation}) {
  const {convert, entry, mode, setMode, onClose, setJob, labelOf, scanFor} = useTransfer();
  const {source, target, network, route, quotes, check, money, hidden, fiat, fee, recipient, isLaunch} = convert;
  const styles = useStyles();
  const cramped = useCramped();
  const compact = useCompact();
  const lowKeys = useLowKeys();
  const stacked = useStacked();
  const {width} = useWindowDimensions();
  const field = useRef(null);
  const [sheet, setSheet] = useState(null);
  const [scanned, setScanned] = useState(null);
  const next = useAfterDismiss();
  const close = useCallback(() => setSheet(null), []);
  const asset = convert.assets.find(a => a.id === source?.coin.id) ?? null;
  const ticker = source?.coin.display_ticker ?? '';

  // This page shows the coin: from now on it is the one of this conversion (form.js).
  useEffect(() => {
    convert.hold();
  }, [source?.channel, source?.coin.id]); // eslint-disable-line react-hooks/exhaustive-deps -- holds it once; a held one stays
  // Before a launch, with none of the coins that the launch takes: the user chooses what to pay with.
  useEffect(() => {
    if (entry.payWith && !source) setSheet('coin');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the page opens

  // A coin before its launch that is on several networks: the sheet asks which one, once.
  const {askNetwork, networkAsked} = convert;
  useEffect(() => {
    if (askNetwork) setSheet('network');
  }, [askNetwork]);

  const review = () => {
    setJob(convert.job());
    navigation.navigate(ROUTES.REVIEW);
  };
  const scan = () => {
    setSheet(null);
    next.after('to', () => {
      scanFor({
        take: (raw, state) => recipientFromCode(raw, {target: network, state}),
        onText: text => {
          setScanned(text);
          setSheet('to');
        },
      });
      navigation.navigate(ROUTES.SCAN);
    });
  };
  const key = useCallback(name => field.current?.press(name), []);
  const takeAll = () => {
    convert.takeMaximum();
    field.current?.toEnd();
  };
  const takeAmount = amount => {
    convert.setCoinAmount(amount);
    field.current?.toEnd();
  };
  const openTo = () => {
    setScanned(null);
    setSheet('to');
  };
  const from = (asset?.sources.length ?? 0) > 1 ? <Chip small label={sourceTitle(source)} trailing={<LineIcon name="cd" size={16} color="textSecondary" />} onPress={() => setSheet('address')} accessibilityLabel={`Pay from ${sourceTitle(source)}`} testID="transfer-convert-from" /> : source ? <Text style={[type.bodySmall, styles.quiet]}>{sourceTitle(source)}</Text> : null;
  const pad = <Keypad onKey={key} compact={lowKeys} />;
  const price = priceOf(convert);
  const crossing = Boolean(route?.crossChain);
  const loading = quotes.status === 'loading' || (network != null && check.amount !== '' && check.problem == null && quotes.status === 'idle');
  // The row stays away while it has nothing to say: one direct route with no loss.
  const showPrice = !isLaunch && network != null && (loading || (['ready', 'failed'].includes(quotes.status) && (quotes.level !== 'none' || quotes.total > 1 || Boolean(route?.via) || Boolean(route?.exportTo))));
  const height = useLaunchHeight(isLaunch ? route?.launchDefinition : null);
  const launch = isLaunch ? launchFacts(route?.launchDefinition, {height}) : null;

  const toName = convert.to ? labelOf(convert.to.text, recipient.address) ?? (recipient.name || shortAddress(convert.to.text)) : null;
  const toOwn = convert.to ? convert.own.find(o => o.address === convert.to.text) : convert.self;
  const to = toOwn ? `You, ${ownTitle(toOwn, convert.own)}` : toName ?? 'Choose';
  const usable = width - (cramped ? 80 : 210);
  const problem = briefText(check.problem, cramped || compact) ?? (quotes.status === 'failed' ? quotes.problem?.message : null) ?? (convert.to || toOwn ? (recipient.checking ? null : recipient.problem?.message) : null);
  // Large text: with an error under the amount too few keys are left on the screen. The amount then goes to the top.
  const scroll = useRef(null);
  const amountTop = useRef(0);
  const still = useReduceMotion();
  const crowded = cramped && Boolean(problem);
  const wasCrowded = useRef(false);
  useEffect(() => {
    if (crowded !== wasCrowded.current) scroll.current?.scrollTo({y: crowded ? amountTop.current + CONTENT_TOP : 0, animated: !still});
    wasCrowded.current = crowded;
  }, [crowded, still]);
  const receiveText = isLaunch || !network || quotes.output == null ? null : estimateText(quotes.output);
  const receiveFiat = receiveText ? money.textOf(quotes.output, network.coinId) : null;

  return (
    <TransferPage
      title="Transfer"
      mode={mode}
      onMode={setMode}
      onClose={onClose}
      more={advancedMenu(source, () => navigation.navigate(ROUTES.ADVANCED))}
      tray={!cramped}
      scrollRef={scroll}
      footer={
        <>
          {cramped ? null : pad}
          <ValuButton label="Continue" onPress={review} disabled={!convert.canReview} style={styles.button} testID="transfer-convert-continue" />
        </>
      }
      testID="transfer-convert">
      <Card style={[styles.side, compact && styles.sideCompact]}>
        <View style={[styles.head, compact && styles.headCompact]}>
          <Text style={[type.bodySmall, styles.quiet]}>You pay</Text>
          {cramped ? null : from}
        </View>
        <View style={[styles.main, cramped && styles.stacked]} onLayout={e => (amountTop.current = e.nativeEvent.layout.y)}>
          <AmountField ref={field} value={convert.text} onChange={convert.setText} maxDecimals={fiat ? 2 : convert.decimals} size={compact ? 28 : 34} room={usable} prefix={fiat ? money.format(1)?.replace(/[\d.,\s]/g, '') ?? '' : ''} label={`You pay, amount in ${fiat ? money.currency : ticker}`} testID="transfer-convert-field" />
          {/* Short phone or large text: the keys right under the amount, so both show at once. */}
          {cramped ? <Message testID="transfer-convert-error">{problem}</Message> : null}
          {cramped ? pad : null}
          <Chip leading={asset ? <Logo of={asset} size={28} /> : null} label={ticker || 'Choose coin'} trailing={<LineIcon name="cd" size={18} />} low={compact} onPress={() => setSheet('coin')} accessibilityLabel={`You pay with ${ticker || 'nothing yet'}. Choose a coin`} testID="transfer-pay-coin" />
        </View>
        <View style={[styles.foot, compact && styles.headCompact, stacked && styles.stacked]}>
          <UnitSwitch form={convert} field={field} />
          {source ? <Maximum row maximum={convert.maximum} balance={hidden ? '***' : amountText(source.balance)} onPress={takeAll} /> : null}
          {cramped ? from : null}
        </View>
      </Card>
      <View style={styles.join} pointerEvents="none">
        <View style={styles.joinDisc}>
          <LineIcon name="down" size={18} />
        </View>
      </View>
      <Card style={[styles.side, compact && styles.sideCompact]}>
        <View style={[styles.head, styles.together, compact && styles.headCompact]}>
          <Text style={[type.bodySmall, styles.quiet]}>You receive</Text>
          {receiveText ? <IconButton inText icon="info" size={18} color="textSecondary" label="About the estimated amount" onPress={() => setSheet('estimate')} testID="transfer-estimate-info" /> : null}
          {compact && receiveFiat ? <Text style={[type.bodySmall, styles.quiet, styles.atEnd]}>{receiveFiat}</Text> : null}
        </View>
        <View style={[styles.main, stacked && styles.stacked]}>
          <View style={styles.receive}>
            {isLaunch ? (
              <Text style={[type.titleSmall, styles.text]}>Price set at launch</Text>
            ) : loading ? (
              <Skeleton width={120} height={28} />
            ) : (
              // a11y-reason: an estimate is one number on one line: it shrinks to fit rather than wrap digits.
              <Text style={[styles.amount, compact && styles.amountCompact, receiveText ? styles.text : styles.zero]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} accessibilityLabel={receiveText ? `about ${receiveText} ${network.ticker}` : 'No amount yet'} testID="transfer-receive-amount">
                {receiveText ? `${ABOUT}${receiveText}` : '—'}
              </Text>
            )}
          </View>
          <Chip leading={network ? <Logo of={network} size={28} /> : null} label={network?.ticker ?? target?.ticker ?? 'Choose coin'} trailing={<LineIcon name="cd" size={18} />} low={compact} onPress={() => setSheet('target')} accessibilityLabel={`You receive ${network?.ticker ?? 'nothing yet'}. Choose a coin`} testID="transfer-receive-coin" />
        </View>
        {receiveFiat && !compact ? <Text style={[type.bodySmall, styles.quiet]}>{receiveFiat}</Text> : null}
      </Card>
      {cramped ? null : <Message testID="transfer-convert-error">{problem}</Message>}
      <Message kind="info" testID="transfer-convert-waiting">{briefText(convert.maximumUnknown ?? (problem ? null : convert.waits), cramped || compact)}</Message>
      {quotes.status === 'failed' ? <TextButton label="Try again" center onPress={quotes.retry} testID="transfer-estimate-retry" /> : null}
      {quotes.level === 'danger' && quotes.suggestion?.amount ? (
        <View style={styles.suggestion}>
          <TextButton center label={`Use ${amountText(quotes.suggestion.amount)} ${ticker}, slippage ${quotes.suggestion.percentText}`} onPress={() => takeAmount(quotes.suggestion.amount)} testID="transfer-use-smaller" />
        </View>
      ) : null}
      <View style={styles.space} />
      <Card>
        {isLaunch ? <Line first label="Launches" value={capital(launchLine(launch).replace(/^Launches /, ''))} /> : null}
        {showPrice ? (
          <Line
            first
            label="Slippage"
            note={route?.via && !loading ? `via ${quotes.routeName}` : undefined}
            busy={loading}
            value={loading ? null : quotes.percentText ? [quotes.percentText, quotes.level === 'danger' ? price?.lossText : null].filter(Boolean).join(', ') : 'Details'}
            tone={toneOf(quotes.level)}
            icon={loading ? undefined : 'chev'}
            onPress={loading ? undefined : () => setSheet('price')}
            testID="transfer-slippage"
          />
        ) : null}
        {crossing ? <Line first={!showPrice && !isLaunch} label={`${source.chain.name} → ${network.networkName}`} value="1-3 hours" spoken={`From ${source.chain.name} to ${network.networkName}, 1 to 3 hours`} /> : null}
        {crossing && route.exportTo && fee.fee ? <Line label="Bridge fee" value={`about ${amountText(fee.fee.amount)} ${currencyDisplay(fee.fee.currencyId).ticker}`} /> : null}
        {crossing && route.exportTo && !fee.fee && (fee.loading || fee.problem) ? <Line label="Bridge fee" busy={fee.loading} value={fee.problem ? 'Try again' : null} action onPress={fee.problem ? fee.retry : undefined} /> : null}
        {isLaunch ? <Line label="To" value={source ? `You, ${sourceTitle(source)}` : ''} /> : <Line first={!showPrice && !crossing} label="To" value={network ? to : `You${source ? `, ${sourceTitle(source)}` : ''}`} icon={network ? 'cd' : undefined} onPress={network ? openTo : undefined} testID="transfer-convert-to" />}
      </Card>
      <CoinSheet visible={sheet === 'coin' || sheet === 'address'} first={sheet === 'address' ? 'address' : 'coin'} onClose={close} onDismiss={() => next.dismissed('coin')} title="You pay" assets={convert.assets} current={source} hidden={hidden} money={money} onPick={convert.pickSource} />
      <TargetSheet
        visible={sheet === 'target' || sheet === 'network'}
        openTarget={sheet === 'network' ? askNetwork : null}
        convert={convert}
        onClose={() => {
          networkAsked();
          close();
        }}
        onDismiss={() => next.dismissed('target')}
        onChooseCoin={() => {
          setSheet(null);
          next.after('target', () => setSheet('coin'));
        }}
      />
      <PriceSheet
        visible={sheet === 'price'}
        onClose={close}
        price={price}
        pay={ticker}
        receive={network?.ticker}
        quotes={quotes}
        routeName={quotes.routeName}
        onUse={takeAmount}
      />
      <EstimateSheet visible={sheet === 'estimate'} onClose={close} />
      <ToSheet visible={sheet === 'to'} onClose={close} onDismiss={() => next.dismissed('to')} convert={convert} scanned={scanned} onScan={scan} />
    </TransferPage>
  );
}

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

function useLaunchHeight(definition) {
  const id = definition?.launchsystemid ?? null;
  const [found, setFound] = useState({id: null, height: null});
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    chainHeight(id).then(height => alive && setFound({id, height}));
    return () => {
      alive = false;
    };
  }, [id]);
  return found.id === id ? found.height : null;
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  zero: {color: colors.textPlaceholder},
  side: {paddingHorizontal: 16, paddingVertical: 12, gap: CARD_GAP},
  sideCompact: {paddingVertical: 8, gap: 2},
  headCompact: {minHeight: 24},
  atEnd: {marginLeft: 'auto'},
  head: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 28},
  together: {justifyContent: 'flex-start'},
  main: {flexDirection: 'row', alignItems: 'center', gap: 8},
  stacked: {flexDirection: 'column', alignItems: 'stretch', gap: 6},
  foot: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 28},
  receive: {flex: 1, minWidth: 0},
  amount: {fontFamily: fonts.semibold, fontSize: 34, lineHeight: 40, letterSpacing: -0.6},
  amountCompact: {fontSize: 28, lineHeight: 34},
  join: {height: 8, zIndex: 2, alignItems: 'center'},
  joinDisc: {position: 'absolute', top: -12, width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.sheetTall, alignItems: 'center', justifyContent: 'center'},
  suggestion: {paddingTop: 8},
  space: {flexGrow: 1, minHeight: 14},
  button: {...wide, marginHorizontal: 32},
}));
