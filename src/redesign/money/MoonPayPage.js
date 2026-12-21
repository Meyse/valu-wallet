// MoonPay full screen (spike, 2026-12-21; not for main). Max: MoonPay opens full screen, as the
// Sumsub flow, not in a sheet. Android: a full-screen page of the Home stack (platform motion, the
// close mark and the title on the left; DESIGN.md "Full-screen page"). iOS: a full-screen modal with
// its own glass close button.
// The Buy and Sell cards on Money open it on a VRSCTEST profile. It asks the Valu backend for the
// signed MoonPay widget URL (the calls of ValuOnRampChooseSource / ValuOffRampChooseSource) and
// loads that URL exactly as the backend returns it in a plain react-native-webview: MoonPay signs
// the whole query (with allowedIpAddress since valuapi PR #6), so any added or changed parameter
// (also theme) breaks the signature. The MoonPay SDK builds its own URL from params, so it is not used.
// Android Back goes back inside MoonPay first and closes the page only on MoonPay's first page.
// The backend's return page (redirectURL .../onrampcomplete, .../offrampcomplete) is not loaded:
// the page shows its own result screen and reads the order outcome from the backend.
// The app holds no MoonPay key. Max: Valu never holds funds, so a buy URL that pays to an address
// that is not this wallet's own is not loaded. Log lines name events, hosts and status words only.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, BackHandler, Platform, StyleSheet, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector} from 'react-redux';
import WebView from 'react-native-webview';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {BackButton, BACK_SIZE, GlassIconButton, useTopBarTop} from '../components/Layout';
import {colors, type} from '../theme/tokens';
import ValuProvider from '../../utils/services/ValuProvider';
import {initiatePartnerUserId} from '../../actions/actions/channels/valu/dispatchers/ValuWalletReduxManager';
import {requestPersonalData} from '../../utils/auth/authBox';
import {PERSONAL_LOCATIONS} from '../../utils/constants/personal';
import {MOONPAY_ROUTE, destinationCheck, hostOf, ownEvmAddress, pickOption, rampCompleteKind, urlFacts, factsText} from './moonPaySpike';

const IS_IOS = Platform.OS === 'ios';
const AMOUNT = '100';
const TAG = '[MoonPay]';
const log = (event, status) => console.log(status ? `${TAG} ${event} ${status}` : `${TAG} ${event}`);

export {MOONPAY_ROUTE};

const TITLES = {buy: 'Buy', sell: 'Sell'};

// The result screen after MoonPay's last step, from the backend outcome of the order.
const RESULT = {
  paid: {title: 'Purchase complete', body: 'MoonPay has sent the ETH to your wallet.'},
  pending: {title: 'Purchase in progress', body: 'MoonPay is processing your order. Your ETH arrives when it is done.'},
  not_paid: {title: 'Purchase in progress', body: 'MoonPay has not confirmed the payment yet. Your ETH arrives when it does.'},
  failed: {title: 'Purchase failed', body: 'MoonPay could not complete your order. You were not charged.'},
  unknown: {title: 'Order sent', body: 'Valu could not read the order status. MoonPay emails you when it is done.'},
  sell: {title: 'Sale started', body: 'Send the crypto to MoonPay to finish your sale.'},
};

async function signedSession(kind, {partnerUserId, address}) {
  let partner = partnerUserId;
  if (!partner) {
    log('partnerUserId', 'missing; logging in');
    partner = await initiatePartnerUserId();
  }
  let countryCode = 'US';
  try {
    const location = await requestPersonalData(PERSONAL_LOCATIONS);
    countryCode = location?.tax_countries?.[0]?.country || 'US';
  } catch (e) {
    log('location', 'unreadable; using default');
  }
  const getOptions = kind === 'sell' ? ValuProvider.getOffRampOptions : ValuProvider.getOnRampOptions;
  const getUrl = kind === 'sell' ? ValuProvider.getOffRampURL : ValuProvider.getOnRampURL;
  const reply = await getOptions({countryCode, amount: AMOUNT, partnerUserId: partner});
  const {option, index, providers} = pickOption(reply?.options);
  log('options', `kind=${kind} count=${providers.length} providers=${providers.join(',') || '-'} picked=${index}`);
  if (!option) throw new Error('MoonPay is not available for this profile right now.');
  // Buy: MoonPay pays to this address. Sell: MoonPay refunds to it.
  const session = await getUrl({option, amount: AMOUNT, countryCode, address, partnerUserId: partner});
  if (!session?.url) throw new Error('Valu did not return a MoonPay link.');
  return {url: session.url, requestId: session.requestId ?? null};
}

