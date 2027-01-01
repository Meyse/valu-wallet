// T1, T2, T3: the Account tab, the place of the open account (Paper page "Accounts - switcher and
// Add profile", draft 2026-12-08). The pill opens "Select profile". The Settings rows live here
// (Max, 2026-12-08): Edit profile (2026-12-17), Recovery, Security, Connected apps (2026-12-29), Private address (2026-12-30), Lock wallet, Old wallet UI. Remove account: the open
// account only, never the last one ("Only account").
import React, {useCallback, useState} from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import {Text} from '../components/Text';
import {useFocusEffect} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import Icon from '../components/Icon';
import {biometryName} from '../logic/biometry';
import {useBiometry} from '../logic/biometryCache';
import {setRedesignEnabled} from '../state/redesignState';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';
import {DebugRows} from '../home/SettingsScreen';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {GradientOutline, ProfileIcon, ProfilePhoto, useShownProfile} from './AccountUi';
import {useValuIdRecheck} from '../state/valuIdClaim';
import {useLastIdentityState} from '../state/identityState';
import {identityStatusText} from '../credentials/identityRow';
import {IDENTITY} from '../credentials/proofOfPersonhoodStatus';
import {identityRowAllowed} from '../state/oneIdPerApp';
import {useOneIdPerApp} from '../state/useOneIdPerApp';
import {profileValuId, securityRowValue} from './accountList';
import {lockWallet} from './accountActions';
import {useAccounts} from './AccountsContext';
import {usePrivateRowValue} from '../privateAddress/PrivateAddressScreen';
import {pressedStyle, rippleClip, useRipples} from '../components/press';

const DEV = typeof __DEV__ !== 'undefined' && __DEV__;

function Row({title, value, valueIcon, valueColor, chevron = true, onPress, disabled, danger, testID, busy}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      onPress={disabled || busy ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, value].filter(Boolean).join(', ')}
      accessibilityState={{disabled: !!disabled, busy: !!busy}}
      testID={testID}
      android_ripple={disabled || busy ? undefined : RIPPLE}
      style={({pressed}) => [rippleClip, styles.row, !disabled && pressedStyle(pressed, styles.pressed)]}>
      {/* a11y-reason: a disabled row (an inactive control, WCAG 1.4.3 exception) is dimmed to 40 %;
          screen readers read its state "dimmed". */}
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

const Card = ({children}) => {
  const styles = useStyles();
  return <View style={styles.card}>{children}</View>;
};
const Divider = () => {
  const styles = useStyles();
  return <View style={styles.divider} />;
};

