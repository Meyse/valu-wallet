// MoonPay sheet spike (throwaway, 2026-12-18; not for main). The Buy card on Money opens this
// sheet on a VRSCTEST profile. It asks the Valu backend for the signed MoonPay widget URL (the same
// calls as ValuOnRampChooseSource: /onramp/getonrampoptions, then /onramp/getonrampsession) and shows
// it in our own system sheet (HomeShell credentialSheets, the same sheet as the Valu ID sheet: iOS
// the system sheet, Android the Material 3 modal bottom sheet), in one of four ways (moonPaySpike.js
// MODES) that the row at the top switches between, so device QA can compare them.
// Every widget and WebView event is logged as "[MoonPaySpike] <event> <status>" and the last five
// event names show in the line at the bottom, so a screenshot proves the app got them. No URL query,
// address or token is logged.
// The app holds no MoonPay key: the URL comes signed from the backend. Max: Valu never holds funds,
// so the sheet does not load a URL that pays to an address that is not this wallet's own.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {PermissionsAndroid, Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import WebView from 'react-native-webview';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import {useMoonPaySdk} from '@moonpay/react-native-moonpay-sdk';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {RIPPLE, rippleClip} from '../components/press';
import SheetScreen from '../credentials/SheetScreen';
import {colors, type} from '../theme/tokens';
import ValuProvider from '../../utils/services/ValuProvider';
import {initiatePartnerUserId} from '../../actions/actions/channels/valu/dispatchers/ValuWalletReduxManager';
import {requestPersonalData} from '../../utils/auth/authBox';
import {PERSONAL_LOCATIONS} from '../../utils/constants/personal';
import {
  MODE_LABELS,
  destinationCheck,
  factsText,
  hostOf,
  isPublicMode,
  messageWords,
  modesFor,
  ownEvmAddress,
  pickOption,
  publicSandboxUrl,
  pushEvent,
  spikeLine,
  urlFacts,
  withStyle,
} from './moonPaySpike';

const IS_IOS = Platform.OS === 'ios';
const AMOUNT = '100';

// The WebView settings for the QA questions (camera for MoonPay's identity step, payments).
// iOS: inline video (the camera preview), the media capture prompt from WKWebView (iOS 15+).
// Android: react-native-webview answers the page's camera request itself (RNCWebChromeClient asks
// for CAMERA, which the manifest declares); paymentRequestEnabled turns on the Payment Request API
// (androidx.webkit), the only way Google Pay could work in an Android WebView (MoonPay: not
// supported there).
const QA_WEBVIEW_PROPS = {
  allowsInlineMediaPlayback: true,
  mediaPlaybackRequiresUserAction: false,
  mediaCapturePermissionGrantType: 'prompt',
  paymentRequestEnabled: true,
  setSupportMultipleWindows: false,
  webviewDebuggingEnabled: __DEV__,
  style: {flex: 1, backgroundColor: colors.surfaceCard},
};

// The WebView callbacks that every mode logs (the SDK keeps onMessage and the base settings for
// itself and passes these through).
function webViewEvents(note) {
  return {
    onLoadStart: e => note('loadStart', `host=${hostOf(e.nativeEvent.url)}`),
    onLoadEnd: e => note('loadEnd', `host=${hostOf(e.nativeEvent.url)}`),
    onNavigationStateChange: s => note('nav', `host=${hostOf(s.url)} loading=${!!s.loading} back=${!!s.canGoBack}`),
    onError: e => note('error', `code=${e.nativeEvent.code} domain=${e.nativeEvent.domain ?? '-'}`),
    onHttpError: e => note('httpError', `status=${e.nativeEvent.statusCode} host=${hostOf(e.nativeEvent.url)}`),
    onOpenWindow: e => note('openWindow', `host=${hostOf(e.nativeEvent.targetUrl)}`),
    onContentProcessDidTerminate: () => note('contentProcessTerminated'),
    onRenderProcessGone: e => note('renderProcessGone', `crash=${!!e.nativeEvent.didCrash}`),
    onFileDownload: () => note('fileDownload'),
  };
}