export default function MoonPayPage({navigation, route}) {
  const kind = route?.params?.kind === 'sell' ? 'sell' : 'buy';
  const activeAccount = useSelector(s => s.authentication.activeAccount);
  const partnerUserId = useSelector(s => s.channelStore_valu_service?.partnerUserId);
  const [session, setSession] = useState(null);
  const [problem, setProblem] = useState(null);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const web = useRef(null);
  const canGoBack = useRef(false);
  const alive = useRef(true);

  const close = useCallback(() => navigation.goBack(), [navigation]);

  // A fresh signed link for each opening (and for Try again): a link is bound to one request.
  useEffect(() => {
    alive.current = true;
    setProblem(null);
    setSession(null);
    log('open', `kind=${kind} os=${Platform.OS}`);
    // The wallet's own ETH / ERC20 address, never the Verus address. Not logged.
    const address = ownEvmAddress(activeAccount);
    if (!address) {
      setProblem('This profile has no Ethereum address, so MoonPay cannot be used.');
      return () => {
        alive.current = false;
      };
    }
    signedSession(kind, {partnerUserId, address}).then(
      s => {
        if (!alive.current) return;
        log('signedUrl', factsText(urlFacts(s.url)));
        if (kind === 'buy' && destinationCheck(s.url, activeAccount) === 'other') {
          // Max: Valu never holds funds. A URL that pays to another address is not loaded.
          setProblem('The MoonPay link pays to an address that is not this wallet. Valu did not open it.');
          return;
        }
        setSession(s);
      },
      e => {
        log('sessionError', `status=${e?.response?.status ?? e?.status ?? '-'}`);
        if (alive.current) setProblem(e?.message ? `ValuMe could not open MoonPay. ${e.message}` : 'ValuMe could not open MoonPay.');
      },
    );
    return () => {
      alive.current = false;
      log('closed', `kind=${kind}`);
    };
    // Once per opening and per Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Android Back: one step back inside MoonPay; on MoonPay's first page (or with no WebView) the
  // page closes through the stack as usual.
  useFocusEffect(
    useCallback(() => {
      if (IS_IOS) return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (session && !result && canGoBack.current && web.current) {
          log('back', 'web');
          web.current.goBack();
          return true;
        }
        log('back', 'close');
        return false;
      });
      return () => sub.remove();
    }, [session, result]),
  );

  const finish = useCallback(
    doneKind => {
      log('complete', `kind=${doneKind}`);
      if (doneKind === 'sell' || !session?.requestId) {
        setResult(doneKind === 'sell' ? RESULT.sell : RESULT.unknown);
        return;
      }
      setResult({loading: true});
      ValuProvider.getOnRampStatus(session.requestId).then(
        r => {
          log('status', `outcome=${r?.outcome ?? '-'}`);
          if (alive.current) setResult(RESULT[r?.outcome] ?? RESULT.unknown);
        },
        () => alive.current && setResult(RESULT.unknown),
      );
    },
    [session],
  );

  let body;
  if (result) {
    body = (
      <View style={styles.center}>
        {result.loading ? (
          <ActivityIndicator color={colors.text} />
        ) : (
          <>
            <Text style={[type.titlePage, styles.resultTitle]} accessibilityRole="header" testID="moonpay-result-title">
              {result.title}
            </Text>
            <Text style={[type.body, styles.message]}>{result.body}</Text>
            <View style={styles.action}>
              <ValuButton label="Done" onPress={close} testID="moonpay-done" />
            </View>
          </>
        )}
      </View>
    );
  } else if (problem) {
    body = (
      <View style={styles.center}>
        <Text style={[type.body, styles.message]} testID="moonpay-problem">
          {problem}
        </Text>
        <View style={styles.action}>
          <ValuButton label="Try again" onPress={() => setAttempt(n => n + 1)} testID="moonpay-retry" />
        </View>
      </View>
    );
  } else if (!session) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator color={colors.text} accessibilityLabel="Opening MoonPay" />
      </View>
    );
  } else {
    body = (
      <WebView
        ref={web}
        source={{uri: session.url}}
        originWhitelist={['https://*']}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        // MoonPay's identity step uses the camera; 3DS may open in a new window, which loads here.
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="prompt"
        setSupportMultipleWindows={false}
        webviewDebuggingEnabled={__DEV__}
        style={styles.web}
        onShouldStartLoadWithRequest={req => {
          const done = rampCompleteKind(req.url);
          if (done) {
            finish(done);
            return false;
          }
          return true;
        }}
        onNavigationStateChange={s => {
          canGoBack.current = !!s.canGoBack;
          log('nav', `host=${hostOf(s.url)} back=${!!s.canGoBack}`);
        }}
        onHttpError={e => log('httpError', `status=${e.nativeEvent.statusCode} host=${hostOf(e.nativeEvent.url)}`)}
        onError={e => log('error', `code=${e.nativeEvent.code}`)}
        testID="moonpay-webview"
      />
    );
  }

  const insets = useSafeAreaInsets();
  return (
    // The page runs edge to edge; MoonPay's own bottom button stays above the system navigation area.
    <View style={[styles.root, {paddingBottom: insets.bottom}]} testID="moonpay-page">
      <TopRow title={TITLES[kind]} onClose={close} />
      <View style={styles.body}>{body}</View>
    </View>
  );
}

// Android: the close mark in its 40 dp circle and the page title next to it, on the left
// (DESIGN.md "Full-screen page"). iOS: the glass close button on the left and the title centred.
function TopRow({title, onClose}) {
  const androidTop = useTopBarTop();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.top, {paddingTop: IS_IOS ? insets.top + 8 : androidTop}]}>
      <View style={styles.topRow}>
        {IS_IOS ? (
          <GlassIconButton onPress={onClose} icon="close" label="Close" testID="moonpay-close" />
        ) : (
          <BackButton onPress={onClose} icon="close" label="Close" testID="moonpay-close" />
        )}
        <Text style={[IS_IOS ? type.label : type.titlePage, IS_IOS ? styles.titleIos : styles.titleAndroid]} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Text>
        {IS_IOS ? <View style={styles.side} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  top: {paddingHorizontal: 20, paddingBottom: 12, backgroundColor: colors.surface},
  topRow: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: BACK_SIZE},
  titleAndroid: {flex: 1, color: colors.text, marginLeft: 8},
  titleIos: {flex: 1, color: colors.text, textAlign: 'center'},
  side: {width: BACK_SIZE},
  body: {flex: 1, overflow: 'hidden'},
  web: {flex: 1, backgroundColor: colors.surface},
  center: {flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 36, gap: 16},
  resultTitle: {color: colors.text, textAlign: 'center'},
  message: {color: colors.textSecondary, textAlign: 'center'},
  action: {alignSelf: 'stretch', marginTop: 16},
});
