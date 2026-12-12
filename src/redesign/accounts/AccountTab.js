// T1, T2, T3: the Account tab, the place of the open account (Paper page "Accounts - switcher and
// Add account", draft 2026-12-08). The pill opens "Select account". The Settings rows live here
// (Max, 2026-12-08): Recovery, Security, Lock wallet, Old wallet UI. Remove account: the open
// account only, never the last one ("Only account").
import React, {useCallback, useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import Icon from '../components/Icon';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import {biometryName} from '../logic/biometry';
import {setRedesignEnabled} from '../state/redesignState';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';
import {DebugRows} from '../home/SettingsScreen';
import {colors, type} from '../theme/tokens';
import {AccountTile, GradientOutline, useShownAccountName} from './AccountUi';
import {accountInitial} from './accountList';
import {lockWallet} from './accountActions';
import {useAccounts} from './AccountsContext';
import {RIPPLE, pressedStyle, rippleClip} from '../components/press';

const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

function Row({title, value, valueIcon, valueColor, chevron = true, onPress, disabled, danger, testID, busy}) {
  return (
    <Pressable
      onPress={disabled || busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, value].filter(Boolean).join(', ')}
      accessibilityState={{disabled: !!disabled, busy: !!busy}}
      testID={testID}
      android_ripple={disabled || busy ? undefined : RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, !disabled && pressedStyle(pressed, styles.pressed)]}>
      <Text style={[type.label, {color: danger ? colors.error : colors.text}, disabled && styles.dim]} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.value}>
        {valueIcon ? <Icon name={valueIcon} size={16} /> : null}
        {value ? (
          <Text style={[type.body, {color: valueColor ?? colors.textSecondary}]} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {chevron ? <Icon name="chevronRightSmall" /> : null}
      </View>
    </Pressable>
  );
}

const Card = ({children}) => <View style={styles.card}>{children}</View>;
const Divider = () => <View style={styles.divider} />;

export default function AccountTab({navigation}) {
  const insets = useSafeAreaInsets();
  const ctx = useAccounts();
  const open = useSelector(state => state.authentication.activeAccount);
  const accounts = useObjectSelector(state => state.authentication.accounts) ?? [];
  const record = accounts.find(a => a.accountHash === open?.accountHash);
  const [biometry, setBiometry] = useState(null);
  const [locking, setLocking] = useState(false);

  useEffect(() => {
    getSupportedBiometryType()
      .then(setBiometry)
      .catch(() => setBiometry({biometry: false}));
  }, []);

  const refreshBackups = ctx?.refreshBackups;
  useFocusEffect(
    useCallback(() => {
      refreshBackups?.();
    }, [refreshBackups]),
  );

  const name = useShownAccountName();
  // undefined: not read yet, or the read failed. Then the row shows no state, never "Backed up".
  const backup = ctx?.backups?.[open?.accountHash];
  const known = backup !== undefined;
  const notBackedUp = backup?.needsBackup === true;
  const only = accounts.length <= 1;
  const bioName = biometryName(biometry);
  const security = biometry?.biometry
    ? `${bioName.charAt(0).toUpperCase()}${bioName.slice(1)} ${record?.biometry ? 'on' : 'off'}`
    : null;

  const lock = async () => {
    setLocking(true);
    await lockWallet();
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={{marginTop: insets.top}}
        contentContainerStyle={[styles.scroll, {paddingBottom: TAB_BAR_CLEARANCE + insets.bottom}]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <AccountTile initial={accountInitial(name)} size={124} />
          <Pressable
            hitSlop={4}
            onPress={() => ctx?.openSelect()}
            accessibilityRole="button"
            accessibilityLabel={`Account ${name}. Select account`}
            testID="account-pill"
            android_ripple={RIPPLE}
            style={({pressed}) => [rippleClip, styles.pill, pressedStyle(pressed, styles.pressed)]}>
            <Text style={[type.bodyStrong, {color: colors.text}]} numberOfLines={1}>
              {name}
            </Text>
            <Icon name="chevronDownSmall" />
            <GradientOutline radius={20} />
          </Pressable>
        </View>

        <Card>
          <Row
            title="Recovery"
            value={!known ? null : notBackedUp ? 'Not backed up' : 'Backed up'}
            valueIcon={notBackedUp ? 'shieldSmall' : null}
            valueColor={notBackedUp ? colors.highlight : null}
            onPress={() => navigation.navigate('RedesignBackup')}
            testID="account-recovery"
          />
          <Divider />
          <Row
            title="Security"
            value={security}
            onPress={() => navigation.navigate('RedesignSecurity')}
            testID="account-security"
          />
        </Card>
        <Card>
          <Row
            title="Manage accounts"
            value={String(accounts.length)}
            onPress={() => navigation.navigate('RedesignManageAccounts')}
            testID="account-manage"
          />
        </Card>
        <Card>
          <Row title="Lock wallet" chevron={false} onPress={lock} busy={locking} testID="account-lock" />
          <Divider />
          <Row title="Old wallet UI" onPress={() => setRedesignEnabled(false)} testID="account-old-ui" />
        </Card>
        <Card>
          <Row
            title="Remove account"
            danger
            chevron={false}
            value={only ? 'Only account' : null}
            disabled={only}
            onPress={() => ctx?.askRemove()}
            testID="account-remove"
          />
        </Card>
        {DEV ? <DebugRows navigation={navigation} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  scroll: {paddingHorizontal: 16, paddingTop: 48, gap: 16},
  head: {alignItems: 'center', gap: 20, marginBottom: 16},
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 18,
    borderRadius: 20,
    backgroundColor: colors.surfaceCard,
    maxWidth: 280,
  },
  card: {backgroundColor: colors.surfaceCard, borderRadius: 24, paddingHorizontal: 16},
  row: {minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
  value: {flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1},
  divider: {height: 1, backgroundColor: colors.borderSubtle},
  dim: {opacity: 0.4},
  pressed: {opacity: 0.8},
});