// Mode 'sdk': the MoonPay SDK in WebView mode. Flow 'legacy' takes the full widget URL and loads it
// as it is (the other flows build their own URL, add mpSdk and need it signed again). The SDK must
// get its config on mount, so this is mounted once the URL is known.
function SdkWidget({url, note, onWidgetClose}) {
  const handlers = useMemo(
    () => ({
      onReady: async () => note('sdk.onReady'),
      onClose: async () => {
        note('sdk.onClose');
        onWidgetClose();
      },
      onLogin: async p => note('sdk.onLogin', `refresh=${!!p?.isRefresh}`),
      onTransactionCreated: async p => note('sdk.onTransactionCreated', `status=${p?.status ?? '-'}`),
      onTransactionCompleted: async p => note('sdk.onTransactionCompleted', `status=${p?.status ?? '-'}`),
      onUnsupportedRegion: async () => note('sdk.onUnsupportedRegion'),
      // Sell only. The spike sends nothing: it answers with an error, never a made-up deposit.
      onInitiateDeposit: async () => {
        note('sdk.onInitiateDeposit', 'rejected=spike');
        throw new Error('Not supported in the spike');
      },
      onAuthToken: async () => note('sdk.onAuthToken', 'token=not-logged'),
      onConsumerKycComplete: async () => note('sdk.onConsumerKycComplete'),
      onSwapsCustomerSetupComplete: async () => note('sdk.onSwapsCustomerSetupComplete'),
      onBalanceDepositTransferConfirmed: () => note('sdk.onBalanceDepositTransferConfirmed'),
      onKmsWalletsCreated: async () => note('sdk.onKmsWalletsCreated'),
    }),
    // The SDK reads the handlers once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const {MoonPayWebViewComponent, ready} = useMoonPaySdk({
    sdkConfig: {flow: 'legacy', environment: /sandbox/i.test(hostOf(url)) ? 'sandbox' : 'production', params: {url}, handlers, debug: false},
  });
  useEffect(() => {
    if (ready) note('sdk.ready');
  }, [ready, note]);
  return MoonPayWebViewComponent ? MoonPayWebViewComponent({...QA_WEBVIEW_PROPS, ...webViewEvents(note)}) : null;
}

// Modes 'direct' and 'applePay': react-native-webview with the URL. applePay: enableApplePay (iOS),
// which turns off script injection and messaging (react-native-webview), as Apple Pay in WKWebView
// needs; no onMessage then.
function DirectWidget({url, note, applePay}) {
  return (
    <WebView
      source={{uri: url}}
      originWhitelist={['https://*']}
      javaScriptEnabled
      domStorageEnabled
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      enableApplePay={applePay}
      onMessage={applePay ? undefined : e => note('msg', messageWords(e.nativeEvent.data))}
      {...QA_WEBVIEW_PROPS}
      {...webViewEvents(note)}
    />
  );
}

async function signedSession({partnerUserId, address}, note) {
  let partner = partnerUserId;
  if (!partner) {
    note('partnerUserId', 'missing; logging in');
    partner = await initiatePartnerUserId();
  }
  let countryCode = 'US';
  try {
    const location = await requestPersonalData(PERSONAL_LOCATIONS);
    countryCode = location?.tax_countries?.[0]?.country || 'US';
  } catch (e) {
    note('location', 'unreadable; using default');
  }
  note('options', 'requesting');
  const reply = await ValuProvider.getOnRampOptions({countryCode, amount: AMOUNT, partnerUserId: partner});
  const {option, index, providers} = pickOption(reply?.options);
  note('options', `count=${providers.length} providers=${providers.join(',') || '-'} picked=${index}`);
  if (!option) throw new Error('The backend returned no on-ramp option.');
  note('session', 'requesting');
  const session = await ValuProvider.getOnRampURL({option, amount: AMOUNT, countryCode, address, partnerUserId: partner});
  if (!session?.url) throw new Error('The backend returned no URL.');
  return {url: session.url, requestId: session.requestId};
}

