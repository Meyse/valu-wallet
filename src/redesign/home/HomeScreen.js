// New Home (R16, with the team's Crypto "Total Balance" block from Paper p-1-0).
// No welcome card (Max, 2026-12-17): the balance of this wallet (off for now, SHOW_BALANCES), from
// the same redux data and refresh calls as the old Home. Activity shows how this wallet was made.
// Backup (Paper p-5-0): the first funds open a sheet one time; after "Later" a card stays on top
// of Home until the backup is done. Neither blocks the wallet.
// Identity check (design A3): one row in the same card slot, one thing at a time, the backup card
// first. A tap opens the identity sheet (graphic, text, the action of the state). The status is read
// when Home gets focus and when the app comes back to the front (no timer), and from Valu only for a
// profile that pressed Verify now (useIdentityCheck; else the state is local).
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AppState, Image, Platform, Pressable, ScrollView, useWindowDimensions, View} from 'react-native';
import {Text} from '../components/Text';
import {useFocusEffect} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useDispatch, useSelector, useStore} from 'react-redux';
import {formatCurrency} from 'react-native-format-currency';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {conditionallyUpdateWallets} from '../../actions/actionDispatchers';
import {API_GET_BALANCES, API_GET_FIATPRICE, API_GET_INFO} from '../../utils/constants/intervalConstants';
import {USD} from '../../utils/constants/currencies';
import {extractLedgerData} from '../../utils/ledger/extractLedgerData';
import GlassSurface from '../components/GlassSurface';
import Icon from '../components/Icon';
import ValuButton, {TextLink} from '../components/ValuButton';
import Sheet, {BackdropSourceContext} from '../components/Sheet';
import {formatCrypto, formatFiat, rateFor, summarizeBalances} from '../logic/balances';
import {assetPresentation} from '../logic/assetPresentation';
import {CoinAvatar} from '../money/parts';
import {readWelcome, timeAgo, walletActivityCopy} from '../state/welcomeState';
import {backupPrompt, markFundsSheetShown, readBackup} from '../state/backupState';
import {type} from '../theme/tokens';
import {themedStyles, useColors, useScheme} from '../theme/theme';
import {TAB_BAR_CLEARANCE} from './tabBarMetrics';
import {AFTER_DISMISS, useAfterDismiss} from '../components/useAfterDismiss';
import {DEMO_ACTIVITY, DEMO_HOME} from './demoHome';
import ActivityList, {HOME_ACTIVITY_MAX} from './ActivityList';
import {HEX_BACKGROUND} from './homeArt';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {HomeRequests, useCredentialActivity} from '../credentials/HomeRequests';
import {useOpenRequests} from '../credentials/credentialRequests';
import {NewIdRows, useNewIdRows} from '../requests/newId/HomeRows';
import {useConnectRows} from '../requests/connectRows';
import {useRipples} from '../components/press';
import {useIdentityCheck} from '../credentials/useIdentityCheck';
import {useHumanPassOffer} from '../credentials/useHumanPassOffer';
import {CAN_VERIFY, IDENTITY} from '../credentials/proofOfPersonhoodStatus';
import {
  IDENTITY_INTRO_SHEET,
  homeSlotFor,
  humanPassReadyRow,
  humanPassToMarkSeen,
  identityRowFor,
  identityRowOpens,
  identitySheetStale,
} from '../credentials/identityRow';
import PassFan from '../credentials/PassFan';
import IdentityRow from './IdentityRow';
import {useIdentityPreview} from '../credentials/identityPreview';
import {dismissIdentityCard, markHumanPassSeen, readHumanPassSeen, readIdentityDismissed} from '../state/identityState';
import {useValuIdRecheck} from '../state/valuIdClaim';
import {chooseValuId, searchBeforeOffer, useValuIdSearch} from '../state/valuIdSearch';
import ValuIdChoiceList from '../credentials/ValuIdChoiceList';
import {useProfileLook, writeValuId} from '../state/profileLook';
import {identityRowAllowed} from '../state/oneIdPerApp';
import {useOneIdPerApp} from '../state/useOneIdPerApp';
import {
  IDENTITY_NEEDS_VALU_ID,
  VALU_ID_LOOKING_ROW,
  VALU_ID_ROW,
  homeValuIdRow,
  identityNeedsValuId,
  markValuIdSeen,
  valuIdActivityRow,
  valuIdRowOpens,
  valuIdToMarkSeen,
} from '../credentials/valuIdRow';
import {useReduceMotion} from '../components/stackMotion';
import {valuIdClosedInSheet} from './valuIdSheetClosed';
import ValuIdHex from '../credentials/ValuIdHex';
import {breakableId} from '../credentials/breakableId';

const IS_ANDROID = Platform.OS === 'android';
// false: Home shows no balance and no currency list (Max, 2026-11-26: not in the demo video). The
// code stays; set true to show them again.
const SHOW_BALANCES = false;

function HeaderButton({icon, label, onPress, testID}) {
  const {RIPPLE_ICON} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      testID={testID}
      android_ripple={RIPPLE_ICON}>
      <GlassSurface style={styles.headerButton}>
        <Icon name={icon} />
      </GlassSurface>
    </Pressable>
  );
}

