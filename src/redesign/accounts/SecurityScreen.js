// "Security" of the Account tab (not drawn; Max 2026-12-08: it holds Face ID and Change password).
// One Face ID entry and one password for all accounts on this phone.
// A "Lock your wallet" account (option B): it says that Face ID and the passcode lock it; there is no
// Face ID switch (the phone lock is the lock), and "Change password" is "Add a password".
import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, ScrollView, View} from 'react-native';
import {Text} from '../components/Text';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {biometryName} from '../logic/biometry';
import {refreshBiometry, refreshKept, useBiometry, useKept} from '../logic/biometryCache';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {accountsWithOwnPassword, setFaceIdForAllAccounts} from './accountActions';
import {addPasswordKeptNote, securityCopy} from './changePasswordCopy';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {lockStepShown} from '../logic/steps';
import {selectOpenDeviceLock} from '../unlock/deviceLockUnlock';
import {useDeviceLockWords, useFreshDeviceLockSupport} from '../unlock/useDeviceLockWords';

const RETRY_MS = 1500;

function Row({title, body, value, onPress, busy, testID}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, value].filter(Boolean).join(', ')}
      accessibilityState={{busy: !!busy}}
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, {opacity: 0.8})]}>
      <View style={{flex: 1, gap: 4}}>
        <Text style={[type.label, {color: colors.text}]}>{title}</Text>
        {body ? <Text style={[type.body, {color: colors.textSecondary}]}>{body}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={colors.text} /> : null}
      {!busy && value ? <Text style={[type.body, {color: colors.textSecondary}]}>{value}</Text> : null}
      {!busy ? <Icon name="chevronRightSmall" /> : null}
    </Pressable>
  );
}

export default function SecurityScreen({navigation}) {
  const colors = useColors();
  const styles = useStyles();
  const top = useTopBarTop();
  const openHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const storedAccounts = useObjectSelector(state => state.authentication.accounts);
  const accounts = storedAccounts ?? [];
  const on = accounts.find(a => a.accountHash === openHash)?.biometry === true;
  const deviceLock = useSelector(selectOpenDeviceLock);
  // The cached OS answer (read at unlock), so the row is in the first frame; read again on focus and
  // when the app comes back from the background (a change in the OS settings).
  const biometry = useBiometry(navigation);
  const lockWords = useDeviceLockWords(deviceLock, biometry);
  // One lock per phone (Max 2026-12-21): a phone lock profile on a phone with biometrics has no
  // password row. "Has biometrics" is the probe's `biometric`, as the Lock step (lockStepShown).
  // Only a fresh answer of this screen open counts (not the cached biometry), and it is asked again on
  // focus and on foreground. Not answered yet (null): no row, so it never appears and goes.
  const lockSupport = useFreshDeviceLockSupport(deviceLock, navigation);
  const showPasswordRow = !deviceLock || (lockSupport != null && !lockStepShown(lockSupport));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Names of the accounts that keep their own password (null: not known yet). The copy says "all
  // accounts" only when there are none. Read again when the list of accounts changes (not for a
  // flag or a public id on an account: each read opens every key and is slow, and a read that is
  // replaced before it ends shows nothing). A failed read is tried once more.
  // The cached answer (logic/biometryCache.js, read at unlock) is in the first frame; the read below
  // only refreshes it. Not known yet (first run): the neutral line, as before.
  const hashes = accounts.map(a => a.accountHash).join(',');
  const kept = useKept(hashes);

  useEffect(() => {
    let live = true;
    let timer = null;
    const read = retry =>
      refreshKept(hashes, accountsWithOwnPassword).catch(() => {
        if (live && retry) timer = setTimeout(() => read(false), RETRY_MS);
      });
    read(true);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [hashes]);

  const name = biometryName(biometry);
  const title = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const copy = securityCopy({kept, biometryName: name});

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      // Turning it on asks the OS first: the row may show a cached state from before a change in the
      // OS settings.
      if (!on && !(await refreshBiometry())?.biometry) throw new Error('Biometry not available');
      await setFaceIdForAllAccounts(!on);
      refreshKept(hashes, accountsWithOwnPassword).catch(() => {});
    } catch (e) {
      setError(`${title} did not change. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{paddingTop: top + BACK_SIZE + 40, paddingHorizontal: 16, gap: 32}}>
        <Text style={[type.title, {color: colors.text}]} accessibilityRole="header">
          Security
        </Text>
        <View style={{gap: 8}}>
          {deviceLock ? (
            <View
              style={styles.status}
              accessible
              accessibilityLabel={`Phone lock, ${deviceLockText(lockWords)}`}
              testID="security-device-lock">
              <Text style={[type.label, {color: colors.text}]}>Phone lock</Text>
              <Text style={[type.body, {color: colors.textSecondary}]}>
                {deviceLockText(lockWords)}
              </Text>
            </View>
          ) : null}
          {!deviceLock && biometry?.biometry ? (
            <Row
              title={title}
              body={copy.biometry}
              value={on ? 'On' : 'Off'}
              onPress={toggle}
              busy={busy}
              testID="security-biometric"
            />
          ) : null}
          {showPasswordRow ? (
            <Row
              title={deviceLock ? 'Add a password' : 'Change password'}
              body={
                deviceLock
                  ? `Unlock with a password as well. Your profiles are encrypted again with it.${addPasswordKeptNote(kept)}`
                  : copy.password
              }
              onPress={() => navigation.navigate('RedesignChangePassword')}
              testID="security-change-password"
            />
          ) : null}
          {error ? <Text style={[type.body, {color: colors.error, paddingHorizontal: 4}]}>{error}</Text> : null}
        </View>
      </ScrollView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

// Option B: what locks the wallet on this phone (STE).
// words: useDeviceLockWords (the Lock step's own check, as the unlock screen).
const deviceLockText = words => {
  const ios = Platform.OS === 'ios';
  const backup = ios ? 'your iPhone passcode' : 'your screen lock';
  if (words?.biometric == null) return `Locked with ${backup}. Nothing goes to Valu.`;
  const name = words.biometric === 'fingerprint' ? 'your fingerprint' : words.biometric;
  return `Locked with ${name} and ${backup}. Nothing goes to Valu.`;
};

const useStyles = themedStyles(colors => ({
  status: {
    minHeight: 72,
    gap: 4,
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: colors.fillSubtle,
  },
  root: {flex: 1, backgroundColor: colors.surface},
  row: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: colors.fillSubtle,
  },
}));
