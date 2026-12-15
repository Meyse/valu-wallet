// The icon and colour step of Customize your profile (Figma B4 2224:10836, B5 2224:10787; Max's
// review 2026-12-15), after the photo step ("Continue" or "Skip"). The title, the profile name and
// the Valu ID, the preview (128: an outline with the balloon until both are chosen, then the emoji
// on the colour), the emoji row and the colour row, and "Choose". The rows scroll sideways (Figma:
// items 64, gap 8): the six of Figma first, then the rest of the app's set
// (accounts/accountList.js). Each choice is a radio button; the chosen one has a light ring and a
// check (a shape, not only a colour: accessibility rule 3). The check of an emoji is white (Figma:
// the chosen colour, which does not reach 3:1 on the dimmed item for every colour); the check of a
// colour is white or dark, whichever has more contrast on it (accountList.js checkColorOn). "Choose" keeps the look and opens Welcome to ValuMe. Back goes
// to the photo step.
// A short phone (QA 2, 360 x 640): a smaller preview and smaller gaps, so both rows show above
// "Choose"; with more text the screen scrolls and its scroll bar shows.
import React, {useState} from 'react';
import {Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useSelector} from 'react-redux';
import Svg, {Path} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import ValuButton from '../../components/ValuButton';
import {TopBar, useBottomGap, useColumnWidth, useTopBarTop, BACK_SIZE, FadeView} from '../../components/Layout';
import Icon from '../../components/Icon';
import {RIPPLE, pressedStyle, rippleClip} from '../../components/press';
import {PROFILE_COLORS, PROFILE_EMOJIS, checkColorOn, validProfileIcon} from '../../accounts/accountList';
import {ROUTES} from '../../logic/steps';
import {saveProfileLook, useProfileLook} from '../../state/profileLook';
import {CenteredTitle, ValuIdLine} from '../profileParts';
import {ErrorText} from '../../components/Layout';
import {colors, type} from '../../theme/tokens';
import {isShortScreen} from '../../components/shortScreen';

export const ITEM = 64;
export const ITEM_GAP = 8;
const PREVIEW = 128;
const PREVIEW_SHORT = 80;
// The dimmed fill of an emoji item (Figma #737373 at 64 %).
const EMOJI_FILL = '#737373A3';

function Check({color}) {
  return (
    <Svg width={18} height={13} viewBox="0 0 18 13" fill="none" accessible={false}>
      <Path d="M1 6.5 6.2 11.5 17 1" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Choice({label, selected, onPress, testID, fill, check, children}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{checked: selected, selected}}
      android_ripple={RIPPLE}
      testID={testID}
      style={({pressed}) => [rippleClip, styles.item, {backgroundColor: fill}, selected && styles.itemOn, pressedStyle(pressed, styles.pressed)]}>
      {children}
      {selected ? (
        <View style={[StyleSheet.absoluteFill, styles.center, children ? styles.dim : null]} testID={`${testID}-check`}>
          <Check color={check} />
        </View>
      ) : null}
    </Pressable>
  );
}

function Row({label, children}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.row}
      contentContainerStyle={styles.rowContent}>
      {children}
    </ScrollView>
  );
}

