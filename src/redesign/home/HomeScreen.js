// New Home (R16, with the team's Crypto "Total Balance" block from Paper p-1-0).
// First run: the welcome card (R16). After "Dismiss": the balance of this wallet, from the same
// redux data and refresh calls as the old Home. Activity shows how this wallet was made.
// Backup (Paper p-5-0): the first funds open a sheet one time; after "Later" a card stays on top
// of Home until the backup is done. Neither blocks the wallet.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Image, Platform, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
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
import ValuButton from '../components/ValuButton';
import Sheet, {BackdropSourceContext} from '../components/Sheet';
import {formatCrypto, formatFiat, rateFor, summarizeBalances} from '../logic/balances';
import {assetPresentation} from '../logic/assetPresentation';
import {CoinAvatar} from '../money/parts';
import {dismissWelcome, peekWelcome, readWelcome, timeAgo} from '../state/welcomeState';
import {backupPrompt, markFundsSheetShown, peekBackup, readBackup} from '../state/backupState';
import {colors, type} from '../theme/tokens';
import {TAB_BAR_CLEARANCE} from './tabBarMetrics';
import {useAfterDismiss} from '../components/useAfterDismiss';
import {DEMO_ACTIVITY, DEMO_HOME} from './demoHome';
import ActivityList, {HOME_ACTIVITY_MAX} from './ActivityList';
import {HEX_BACKGROUND} from './homeArt';
import {HomeRequests, useCredentialActivity} from '../credentials/HomeRequests';
import {useOpenRequests} from '../credentials/credentialRequests';
import {RIPPLE_ICON} from '../components/press';

const IS_ANDROID = Platform.OS === 'android';
// false: Home shows no balance and no currency list (Max, 2026-11-26: not in the demo video). The
// code stays; set true to show them again.
const SHOW_BALANCES = false;

function HeaderButton({icon, label, onPress, testID}) {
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

const ACTIVITY_COPY = {
  created: {title: 'Wallet created', body: 'On this phone'},
  imported: {title: 'Wallet imported', body: 'On this phone'},
};
// Paper round 9 (Backup 09): one row for both ways (words or chip). Real state, not demo content.
const BACKUP_ROW = {title: 'Wallet backup', body: 'You backed up your wallet'};
function HomeCard({icon, title, body, button, onPress, testID}) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={{gap: 16}}>
        <Icon name={icon} />
        <View style={{gap: 16}}>
          <Text style={[type.titleCard, styles.text]} accessibilityRole="header">
            {title}
          </Text>
          <Text style={[type.body, styles.text]}>{body}</Text>
        </View>
      </View>
      <ValuButton label={button} onPress={onPress} testID={`${testID}-button`} />
    </View>
  );
}

