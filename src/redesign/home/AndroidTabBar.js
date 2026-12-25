// Android tab bar: the Material 3 navigation bar in Valu colours (DESIGN.md, Platform: Android).
// Full width, attached to the bottom edge, its colour under the system navigation area, a small
// pill behind the selected icon, labels always shown. Material 3 values: bar 80 high, pill 64 x 32,
// icon 24, label 12 / 16. The bar is part of the layout: the content ends above it.
// A newly selected tab animates: the pill grows and the icon moves (AndroidTabIcon.js).
import React, {useState} from 'react';
import {Pressable, View, useWindowDimensions} from 'react-native';
import {Text} from '../components/Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import {fonts} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import AndroidTabIcon, {usePillStyle, usePopStyle, useTabMotion} from './AndroidTabIcon';
import {ANDROID_TAB_BAR_HEIGHT} from './tabBarMetrics';
import {AccountTile, ProfileIcon, ProfilePhoto, useShownProfile} from '../accounts/AccountUi';
import {accountInitial} from '../accounts/accountList';
import {useAccounts} from '../accounts/AccountsContext';

export default function AndroidTabBar({state, descriptors, navigation}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const accounts = useAccounts();
  const shown = useShownProfile();
  const openName = shown.name;
  // Five tabs: on a phone narrower than 400 dp "Credentials" needs 11 to show in full.
  const {width} = useWindowDimensions();
  const baseSize = width < 400 ? 11 : 12;
  const labels = state.routes.map(route => {
    const {options} = descriptors[route.key];
    return options.tabBarLabel ?? options.title ?? route.name;
  });
  // One label size for all five tabs at any text size (Android test, round 3b): the widest label,
  // measured at the system text size (up to 150 %), sets it. The labels are measured out of sight AT
  // THE SIZE THEY ARE SHOWN AT and the size steps down until the widest fits its tab with LABEL_SIDE on
  // each side. (Round 3b measured once at the full size and scaled the result linearly; text widths
  // do not scale linearly with the size, and a result that was a hair too wide cut the selected label
  // to "Credential..": normal phone, 200 % font, maximum display size.) At the default size every
  // label fits, so nothing changes.
  const {fontScale} = useWindowDimensions();
  const key = `${baseSize}|${width}|${fontScale}|${labels.join('|')}`;
  const [stepped, setStepped] = useState({key, size: baseSize});
  const labelSize = stepped.key === key ? stepped.size : baseSize;
  const room = width / Math.max(1, labels.length) - 2 * LABEL_SIDE;
  const onMeasure = e => {
    // The width holds the label's sides (styles.label); only the text part counts.
    const text = Math.ceil(e.nativeEvent.layout.width) - 2 * LABEL_SIDE;
    const next = nextLabelSize(labelSize, text, room);
    if (next !== labelSize) setStepped({key, size: next});
  };
  return (
    <View style={[styles.bar, {paddingBottom: insets.bottom}]} accessibilityRole="tablist">
      {/* The labels at the shown size, out of sight, to measure the widest (new key: measured again). */}
      <View
        key={key}
        style={styles.measure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={onMeasure}>
        {labels.map(label => (
          // a11y-reason: measures the tab labels below (same size and cap); never shown.
          <Text key={label} style={[styles.label, {fontSize: labelSize}]} maxFontSizeMultiplier={1.5} numberOfLines={1} fixedLines>
            {label}
          </Text>
        ))}
      </View>
      {state.routes.map((route, index) => (
        <Tab
          key={route.key}
          route={route}
          focused={state.index === index}
          label={labels[index]}
          labelSize={labelSize}
          navigation={navigation}
          accounts={accounts}
          openName={openName}
          shown={shown}
        />
      ))}
    </View>
  );
}

// Room on each side of a tab label.
const LABEL_SIDE = 4;

// The size one step (0.25) below `size` at which a label of text width `text` (measured at `size`) fits
// `room`; `size` itself when it fits. A step down at least, so the measuring ends; one extra step of
// slack for the rounding of the text layout (the label had no spare pixel).
export function nextLabelSize(size, text, room) {
  if (text <= room) return size;
  const scaled = Math.floor(((size * room) / text) * 4) / 4;
  return Math.max(MIN_LABEL_SIZE, Math.min(scaled, size - 0.25));
}
const MIN_LABEL_SIZE = 6;

// One tab. The motion of the pill and the icon is in AndroidTabIcon.js.
function Tab({route, focused, label, labelSize, navigation, accounts, openName, shown}) {
  const colors = useColors();
  const styles = useStyles();
  const motion = useTabMotion(focused);
  const pillStyle = usePillStyle(motion);
  const popStyle = usePopStyle(motion);
  const isAccount = route.name === 'Account';
  // Account: a long press opens "Select profile" from any tab (Max, 2026-12-08).
  const onLongPress = isAccount ? () => accounts?.openSelect() : undefined;
  const onPress = () => {
    const event = navigation.emit({type: 'tabPress', target: route.key, canPreventDefault: true});
    if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
  };
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="tab"
      accessibilityState={{selected: focused}}
      accessibilityLabel={isAccount ? `${label}, ${openName ?? ''}` : label}
      accessibilityHint={isAccount ? 'Long press to select a profile' : undefined}
      accessibilityActions={isAccount ? [{name: 'longpress', label: 'Select profile'}] : undefined}
      onAccessibilityAction={isAccount ? e => e.nativeEvent.actionName === 'longpress' && onLongPress() : undefined}
      testID={`tab-${route.name}`}
      style={styles.item}>
      {/* The ripple stays inside the pill, as in Material 3. The inner pressable is out of the
          accessibility tree (TalkBack, 2026-12-14): a Pressable is focusable by default, and
          accessible={false} alone left one "Unlabelled" stop per tab and, on Account, the letter. The
          tab itself is the one stop. */}
      <View style={styles.pill}>
        <Animated.View style={[styles.pillFill, pillStyle]} />
        <Pressable
          onPress={onPress}
          onLongPress={onLongPress}
          android_ripple={{color: colors.ripple, borderless: false}}
          style={styles.pillTouch}
          accessible={false}
          focusable={false}
          importantForAccessibility="no-hide-descendants">
          {isAccount ? (
            <Animated.View style={popStyle}>
              <ProfileTabLook shown={shown} initial={accountInitial(openName)} focused={focused} />
            </Animated.View>
          ) : (
            <AndroidTabIcon route={route.name} color={focused ? colors.androidActive : colors.text} motion={motion} selected={focused} />
          )}
        </Pressable>
      </View>
      {/* a11y-reason: the Material 3 navigation bar has a fixed height (80 dp, room for 150 %) and
          five tabs share its width (72 dp each on a 360 dp phone); the labels grow up to 150 % and
          all take the one size at which the widest ("Credentials") fits its tab (AndroidTabBar), so
          each stays whole on one line. TalkBack reads the full name. */}
      <Text
        style={[styles.label, {fontFamily: focused ? fonts.semibold : fonts.regular, fontSize: labelSize, color: focused ? colors.androidActive : colors.textSecondary}]}
        maxFontSizeMultiplier={1.5}
        numberOfLines={1}
        fixedLines>
        {label}
      </Text>
    </Pressable>
  );
}