export default function ChooseProfileIcon({navigation, route}) {
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const column = useColumnWidth();
  const short = isShortScreen(useWindowDimensions().height);
  // iOS, large text: the Choose button ends the scrolling content instead of cutting the colour row
  // at its top edge (iOS QA, SE at the largest text). Android keeps the pinned button.
  const stacked = useStacked();
  const inlineButton = Platform.OS === 'ios' && stacked;
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const look = useProfileLook(accountHash);
  const start = validProfileIcon(look?.icon);
  const [emoji, setEmoji] = useState(start?.emoji ?? null);
  const [color, setColor] = useState(start?.color ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = look?.name ?? route?.params?.name ?? '';
  const ready = emoji != null && color != null;

  const choose = async () => {
    if (!ready || busy || !accountHash) return;
    setBusy(true);
    setFailed(false);
    try {
      await saveProfileLook(accountHash, {name: look?.name ?? route?.params?.name ?? null, photo: look?.photo ?? null, icon: {emoji, color}});
    } catch (e) {
      setBusy(false);
      setFailed(true);
      return;
    }
    navigation.replace(ROUTES.welcomeDone);
  };

  const chooseButton = <ValuButton label="Choose" onPress={choose} disabled={!ready} loading={busy} testID="icon-choose" />;

  return (
    <View style={styles.root}>
      <FadeView style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.scroll, short && styles.scrollShort, {paddingTop: top + BACK_SIZE + 8}, inlineButton && {paddingBottom: bottomGap}]}
          showsVerticalScrollIndicator={short || inlineButton}>
          <View style={[styles.column, short && styles.columnShort, {width: column}]}>
            <CenteredTitle>Customize your profile</CenteredTitle>
            <View style={styles.nameBlock}>
              {name ? (
                <Text style={[type.titleSmall, styles.name]} numberOfLines={2}>
                  {name}
                </Text>
              ) : null}
              <ValuIdLine valuId={look?.valuId} />
            </View>
            <View
              style={[styles.preview, short && styles.previewShort, ready ? [styles.previewOn, {backgroundColor: color}] : null]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID="icon-preview">
              {ready ? (
                // a11y-reason: the icon is a picture in a fixed circle; the radio buttons name it.
                <Text style={[styles.previewEmoji, short && styles.previewEmojiShort]} maxFontSizeMultiplier={1}>
                  {emoji}
                </Text>
              ) : (
                <Icon name="balloon48" />
              )}
            </View>
          </View>
          <Text style={[type.label, styles.section, short && styles.sectionShort, {width: column}]} accessibilityRole="header">
            Icon
          </Text>
          <Row label="Icon">
            {PROFILE_EMOJIS.map(e => (
              <Choice
                key={e.emoji}
                label={e.label}
                selected={emoji === e.emoji}
                onPress={() => setEmoji(e.emoji)}
                fill={EMOJI_FILL}
                check={colors.text}
                testID={`icon-emoji-${e.label}`}>
                {/* a11y-reason: the icon is a picture in a fixed circle; the radio label names it. */}
                <Text style={styles.itemEmoji} maxFontSizeMultiplier={1} accessible={false}>
                  {e.emoji}
                </Text>
              </Choice>
            ))}
          </Row>
          <Text style={[type.label, styles.section, short && styles.sectionShort, {width: column}]} accessibilityRole="header">
            Color
          </Text>
          <Row label="Color">
            {PROFILE_COLORS.map(c => (
              <Choice
                key={c.color}
                label={c.label}
                selected={color === c.color}
                onPress={() => setColor(c.color)}
                fill={c.color}
                check={checkColorOn(c.color)}
                testID={`icon-color-${c.label}`}
              />
            ))}
          </Row>
          <View style={{width: column}}>
            <ErrorText reveal>{failed ? 'Your profile was not saved. Try again.' : null}</ErrorText>
          </View>
          {inlineButton ? <View style={{width: column}}>{chooseButton}</View> : null}
        </ScrollView>
        {inlineButton ? null : (
          <View style={[styles.footer, {paddingBottom: bottomGap}]}>
            <View style={{width: column}}>{chooseButton}</View>
          </View>
        )}
      </FadeView>
      <TopBar onBack={() => navigation.goBack()} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  scroll: {flexGrow: 1, alignItems: 'center', paddingBottom: 24, gap: 16},
  column: {gap: 24, alignItems: 'center'},
  nameBlock: {alignItems: 'center', gap: 4},
  name: {color: colors.text, textAlign: 'center'},
  preview: {
    width: PREVIEW,
    height: PREVIEW,
    borderRadius: PREVIEW / 2,
    borderWidth: 2,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewOn: {borderColor: 'transparent'},
  previewEmoji: {fontSize: 64, lineHeight: 80, textAlign: 'center'},
  // A short phone: 80 preview, 12 between the blocks, 8 between the rows.
  scrollShort: {gap: 8, paddingBottom: 20},
  columnShort: {gap: 12},
  previewShort: {width: PREVIEW_SHORT, height: PREVIEW_SHORT, borderRadius: PREVIEW_SHORT / 2},
  previewEmojiShort: {fontSize: 40, lineHeight: 50},
  sectionShort: {marginTop: 4},
  section: {color: colors.text, marginTop: 8},
  // The rows run to the screen edges and scroll sideways; the first item lines up with the column.
  // An explicit height: the sideways scroll view must not measure shorter than its items (QA 3, small
  // phone: the colour row was cut at the bottom edge).
  row: {alignSelf: 'stretch', flexGrow: 0, flexShrink: 0, height: ITEM + 4},
  rowContent: {gap: ITEM_GAP, paddingHorizontal: 20, alignItems: 'center'},
  item: {
    width: ITEM,
    height: ITEM,
    borderRadius: ITEM / 2,
    alignItems: 'center',
    justifyContent: 'center',
    // Figma: a 2 px glass edge; chosen: a light ring.
    borderWidth: 2,
    borderColor: colors.border,
  },
  itemOn: {borderColor: '#F7F7F7A3'},
  center: {alignItems: 'center', justifyContent: 'center', borderRadius: ITEM / 2},
  dim: {backgroundColor: '#00000052'},
  itemEmoji: {fontSize: 36, lineHeight: 48, textAlign: 'center'},
  pressed: {opacity: 0.7},
  footer: {alignItems: 'center', paddingTop: 12},
});
