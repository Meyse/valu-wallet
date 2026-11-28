// "Your ID" tab: the team's screen (Figma "Visual language V2", node 2046:11413). Photo
// placeholder, name chip, and the rows Recovery, Security, Connected services, Manage ID's,
// Notifications, Help and Remove ID. Real: the wallet name, the backup state (Recovery opens the
// backup flow) and the biometric unlock state. The other rows have no screen yet: they say so.
// Not built: the photo, the verified badge and the score of the team's chip (no data in the wallet).
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector} from 'react-redux';
import {getSupportedBiometryType} from '../../utils/keychain/keychain';
import Icon from '../components/Icon';
import {BackdropSourceContext} from '../components/Sheet';
import {biometryName} from '../logic/biometry';
import {readBackupStrict} from '../state/backupState';
import {colors, type} from '../theme/tokens';
import {TAB_BAR_CLEARANCE} from '../home/tabBarMetrics';
import {ComingSheet} from '../money/parts';

const OLD_UI = 'To do this now, open the old wallet UI in Settings on Home.';
const COMING = {
  security: {title: 'Security comes later', body: `This build has no security settings yet. ${OLD_UI}`},
  services: {title: 'Connected services come later', body: `This build has no list of connected services yet. ${OLD_UI}`},
  ids: {title: "Manage ID's comes later", body: `This build has no list of IDs yet. ${OLD_UI}`},
  notifications: {title: 'Notifications come later', body: 'This build has no notification settings yet.'},
  help: {title: 'Help comes later', body: 'This build has no help pages yet.'},
  remove: {title: 'Remove ID comes later', body: `This build cannot remove a wallet yet. ${OLD_UI}`},
};

function Row({title, value, onPress, danger, last, testID}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" testID={testID} style={({pressed}) => [styles.row, pressed && styles.pressed]}>
      <View style={[styles.rowInner, !last && styles.rowLine]}>
        <Text style={[type.label, {color: danger ? colors.danger : colors.text}]}>{title}</Text>
        {danger ? null : (
          <View style={styles.rowEnd}>
            {value ? (
              <Text style={styles.value} numberOfLines={1}>
                {value}
              </Text>
            ) : null}
            <View style={styles.chevron}>
              <Icon name="chevronRight" />
            </View>
          </View>
        )}
      </View>
    </Pressable>
  );
}

function Group({children}) {
  return <View style={styles.group}>{children}</View>;
}

export default function YourIdScreen({navigation}) {
  const insets = useSafeAreaInsets();
  const root = useRef(null);
  const account = useSelector(state => state.authentication.activeAccount);
  // undefined while it loads; null = no record (an imported wallet: its source is the backup).
  const [backup, setBackup] = useState(undefined);
  const [biometry, setBiometry] = useState(null);
  const [coming, setComing] = useState(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      // Strict read: a storage error shows no value, never "Backed up" for a wallet that needs a backup.
      if (account?.accountHash) {
        readBackupStrict(account.accountHash)
          .then(r => alive && setBackup(r))
          .catch(() => alive && setBackup(undefined));
      }
      return () => {
        alive = false;
      };
    }, [account?.accountHash]),
  );

  useEffect(() => {
    getSupportedBiometryType()
      .then(setBiometry)
      .catch(() => setBiometry({biometry: false}));
  }, []);

  const security = account?.biometry && biometry?.biometry ? `${biometryName(biometry)} on` : 'Off';
  const name = account?.id ?? 'Your wallet';

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={styles.root} testID="your-id-screen">
        <ScrollView
          style={{marginTop: insets.top}}
          contentContainerStyle={{paddingTop: 24, paddingBottom: TAB_BAR_CLEARANCE + insets.bottom + 16}}
          showsVerticalScrollIndicator={false}>
          <View style={styles.top}>
            {/* No photo in the wallet: a neutral placeholder in the team's 124 circle. */}
            <View style={styles.photo} accessibilityLabel="No photo">
              <Icon name="personLarge" />
            </View>
            <View style={styles.tagRing}>
              <View style={styles.tag}>
                <Text style={[type.labelSmall, styles.text, {flexShrink: 1}]} numberOfLines={1} testID="your-id-name">
                  {name}
                </Text>
                <Icon name="chevronDown24" />
              </View>
            </View>
          </View>

          <View style={styles.groups}>
            <Group>
              <Row
                title="Recovery"
                value={backup === undefined ? null : backup?.needsBackup ? 'Setup now' : 'Backed up'}
                onPress={() => navigation.navigate('RedesignBackup')}
                testID="your-id-recovery"
              />
              <Row title="Security" value={security} onPress={() => setComing(COMING.security)} last testID="your-id-security" />
            </Group>
            <Group>
              <Row title="Connected services" onPress={() => setComing(COMING.services)} testID="your-id-services" />
              <Row title="Manage ID’s" onPress={() => setComing(COMING.ids)} testID="your-id-manage" />
              <Row title="Notifications" onPress={() => setComing(COMING.notifications)} last testID="your-id-notifications" />
            </Group>
            <Group>
              <Row title="Help" onPress={() => setComing(COMING.help)} last testID="your-id-help" />
            </Group>
            <Group>
              <Row title="Remove ID" danger onPress={() => setComing(COMING.remove)} last testID="your-id-remove" />
            </Group>
          </View>
        </ScrollView>
        <ComingSheet topic={coming} onClose={() => setComing(null)} testID="your-id-coming-sheet" />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surface},
  text: {color: colors.text},
  pressed: {opacity: 0.7},
  top: {alignItems: 'center'},
  photo: {width: 124, height: 124, borderRadius: 62, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center'},
  // Team chip: 2 px mint ring, then the dark tag with a 1 px black edge.
  tagRing: {marginTop: 18, height: 40, maxWidth: 320, padding: 2, borderRadius: 24, borderWidth: 2, borderColor: colors.userTagRing},
  tag: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#000000',
    backgroundColor: colors.userTag,
  },
  groups: {marginTop: 34, paddingHorizontal: 20, gap: 16},
  group: {borderRadius: 24, paddingHorizontal: 16, backgroundColor: colors.fillSubtle},
  row: {paddingTop: 16},
  rowInner: {paddingBottom: 16, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between'},
  rowLine: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  rowEnd: {width: 133.5, height: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end'},
  value: {...type.body, fontSize: 13, lineHeight: 16, color: colors.textSecondary, flexShrink: 1, textAlign: 'right'},
  chevron: {width: 16, height: 24, justifyContent: 'center', alignItems: 'flex-end'},
});