// The Profile tab icon (Option B, Max 2026-12-16; icon first, Max 2026-12-16 15:05): the profile
// look at 24, its icon (emoji on its colour); the photo only when the profile has no icon; the
// letter tile when it has neither. The
// selected tab adds a 2 dp ring in the selected label colour, 1 dp out from the look (the shape
// cue; accessibility rule 3). The look does not move between the states.
export function ProfileTabLook({shown, initial, focused}) {
  const styles = useStyles();
  return (
    <View style={[styles.look, focused && styles.lookRing]} testID={focused ? 'tab-profile-look-selected' : 'tab-profile-look'}>
      {shown?.icon ? (
        <ProfileIcon icon={shown.icon} size={LOOK_SIZE} />
      ) : shown?.photo ? (
        <ProfilePhoto uri={shown.photo} size={LOOK_SIZE} />
      ) : (
        <AccountTile initial={initial} size={LOOK_SIZE} active={focused} />
      )}
    </View>
  );
}
const LOOK_SIZE = 24;
const RING = 2;
const RING_GAP = 1;
const LOOK_BOX = LOOK_SIZE + 2 * (RING + RING_GAP);

const useStyles = themedStyles(colors => ({
  // The look in a box with room for the ring (30, inside the 32 high pill).
  look: {
    width: LOOK_BOX,
    height: LOOK_BOX,
    borderRadius: LOOK_BOX / 2,
    borderWidth: RING,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lookRing: {borderColor: colors.androidActive},
  // One step lighter than the page (#292929), no outline, no shadow.
  bar: {flexDirection: 'row', backgroundColor: colors.androidBar},
  item: {flex: 1, height: ANDROID_TAB_BAR_HEIGHT, alignItems: 'center', paddingTop: 12, gap: 4},
  pill: {width: 64, height: 32, borderRadius: 16, overflow: 'hidden'},
  // Explicit values: React Native 0.88 has no StyleSheet.absoluteFillObject (the pill had no size).
  pillFill: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 16, backgroundColor: colors.androidActivePill},
  pillTouch: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  label: {fontFamily: fonts.semibold, lineHeight: 16, includeFontPadding: false, paddingHorizontal: LABEL_SIDE},
  // Out of sight; its width is the widest label (alignItems: each label at its own width).
  measure: {position: 'absolute', left: 0, top: 0, opacity: 0, alignItems: 'flex-start'},
}));