export default function AccountTab({navigation}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const ctx = useAccounts();
  const open = useSelector(state => state.authentication.activeAccount);
  const accounts = useObjectSelector(state => state.authentication.accounts) ?? [];
  const record = accounts.find(a => a.accountHash === open?.accountHash);
  // The cached OS answer (logic/biometryCache.js): the Security row's state is in the first frame.
  const biometry = useBiometry(navigation);
  const [locking, setLocking] = useState(false);

  const refreshBackups = ctx?.refreshBackups;
  useFocusEffect(
    useCallback(() => {
      refreshBackups?.();
    }, [refreshBackups]),
  );

  // The name, icon and photo the user chose on Customize your profile, else the placeholders.
  const {name, icon, photo, valuId: claimedId} = useShownProfile();
  // Only an ID the profile has (claimed or real); none otherwise.
  const valuId = claimedId?.fqn ?? profileValuId(record);
  // A claimed ID not on chain yet: "Registering", checked on the chain while this tab shows.
  const registering = claimedId?.status === 'claiming' || claimedId?.status === 'registering';
  useValuIdRecheck();
  // undefined: not read yet, or the read failed. Then the row shows no state, never "Backed up".
  const backup = ctx?.backups?.[open?.accountHash];
  const known = backup !== undefined;
  const notBackedUp = backup?.needsBackup === true;
  const only = accounts.length <= 1;
  // The identity check result of this profile, as Home or Identity check last read it (no read here).
  const identityState = useLastIdentityState(open?.accountHash);
  const identityStatus = identityStatusText(identityState);
  // One identity check per app, none without a Valu ID (Max, 2026-12-19; state/oneIdPerApp.js): the
  // row opens Identity check only when the rules let the check start or go on. A check of its own
  // keeps its status (dimmed, no way in); with none (or none read in this run) the row is left out.
  const {rules: appRules} = useOneIdPerApp(navigation);
  const identityOpens = identityRowAllowed(identityState ?? IDENTITY.NOT_STARTED, appRules);
  const identityShown = identityOpens || (identityState != null && identityState !== IDENTITY.NOT_STARTED);
  const bioName = biometryName(biometry);
  const security = securityRowValue(record, biometry, bioName);
  const privateAddress = usePrivateRowValue();

  const editProfile = () => navigation.navigate('RedesignEditProfile');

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
        {/* Figma "Your ID" (Screens V4): the photo in a gradient ring with the Valu badge, then the
            icon, the name and a chevron (opens "Select profile"), then the Valu ID. Photo, icon and
            Valu ID are placeholders for now (Max, 2026-12-15). */}
        <View style={styles.head}>
          {/* A tap on the photo opens Edit profile (Max 2026-12-17), as the Edit profile row. The
              ripple stays inside the photo's circle; the ring and the badge are outside the button. */}
          <View style={styles.photoRing}>
            <Pressable
              onPress={editProfile}
              accessibilityRole="button"
              accessibilityLabel="Profile photo. Edit profile"
              testID="account-photo"
              android_ripple={RIPPLE}
              style={({pressed}) => [rippleClip, styles.photoPress, pressedStyle(pressed, styles.pressed)]}>
              <ProfilePhoto size={124} uri={photo} name={name} />
            </Pressable>
            <GradientOutline radius={70} width={4} />
            <View style={styles.badge} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Icon name="valuMark" size={15} onFill />
            </View>
          </View>
          <Pressable
            hitSlop={4}
            onPress={() => ctx?.openSelect()}
            accessibilityRole="button"
            accessibilityLabel={valuId ? `Profile ${name}, ${valuId}${registering ? ', registering' : ''}. Select profile` : `Profile ${name}. Select profile`}
            testID="account-pill"
            android_ripple={RIPPLE}
            style={({pressed}) => [rippleClip, styles.tag, pressedStyle(pressed, styles.pressed)]}>
            <View style={styles.tagTop}>
              <ProfileIcon icon={icon} size={40} />
              <Text style={[type.titleSmall, styles.name]} numberOfLines={1}>
                {name}
              </Text>
              <Icon name="chevronDownSmall" />
            </View>
            {valuId ? (
              <Text style={[type.body, styles.valuId]} numberOfLines={1} testID="account-valu-id">
                {valuId}
                {registering ? <Text style={[type.body, styles.registering]}>{'  Registering'}</Text> : null}
              </Text>
            ) : null}
          </Pressable>
        </View>

        <Card>
          {/* Edit profile (Max, 2026-12-17): photo, name, icon and colour (EditProfile.js). A rename
              changes only the shown name. */}
          <Row title="Edit profile" onPress={editProfile} testID="account-edit-profile" />
          <Divider />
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
          <Divider />
          {/* What may act for an ID of this profile: next to Security (mock-up apps). */}
          <Row title="Connected apps" onPress={() => navigation.navigate('RedesignConnectedApps')} testID="account-connected-apps" />
          <Divider />
          {/* The private address of the profile and of its IDs (Max, 2026-12-30). */}
          <Row title="Private address" value={privateAddress} onPress={() => navigation.navigate('RedesignPrivateAddress')} testID="account-private-address" />
          {identityShown ? <Divider /> : null}
          {/* The identity check: its status stays here after the Home row went; opens Identity check. */}
          {identityShown ? (
            <Row
              title="Identity check"
              value={identityStatus}
              chevron={identityOpens}
              disabled={!identityOpens}
              onPress={() => navigation.navigate('RedesignIdentityCheck')}
              testID="account-identity"
            />
          ) : null}
        </Card>
        <Card>
          <Row
            title="Manage profiles"
            value={String(accounts.length)}
            onPress={() => navigation.navigate('RedesignManageAccounts')}
            testID="account-manage"
          />
        </Card>
        <Card>
          <Row title="Lock Valu Wallet" chevron={false} onPress={lock} busy={locking} testID="account-lock" />
          <Divider />
          <Row title="Old wallet UI" onPress={() => setRedesignEnabled(false)} testID="account-old-ui" />
        </Card>
        <Card>
          <Row
            title="Remove profile"
            danger
            chevron={false}
            value={only ? 'Only profile' : null}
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

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  scroll: {paddingHorizontal: 16, paddingTop: 48, gap: 16},
  head: {alignItems: 'center', gap: 16, marginBottom: 40},
  // Figma: a 140 ring (4 px gradient stroke, 4 px gap) around the 124 photo; the 28 Valu badge sits
  // at the lower right (left 101, top 107 in the ring), blue with a 1.75 px black edge.
  photoRing: {width: 140, height: 140, alignItems: 'center', justifyContent: 'center'},
  photoPress: {width: 124, height: 124, borderRadius: 62},
  badge: {
    position: 'absolute',
    left: 101,
    top: 107,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.75,
    borderColor: colors.badgeEdge,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Figma "User tag": icon 40, 12 to the name (20 / 28 semibold), 4 to the chevron; the Valu ID
  // (14 / 18) under the name, 54 in from the left.
  tag: {alignItems: 'flex-start', maxWidth: '100%', borderRadius: 24, paddingHorizontal: 8, paddingVertical: 4},
  tagTop: {flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%'},
  name: {color: colors.text, marginLeft: 8, flexShrink: 1, lineHeight: 28},
  valuId: {color: colors.text, paddingLeft: 52, maxWidth: '100%'},
  registering: {color: colors.highlight},
  card: {backgroundColor: colors.surfaceCard, borderRadius: 24, paddingHorizontal: 16},
  // At a large system text size the value wraps under the title (accessibility rule 6).
  // alignContent: a wrapping row puts its lines at the top of the minimum height; centred, one line
  // sits in the middle of the 56 row as before.
  row: {minHeight: 56, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 4, paddingVertical: 8},
  value: {flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1},
  divider: {height: 1, backgroundColor: colors.borderSubtle},
  dim: {opacity: 0.4},
  pressed: {opacity: 0.8},
}));
