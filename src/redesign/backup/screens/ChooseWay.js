// Backup 04 - Choose a way, and Backup words 05 - Keep it secret (Paper p-5-0).
// With cloud backup: the sheet "Choose a way" over the open tab (BackupWaySheet), and the state
// "iCloud is off". Without cloud (flag off, or the store is not set up): the screen
// "Alternative - Backup 04 - Choose a way, without cloud", as before.
// Words: the warning sheet, then the same wallet check the app makes today before it shows the
// recovery phrase, then the words (24 words), or the secret as stored for any other form: a shorter
// phrase, a private key or free text (ShowSecret, secretLane.js). NFC chip: the chip password
// screen. The NFC way is hidden on a phone without NFC. Cloud: the backup password screen (CloudPassword).
import React, {useEffect, useRef, useState} from 'react';
import {Platform, Pressable, View} from 'react-native';
import {Text} from '../../components/Text';
import {useFocusEffect} from '@react-navigation/native';
import {FadeView, TopBar, useBottomGap, useColumnWidth} from '../../components/Layout';
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import {radius, type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';
import {ELECTRUM} from '../../../utils/constants/intervalConstants';
import {backupLosesPrivateKey} from '../../../utils/cloudBackup/cloudBackup';
import {BACKUP_ROUTES, useBackup} from '../BackupContext';
import {secretLane} from '../secretLane';
import {useWalletAuth} from '../useWalletAuth';
import {phoneHasNfc} from '../chipBackup';
import BackupWaySheet from '../BackupWaySheet';
import {openSettingsThen} from '../../cloud/openSettingsThen';
import {useAfterDismiss} from '../../components/useAfterDismiss';
import {afterSecureScreens} from '../../components/useSecureScreen';
import {pressedStyle, rippleClip, useRipples} from '../../components/press';

// Android: the wait between one sheet and the next (it reports no dismiss). iOS opens the next
// sheet from the closing sheet's onDismiss (useAfterDismiss).
const AFTER_SHEET_MS = 320;
const IS_IOS = Platform.OS === 'ios';

function WayRow({icon, title, body, onPress, testID}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${body}`}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.rowPressed)]}>
      <View style={styles.rowTile}>
        <Icon name={icon} />
      </View>
      <View style={styles.rowText}>
        <Text style={[type.label, {color: colors.text}]}>{title}</Text>
        <Text style={[type.body, {color: colors.textSecondary}]}>{body}</Text>
      </View>
      <Icon name="chevronRightLight" />
    </Pressable>
  );
}

export default function ChooseWay({navigation, route}) {
  const colors = useColors();
  const styles = useStyles();
  const {setPhrase, setSecret, cloud, finish, entered} = useBackup();
  // null while the store loads; then the sheet (cloud) or the screen without cloud.
  const sheetMode = cloud.mode == null ? null : cloud.mode !== 'none';
  const [waySheet, setWaySheet] = useState(false);
  const [cloudCheck, setCloudCheck] = useState(false);
  const [offSheet, setOffSheet] = useState(false);
  const [focused, setFocused] = useState(false);
  const column = useColumnWidth();
  const bottomGap = useBottomGap();
  const [nfc, setNfc] = useState(false);
  const [secretSheet, setSecretSheet] = useState(false);
  const later = useRef(null);
  const opened = useRef(false);
  const checkRun = useRef(0);
  // This screen has picked its sheet for this visit (reset on blur).
  const picked = useRef(false);
  const focusedNow = useRef(false);
  const secureWait = useRef(() => {});
  const next = useAfterDismiss();
  const auth = useWalletAuth({body: 'Enter the password of this profile to see your recovery phrase.'});

  useEffect(() => {
    let alive = true;
    phoneHasNfc().then(v => alive && setNfc(v));
    return () => {
      alive = false;
      checkRun.current += 1;
      clearTimeout(later.current);
      secureWait.current();
    };
  }, []);

  // Back on this screen: the words (or the secret) of the run are not needed any more. On blur (a
  // lane, or a deeplink over the flow): a cloud check that runs is dropped, and no queued sheet or
  // navigation runs over the new route.
  useFocusEffect(
    React.useCallback(() => {
      setPhrase(null);
      setSecret(null);
      focusedNow.current = true;
      setFocused(true);
      return () => {
        focusedNow.current = false;
        checkRun.current += 1;
        setCloudCheck(false);
        clearTimeout(later.current);
        secureWait.current();
        next.cancel();
        setFocused(false);
      };
    }, [setPhrase, setSecret, next]),
  );

  // With cloud, this screen is only the sheet: it opens each time the screen shows (also Back
  // from a lane), once the store is known. The first time it waits for `entered`: the card of this
  // flow has ended its transition (BackupNavigator), so the sheet never takes its picture of the
  // Home shell while the card still moves. Then at once. Back from a lane: the wait of before.
  // Android: a sheet that opens while the recovery phrase screen is still mounted (Back from it;
  // the card is still closing) keeps the secure flag of that screen: screenshots of the sheet stay
  // black until it closes. So "Choose a way" opens once that screen is gone (afterSecureScreens).
  const openWay = () => {
    secureWait.current();
    secureWait.current = afterSecureScreens(() => focusedNow.current && setWaySheet(true));
  };
  const reopen = () => {
    clearTimeout(later.current);
    if (!focusedNow.current) return;
    next.cancel();
    const wait = opened.current ? AFTER_SHEET_MS : 0;
    opened.current = true;
    if (wait) later.current = setTimeout(openWay, wait);
    else openWay();
  };
  // The way sheet again, after a sheet that closes now.
  const reopenAfterSheet = key => {
    clearTimeout(later.current);
    next.after(key, openWay, AFTER_SHEET_MS);
  };
  // One sheet for each visit, picked here. "Write down the words" on the chip screen's "This phone
  // cannot use NFC" sheet comes back with the `words` request (popTo): it can come before or after
  // the focus, so the request and "Choose a way" are both decided here, in the same pass. The
  // request is used once: a later visit opens "Choose a way" again.
  const words = route.params?.words;
  useEffect(() => {
    if (!focused) {
      picked.current = false;
      setWaySheet(false);
      return;
    }
    if (words) {
      navigation.setParams({words: undefined});
      if (picked.current) {
        // "Choose a way" is already up (the request came after the focus): it closes first.
        clearTimeout(later.current);
        setWaySheet(false);
        next.after('way', () => setSecretSheet(true), AFTER_SHEET_MS);
      } else {
        setSecretSheet(true);
      }
      picked.current = true;
      return;
    }
    if (picked.current || !sheetMode || !entered) return;
    picked.current = true;
    reopen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetMode, focused, entered, words]);

  // The cloud is checked again on each tap: after "Open Settings" the user comes back here with
  // iCloud Drive on, and the save goes on without a restart of the app. The sheet stays open, with
  // the tile in its pending state, until the check ends: the clear card never sits over the tab
  // with nothing on it. A close of the sheet during the check drops its result.
  const openCloud = async () => {
    const run = ++checkRun.current;
    setCloudCheck(true);
    let ok = false;
    try {
      ok = (await cloud.store?.isAvailable())?.ok === true;
    } catch (e) {
      ok = false;
    }
    if (run !== checkRun.current) return;
    setCloudCheck(false);
    // The sheet closes on the blur of this screen (the `focused` effect), after the lane has put up
    // its cover: no frame of the bare tab between the sheet and the lane.
    if (ok) {
      navigation.navigate(BACKUP_ROUTES.cloudPassword);
      return;
    }
    setWaySheet(false);
    next.after('way', () => setOffSheet(true), AFTER_SHEET_MS);
  };

  const choose = way => {
    if (cloudCheck) return;
    clearTimeout(later.current);
    if (way === 'cloud') {
      openCloud();
      return;
    }
    setWaySheet(false);
    if (way === 'words') next.after('way', () => setSecretSheet(true), AFTER_SHEET_MS);
    else later.current = setTimeout(() => navigation.navigate(BACKUP_ROUTES.chip), 0);
  };

  const closeWay = () => {
    checkRun.current += 1;
    setCloudCheck(false);
    setWaySheet(false);
    finish();
  };

  // A sheet of the words lane closed without going on: back to "Choose a way".
  const closeSecret = () => {
    setSecretSheet(false);
    if (sheetMode) reopenAfterSheet('secret');
  };

  // No secret after the wallet check (cancelled, or a wallet with no seed): "Choose a way" again
  // once the password sheet is gone (iOS), or after the wait (Android). Holds no seed.
  const afterAuth = () =>
    auth.gone().then(() => {
      // A deeplink took the screen during the wallet check: no sheet over the new route.
      if (!focusedNow.current) return;
      if (sheetMode) (IS_IOS ? openWay : reopen)();
    });

  const showWords = () => {
    setSecretSheet(false);
    next.after('secret', async () => {
      // A blur during the check (a deeplink) drops its result, also when the user is back here
      // before the check ends.
      const run = checkRun.current;
      const result = await auth.ask();
      const stored = result?.seeds?.[ELECTRUM];
      if (!focusedNow.current || run !== checkRun.current) return;
      const {lane, kind, importable} = secretLane(stored);
      if (lane === 'words') {
        setPhrase(stored.trim().split(/\s+/));
        navigation.navigate(BACKUP_ROUTES.words, {page: 0});
        return;
      }
      if (lane === 'secret') {
        // Exactly as stored: no trim, no change of case or spaces. It counts as a backup only when
        // the import can restore it and the wallet has no second (private funds) key it leaves out.
        setSecret({text: stored, kind, importable, losesKey: backupLosesPrivateKey(result.seeds)});
        navigation.navigate(BACKUP_ROUTES.secret);
        return;
      }
      afterAuth();
    }, AFTER_SHEET_MS);
  };

  return (
    <View style={styles.root}>
      {sheetMode === false ? (
      <>
      <FadeView style={[styles.content, {bottom: bottomGap + 16, width: column}]}>
        <View style={styles.header}>
          <View style={styles.tile}>
            <Icon name="shieldCheck" />
          </View>
          <Text style={[type.title, styles.center, {color: colors.text}]} accessibilityRole="header">
            Back up your profile
          </Text>
          <Text style={[type.bodyLarge, styles.center, {color: colors.textSecondary}]}>
            Keep a copy of your recovery phrase.
          </Text>
        </View>
        <View style={styles.list}>
          <WayRow
            icon="docLines"
            title="Write down the words"
            body="24 words on paper"
            onPress={() => setSecretSheet(true)}
            testID="backup-way-words"
          />
          {nfc ? (
            <WayRow
              icon="nfcCard24"
              title="NFC chip"
              body="Save it on a chip you hold"
              onPress={() => navigation.navigate(BACKUP_ROUTES.chip)}
              testID="backup-way-nfc"
            />
          ) : null}
        </View>
      </FadeView>
      <TopBar onBack={() => navigation.goBack()} />
      </>
      ) : null}
      <BackupWaySheet
        visible={waySheet}
        onClose={closeWay}
        onDismiss={() => next.dismissed('way')}
        pending={cloudCheck}
        onChoose={choose}
        copy={cloud.copy}
        nfc={nfc}
      />
      <Sheet
        visible={offSheet}
        onClose={() => {
          setOffSheet(false);
          reopenAfterSheet('off');
        }}
        onDismiss={() => next.dismissed('off')}
        icon={<Icon name="cloud48" />}
        title={cloud.copy.offTitle}
        body={cloud.copy.offBody}
        testID="backup-cloud-off-sheet"
        buttons={[
          {
            label: 'Open Settings',
            variant: 'accent',
            testID: 'backup-cloud-off-settings',
            onPress: () => {
              setOffSheet(false);
              clearTimeout(later.current);
              next.cancel();
              openSettingsThen(reopen);
            },
          },
          {
            label: 'Cancel',
            testID: 'backup-cloud-off-cancel',
            onPress: () => {
              setOffSheet(false);
              reopenAfterSheet('off');
            },
          },
        ]}
      />
      <Sheet
        visible={secretSheet}
        onClose={closeSecret}
        onDismiss={() => next.dismissed('secret')}
        icon={<Icon name="shieldAlert" />}
        title="Keep your phrase secret"
        body="Anyone with these words can take your funds. Valu will never ask for them."
        testID="backup-secret-sheet"
        buttons={[
          {label: 'I understand', variant: 'accent', onPress: showWords, testID: 'backup-secret-ok'},
          {label: 'Not now', onPress: closeSecret, testID: 'backup-secret-later'},
        ]}
      />
      {auth.element}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  content: {position: 'absolute', alignSelf: 'center', gap: 40},
  header: {alignItems: 'center', gap: 8},
  tile: {
    width: 96,
    height: 96,
    borderRadius: radius.tile,
    backgroundColor: colors.fillAppTile,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  center: {textAlign: 'center'},
  list: {gap: 8},
  row: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rowPressed: {backgroundColor: colors.fillTilePressed},
  rowTile: {
    width: 40,
    height: 40,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {flex: 1, gap: 0},
}));
