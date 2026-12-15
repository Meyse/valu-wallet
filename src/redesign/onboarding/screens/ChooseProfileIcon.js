// Icon and color of the profile (Figma "Your ID" d and e, ap-21 and ap-22), opened from Customize
// your profile. The name, the icon on its color circle (an outline place until both are chosen),
// then the icons and the colors, and "Choose". Each choice is a radio button; the chosen one has a
// white ring (a shape, not only a color: accessibility rule 3). The Figma rows scroll sideways; here
// they wrap, so every choice shows and stays reachable at a large text size. Back leaves with no
// change.
import React, {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, View} from 'react-native';
import {Text} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {TopBar, useBottomGap, useColumnWidth, useTopBarTop, BACK_SIZE, FadeView} from '../../components/Layout';
import Icon from '../../components/Icon';
import {RIPPLE, pressedStyle, rippleClip} from '../../components/press';
import {PROFILE_COLORS, PROFILE_EMOJIS, validProfileIcon} from '../../accounts/accountList';
import {ROUTES} from '../../logic/steps';
import {CenteredTitle} from '../profileParts';
import {colors, type} from '../../theme/tokens';

const CHIP = 56;

function Choice({label, selected, onPress, testID, fill, children}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{checked: selected, selected}}
      android_ripple={RIPPLE}
      testID={testID}
      style={({pressed}) => [rippleClip, styles.ring, selected && styles.ringOn, pressedStyle(pressed, styles.pressed)]}>
      <View style={[styles.chip, {backgroundColor: fill}]}>{children}</View>
    </Pressable>
  );
}

export default function ChooseProfileIcon({navigation, route}) {
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const column = useColumnWidth();
  const start = validProfileIcon(route?.params?.icon);
  const [emoji, setEmoji] = useState(start?.emoji ?? null);
  const [color, setColor] = useState(start?.color ?? null);
  const name = route?.params?.name ?? '';
  const ready = emoji != null && color != null;

  const choose = () => {
    if (!ready) return;
    navigation.popTo(ROUTES.profile, {icon: {emoji, color}});
  };

  return (
    <View style={styles.root}>
      <FadeView style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.scroll, {paddingTop: top + BACK_SIZE + 8}]}
          showsVerticalScrollIndicator={false}>
          <View style={[styles.column, {width: column}]}>
            <CenteredTitle>Choose an icon and a color</CenteredTitle>
            {name ? (
              <Text style={[type.titleSmall, styles.name]} numberOfLines={2}>
                {name}
              </Text>
            ) : null}
            <View
              style={[styles.preview, ready ? [styles.previewOn, {backgroundColor: color}] : null]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID="icon-preview">
              {ready ? (
                // a11y-reason: the icon is a picture in a fixed circle; the radio buttons name it.
                <Text style={styles.previewEmoji} maxFontSizeMultiplier={1}>
                  {emoji}
                </Text>
              ) : (
                <Icon name="balloon48" />
              )}
            </View>
            <Text style={[type.label, styles.section]} accessibilityRole="header">
              Icon
            </Text>
            <View style={styles.wrap} accessibilityRole="radiogroup">
              {PROFILE_EMOJIS.map(e => (
                <Choice
                  key={e.emoji}
                  label={e.label}
                  selected={emoji === e.emoji}
                  onPress={() => setEmoji(e.emoji)}
                  fill={colors.surfaceRaised}
                  testID={`icon-emoji-${e.label}`}>
                  {/* a11y-reason: the icon is a picture in a fixed circle; the radio label names it. */}
                  <Text style={styles.chipEmoji} maxFontSizeMultiplier={1} accessible={false}>
                    {e.emoji}
                  </Text>
                </Choice>
              ))}
            </View>
            <Text style={[type.label, styles.section]} accessibilityRole="header">
              Color
            </Text>
            <View style={styles.wrap} accessibilityRole="radiogroup">
              {PROFILE_COLORS.map(c => (
                <Choice
                  key={c.color}
                  label={c.label}
                  selected={color === c.color}
                  onPress={() => setColor(c.color)}
                  fill={c.color}
                  testID={`icon-color-${c.label}`}
                />
              ))}
            </View>
          </View>
        </ScrollView>
        <View style={[styles.footer, {paddingBottom: bottomGap}]}>
          <View style={{width: column}}>
            <ValuButton label="Choose" onPress={choose} disabled={!ready} testID="icon-choose" />
          </View>
        </View>
      </FadeView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  scroll: {flexGrow: 1, alignItems: 'center', paddingBottom: 24},
  column: {gap: 16, alignItems: 'center'},
  name: {color: colors.text, textAlign: 'center'},
  preview: {
    width: 124,
    height: 124,
    borderRadius: 62,
    borderWidth: 1.5,
    borderColor: colors.borderField,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  previewOn: {borderWidth: 0},
  previewEmoji: {fontSize: 64, lineHeight: 80, textAlign: 'center'},
  section: {color: colors.text, alignSelf: 'flex-start', marginTop: 8},
  wrap: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignSelf: 'stretch'},
  // The ring around a choice: clear, white when chosen. 2 px ring, 2 px gap.
  ring: {padding: 2, borderRadius: CHIP / 2 + 4, borderWidth: 2, borderColor: 'transparent'},
  ringOn: {borderColor: colors.text},
  chip: {width: CHIP, height: CHIP, borderRadius: CHIP / 2, alignItems: 'center', justifyContent: 'center'},
  chipEmoji: {fontSize: 30, lineHeight: 38, textAlign: 'center'},
  pressed: {opacity: 0.7},
  footer: {alignItems: 'center', paddingTop: 12},
});
