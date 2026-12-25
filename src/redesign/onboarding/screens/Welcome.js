// R02 Welcome, entered from the R01 splash: the logo moves up into its tile, the copy and
// the buttons fade in, and the shared background fades in (mockup intro).
// Start screen (Figma na-01; title "Own your identity", Max 2026-12-25): the title, then three
// choices. "I'm new to Valu" (the one filled button) starts the create path at its first step (Lock
// Valu Wallet or Create password; no name step since 2026-12-17).
// "I have a Valu account" is not built yet: shown off, with no action and no press feedback (see
// onboardingConfig.js). "Wallet recovery" (text button) opens the import sheet, as "Recover a
// wallet" did before.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, ScrollView, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Text, useStacked} from '../../components/Text';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';
import ValuButton, {TextLink} from '../../components/ValuButton';
import useIconAnchor from '../../components/useIconAnchor';
import {FadeView, LogoTile, TopBar, useBottomGap, useColumnWidth} from '../../components/Layout';
import Sheet from '../../components/Sheet';
import {
  WELCOME_COLUMN,
  flowEnd,
  flowOverflows,
  isShortScreen,
  welcomeColumnFit,
  welcomeColumnNeed,
} from '../../components/shortScreen';
import TestnetSheet, {TESTNET_TAPS} from '../TestnetSheet';
import Icon from '../../components/Icon';
import {useOnboarding} from '../OnboardingContext';
import {useAfterImport} from '../import/afterImport';
import {setHoldOnboarding} from '../../state/redesignState';
import {ROUTES, nextRoute} from '../../logic/steps';
import ImportWaySheet from '../import/ImportWaySheet';
import {VALU_LOGIN_ENABLED} from '../onboardingConfig';
import {returnAction, useReturnFocus} from '../returnFocus';
import {useCameraGate} from '../import/cameraGate';
import {useNfcRead} from '../import/nfcImport';
import {afterSecureScreens} from '../../components/useSecureScreen';
import {cloudCopy, useCloudStore} from '../../cloud/useCloudStore';
import {openSettingsThen} from '../../cloud/openSettingsThen';
import {listCloudBackups} from '../../../utils/cloudBackup/cloudBackup';
import BackupListSheet from '../../cloud/BackupListSheet';
import {backupRows, localCloudIds, needsBackupList} from '../../cloud/backupList';
import {cloudErrorKind} from '../../../utils/cloudBackup/cloudErrors';
import {
  DEBUG_STORE_MODES,
  debugStoreLabel,
  readDebugCloudStore,
  setDebugCloudStore,
} from '../../../utils/cloudBackup/debugCloudStore';
import {parseHex} from '../../theme/contrast';

const IS_ANDROID = Platform.OS === 'android';

// A sheet must be gone before the next one (or the system NFC sheet) opens.
const AFTER_SHEET_MS = 320;
const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

// The cloud sheets of the restore lane. 'none' (Paper "No backup in this iCloud") and 'off' are in
// Paper; 'looking', 'unreachable', 'damaged' and 'update' are not (the report lists them).
const cloudSheetContent = (kind, copy) =>
  ({
    looking: {title: copy.lookingTitle, body: copy.lookingBody},
    off: {title: copy.offTitle, body: copy.offRestoreBody},
    none: {title: copy.noBackupTitle, body: copy.noBackupBody},
    unreachable: {title: copy.unreachableTitle, body: copy.unreachableBody},
    damaged: {title: copy.damagedTitle, body: copy.damagedBody},
    update: {title: copy.updateTitle, body: copy.updateBody},
  })[kind] ?? null;

let introPlayed = false;

// Default text size: the artboard layout (the group centred on the screen, the buttons at the bottom
// edge). Large system text: the same parts in one scrolling column (accessibility rule 6). When that
// column is taller than the screen (onOverflow), the scroll area ends at the system bar and shows its
// scroll bar (flowEnd: marginBottom). onScreen: the height of the area the column is drawn in (its
// wrapper, which the scroll area's marginBottom does not change).
function WelcomeLayout({stacked, top, group, actions, marginBottom = 0, overflow = false, onOverflow, onScreen}) {
  const styles = useStyles();
  const size = useRef({content: 0, viewport: 0});
  const check = () => onOverflow?.(flowOverflows(size.current));
  if (!stacked) {
    return (
      <>
        <View style={styles.center}>{group}</View>
        {actions}
      </>
    );
  }
  return (
    <View style={styles.flowArea} onLayout={e => onScreen?.(e.nativeEvent.layout.height)}>
      <ScrollView
        style={{marginBottom}}
        contentContainerStyle={[styles.flowScroll, {paddingTop: top + 16}]}
        onLayout={e => {
          size.current.viewport = e.nativeEvent.layout.height;
          check();
        }}
        onContentSizeChange={(w, h) => {
          size.current.content = h;
          check();
        }}
        showsVerticalScrollIndicator={overflow}>
        <View style={styles.centerFlow}>{group}</View>
        {actions}
      </ScrollView>
    </View>
  );
}