// Paper round 9 (Backup 09): one row for both ways (words or chip). Real state, not demo content.
const BACKUP_ROW = {title: 'Profile backup', body: 'You backed up your profile'};
// button (optional): the main action. link (optional): a text action under it.
function HomeCard({icon, title, body, button, onPress, link, onLink, testID}) {
  const styles = useStyles();
  return (
    <View style={styles.card} testID={testID}>
      <View style={{gap: 16}}>
        <Icon name={icon} size={48} />
        <View style={{gap: 16}}>
          <Text style={[type.titleCard, styles.text]} accessibilityRole="header">
            {title}
          </Text>
          <Text style={[type.body, styles.text]}>{body}</Text>
        </View>
      </View>
      {button || link ? (
        <View style={styles.cardActions}>
          {button ? <ValuButton label={button} onPress={onPress} testID={`${testID}-button`} /> : null}
          {link ? <TextLink label={link} onPress={onLink} testID={`${testID}-link`} /> : null}
        </View>
      ) : null}
    </View>
  );
}

export default function HomeScreen({navigation}) {
  const colors = useColors();
  const scheme = useScheme();
  const styles = useStyles();
  // A free Valu ID still registering (the user left Welcome to Valu Wallet early): checked on the chain
  // at app start and on each focus of Home until it is registered or failed (state/valuIdClaim.js).
  // Its row (direction A, credentials/valuIdRow.js) sits above the identity check row.
  useValuIdRecheck();
  // A restored or recovered profile with no ID record: its Valu ID is looked for on the chain at app
  // start, on each focus, when the app comes back to the front and when the connection returns
  // (state/valuIdSearch.js). The row says it, except for the quiet searches after "none".
  const {search: valuSearch, retry: retryValuSearch} = useValuIdSearch();
  const insets = useSafeAreaInsets();
  // One box for the picture and its fade: the same explicit size, clipped, so the fade covers all that is drawn.
  const {width: screenWidth} = useWindowDimensions();
  const hexSize = {width: screenWidth, height: Math.round(screenWidth / HEX_BACKGROUND.aspectRatio)};
  const dispatch = useDispatch();
  const store = useStore();
  // How this wallet was made (the Activity row "Profile created", "Profile imported" or "Profile restored"); undefined while loading.
  const [welcome, setWelcome] = useState(undefined);
  const [backup, setBackup] = useState(null);
  const [fundsSheet, setFundsSheet] = useState(false);
  const root = useRef(null);
  const identity = useIdentityCheck({navigation});
  const [identityHidden, setIdentityHidden] = useState([]);
  const [identitySheet, setIdentitySheet] = useState(false);
  // Verify now was pressed: from the tap until the check settles (the sheet closes, the token
  // loads, the SDK screens run and close). Meanwhile the row does not open its sheet again and no
  // other Home sheet opens (the SDK presents its own screens).
  const [identityTapped, setIdentityTapped] = useState(false);
  const identityStarting = identityTapped || identity.busy;

  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  // The Valu ID row: the profile's ID record, and the time (Registering turns into Taking longer
  // after 10 minutes, and the sheet says when the claim started).
  const look = useProfileLook(accountHash);
  const valuId = look?.valuId ?? null;
  // One free Valu ID and one identity check per app (Max, 2026-12-19; state/oneIdPerApp.js): the
  // look the rows show (a claim that started shows at once; the offer by Rule 3) and the rules.
  const {look: shownLook, rules: appRules} = useOneIdPerApp(navigation);
  const [now, setNow] = useState(() => Date.now());
  const valuPending = valuId?.status === 'claiming' || valuId?.status === 'registering';
  useEffect(() => {
    if (!valuPending) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [valuPending]);
  // Home has focus (not under a pushed screen, not on another tab).
  const [focused, setFocused] = useState(false);
  // Auto-clear (Max, 2026-12-16): a ready ID is stored as seen the first time Home shows its row;
  // the row stays for the rest of this visit (keptValu: its fqn) and is gone on the next.
  const [keptValu, setKeptValu] = useState(null);
  // The ready moment (Max, 2026-12-18): one shine across the row the first time Home shows a ready
  // row (the moment it is stored as seen, so never twice for one ID). None with Reduce Motion.
  const [shineValu, setShineValu] = useState(null);
  // The HumanPass ready row (Max, 2026-12-18), by the same rules: keptPass and shinePass hold the
  // store key of the pass shown in this visit; passSeen the key stored as seen for the profile
  // (undefined until read: no row before that).
  const [keptPass, setKeptPass] = useState(null);
  const [shinePass, setShinePass] = useState(null);
  const [passSeen, setPassSeen] = useState(undefined);
  useEffect(() => {
    let alive = true;
    setPassSeen(undefined);
    if (accountHash) readHumanPassSeen(accountHash).then(seen => alive && setPassSeen(seen));
    return () => {
      alive = false;
    };
  }, [accountHash]);
  const reduceMotion = useReduceMotion();
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setKeptValu(null);
        setShineValu(null);
        setKeptPass(null);
        setShinePass(null);
      };
    }, []),
  );
  // No ID after Skip in onboarding: the row offers one (it opens the tall Valu ID sheet).
  // The offer row was pressed and the profile is searched once first (searchBeforeOffer): the
  // "Looking" row (busy, no tap) shows until the answer, at most about 8 seconds.
  const [offerChecking, setOfferChecking] = useState(false);
  // A ready row whose tall sheet was just closed goes at once (as "Done" of its small sheet).
  const homeRow = homeValuIdRow(shownLook, now, keptValu, valuSearch);
  const offerRow = offerChecking && homeRow?.state === VALU_ID_ROW.OFFER ? VALU_ID_LOOKING_ROW : homeRow;
  const valuRow = offerRow?.state === VALU_ID_ROW.READY && valuIdClosedInSheet(accountHash, offerRow.fqn) ? null : offerRow;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // "Create your Valu ID": a profile whose search found none looks once more first; an ID found then
  // is shown (its row or the pick list) and nothing opens. Else the tall Valu ID sheet opens (Max,
  // 2026-12-18), whose button opens the Valu ID step. A profile with no search (a new user) does not
  // wait (searchBeforeOffer answers 'go' at once).
  const openValuOffer = async () => {
    const hash = accountHash;
    setOfferChecking(true);
    let outcome = 'go';
    try {
      outcome = await searchBeforeOffer({getState: store.getState});
    } catch (e) {
      outcome = 'go';
    }
    if (!mounted.current) return;
    setOfferChecking(false);
    if (outcome === 'found') return;
    // The user left Home or changed the profile while it looked: no screen opens on its own.
    if (store.getState().authentication.activeAccount?.accountHash !== hash || navigation.isFocused?.() === false) return;
    navigation.navigate('RedesignValuIdSheet');
  };
  // Shown = on the screen: the app in front, and no Home sheet or identity check screen over Home
  // (Astra review: the first-funds sheet led to Backup and the row was gone unseen).
  // In front: not in the background (an unknown state at start counts as in front).
  const [appActive, setAppActive] = useState(() => AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', next => setAppActive(next !== 'background'));
    return () => sub.remove();
  }, []);
  // "First, create your Valu ID" (Max, 2026-12-18): the identity check row of a profile that
  // skipped both steps opens this sheet; its button opens Create a Valu@ address, which goes back
  // to Home after Continue and raises the tall sheet "Get your HumanPass" (IDENTITY_INTRO_SHEET).
  const [needsIdSheet, setNeedsIdSheet] = useState(false);
  const [valuSheet, setValuSheet] = useState(false);
  const coins = useObjectSelector(state => state.coins.activeCoinsForUser);
  const balances = useObjectSelector(state => extractLedgerData(state, 'balances', API_GET_BALANCES));
  // All sub-wallets, not only the ones that started: a sub-wallet that failed has no balance, and
  // Home then shows "—" for its coin instead of a sum that leaves it out.
  const subWallets = useObjectSelector(state => state.coinMenus.allSubWallets);
  const rates = useObjectSelector(state => state.ledger.rates);
  const currency = useSelector(state => state.settings.generalWalletSettings.displayCurrency || USD);
  const showBalance = useSelector(state => state.coins.showBalance);

  useEffect(() => {
    let alive = true;
    if (accountHash) readWelcome(accountHash).then(w => alive && setWelcome(w));
    return () => {
      alive = false;
    };
  }, [accountHash]);

  // The backup record changes in the backup flow: read it each time Home shows.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (accountHash) readBackup(accountHash).then(r => alive && setBackup(r));
      return () => {
        alive = false;
      };
    }, [accountHash]),
  );

  // S7: the HumanPass offer card (credentials/humanPassOffer.js), fetched at a Home focus.
  const humanPass = useHumanPassOffer({state: identity.state, focused, active: appActive, reload: identity.reload, valuId});
  // The HumanPass was accepted: the state reads as done at once (the proof is in the wallet, so the
  // read is local, no Valu request).
  useEffect(() => {
    if (humanPass.hasPass && identity.state && identity.state !== IDENTITY.DONE) identity.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [humanPass.hasPass, identity.state]);

  // The identity check status: on focus (at most every 30 s) and when the app comes back to the
  // front while Home is shown. No read once the proof is in the wallet.
  const identityDone = identity.state === IDENTITY.DONE;
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      if (accountHash) readIdentityDismissed(accountHash).then(d => alive && setIdentityHidden(d));
      // A check run on another screen shows at once, also when the read below is skipped.
      identity.applyKept();
      if (!identityDone) identity.reload({minGap: 30000});
      return () => {
        alive = false;
        identity.cancelReads();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accountHash, identityDone]),
  );
  useEffect(() => {
    if (identityDone) return undefined;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active' && navigation.isFocused?.() !== false) identity.reload({minGap: 5000});
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityDone, navigation]);

  // Same refresh as the old Home on focus: fiat price, balances and chain info for each coin.
  useFocusEffect(
    useCallback(() => {
      const list = [API_GET_FIATPRICE, API_GET_BALANCES, API_GET_INFO].flatMap(updateId =>
        (coins ?? []).map(coin => ({chainTicker: coin.id, updateId})),
      );
      conditionallyUpdateWallets(store.getState(), dispatch, list).catch(() => {});
    }, [coins, dispatch, store]),
  );

  const {assets, total} = useMemo(
    () => summarizeBalances({coins, subWallets, balances, rate: id => rateFor(rates, id, currency)}),
    [coins, subWallets, balances, rates, currency],
  );
  const [, , symbol] = formatCurrency({amount: '0.00', code: currency});
  const fiat = formatFiat(total);
  const isZero = total != null && total.isZero();

  // Any reported funds count, also when another sub-wallet of the coin has not loaded.
  const hasFunds = assets.some(a => a.crypto.isGreaterThan(0));
  const prompt = backupPrompt(backup, hasFunds);
  // A first-funds sheet that is due (it opens once Home has focus) counts as over the row too.
  const uncovered = appActive && !fundsSheet && !identitySheet && !needsIdSheet && !identity.sheetProps.visible && !identityStarting && prompt !== 'sheet';
  const markSeen = valuIdToMarkSeen(valuRow, valuId, focused && uncovered);
  useEffect(() => {
    if (!markSeen || !accountHash) return;
    setKeptValu(markSeen);
    if (!reduceMotion) setShineValu(markSeen);
    // A failed write shows the row again on the next visit (never hides it by mistake).
    writeValuId(accountHash, markValuIdSeen(markSeen)).catch(() => {});
    // reduceMotion: read at the moment only (a later change does not replay the shine).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markSeen, accountHash]);
  // The row shines in the render where it is first shown (markSeen), not one frame later.
  const shining = !!valuRow && valuRow.state === VALU_ID_ROW.READY && (shineValu === valuRow.fqn || (!reduceMotion && markSeen === valuRow.fqn));

  // First funds: the sheet, one time. It is marked as shown when it opens, so a restart while it
  // is open shows the card, not the sheet again.
  // It waits while the identity check starts (it opens once the check settled) and while another
  // screen or sheet is over Home (the tall HumanPass sheet, a Sumsub screen): it opens, and is
  // recorded as shown, only when Home has focus again.
  useEffect(() => {
    if (prompt !== 'sheet' || identityStarting || !focused) return;
    setFundsSheet(true);
    setBackup(r => ({...r, fundsSheetShown: true}));
    markFundsSheetShown(accountHash);
  }, [prompt, accountHash, identityStarting, focused]);

  // From the funds sheet: navigate once this sheet is gone (iOS onDismiss), so iOS never drops the
  // "Choose a way" sheet and leaves the clear backup card over Home. Android: at once, as before.
  const fundsNext = useAfterDismiss();
  const openBackup = () => {
    const go = () => navigation.navigate('RedesignBackup');
    if (!fundsSheet) {
      go();
      return;
    }
    setFundsSheet(false);
    fundsNext.after('funds', go);
  };

  const backupCard = prompt === 'card' && !fundsSheet;
  // Debug builds: a state chosen in Settings (device QA) instead of the real one.
  const preview = useIdentityPreview();
  const identityShown = preview ?? (identity.status ? {...identity.status, loadError: identity.loadError} : null);
  // Rules 1 and 2 (state/oneIdPerApp.js): no entry that starts a check the rules leave out.
  const identityRow = identityShown && (preview || identityRowAllowed(identityShown.state, appRules)) ? identityRowFor({...identityShown, passOffered: !preview && (humanPass.offerOpen || humanPass.hasPass)}) : null;
  const identityError = !!identityShown?.loadError;
  // The HumanPass that Home stored by itself: its ready row takes the slot of the identity row.
  const passRow = preview ? null : humanPassReadyRow({item: humanPass.autoPass, seen: passSeen, kept: keptPass});
  const slot = homeSlotFor({backupCard, identity: identityRow, hidden: preview ? [] : identityHidden, passReady: passRow});
  // Shown one time, as the Valu ID ready row: stored as seen the first time Home shows it.
  // Not under the small Valu ID sheet either (both can be ready close together).
  const markPass = humanPassToMarkSeen(slot === 'passReady' ? passRow : null, passSeen, focused && uncovered && !valuSheet);
  useEffect(() => {
    if (!markPass || !accountHash) return;
    setKeptPass(markPass);
    setPassSeen(markPass);
    if (!reduceMotion) setShinePass(markPass);
    // A failed write shows the row again on the next start (never hides it by mistake).
    markHumanPassSeen(accountHash, markPass).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markPass, accountHash]);
  const passShining = !!passRow && (shinePass === passRow.id || (!reduceMotion && markPass === passRow.id));
  // The close mark removes the row at once; a tap opens the pass (the screen of its Activity row)
  // and counts as shown.
  const passSeenNow = id => {
    setPassSeen(id);
    if (accountHash) markHumanPassSeen(accountHash, id).catch(() => {});
  };
  const dismissPass = row => {
    if (!row?.id) return;
    setKeptPass(null);
    passSeenNow(row.id);
  };
  // The identity sheet follows the state while it is open, and keeps its last text while it closes
  // (the row may go meanwhile, S8).
  const identityOpen = identitySheet && slot === 'identity';
  // The row went (S8, hidden) while its sheet was open: the sheet stays closed when a row comes back.
  useEffect(() => {
    if (identitySheet && slot !== 'identity') setIdentitySheet(false);
  }, [identitySheet, slot]);
  const shownRow = useRef(null);
  if (identityOpen) shownRow.current = {row: identityRow, loadError: identityError};
  // The identity check row of a profile with no Valu ID (Skip of both steps): the debug preview of
  // a state keeps the normal sheet.
  const needsValuId = !preview && identityNeedsValuId(shownLook, identityRow?.state, CAN_VERIFY);
  // The open small sheet follows the state. A state that now opens the tall sheet (try again,
  // after the app was in the background) closes it: the next row tap follows identityRowOpens.
  const sheetStale = identitySheet && identitySheetStale({row: identityRow, needsValuId, preview: !!preview});
  useEffect(() => {
    if (sheetStale) setIdentitySheet(false);
  }, [sheetStale]);
  const needsIdOpen = needsIdSheet && needsValuId && slot === 'identity';
  useEffect(() => {
    if (needsIdSheet && !(needsValuId && slot === 'identity')) setNeedsIdSheet(false);
  }, [needsIdSheet, needsValuId, slot]);
  const needsIdNext = useAfterDismiss();
  const createIdThenCheck = () => {
    setNeedsIdSheet(false);
    needsIdNext.after('needsId', () => navigation.navigate('RedesignChooseValuId', {retry: true, fresh: true, then: 'identityCheck'}), AFTER_DISMISS);
  };
  const identityNext = useAfterDismiss();
  const [reading, setReading] = useState(false);
  const onIdentityAction = action => {
    const state = identityRow?.state;
    if (action === 'verify') {
      // The Sumsub screens open once the sheet is gone, on both platforms (iOS drops a screen
      // presented while a sheet still leaves; on Android it would come over the leaving sheet).
      setIdentitySheet(false);
      setIdentityTapped(true);
      identityNext.after(
        'identity',
        () => {
          // identity.busy takes over in the same commit (verify sets it before its first wait).
          setIdentityTapped(false);
          identity.verify();
        },
        AFTER_DISMISS,
      );
    } else if (action === 'hide') {
      // "Not now": hidden until the next app start. "Hide" (S5, rejected for good): stored, for
      // good for this profile (dismissIdentityCard).
      setIdentitySheet(false);
      setIdentityHidden(h => [...h, state]);
      dismissIdentityCard(accountHash, state);
    } else if (action === 'read') {
      setReading(true);
      identity.reload().finally(() => setReading(false));
    }
  };
  const identitySheetButtons = (() => {
    const shown = shownRow.current?.row?.sheet;
    if (!shown) return [];
    const list = [];
    if (shown.primary) {
      list.push({
        label: shown.primary.label,
        // In a sheet the confirm button is blue (Max, 2026-12-15, the sheet exception to DESIGN.md
        // "one filled button per view"); the second button of the pair is the dark button.
        variant: 'accent',
        onPress: () => onIdentityAction(shown.primary.action),
        loading: shown.primary.action === 'read' && reading,
        testID: 'home-identity-sheet-primary',
      });
    }
    if (shown.quiet) {
      list.push({
        label: shown.quiet.label,
        variant: shown.quiet.text ? 'text' : 'subtle',
        onPress: () => onIdentityAction(shown.quiet.action),
        testID: 'home-identity-sheet-quiet',
      });
    }
    return list;
  })();
  // The Valu ID sheet: follows the row while open, keeps its last text while it closes. A "ready"
  // row goes once the user has opened it (seen). "Choose another Valu ID" opens Create your Valu ID
  // (retry mode) once the sheet is gone.
  // A row with no sheet (Looking) closes it: the search answered while it was open.
  const valuOpen = valuSheet && !!valuRow?.sheet;
  useEffect(() => {
    if (valuSheet && !valuRow?.sheet) setValuSheet(false);
  }, [valuSheet, valuRow]);
  const shownValu = useRef(null);
  if (valuOpen) shownValu.current = valuRow;
  // The pick list (several IDs found): the newest is preselected each time the list opens.
  const choiceIds = valuOpen && valuRow.state === VALU_ID_ROW.CHOOSE ? valuSearch?.ids ?? [] : null;
  const [chosen, setChosen] = useState(null);
  const shownChoice = useRef([]);
  if (choiceIds) shownChoice.current = choiceIds;
  useEffect(() => {
    if (!valuOpen) setChosen(null);
  }, [valuOpen]);
  const chosenId = chosen && shownChoice.current.some(i => i.identityAddress === chosen) ? chosen : shownChoice.current[0]?.identityAddress ?? null;
  const valuNext = useAfterDismiss();
  // A ready row goes at once: its close button, "Done", or any close of its sheet.
  const dismissValu = row => {
    if (row?.state !== VALU_ID_ROW.READY) return;
    setKeptValu(null);
    if (accountHash) writeValuId(accountHash, markValuIdSeen(row.fqn)).catch(() => {});
  };
  const closeValu = () => {
    setValuSheet(false);
    dismissValu(shownValu.current);
  };
  const onValuAction = action => {
    if (action === 'retry') {
      setValuSheet(false);
      retryValuSearch();
    } else if (action === 'use') {
      setValuSheet(false);
      if (chosenId) chooseValuId({getState: store.getState}, chosenId);
    } else if (action === 'choose') {
      setValuSheet(false);
      valuNext.after('valu', () => navigation.navigate('RedesignChooseValuId', {retry: true}), AFTER_DISMISS);
    } else {
      closeValu();
    }
  };
  // "Choose another Valu ID" after a refused or failed claim only by Rule 3 (state/oneIdPerApp.js):
  // the status stays.
  const valuButtons = shownValu.current?.sheet?.choose
    ? [
        {label: 'Use this ID', variant: 'accent', onPress: () => onValuAction('use'), testID: 'home-valu-id-sheet-use'},
        {label: 'Not now', onPress: closeValu, testID: 'home-valu-id-sheet-later'},
      ]
    : shownValu.current?.sheet?.primary && (shownValu.current.sheet.primary.action !== 'choose' || appRules.offerValuId)
    ? [
        {
          label: shownValu.current.sheet.primary.label,
          variant: 'secondary',
          onPress: () => onValuAction(shownValu.current.sheet.primary.action),
          testID: 'home-valu-id-sheet-primary',
        },
      ]
    : [];
  // The IDs that a requester makes for the user (never the free Valu ID above): their rows come after the
  // Valu ID row and the card of the slot.
  const newIdRows = useNewIdRows();
  // Paper p-5-0: Home after the backup (09) has no card. One card at a time in the slot (backup or
  // identity check), the Valu ID row above it.
  const showBalances = SHOW_BALANCES && welcome !== undefined;
  const {rows: credentialActivity, count: credentialCount, loaded: credentialsLoaded} = useCredentialActivity();
  const openRequests = [...useOpenRequests().filter(r => r.title), ...useConnectRows()];
  const real = [...credentialActivity];
  if (backup?.backedUpAt) real.push({...BACKUP_ROW, at: backup.backedUpAt, key: 'backup', avatar: 'backup'});
  // The ready Valu ID stays here after its Home row went (Max, 2026-12-16).
  const valuActivity = valuIdActivityRow(valuId);
  if (valuActivity) real.push(valuActivity);
  const walletCopy = DEMO_HOME ? null : walletActivityCopy(welcome);
  if (walletCopy) real.push({...walletCopy, at: welcome.at, key: 'wallet'});
  real.sort((x, y) => y.at - x.at);
  // Sample content only for an account with nothing real yet: one real request or activity row
  // and Home shows only real rows in the request and activity areas. Only once the stored
  // credentials are read: an empty list while they decrypt is not "nothing real".
  const hasReal = real.length > 0 || openRequests.length > 0 || credentialCount > 0 || newIdRows.length > 0;
  const showSamples = DEMO_HOME && credentialsLoaded && !hasReal;
  const rows = [
    ...real.map(r => ({avatar: 'valu', ...r, time: timeAgo(r.at)})),
    ...(showSamples ? DEMO_ACTIVITY : []),
  ];
  const openActivity = row => navigation.navigate('RedesignCredentialDetail', {id: row.id});

  return (
    <BackdropSourceContext.Provider value={root}>
    <View ref={root} collapsable={false} style={styles.root}>
      {/* Figma Home: the hexagon pattern stays behind the top of the screen, also behind the status bar.
          A picture only: out of the accessibility tree (TalkBack read it as "Unlabelled", 2026-12-14). */}
      <View style={[styles.hex, hexSize]} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Image source={HEX_BACKGROUND.source[scheme]} style={hexSize} resizeMode="cover" accessible={false} accessibilityIgnoresInvertColors />
        {/* The pattern fades into the page background over its lower part: no hard edge at any width. */}
        <Svg style={styles.hexFade} width="100%" height="100%" viewBox="0 0 1 1" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="hexFade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0.2" stopColor={colors.surface} stopOpacity="0" />
              <Stop offset="0.55" stopColor={colors.surface} stopOpacity="0.75" />
              <Stop offset="0.8" stopColor={colors.surface} stopOpacity="1" />
              <Stop offset="1" stopColor={colors.surface} stopOpacity="1" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="1" height="1" fill="url(#hexFade)" />
        </Svg>
      </View>
      {/* The scroll area starts under the status bar, so the balance never scrolls under the clock. */}
      <ScrollView
        style={{marginTop: insets.top}}
        // flexGrow: the content fills the screen, so Activity sits at the bottom (Figma Screens V4 Home,
        // Max 2026-12-16); on a long Home it scrolls as before.
        contentContainerStyle={{flexGrow: 1, paddingTop: 8, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom}}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <HeaderButton icon="headerScan" label="Scan QR code" onPress={() => navigation.navigate('RedesignScanRequest')} testID="home-scan" />
          {/* No gear (H1, Max 2026-12-08): the Settings rows are in the Account tab. */}
        </View>

        {valuRow ? (
          <IdentityRow
            // A new state is a new row: a close motion never carries over to it (Astra review).
            key={`valu-${valuRow.state}`}
            row={valuRow}
            art={<ValuIdHex state={valuRow.state} size="tile" reveal={shining} testID="home-valu-id-row-art" />}
            busy={identityStarting || valuRow.busy === true}
            onPress={() => {
              if (identityStarting || !valuRow) return;
              // Offer: search first (openValuOffer), then the tall Valu ID sheet. Registering and taking
              // longer (also the server's rows of a restored profile, no name): the tall sheet (Max,
              // 2026-12-18).
              if (valuRow.state === VALU_ID_ROW.OFFER) openValuOffer();
              else if (valuIdRowOpens(valuRow) === 'tall') navigation.navigate('RedesignValuIdSheet');
              else if (valuRow.sheet) setValuSheet(true);
            }}
            shine={shining}
            onClose={() => dismissValu(valuRow)}
            testID="home-valu-id-row"
          />
        ) : null}
        {slot === 'backup' ? (
          <HomeCard
            icon="shieldAlertYellow"
            title="Your funds have no backup"
            body="If you lose this phone, you lose your funds."
            button="Back up now"
            onPress={openBackup}
            testID="home-backup-card"
          />
        ) : null}
        {slot === 'passReady' ? (
          <IdentityRow
            key={`pass-ready-${passRow.id}`}
            row={passRow}
            style={valuRow ? styles.secondRow : null}
            art={<PassFan state={IDENTITY.PROOF_READY} size="tile" testID="home-pass-ready-row-art" />}
            busy={identityStarting}
            onPress={() => {
              if (identityStarting) return;
              passSeenNow(passRow.id);
              navigation.navigate('RedesignCredentialDetail', {id: passRow.id});
            }}
            hint="Opens your HumanPass"
            shine={passShining}
            onClose={() => dismissPass(passRow)}
            testID="home-pass-ready-row"
          />
        ) : null}
        {slot === 'identity' ? (
          <IdentityRow
            key={`identity-${identityRow.state}`}
            row={identityRow}
            style={valuRow ? styles.secondRow : null}
            loadError={identityError}
            busy={identityStarting}
            onPress={() => {
              if (identityStarting) return;
              // Max, 2026-12-18: a state that starts a check opens the tall sheet "Get your
              // HumanPass" (no Valu ID yet: "First, create your Valu ID" before it); the other
              // states keep their small sheet (identityRowOpens).
              const opens = identityRowOpens({row: identityRow, needsValuId, preview: !!preview});
              if (opens === 'needsValuId') setNeedsIdSheet(true);
              else if (opens === 'intro') navigation.navigate(IDENTITY_INTRO_SHEET);
              else setIdentitySheet(true);
            }}
            // "Verify your identity": the same as "Not now" (until the next app start).
            onClose={() => onIdentityAction('hide')}
          />
        ) : null}
        <NewIdRows rows={newIdRows} navigation={navigation} below={!!slot || !!valuRow} blocked={identityStarting} />
        {showBalances ? (
          <View style={styles.balance} testID="home-balance">
            <Text style={[type.labelSmall, styles.text]}>Total Balance</Text>
            {/* a11y-reason: an amount is one number on one line: it shrinks to fit rather than wrap digits. */}
            <Text style={[type.display, styles.text]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
              {!showBalance ? (
                '***'
              ) : fiat == null ? (
                '—'
              ) : (
                <>
                  {symbol || currency}
                  <Text style={{color: isZero ? colors.textPlaceholder : colors.text}}>{fiat}</Text>
                </>
              )}
            </Text>
            <View style={styles.assets}>
              {assets.map(({coin, crypto, known}) => {
                // Name, ticker and icon as the Money screens (Verus Mobile rules, mainnet icons on testnet).
                const look = assetPresentation(coin);
                return (
                <View key={coin.id} style={styles.assetRow}>
                  <CoinAvatar coin={coin} size={32} ringColor={colors.surface} />
                  <View style={styles.assetText}>
                    <Text style={[type.label, styles.text]} numberOfLines={1}>
                      {look.name}
                    </Text>
                    <Text style={[type.caption, {color: colors.textSecondary, opacity: crypto.isZero() ? colors.opacityZero : 1}]}>
                      {showBalance ? `${known ? formatCrypto(crypto) : '—'} ${look.ticker}` : '***'}
                    </Text>
                  </View>
                </View>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* The free space between the top cards and Activity: requests at its top, or the empty state
            in its middle when nothing else is on Home. Activity stays at the bottom. */}
        <View style={styles.middle}>
          <HomeRequests navigation={navigation} showEmpty={!slot && !valuRow && !newIdRows.length} below={!!slot || !!valuRow || newIdRows.length > 0} />
        </View>

        <View style={styles.section}>
          <Text style={[type.titleSmall, styles.sectionTitle]} accessibilityRole="header">
            Activity
          </Text>
          {rows.length ? (
            <ActivityList
              rows={rows.slice(0, HOME_ACTIVITY_MAX)}
              onOpen={openActivity}
              // "See all" only when Home does not show every row (Figma shows it from two rows on).
              onSeeAll={rows.length > HOME_ACTIVITY_MAX ? () => navigation.navigate('RedesignActivity', {rows}) : undefined}
            />
          ) : (
            <Text style={[type.body, {color: colors.textSecondary, paddingHorizontal: 16}]}>No activity yet.</Text>
          )}
        </View>
      </ScrollView>

      {/* The identity sheet: closes by the handle, a drag down, a tap outside and Android Back. */}
      <Sheet
        visible={identityOpen}
        onClose={() => setIdentitySheet(false)}
        onDismiss={() => identityNext.dismissed('identity')}
        art={shownRow.current ? <PassFan state={shownRow.current.row.state} loadError={shownRow.current.loadError} size="sheet" testID="home-identity-sheet-art" /> : null}
        title={shownRow.current?.row.title ?? ''}
        body={shownRow.current?.row.sheet.body}
        buttons={identitySheetButtons}
        testID="home-identity-sheet"
      />
      {/* The Valu ID sheet: closes by the handle, a drag down, a tap outside and Android Back. */}
      <Sheet
        visible={valuOpen}
        onClose={closeValu}
        onDismiss={() => valuNext.dismissed('valu')}
        art={shownValu.current && !shownValu.current.sheet?.choose ? <ValuIdHex state={shownValu.current.state} size="sheet" testID="home-valu-id-sheet-art" /> : null}
        title={shownValu.current?.sheet?.title ?? ''}
        body={shownValu.current?.sheet?.body}
        buttons={valuButtons}
        testID="home-valu-id-sheet">
        {shownValu.current?.sheet?.choose ? (
          <ValuIdChoiceList ids={shownChoice.current} selected={chosenId} onSelect={setChosen} testID="home-valu-id-choice" />
        ) : shownValu.current?.fqn ? (
          <Text style={[type.bodyLarge, styles.text]} testID="home-valu-id-sheet-id">
            {breakableId(shownValu.current.fqn)}
          </Text>
        ) : null}
      </Sheet>
      {/* The identity check row with no Valu ID: one white button, as the Valu ID sheets (Max,
          2026-12-18). Closes by the handle, a drag down, a tap outside and Android Back. */}
      <Sheet
        visible={needsIdOpen}
        onClose={() => setNeedsIdSheet(false)}
        onDismiss={() => needsIdNext.dismissed('needsId')}
        art={<ValuIdHex state={VALU_ID_ROW.OFFER} size="sheet" testID="home-needs-valu-id-art" />}
        title={IDENTITY_NEEDS_VALU_ID.title}
        body={IDENTITY_NEEDS_VALU_ID.body}
        buttons={[{label: IDENTITY_NEEDS_VALU_ID.button, variant: 'secondary', onPress: createIdThenCheck, testID: 'home-needs-valu-id-create'}]}
        testID="home-needs-valu-id-sheet"
      />
      {/* S10: the check could not start (useIdentityCheck). */}
      <Sheet {...identity.sheetProps} icon={<Icon name="shieldAlert" />} />
      <Sheet
        visible={fundsSheet}
        onClose={() => setFundsSheet(false)}
        onDismiss={() => fundsNext.dismissed('funds')}
        icon={<Icon name="shieldAlert" />}
        title="You received funds"
        body="Back up your profile now. If you lose this phone, you lose your funds."
        testID="home-funds-sheet"
        buttons={[
          {label: 'Back up now', variant: 'accent', onPress: openBackup, testID: 'home-funds-backup'},
          {label: 'Later', onPress: () => setFundsSheet(false), testID: 'home-funds-later'},
        ]}
      />
    </View>
    </BackdropSourceContext.Provider>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  text: {color: colors.text},
  header: {flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16},
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...(IS_ANDROID ? {backgroundColor: colors.fillGlass} : null),
  },
  card: {
    marginTop: 33,
    marginHorizontal: 16,
    padding: 24,
    gap: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceCard,
    // Team Home (Paper p-1-0, "Onboarding 11 - Home"): the card has a 1 px border.
    borderWidth: 1,
    borderColor: colors.borderPanel,
  },
  cardActions: {gap: 6},
  balance: {marginTop: 44, paddingHorizontal: 16, gap: 8},
  assets: {marginTop: 20, gap: 16},
  assetRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
  assetText: {flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
  // Figma Home 2078:34913: "Activity" 20 / 24 at left 36 (16 inside the card edge), card 12 below.
  middle: {flexGrow: 1},
  section: {marginTop: 32, paddingHorizontal: 16, gap: 12},
  sectionTitle: {color: colors.textSecondary, paddingHorizontal: 16},
  hex: {position: 'absolute', top: 0, left: 0, overflow: 'hidden'},
  // Overlay reaches 4 dp past the picture (and fully opaque from 80%), so no edge of the image shows on a short phone.
  hexFade: {position: 'absolute', top: 0, left: 0, right: 0, bottom: -4},
  // The identity check row under the Valu ID row (valuid-status.html A: two rows, 12 apart).
  secondRow: {marginTop: 12},
}));
