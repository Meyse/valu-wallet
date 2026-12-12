// Android tab bar: the Material 3 navigation bar in Valu colours (DESIGN.md, Platform: Android).
// Full width, attached to the bottom edge, its colour under the system navigation area, a small
// pill behind the selected icon, labels always shown. Material 3 values: bar 80 high, pill 64 x 32,
// icon 24, label 12 / 16. The bar is part of the layout: the content ends above it.
// A newly selected tab animates: the pill grows and the icon moves (AndroidTabIcon.js).
import React from 'react';
import {Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import {colors, fonts} from '../theme/tokens';
import AndroidTabIcon, {usePillStyle, usePopStyle, useTabMotion} from './AndroidTabIcon';
import {ANDROID_TAB_BAR_HEIGHT} from './tabBarMetrics';
import {AccountTile, useShownAccountName} from '../accounts/AccountUi';
import {accountInitial} from '../accounts/accountList';
import {useAccounts} from '../accounts/AccountsContext';

export default function AndroidTabBar({state, descriptors, navigation}) {
  const insets = useSafeAreaInsets();
  const accounts = useAccounts();
  const openName = useShownAccountName();
  // Five tabs: on a phone narrower than 400 dp "Credentials" needs 11 to show in full.
  const {width} = useWindowDimensions();
  const labelSize = width < 400 ? 11 : 12;
  return (
    <View style={[styles.bar, {paddingBottom: insets.bottom}]} accessibilityRole="tablist">
      {state.routes.map((route, index) => {
        const {options} = descriptors[route.key];
        return (
          <Tab
            key={route.key}
            route={route}
            focused={state.index === index}
            label={options.tabBarLabel ?? options.title ?? route.name}
            labelSize={labelSize}
            navigation={navigation}
            accounts={accounts}
            openName={openName}
          />
        );
      })}
    </View>
  );
}

// One tab. The motion of the pill and the icon is in AndroidTabIcon.js.
function Tab({route, focused, label, labelSize, navigation, accounts, openName}) {
  const motion = useTabMotion(focused);
  const pillStyle = usePillStyle(motion);
  const popStyle = usePopStyle(motion);
  const isAccount = route.name === 'Account';
  // Account: a long press opens "Select account" from any tab (Max, 2026-12-08).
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
      accessibilityHint={isAccount ? 'Long press to select an account' : undefined}
      accessibilityActions={isAccount ? [{name: 'longpress', label: 'Select account'}] : undefined}
      onAccessibilityAction={isAccount ? e => e.nativeEvent.actionName === 'longpress' && onLongPress() : undefined}
      testID={`tab-${route.name}`}
      style={styles.item}>
      {/* The ripple stays inside the pill, as in Material 3. */}
      <View style={styles.pill}>
        <Animated.View style={[styles.pillFill, pillStyle]} />
        <Pressable
          onPress={onPress}
          onLongPress={onLongPress}
          android_ripple={{color: '#FFFFFF29', borderless: false}}
          style={styles.pillTouch}
          accessible={false}>
          {isAccount ? (
            <Animated.View style={popStyle}>
              <AccountTile initial={accountInitial(openName)} size={24} active={focused} />
            </Animated.View>
          ) : (
            <AndroidTabIcon route={route.name} color={focused ? colors.androidActive : colors.text} motion={motion} selected={focused} />
          )}
        </Pressable>
      </View>
      <Text
        style={[styles.label, {fontFamily: focused ? fonts.semibold : fonts.regular, fontSize: labelSize, color: focused ? colors.androidActive : colors.textSecondary}]}
        numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // One step lighter than the page (#292929), no outline, no shadow.
  bar: {flexDirection: 'row', backgroundColor: colors.androidBar},
  item: {flex: 1, height: ANDROID_TAB_BAR_HEIGHT, alignItems: 'center', paddingTop: 12, gap: 4},
  pill: {width: 64, height: 32, borderRadius: 16, overflow: 'hidden'},
  // Explicit values: React Native 0.88 has no StyleSheet.absoluteFillObject (the pill had no size).
  pillFill: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 16, backgroundColor: colors.androidActivePill},
  pillTouch: {flex: 1, alignItems: 'center', justifyContent: 'center'},
  label: {fontFamily: fonts.semibold, lineHeight: 16, includeFontPadding: false},
});