export default function HomeScreen({navigation}) {
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch();
  const store = useStore();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  // The welcome and backup records from memory (read at app start, kept by every write), so the
  // card or its absence is right in the first frame. Read again below; not known yet: as before.
  const [welcome, setWelcome] = useState(() => peekWelcome(accountHash)); // undefined while loading
  const [backup, setBackup] = useState(() => peekBackup(accountHash) ?? null);
  const [fundsSheet, setFundsSheet] = useState(false);
  const root = useRef(null);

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
      // What this run last read or wrote (the backup flow writes through it) at once, then the read.
      const known = peekBackup(accountHash);
      if (known !== undefined) setBackup(known);
      if (accountHash) readBackup(accountHash).then(r => alive && setBackup(r));
      return () => {
        alive = false;
      };
    }, [accountHash]),
  );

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

  // First funds: the sheet, one time. It is marked as shown when it opens, so a restart while it
  // is open shows the card, not the sheet again.
  useEffect(() => {
    if (prompt !== 'sheet') return;
    setFundsSheet(true);
    setBackup(r => ({...r, fundsSheetShown: true}));
    markFundsSheetShown(accountHash);
  }, [prompt, accountHash]);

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
  // Paper p-5-0: the backup card takes the place of the welcome card, and Home after the backup
  // (09) has no card. The demo Home (team reference) has no welcome card.
  const showWelcome = !DEMO_HOME && welcome && !welcome.dismissed && !backupCard && !backup?.backedUpAt;
  const showBalances = SHOW_BALANCES && !showWelcome && welcome !== undefined;
  const {rows: credentialActivity, count: credentialCount, loaded: credentialsLoaded} = useCredentialActivity();
  const openRequests = useOpenRequests().filter(r => r.title);
  const real = [...credentialActivity];
  if (backup?.backedUpAt) real.push({...BACKUP_ROW, at: backup.backedUpAt, key: 'backup', avatar: 'backup'});
  if (!DEMO_HOME && welcome && ACTIVITY_COPY[welcome.kind]) real.push({...ACTIVITY_COPY[welcome.kind], at: welcome.at, key: 'wallet'});
  real.sort((x, y) => y.at - x.at);
  // Sample content only for an account with nothing real yet: one real request or activity row
  // and Home shows only real rows in the request and activity areas. Only once the stored
  // credentials are read: an empty list while they decrypt is not "nothing real".
  const hasReal = real.length > 0 || openRequests.length > 0 || credentialCount > 0;
  const showSamples = DEMO_HOME && credentialsLoaded && !hasReal;
  const rows = [
    ...real.map(r => ({avatar: 'valu', ...r, time: timeAgo(r.at)})),
    ...(showSamples ? DEMO_ACTIVITY : []),
  ];
  const openActivity = row => navigation.navigate('RedesignCredentialDetail', {id: row.id});

  const onDismiss = () => {
    setWelcome(w => ({...w, dismissed: true}));
    dismissWelcome(accountHash);
  };

  return (
    <BackdropSourceContext.Provider value={root}>
    <View ref={root} collapsable={false} style={styles.root}>
      {/* Figma Home: the hexagon pattern stays behind the top of the screen, also behind the status bar. */}
      <Image source={HEX_BACKGROUND.source} style={styles.hex} resizeMode="cover" accessible={false} />
      {/* The scroll area starts under the status bar, so the balance never scrolls under the clock. */}
      <ScrollView
        style={{marginTop: insets.top}}
        contentContainerStyle={{paddingTop: 8, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom}}
        showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <HeaderButton icon="headerScan" label="Scan QR code" onPress={() => navigation.navigate('RedesignScanRequest')} testID="home-scan" />
          {/* No gear (H1, Max 2026-12-08): the Settings rows are in the Account tab. */}
        </View>

        {backupCard ? (
          <HomeCard
            icon="shieldAlertYellow"
            title="Back up your wallet"
            body="You have funds in this wallet. If you lose this phone, you need a backup to get them back."
            button="Back up now"
            onPress={openBackup}
            testID="home-backup-card"
          />
        ) : null}
        {showWelcome ? (
          <View style={styles.card} testID="home-welcome">
            <View style={{gap: 16}}>
              <Icon name="welcomeCard" />
              <View style={{gap: 16}}>
                <Text style={[type.titleCard, styles.text]} accessibilityRole="header">
                  Welcome to Valu Wallet
                </Text>
                <Text style={[type.body, styles.text]}>Your wallet is set up. Receive funds to get started.</Text>
              </View>
            </View>
            <ValuButton label="Dismiss" onPress={onDismiss} testID="home-welcome-dismiss" />
          </View>
        ) : null}
        {showBalances ? (
          <View style={styles.balance} testID="home-balance">
            <Text style={[type.labelSmall, styles.text]}>Total Balance</Text>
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
                    <Text style={[type.caption, {color: colors.textSecondary, opacity: crypto.isZero() ? 0.4 : 1}]}>
                      {showBalance ? `${known ? formatCrypto(crypto) : '—'} ${look.ticker}` : '***'}
                    </Text>
                  </View>
                </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <HomeRequests navigation={navigation} showEmpty={!showWelcome && !backupCard} />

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

      <Sheet
        visible={fundsSheet}
        onClose={() => setFundsSheet(false)}
        onDismiss={() => fundsNext.dismissed('funds')}
        icon={<Icon name="shieldAlert" />}
        title="You received funds"
        body="Back up your wallet now. If you lose this phone, you need a backup to get your funds back."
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

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  text: {color: colors.text},
  header: {flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16},
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...(IS_ANDROID ? {backgroundColor: colors.fillIconButton} : null),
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
    borderColor: colors.border,
  },
  balance: {marginTop: 44, paddingHorizontal: 16, gap: 8},
  assets: {marginTop: 20, gap: 16},
  assetRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
  assetText: {flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
  // Figma Home 2078:34913: "Activity" 20 / 24 at left 36 (16 inside the card edge), card 12 below.
  section: {marginTop: 32, paddingHorizontal: 16, gap: 12},
  sectionTitle: {color: colors.textSecondary, paddingHorizontal: 16},
  hex: {position: 'absolute', top: 0, left: 0, width: '100%', aspectRatio: HEX_BACKGROUND.aspectRatio},
});