export default function MoonPaySpikeSheet({navigation}) {
  const activeAccount = useSelector(s => s.authentication.activeAccount);
  const partnerUserId = useSelector(s => s.channelStore_valu_service?.partnerUserId);
  const [events, setEvents] = useState([]);
  const [session, setSession] = useState(null);
  const [problem, setProblem] = useState(null);
  const [mode, setMode] = useState('sdk');
  const [styled, setStyled] = useState(false);
  const alive = useRef(true);
  const requestId = useRef(null);

  const note = useCallback((event, status) => {
    console.log(spikeLine(event, status));
    if (alive.current) setEvents(list => pushEvent(list, event));
  }, []);

  useEffect(() => {
    alive.current = true;
    note('open', `os=${Platform.OS}`);
    if (Platform.OS === 'android') {
      PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA).then(
        ok => note('androidCamera', ok ? 'granted' : 'not-granted'),
        () => note('androidCamera', 'unknown'),
      );
    }
    // The backend pays to this address when it is an EVM address (its direct route): the wallet's own
    // ETH / ERC20 address, never the Verus address. Not logged.
    const address = ownEvmAddress(activeAccount);
    if (!address) {
      note('noEvmAddress');
      setProblem('This account has no Ethereum (EVM) address, so MoonPay cannot pay to this wallet. Nothing was requested.');
      return () => {
        alive.current = false;
        note('closed');
      };
    }
    signedSession({partnerUserId, address}, note).then(
      s => {
        requestId.current = s.requestId ?? null;
        const facts = urlFacts(s.url);
        note('signedUrl', factsText(facts));
        const dest = destinationCheck(s.url, activeAccount);
        note('destination', dest);
        if (dest === 'other') {
          // Max: Valu never holds funds. A URL that pays to another address (a server wallet) is not loaded.
          if (alive.current) setProblem('The signed URL pays to an address that is not this wallet\'s. Not loaded (Valu never holds funds).');
          return;
        }
        if (alive.current) setSession(s);
      },
      e => {
        note('sessionError', `code=${e?.code ?? '-'} status=${e?.response?.status ?? e?.status ?? '-'}`);
        if (alive.current) setProblem(`Could not get the MoonPay URL: ${e?.message ?? 'unknown error'}`);
      },
    );
    return () => {
      alive.current = false;
      note('closed');
      // The order outcome from the backend, for the log only.
      if (requestId.current) {
        ValuProvider.getOnRampStatus(requestId.current).then(
          r => console.log(spikeLine('status', `outcome=${r?.outcome ?? '-'}`)),
          () => console.log(spikeLine('status', 'error')),
        );
      }
    };
    // Once per sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => navigation.goBack(), [navigation]);
  const pub = isPublicMode(mode);
  // No destination guard for the public modes: their URL has no walletAddress (destinationCheck
  // would say 'none'), MoonPay asks for one on its page, and QA types the wallet's own testnet ETH address.
  const url = pub ? publicSandboxUrl(colors.accent) : session ? (styled ? withStyle(session.url, colors.accent) : session.url) : null;

  const openBrowser = async () => {
    if (!url) return;
    note('browser.open');
    try {
      if (await InAppBrowser.isAvailable()) {
        // The options of ValuOnRampChooseSource.
        const result = await InAppBrowser.open(url, {
          dismissButtonStyle: 'cancel',
          preferredBarTintColor: '#00A1CC',
          preferredControlTintColor: 'white',
          readerMode: false,
          animated: true,
          modalPresentationStyle: 'fullScreen',
          modalTransitionStyle: 'coverVertical',
          modalEnabled: true,
          enableBarCollapsing: false,
          showTitle: false,
          enableUrlBarHiding: true,
          enableDefaultShare: false,
          forceCloseOnRedirection: false,
        });
        note('browser.closed', `type=${result?.type ?? '-'}`);
      } else {
        note('browser.unavailable');
      }
    } catch (e) {
      note('browser.error');
    }
  };

  let body;
  if (pub) {
    // Keyed by mode: the SDK and the WebView are separate mounts. The URL query is never logged.
    body =
      mode === 'pubSdk' ? (
        <SdkWidget key="pubSdk" url={url} note={note} onWidgetClose={close} />
      ) : (
        <DirectWidget key={mode} url={url} note={note} applePay={mode === 'pubApplePay'} />
      );
  } else if (problem) {
    body = <Text style={[type.body, styles.problem]}>{problem}</Text>;
  } else if (!url) {
    body = <Text style={[type.body, styles.muted]}>Asking the Valu backend for the signed MoonPay URL…</Text>;
  } else if (mode === 'browser') {
    body = (
      <View style={styles.browser}>
        <Text style={[type.body, styles.muted]}>The current flow: the same URL in the in-app browser.</Text>
        <ValuButton label="Open in-app browser" variant="accent" onPress={openBrowser} testID="moonpay-spike-browser" />
      </View>
    );
  } else if (mode === 'sdk') {
    body = <SdkWidget key={`sdk-${styled}`} url={url} note={note} onWidgetClose={close} />;
  } else {
    body = <DirectWidget key={`${mode}-${styled}`} url={url} note={note} applePay={mode === 'applePay'} />;
  }

  return (
    <SheetScreen
      title="Buy (MoonPay spike)"
      onClose={close}
      fill
      scrollProps={{scrollEnabled: false}}
      contentStyle={styles.content}
      testID="moonpay-spike">
      <View style={styles.modes}>
        {modesFor(Platform.OS).map(m => (
          <Chip key={m} label={MODE_LABELS[m]} on={mode === m} onPress={() => {
              note('mode', m);
              setMode(m);
            }} testID={`moonpay-spike-mode-${m}`} />
        ))}
        {!pub && <Chip
          label={styled ? 'Dark theme added' : 'URL as signed'}
          on={styled}
          onPress={() => {
            note('style', styled ? 'asSigned' : 'darkAdded');
            setStyled(!styled);
          }}
          testID="moonpay-spike-style"
        />}
      </View>
      <View style={styles.widget}>{body}</View>
      <Text style={[type.caption, styles.events]} numberOfLines={2} testID="moonpay-spike-events">
        {`Spike events: ${events.join(' · ') || '-'}`}
      </Text>
    </SheetScreen>
  );
}

function Chip({label, on, onPress, testID}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{selected: on}}
      android_ripple={RIPPLE}
      style={[rippleClip, styles.chip, on && styles.chipOn]}
      testID={testID}>
      <Text style={[type.caption, on ? styles.chipTextOn : styles.muted]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {paddingHorizontal: 0, paddingBottom: 0, gap: 8},
  modes: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16},
  chip: {minHeight: 32, paddingHorizontal: 10, borderRadius: 16, justifyContent: 'center', borderWidth: 1, borderColor: '#FFFFFF33'},
  chipOn: {backgroundColor: colors.accentFill, borderColor: colors.accentFill},
  chipTextOn: {color: '#FFFFFF'},
  widget: {flex: 1, minHeight: 300, overflow: 'hidden'},
  browser: {padding: 20, gap: 16},
  muted: {color: colors.textMuted, paddingHorizontal: 20},
  problem: {color: colors.text, paddingHorizontal: 20},
  events: {color: colors.textMuted, paddingHorizontal: 16, paddingBottom: IS_IOS ? 24 : 16},
});