// Add account (A1 inside the app): this screen starts the chosen way at once and draws only its
// sheets. "Recover a wallet" opens the import sheet; "Create a new wallet" goes straight to Creating
// (no name step since 2026-12-17). Closing the import sheet leaves Add account.
export default function Welcome({navigation, route}) {
  const colors = useColors();
  const styles = useStyles();
  const ob = useOnboarding();
  const icon = useIconAnchor(ob.background);
  const afterImport = useAfterImport(ob, navigation);
  const reduce = useReducedMotion();
  const bottomGap = useBottomGap();
  const columnWidth = useColumnWidth();
  // Large system text (components/Text.js, STACK_SCALE): the logo and the headline above the buttons
  // in one scrolling column, as the artboard layout would put the headline over the buttons (and
  // the logo, with its testnet taps, under the status bar).
  // A short phone with the testnet label (QA 3, 360 x 640): the centred group reached under the
  // buttons, so it also gets the one scrolling column, which keeps the label above them.
  const stackedText = useStacked();
  const shortScreen = isShortScreen(useWindowDimensions().height);
  const stacked = stackedText || (ob.testProfile && shortScreen);
  const insets = useSafeAreaInsets();
  // Large text, a column taller than the screen: the scroll area ends at the system bar (flowEnd).
  const [overflow, setOverflow] = useState(false);
  const flow = flowEnd({overflow: stacked && overflow, insetBottom: insets.bottom, bottomGap});
  // Large text, a column taller than the screen: it gives up the space under the title, then part of
  // the logo-to-title gap, then logo size, so all three actions show on arrival (welcomeColumnFit;
  // 320 x 569 dp at font 2.0). Measured from the title block and the actions, which the cuts do not
  // change. A column that fits keeps the full sizes; one past every cut still scrolls.
  const [measured, setMeasured] = useState({screen: 0, copy: 0, actions: 0});
  const setMeasure = key => value => setMeasured(m => (m[key] === value ? m : {...m, [key]: value}));
  const measure = key => e => setMeasure(key)(e.nativeEvent.layout.height);
  const column = stacked
    ? welcomeColumnFit(
        welcomeColumnNeed({
          ...measured,
          paddingTop: insets.top + 16,
          endGap: Math.max(bottomGap, insets.bottom),
        }),
      )
    : null;
  // Fixed for the life of the screen: a re-render after the intro started must not detach the
  // animated styles (the copy then kept the opacity it had at that moment, often 0).
  const [play] = useState(() => !introPlayed && !reduce);
  const p = useSharedValue(play ? 0 : 1);
  const [testSheet, setTestSheet] = useState(false);
  const [waySheet, setWaySheet] = useState(false);
  const [nfcError, setNfcError] = useState(null);
  const cloud = useCloudStore();
  const copy = cloudCopy(cloud.store?.kind);
  // null | 'looking' | 'off' | 'none' | 'unreachable' | 'damaged' | 'update'
  const [cloudSheet, setCloudSheet] = useState(null);
  // The last content stays while the sheet slides out.
  const lastCloudSheet = useRef(null);
  if (cloudSheet) lastCloudSheet.current = cloudSheet;
  const cloudSheetOpen = useRef(false);
  cloudSheetOpen.current = cloudSheet != null;
  // "Choose a backup": the rows of the last lookup ({rows, unreadable}), kept for Back from the
  // password step. The files in it are the encrypted backups only.
  const [backupList, setBackupList] = useState(null);
  const [listSheet, setListSheet] = useState(false);
  const look = useRef(0);
  const [debugStore, setDebugStore] = useState(null);
  const taps = useRef(0);
  const later = useRef(null);
  const waitSecure = useRef(() => {});
  const resetRun = useRef(ob.reset);
  resetRun.current = ob.reset;
  const add = ob.mode === 'add';
  const restoring = !add && ob.restoring === true;
  const exitAdd = () => navigation.getParent()?.goBack();
  const camera = useCameraGate(navigation);
  const nfc = useNfcRead({
    onPhrase: phrase => {
      ob.setRecoverySecret(phrase);
      // The chip lane joins the import path where the phrase screen leaves it.
      afterImport(ROUTES.importPhrase, step => navigation.navigate(step));
    },
    onLocked: ordinal => {
      ob.setNfcBackup(ordinal);
      navigation.navigate(ROUTES.importNfcPassword);
    },
    onError: setNfcError,
  });

  // Back from the first screen of an import lane: Welcome shows the import sheet again; Back from
  // the first step of "I'm new to Valu": Welcome only drops the password of that run. Each once the screen has come back; the first focus
  // of the screen is not a return (returnFocus.js).
  useReturnFocus(navigation, () => {
    const which = ob.sheetReturn.current;
    const action = returnAction({add, which});
    if (!action) return;
    ob.sheetReturn.current = null;
    resetRun.current();
    if (action === 'exit') {
      exitAdd();
      return;
    }
    if (action === 'start') return;
    // The lane was left: drop what it had (a phrase, an opened cloud backup, a name) before the sheet.
    clearTimeout(later.current);
    later.current = setTimeout(() => {
      waitSecure.current = afterSecureScreens(() =>
        action === 'backups' && backupList
            ? setListSheet(true)
            : setWaySheet(true),
      );
    }, AFTER_SHEET_MS);
  });
  useEffect(
    () => () => {
      clearTimeout(later.current);
      waitSecure.current();
    },
    [],
  );

  useEffect(() => {
    if (add) start(route?.params?.path === 'import' ? 'import' : 'create');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    introPlayed = true;
    ob.background.fadeTo(1, play ? 2200 : 400);
    if (play) p.value = withTiming(1, {duration: 1800, easing: Easing.linear});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mockup timings: logo 1.2 s; tile fill from 0.35 s; copy from 0.7 s; buttons from 1.0 s.
  const logoStyle = useAnimatedStyle(() => {
    const t = Math.min(1, p.value / (1200 / 1800));
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    return {transform: [{translateY: 83 * (1 - e)}]};
  });
  const tile = parseHex(colors.fillLogoTile);
  const tileStyle = useAnimatedStyle(() => ({
    backgroundColor: `rgba(${tile.r},${tile.g},${tile.b},${Math.max(0, Math.min(1, (p.value * 1800 - 350) / 900))})`,
  }));
  const copyStyle = useAnimatedStyle(() => {
    const t = Math.max(0, Math.min(1, (p.value * 1800 - 700) / 800));
    return {opacity: t, transform: [{translateY: 12 * (1 - t)}]};
  });
  const buttonStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (p.value * 1800 - 1000) / 800)),
  }));

  // "I'm new to Valu" opens the first step of the create path: Lock Valu Wallet when this phone can do
  // it, else Create password (it waits for the phone lock probe, at most 3 s). Add profile "Create"
  // goes straight to Creating (no name step since 2026-12-17: Creating names the profile).
  // "Wallet recovery" opens the import sheet.
  const starting = useRef(false);
  // Each start counts: a later choice (Profile recovery during the wait) drops the wait's result.
  const startCount = useRef(0);
  const startNew = async () => {
    if (starting.current) return;
    starting.current = true;
    const mine = startCount.current;
    try {
      // One free Valu ID per app (state/oneIdPerApp.js Rule 3): with other profiles on this phone
      // (Restore from backup on the unlock screen), a profile of the new one's network with a Valu
      // ID leaves out "Choose your Valu ID" (and so the identity check step) for this run. The
      // network is known here: the testnet switch is on this screen.
      const [lock] = await Promise.all([
        ob.deviceLock ?? ob.whenDeviceLockKnown(),
        ob.checkSkipValuId?.(ob.testProfile ? 'VRSCTEST' : 'VRSC'),
      ]);
      if (mine !== startCount.current) return;
      ob.sheetReturn.current = 'start';
      navigation.navigate(nextRoute('create', ROUTES.welcome, {...ob.flowWith(lock), lockChoice: null}));
    } finally {
      starting.current = false;
    }
  };
  const start = path => {
    startCount.current += 1;
    ob.reset();
    ob.setPath(path);
    clearTimeout(later.current);
    if (path === 'import') {
      ob.sheetReturn.current = null;
      later.current = setTimeout(() => setWaySheet(true), add ? AFTER_SHEET_MS : 0);
    } else if (add) {
      ob.sheetReturn.current = 'choose';
      navigation.navigate(nextRoute('create', ROUTES.welcome, ob.flow));
    } else {
      startNew();
    }
  };

  const choose = way => {
    startCount.current += 1;
    setWaySheet(false);
    ob.reset();
    ob.setPath('import');
    ob.sheetReturn.current = 'ways';
    clearTimeout(later.current);
    if (way === 'phrase') navigation.navigate(ROUTES.importPhrase);
    else if (way === 'key') navigation.navigate(ROUTES.importKey);
    else if (way === 'cloud') findBackup();
    else later.current = setTimeout(way === 'qr' ? camera.open : nfc.read, AFTER_SHEET_MS);
  };

  // Restore lane A: list the backups in the cloud (no password yet, no KDF). One backup: ask for its
  // password on Import iCloud 03. More (or a file that did not read): "Choose a backup" first. A
  // fast answer goes on without the "Looking" sheet; a sheet opens only once the import sheet is
  // gone. again: "Try again" on the open cloud sheet, which shows "Looking" at once, so a retry
  // that fails fast still shows that it ran.
  const findBackup = async ({again = false} = {}) => {
    const mine = ++look.current;
    const startedAt = Date.now();
    const show = kind => {
      clearTimeout(later.current);
      const wait = Math.max(0, AFTER_SHEET_MS - (Date.now() - startedAt));
      later.current = setTimeout(() => mine === look.current && setCloudSheet(kind), wait);
    };
    if (again) {
      clearTimeout(later.current);
      setCloudSheet('looking');
    } else show('looking');
    let result = null;
    try {
      const availability = await cloud.store?.isAvailable();
      if (!availability?.ok) result = 'off';
      else {
        const kind = cloud.store.kind;
        const found = await listCloudBackups(cloud.store);
        const local = needsBackupList(found) ? await localCloudIds() : null;
        if (mine !== look.current) return;
        clearTimeout(later.current);
        if (!local) {
          ob.setCloudBackup({...found.backups[0], kind});
          setCloudSheet(null);
          navigation.navigate(ROUTES.importCloud);
          return;
        }
        setBackupList({rows: backupRows(found.backups, local), unreadable: found.unreadable, newerApp: found.newerApp, kind});
        // The list opens once the "Looking" sheet (or the import sheet) is gone.
        const wait = cloudSheetOpen.current ? AFTER_SHEET_MS : Math.max(0, AFTER_SHEET_MS - (Date.now() - startedAt));
        setCloudSheet(null);
        later.current = setTimeout(() => mine === look.current && setListSheet(true), wait);
        return;
      }
    } catch (e) {
      const kind = cloudErrorKind(e);
      result =
        kind === 'no-backup'
          ? 'none'
          : kind === 'off'
            ? 'off'
            : kind === 'update-app'
              ? 'update'
              : kind === 'damaged'
                ? 'damaged'
                : kind === 'cancelled'
                  ? null
                  : 'unreachable';
    }
    if (mine !== look.current) return;
    if (result) show(result);
    else {
      // A closed Google consent screen: back to the import sheet.
      clearTimeout(later.current);
      setCloudSheet(null);
      later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
    }
  };

  const closeCloudSheet = () => {
    look.current += 1;
    clearTimeout(later.current);
    setCloudSheet(null);
    // Add account: back to the import sheet, not to an empty screen.
    if (add) later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
  };

  // A row of "Choose a backup": its password step. Back from there shows the list again.
  const pickBackup = row => {
    look.current += 1;
    clearTimeout(later.current);
    setListSheet(false);
    ob.setCloudBackup({...row.backup, kind: backupList?.kind});
    ob.sheetReturn.current = 'backups';
    navigation.navigate(ROUTES.importCloud);
  };

  const closeBackupList = () => {
    look.current += 1;
    clearTimeout(later.current);
    setListSheet(false);
    // Add account: back to the import sheet, not to an empty screen.
    if (add) later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
  };

  const otherWay = () => {
    closeCloudSheet();
    later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
  };

  const cloudButtons = kind => {
    // A cancel is not a confirm action: the dark button, also alone (the search sheet).
    const cancel = {label: 'Cancel', variant: 'subtle', onPress: closeCloudSheet, testID: 'cloud-sheet-cancel'};
    const different = {label: 'Choose a different way', variant: 'accent', onPress: otherWay, testID: 'cloud-sheet-other'};
    if (kind === 'looking') return [cancel];
    if (kind === 'off') {
      return [
        {
          label: 'Open Settings',
          variant: 'accent',
          testID: 'cloud-sheet-settings',
          onPress: () => {
            closeCloudSheet();
            // Add account: the import sheet comes back only after Settings (openSettingsThen).
            clearTimeout(later.current);
            openSettingsThen(() => {
              if (add) later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
            });
          },
        },
        cancel,
      ];
    }
    if (kind === 'none') return [different];
    if (kind === 'unreachable') {
      return [{label: 'Try again', variant: 'accent', onPress: () => findBackup({again: true}), testID: 'cloud-sheet-retry'}, cancel];
    }
    return [different, cancel];
  };

  // Debug builds only: the cloud store switch, so a fresh install can restore from the fake store.
  useEffect(() => {
    if (DEV && testSheet) readDebugCloudStore().then(setDebugStore);
  }, [testSheet]);
  const nextDebugStore = async () => {
    const next = DEBUG_STORE_MODES[(DEBUG_STORE_MODES.indexOf(debugStore) + 1) % DEBUG_STORE_MODES.length];
    await setDebugCloudStore(next);
    setDebugStore(next);
    cloud.refresh();
  };

  // Hidden testnet switch, as on the old wallet intro screen (7 taps on the logo).
  const onLogoTap = () => {
    taps.current += 1;
    if (taps.current >= TESTNET_TAPS) {
      taps.current = 0;
      setTestSheet(true);
    }
  };

  return (
    <FadeView style={styles.root}>
      {add ? <TopBar onBack={exitAdd} backIcon="close" backLabel="Close" /> : null}
      {/* "Restore from backup" on the unlock screen (option B, the phone lock secret is gone): the
          wallets on this phone stay; Back returns to the unlock screen. */}
      {restoring ? <TopBar onBack={() => setHoldOnboarding(false)} /> : null}
      {add ? null : (
        <WelcomeLayout
          stacked={stacked}
          top={insets.top}
          marginBottom={flow.marginBottom}
          overflow={stacked && overflow}
          onOverflow={setOverflow}
          onScreen={setMeasure('screen')}
          group={
            // Large text: the title takes the whole column width.
            <View
              onLayout={icon.onLayout}
              style={[
                styles.group,
                {width: stackedText ? columnWidth : Math.min(298, columnWidth)},
                column && {paddingBottom: column.pad, gap: column.gap},
              ]}>
              <View ref={icon.ref} onLayout={icon.onLayout} collapsable={false}>
                <Animated.View style={logoStyle}>
                  {column && column.logo < WELCOME_COLUMN.logo ? (
                    // The frame takes the smaller size in the column; the tile scales inside it.
                    <View style={[styles.logoFit, {width: column.logo, height: column.logo}]}>
                      <View style={{transform: [{scale: column.logo / WELCOME_COLUMN.logo}]}}>
                        <LogoTile onPress={onLogoTap} tileStyle={tileStyle} />
                      </View>
                    </View>
                  ) : (
                    <LogoTile onPress={onLogoTap} tileStyle={tileStyle} />
                  )}
                </Animated.View>
              </View>
              <Animated.View style={[styles.copy, copyStyle]} onLayout={stacked ? measure('copy') : undefined}>
                <Text style={[type.title, styles.title]} accessibilityRole="header">
                  Own your identity
                </Text>
                {ob.testProfile ? <Text style={[type.body, styles.test]}>Testnet profile</Text> : null}
              </Animated.View>
            </View>
          }
          actions={
            /* Figma na-01 with the button rule (DESIGN.md, 2026-12-15: one filled button per view):
               two 50 high buttons, 12 apart, then the text button 6 under them. */
            <Animated.View style={[stacked ? styles.actionsFlow : styles.actions, {paddingBottom: flow.paddingBottom}, buttonStyle]}>
              <View style={{width: Math.min(362, columnWidth + 32)}} onLayout={stacked ? measure('actions') : undefined}>
                <View style={styles.buttons}>
                  <ValuButton label="I'm new to Valu" onPress={() => start('create')} testID="welcome-new" />
                  {/* Not built yet: the button shows, off, with no action, until VALU_LOGIN_ENABLED. */}
                  <ValuButton
                    label="I have a Valu account"
                    variant="subtle"
                    disabled={!VALU_LOGIN_ENABLED}
                    testID="welcome-valu"
                  />
                </View>
                <TextLink label="Profile recovery" onPress={() => start('import')} style={styles.recovery} testID="welcome-recovery" />
              </View>
            </Animated.View>
          }
        />
      )}
      <ImportWaySheet
        visible={waySheet}
        onClose={() => {
          setWaySheet(false);
          if (add) exitAdd();
        }}
        onChoose={choose}
        cloud={cloud.mode === 'ready' || cloud.mode === 'off' ? {title: copy.restoreTile, body: copy.restoreTileBody} : null}
      />
      <Sheet
        visible={cloudSheet != null}
        onClose={closeCloudSheet}
        icon={<Icon name="cloud48" />}
        title={cloudSheetContent(lastCloudSheet.current, copy)?.title}
        body={cloudSheetContent(lastCloudSheet.current, copy)?.body}
        testID={`cloud-sheet-${lastCloudSheet.current}`}
        buttons={cloudButtons(lastCloudSheet.current)}
      />
      <BackupListSheet
        visible={listSheet}
        onClose={closeBackupList}
        title={copy.chooseTitle}
        rows={backupList?.rows}
        unreadable={backupList?.unreadable}
        newerApp={backupList?.newerApp}
        onPick={pickBackup}
      />
      {camera.element}
      {/* Android has no system NFC sheet: while the phone waits for the chip, this sheet shows it
          and covers Welcome, so no other path can start under a running read (not in Paper). */}
      <Sheet
        visible={IS_ANDROID && nfc.reading && nfcError == null}
        onClose={nfc.cancel}
        icon={<Icon name="nfcCard48" />}
        title="Hold the chip"
        body="Hold the chip against the back of your phone."
        testID="nfc-hold-sheet"
        buttons={[{label: 'Cancel', variant: 'subtle', onPress: nfc.cancel, testID: 'nfc-hold-cancel'}]}
      />
      <Sheet
        visible={nfcError != null}
        onClose={() => setNfcError(null)}
        icon={<Icon name="nfcCard48" />}
        title={nfcError?.title}
        body={nfcError?.body}
        testID="nfc-error-sheet"
        buttons={
          nfcError?.unsupported
            ? [
                {
                  label: 'Choose another way',
                  variant: 'accent',
                  testID: 'nfc-error-other',
                  onPress: () => {
                    setNfcError(null);
                    later.current = setTimeout(() => setWaySheet(true), AFTER_SHEET_MS);
                  },
                },
                {label: 'Close', onPress: () => setNfcError(null), testID: 'nfc-error-close'},
              ]
            : [
                {
                  label: 'Try again',
                  variant: 'accent',
                  testID: 'nfc-error-retry',
                  onPress: () => {
                    setNfcError(null);
                    later.current = setTimeout(nfc.read, AFTER_SHEET_MS);
                  },
                },
                {label: 'Cancel', onPress: () => setNfcError(null), testID: 'nfc-error-cancel'},
              ]
        }
      />
      <TestnetSheet
        visible={testSheet}
        onClose={() => setTestSheet(false)}
        testProfile={ob.testProfile}
        onConfirm={ob.setTestProfile}
        testID="welcome-testnet-confirm">
        {DEV ? (
          <TextLink
            label={`Debug cloud store: ${debugStoreLabel(debugStore)}`}
            onPress={nextDebugStore}
            testID="welcome-debug-cloud-store"
          />
        ) : null}
      </TestnetSheet>
    </FadeView>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  center: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
  // Large text: one scrolling column, the group centred in the room above the buttons.
  flowArea: {flex: 1},
  flowScroll: {flexGrow: 1},
  centerFlow: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24},
  actionsFlow: {alignItems: 'center'},
  // Paper V01-A: the logo frame top at 298 on 874, so its centre is 83 above the screen centre, where
  // the splash logo sits (the intro moves it up 83). Without the old body line, the bottom pad keeps it.
  group: {alignItems: 'center', gap: 40, paddingBottom: 54},
  logoFit: {alignItems: 'center', justifyContent: 'center'},
  copy: {alignItems: 'center', gap: 16},
  title: {color: colors.text, textAlign: 'center'},
  test: {color: colors.highlight, textAlign: 'center'},
  actions: {position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center'},
  buttons: {gap: 12},
  recovery: {marginTop: 6},
}));
