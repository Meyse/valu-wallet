// The Activity card (Figma "Screens V3", Home 2078:34913): rows in one card, a line under the text
// of each row, and "See all" at the bottom. Home shows the newest rows; the Activity page shows all.
import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {Text} from '../components/Text';
import {SvgXml} from 'react-native-svg';
import {Canvas, Circle, SweepGradient, vec} from '@shopify/react-native-skia';
import Icon from '../components/Icon';
import {CredentialTile} from '../credentials/HomeRequests';
import ValuIdHex from '../credentials/ValuIdHex';
import {VALU_ID_ROW} from '../credentials/valuIdRow';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {DemoTile} from './demoHome';
import {HOME_SVG} from './homeArt';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {themedSvg} from '../theme/themedSvg';

// Home shows at most this many rows (Max, 2026-12-11). The Activity page has no limit.
export const HOME_ACTIVITY_MAX = 3;

// Avatar of the wallet row: conic gradient tile with the Valu mark (R16).
const CONIC = ['#B1FFCA', '#7BFEA4', '#45FC7E', '#33E4BF', '#21CBFF', '#51A4FD', '#81D2E4', '#B1FFCA'];
function ValuAvatar() {
  const styles = useStyles();
  return (
    <View style={styles.avatar}>
      <Canvas style={StyleSheet.absoluteFill}>
        <Circle cx={20} cy={20} r={30}>
          <SweepGradient c={vec(20, 20)} colors={CONIC} start={90} end={450} />
        </Circle>
      </Canvas>
      <Icon name="valuMark" />
    </View>
  );
}

const BACKUP_TILE =
  '<svg width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="M12 3L19 6V11.5C19 15.6 16.1 19.2 12 20.5C7.9 19.2 5 15.6 5 11.5V6L12 3Z" fill="none" stroke="#42DF5E" stroke-width="1.6" stroke-linejoin="round"/>' +
  '<path d="M9 12L11.2 14.2L15.2 10" fill="none" stroke="#42DF5E" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  '</svg>';
function BackupAvatar() {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={[styles.avatar, {backgroundColor: colors.fillAvatarBackup}]}>
      <SvgXml xml={themedSvg(BACKUP_TILE, colors)} width={22} height={22} />
    </View>
  );
}

function RowAvatar({row}) {
  if (row.tile) return <CredentialTile {...row.tile} />;
  if (row.avatar === 'valu') return <ValuAvatar />;
  if (row.avatar === 'backup') return <BackupAvatar />;
  // "Valu ID ready": the hexagon of the Home row, ready.
  if (row.avatar === 'valuId') return <ValuIdHex state={VALU_ID_ROW.READY} size="tile" />;
  return <DemoTile name={row.avatar} />;
}

// rows: [{key, title, body, time, id?, tile?, avatar?}]. A row with an id opens that credential.
// onSeeAll: shows "See all" under the rows.
export default function ActivityList({rows, onOpen, onSeeAll, testID = 'home-activity'}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <Pressable
          key={row.key}
          testID={`${testID}-${row.key}`}
          disabled={!row.id}
          accessibilityRole={row.id ? 'button' : undefined}
          onPress={() => onOpen(row)}
          android_ripple={RIPPLE}
          style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, {opacity: 0.7})]}>
          <View style={styles.avatarSlot}>
            <RowAvatar row={row} />
          </View>
          <View style={[styles.text, (onSeeAll || i < rows.length - 1) && styles.line]}>
            <View style={styles.titleRow}>
              <Text style={[type.label, styles.title]} numberOfLines={1}>
                {row.title}
              </Text>
              {row.id ? (
                <View style={styles.chevron}>
                  <SvgXml xml={themedSvg(HOME_SVG.rowChevron, colors)} />
                </View>
              ) : null}
            </View>
            <View style={styles.sub}>
              <Text style={[type.bodySmall, styles.muted]}>{row.body}</Text>
              <Text style={[type.bodySmall, styles.muted]}>{row.time}</Text>
            </View>
          </View>
        </Pressable>
      ))}
      {onSeeAll ? (
        <Pressable
          onPress={onSeeAll}
          accessibilityRole="button"
          testID={`${testID}-see-all`}
          android_ripple={RIPPLE}
          style={({pressed}) => [rippleClip, styles.seeAll, pressedStyle(pressed, {opacity: 0.7})]}>
          <Text style={[type.labelSmall, {color: colors.accent}]}>See all</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  card: {borderRadius: radius.lg, backgroundColor: colors.surfaceCard, paddingHorizontal: 16},
  row: {flexDirection: 'row', gap: 16, paddingTop: 16},
  avatarSlot: {paddingBottom: 16},
  avatar: {width: 40, height: 40, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center'},
  text: {flex: 1, paddingBottom: 16},
  line: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  // Figma: the title row is 24 high (the chevron box), also on a row with no chevron.
  titleRow: {flexDirection: 'row', justifyContent: 'space-between', gap: 8, minHeight: 24},
  title: {flex: 1, color: colors.text},
  // Figma: the 20 px chevron sits 2 px down in a 16 x 24 box, to the right edge.
  chevron: {width: 16, height: 24, paddingTop: 2, alignItems: 'flex-end'},
  sub: {gap: 4},
  muted: {color: colors.textSecondary, opacity: 0.8},
  // 44 pt touch height: 14 + 16 + 14.
  seeAll: {alignItems: 'center', paddingVertical: 14},
}));
