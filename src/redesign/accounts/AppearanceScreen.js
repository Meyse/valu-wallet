// "Appearance" of the Profile tab (Max, 2026-12-29): light, dark, or the same as the phone. A choice
// works at once, on this page too. It is for the whole app, not for one profile.
import React from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Text} from '../components/Text';
import {BACK_SIZE, TopBar, useTopBarTop} from '../components/Layout';
import Icon from '../components/Icon';
import {pressedStyle, rippleClip, useRipples} from '../components/press';
import {APPEARANCE_MODES, setAppearanceMode, useAppearanceMode} from '../theme/appearanceMode';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';

export default function AppearanceScreen({navigation}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const top = useTopBarTop();
  const insets = useSafeAreaInsets();
  const selected = useAppearanceMode();
  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.content, {paddingTop: top + BACK_SIZE + 40, paddingBottom: insets.bottom + 32}]}>
        <Text style={[type.title, styles.text]} accessibilityRole="header">
          Appearance
        </Text>
        <View style={styles.card} accessibilityRole="radiogroup">
          {APPEARANCE_MODES.map(({mode, label}, i) => {
            const on = mode === selected;
            return (
              <View key={mode}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <Pressable
                  onPress={() => setAppearanceMode(mode)}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{checked: on}}
                  testID={`appearance-${mode}`}
                  android_ripple={RIPPLE}
                  style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.pressed)]}>
                  <Text style={[type.label, styles.text, styles.label]}>{label}</Text>
                  {on ? <Icon name="checkDisc" /> : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  content: {paddingHorizontal: 16, gap: 32},
  text: {color: colors.text},
  // The card clips the ripple of the first and the last row to its corners.
  card: {backgroundColor: colors.surfaceCard, borderRadius: 24, overflow: 'hidden'},
  row: {minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingHorizontal: 16},
  label: {flex: 1},
  divider: {height: 1, marginHorizontal: 16, backgroundColor: colors.borderSubtle},
  pressed: {opacity: 0.8},
}));
