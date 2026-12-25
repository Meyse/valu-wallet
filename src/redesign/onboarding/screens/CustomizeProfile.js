// Customize your profile ("I'm new to Valu", mockup v2, Max 2026-12-16; replaces the photo step and
// the icon step). After the identity check step: the wallet is made and signed in under the name the
// app gave it ("Profile 1", Creating.js). One screen: the big photo circle first (a tap opens the photo sheet: iOS the
// system action sheet, Android the Material 3 bottom sheet, with Take photo and Choose photo), with a
// small chip on it that shows the chosen icon on the chosen colour; under it the Icon row and the
// Color row, which scroll sideways (items 64, gap 8). A pair is chosen at the start (the profile's
// placeholder pair, accountList.js placeholderIcon). Each choice is a radio button; the chosen one
// has a light ring and a check (a shape, not only a colour: accessibility rule 3); the check of a
// colour is white or dark, whichever has more contrast on it (accountList.js checkColorOn).
// Buttons (DESIGN.md: one white filled button, the text button under it): without a photo "Add a
// photo" (the photo sheet) and "Continue without a photo"; with one "Continue" and "Change photo".
// Continue keeps the look (state/profileLook.js) and opens Welcome to Valu Wallet. No way back: the
// wallet is made.
// A short phone (360 x 640): a smaller circle and smaller gaps; with more text the screen scrolls
// and its scroll bar shows. Large text: the buttons end the scrolling content.
import React, {useRef, useState} from 'react';
import {ActionSheetIOS, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useSelector} from 'react-redux';
import Svg, {Path} from 'react-native-svg';
import {Text, useStacked} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {BACK_SIZE, ErrorText, FadeView, TopBar, useBottomGap, useColumnWidth, useTopBarTop} from '../../components/Layout';
import Sheet, {SheetFrame} from '../../components/Sheet';
import Icon from '../../components/Icon';
import {AFTER_DISMISS, useAfterDismiss} from '../../components/useAfterDismiss';
import {pressedStyle, rippleClip, useRipples} from '../../components/press';
import {isShortScreen} from '../../components/shortScreen';
import {GradientOutline, ProfileIcon, ProfilePhoto, useShownProfile} from '../../accounts/AccountUi';
import {PROFILE_COLORS, PROFILE_EMOJIS, checkColorOn, placeholderIcon, validProfileIcon} from '../../accounts/accountList';
import {PROFILE_NAME_MAX} from '../../logic/profileName';
import {ROUTES} from '../../logic/steps';
import {discardPhoto, keepPickedPhoto, saveProfileLook, useProfileLook} from '../../state/profileLook';
import {RowTile, WaySheetTitle, useSheetStyles} from '../import/ImportWaySheet';
import {pickProfilePhoto} from '../profilePhoto';
import {CenteredTitle, useNoWayBack} from '../profileParts';
import {openSettingsThen} from '../../cloud/openSettingsThen';
import {type} from '../../theme/tokens';
import {themedStyles, useColors} from '../../theme/theme';

const IS_IOS = Platform.OS === 'ios';

export const ITEM = 64;
export const ITEM_GAP = 8;
// The rows' padding at both ends: the first item lines up with the column.
const ROW_PAD = 20;
// The photo circle (mockup 176 with a 4 ring) and its chip (52 with a 4 edge in the page colour).
export const CIRCLE = 176;
const CIRCLE_SHORT = 120;
// Android, short phone: the bottom bar and the buttons take more room than on an iPhone SE.
const CIRCLE_TIGHT = 112;
const RING = 4;
const CHIP = 52;
const CHIP_SHORT = 40;

const PHOTO_ERRORS = {
  denied: {title: 'Camera access is off', body: 'Turn it on in Settings to take a photo.'},
  noCamera: {title: 'No camera', body: 'This phone has no camera that the app can use. Choose a photo instead.'},
  failed: {title: 'Photo not added', body: 'Something went wrong. Try again.'},
};

// The photo sheet's actions (Figma B2 without "Generate with ValuGuru").
export const PHOTO_ACTIONS = [
  {source: 'camera', title: 'Take photo', body: 'Use the camera', icon: 'camera28'},
  {source: 'library', title: 'Choose photo', body: 'From your photos', icon: 'photo28'},
];

function Check({color}) {
  return (
    <Svg width={18} height={13} viewBox="0 0 18 13" fill="none" accessible={false}>
      <Path d="M1 6.5 6.2 11.5 17 1" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function Choice({label, selected, onPress, testID, fill, check, children}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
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

// The start position of a row (iOS QA of mockup v2: the preselected icon and colour were off screen
// on the first view): the chosen item shows, in the middle of the row when the row can scroll that
// far, so its check mark is in view as in the mockup. 0 for the first items or an unknown width.
export const rowOffsetFor = ({index, count, rowWidth, pad = ROW_PAD}) => {
  if (!(index > 0) || !(rowWidth > 0) || !(count > 0)) return 0;
  const content = pad * 2 + count * ITEM + (count - 1) * ITEM_GAP;
  const max = Math.max(0, content - rowWidth);
  const centred = pad + index * (ITEM + ITEM_GAP) + ITEM / 2 - rowWidth / 2;
  return Math.round(Math.min(max, Math.max(0, centred)));
};

function Row({label, selectedIndex = -1, count = 0, children}) {
  const styles = useStyles();
  const scroll = useRef(null);
  // The row runs to the screen edges: its width is the window's until it is measured.
  const windowWidth = useWindowDimensions().width;
  const rowWidth = useRef(0);
  // Once: later choices are the user's own scroll position.
  const placed = useRef(false);
  // Android QA of mockup v2: the scroll after the row's first layout could come before the content
  // had its size. It runs once the content size is known (Android also keeps a scroll that comes
  // before the content's layout and applies it then). No contentOffset prop: Android applies it
  // again at each prop update, which would move the row back after a choice.
  const place = () => {
    if (placed.current) return;
    const x = rowOffsetFor({index: selectedIndex, count, rowWidth: rowWidth.current || windowWidth});
    if (!(x > 0)) return;
    placed.current = true;
    requestAnimationFrame(() => scroll.current?.scrollTo({x, animated: false}));
  };
  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={styles.row}
      contentContainerStyle={styles.rowContent}
      onLayout={e => {
        rowWidth.current = e.nativeEvent.layout.width;
      }}
      onContentSizeChange={w => {
        if (w > 0) place();
      }}>
      {children}
    </ScrollView>
  );
}

// The big photo circle: the photo, or the camera on the dark fill, in the blue-to-green ring; the
// chip with the icon on its colour at the lower right. One button: it opens the photo sheet.
function PhotoCircle({photo, icon, size, chip, onPress}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const inner = size - RING * 2;
  return (
    <View style={{width: size, height: size}}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={photo ? 'Change photo' : 'Add a photo'}
        android_ripple={RIPPLE}
        testID="profile-photo-circle"
        style={({pressed}) => [styles.circle, {width: size, height: size, borderRadius: size / 2}, rippleClip, pressedStyle(pressed, styles.pressed)]}>
        <View style={[styles.circleFill, {width: inner, height: inner, borderRadius: inner / 2}]}>
          {photo ? <ProfilePhoto size={inner} uri={photo} /> : <Icon name="camera" />}
        </View>
        <GradientOutline radius={size / 2} width={RING} />
      </Pressable>
      {/* Outside the button's round clip (the chip reaches past the circle). */}
      {icon ? (
        <View pointerEvents="none" style={[styles.chip, {width: chip, height: chip, borderRadius: chip / 2}]} testID="profile-chip">
          <ProfileIcon icon={icon} size={chip - 8} />
        </View>
      ) : null}
    </View>
  );
}

// The Icon row and the Color row with their headings (also on Edit profile, accounts/
// EditProfile.js). headingStyle: the place of the headings on the screen.
export function IconColorRows({emoji, color, onEmoji, onColor, headingStyle}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <>
      <Text style={[type.label, styles.sectionText, headingStyle]} accessibilityRole="header">
        Icon
      </Text>
      <Row label="Icon" selectedIndex={PROFILE_EMOJIS.findIndex(e => e.emoji === emoji)} count={PROFILE_EMOJIS.length}>
        {PROFILE_EMOJIS.map(e => (
          <Choice
            key={e.emoji}
            label={e.label}
            selected={emoji === e.emoji}
            onPress={() => onEmoji(e.emoji)}
            fill={colors.fillEmoji}
            check={colors.textOnAccent}
            testID={`icon-emoji-${e.label}`}>
            {/* a11y-reason: the icon is a picture in a fixed circle; the radio label names it. */}
            <Text style={styles.itemEmoji} maxFontSizeMultiplier={1} accessible={false}>
              {e.emoji}
            </Text>
          </Choice>
        ))}
      </Row>
      <Text style={[type.label, styles.sectionText, headingStyle]} accessibilityRole="header">
        Color
      </Text>
      <Row label="Color" selectedIndex={PROFILE_COLORS.findIndex(c => c.color === color)} count={PROFILE_COLORS.length}>
        {PROFILE_COLORS.map(c => (
          <Choice
            key={c.color}
            label={c.label}
            selected={color === c.color}
            onPress={() => onColor(c.color)}
            fill={c.color}
            check={checkColorOn(c.color)}
            testID={`icon-color-${c.label}`}
          />
        ))}
      </Row>
    </>
  );
}

// Large text: the label wraps after "Continue", not inside "without a photo" (Android re-check: a
// single word alone on the second line).
const NO_PHOTO_WRAPPED = 'Continue without\u00A0a\u00A0photo';

export default function CustomizeProfile({navigation}) {
  const sheetStyles = useSheetStyles();
  const styles = useStyles();
  const top = useTopBarTop();
  const bottomGap = useBottomGap();
  const column = useColumnWidth();
  const short = isShortScreen(useWindowDimensions().height);
  // Large text: the buttons end the scrolling content (iOS QA, SE at the largest text; Android QA
  // of mockup v2: the Color row stayed under the pinned buttons).
  const stacked = useStacked();
  const inlineButtons = stacked;
  // The room above the title. Android, short phone: this screen has no back button, so the title
  // starts right under the status bar (Android QA of mockup v2, 360 x 640: the Color row was half
  // under the buttons).
  const tight = !IS_IOS && short;
  const topRoom = tight ? top + 16 : top + BACK_SIZE + 8;
  const account = useSelector(state => state.authentication.activeAccount);
  const accountHash = account?.accountHash ?? null;
  const shown = useShownProfile();
  const look = useProfileLook(accountHash);
  // A pair is chosen at the start: the look's, else the profile's placeholder pair.
  const startIcon = validProfileIcon(look?.icon) ?? placeholderIcon(accountHash);
  const [emoji, setEmoji] = useState(startIcon.emoji);
  const [color, setColor] = useState(startIcon.color);
  const [photo, setPhoto] = useState(null);
  const photoRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const lastPhotoError = useRef(null);
  if (photoError) lastPhotoError.current = photoError;
  const leaving = useRef(false);
  const next = useAfterDismiss();
  useNoWayBack(navigation, leaving);

  // The copy of a picked photo that runs now: a save waits for it.
  const copying = useRef(Promise.resolve());
  const runPick = source => {
    copying.current = pick(source);
    return copying.current;
  };
  const pick = async source => {
    const result = await pickProfilePhoto(source);
    if (result.error) {
      setPhotoError(result.error);
      return;
    }
    if (!result.uri) return;
    try {
      const kept = await keepPickedPhoto(accountHash, result.uri);
      const before = photoRef.current;
      photoRef.current = kept;
      setPhoto(kept);
      if (before) discardPhoto(before);
    } catch (e) {
      setPhotoError('failed');
    }
  };

  // iOS: the system action sheet (dark). Android: the Material 3 bottom sheet; the picker is a
  // screen of the system and opens once the sheet is gone (useAfterDismiss).
  const openPhotoSheet = () => {
    if (busy) return;
    if (IS_IOS) {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...PHOTO_ACTIONS.map(a => a.title), 'Cancel'],
          cancelButtonIndex: PHOTO_ACTIONS.length,
        },
        index => {
          const action = PHOTO_ACTIONS[index];
          if (action) runPick(action.source);
        },
      );
      return;
    }
    setPhotoSheet(true);
  };
  const choose = source => {
    setPhotoSheet(false);
    next.after('photo', () => runPick(source), AFTER_DISMISS);
  };

  // Keeps the name, the photo and the icon, then Welcome to Valu Wallet.
  const goOn = async () => {
    if (busy || !accountHash) return;
    setFailed(false);
    setBusy(true);
    await copying.current.catch(() => {});
    const name = (shown.name || account?.id || '').trim().slice(0, PROFILE_NAME_MAX) || null;
    try {
      await saveProfileLook(accountHash, {name, photo: photoRef.current, icon: {emoji, color}});
    } catch (e) {
      setBusy(false);
      setFailed(true);
      return;
    }
    setBusy(false);
    navigation.navigate(ROUTES.welcomeDone);
  };

  const circle = tight ? CIRCLE_TIGHT : short ? CIRCLE_SHORT : CIRCLE;
  // Large text (buttons in the content): the link takes the column's width, so its label wraps
  // inside it (iOS QA of mockup v2, SE at the largest text: "Continue without a photo" was cut).
  const linkStyle = inlineButtons ? styles.linkWide : null;
  const buttons = (
    <View style={styles.buttons}>
      {photo ? (
        <>
          <ValuButton label="Continue" onPress={goOn} loading={busy} testID="profile-continue" />
          <TextLink label="Change photo" onPress={openPhotoSheet} style={linkStyle} testID="profile-change-photo" />
        </>
      ) : (
        <>
          <ValuButton label="Add a photo" onPress={openPhotoSheet} disabled={busy} testID="profile-add-photo" />
          <TextLink label={inlineButtons ? NO_PHOTO_WRAPPED : 'Continue without a photo'} onPress={goOn} style={linkStyle} testID="profile-no-photo" />
        </>
      )}
    </View>
  );

  return (
    <View style={styles.root}>
      <FadeView style={styles.root}>
        {/* The scroll area starts under the status bar: scrolled content never runs under it
            (Android QA of mockup v2, largest text). */}
        <ScrollView
          style={{marginTop: topRoom}}
          contentContainerStyle={[styles.scroll, short && styles.scrollShort, tight && styles.scrollTight, inlineButtons && {paddingBottom: bottomGap + 16}]}
          showsVerticalScrollIndicator={short || stacked}>
          <View style={[styles.column, short && styles.columnShort, {width: column}]}>
            <CenteredTitle>Customize your profile</CenteredTitle>
            <PhotoCircle photo={photo} icon={{emoji, color}} size={circle} chip={short ? CHIP_SHORT : CHIP} onPress={openPhotoSheet} />
          </View>
          <IconColorRows
            emoji={emoji}
            color={color}
            onEmoji={setEmoji}
            onColor={setColor}
            headingStyle={[styles.section, short && styles.sectionShort, {width: column}]}
          />
          <View style={{width: column}}>
            <ErrorText reveal>{failed ? 'Your profile was not saved. Try again.' : null}</ErrorText>
          </View>
          {inlineButtons ? <View style={{width: column}}>{buttons}</View> : null}
        </ScrollView>
        {inlineButtons ? null : (
          <View style={[styles.footer, {paddingBottom: bottomGap}]}>
            <View style={{width: column}}>{buttons}</View>
          </View>
        )}
      </FadeView>
      <TopBar />
      {IS_IOS ? null : (
        <SheetFrame
          visible={photoSheet}
          onClose={() => setPhotoSheet(false)}
          onDismiss={() => next.dismissed('photo')}
          grabber
          cardStyle={sheetStyles.card}
          testID="profile-photo-sheet">
          <WaySheetTitle>Profile photo</WaySheetTitle>
          {PHOTO_ACTIONS.map(a => (
            <RowTile key={a.source} icon={a.icon} title={a.title} body={a.body} onPress={() => choose(a.source)} testID={`profile-photo-${a.source}`} />
          ))}
        </SheetFrame>
      )}
      <Sheet
        visible={photoError != null}
        onClose={() => setPhotoError(null)}
        icon={<Icon name="camera" />}
        title={PHOTO_ERRORS[lastPhotoError.current]?.title}
        body={PHOTO_ERRORS[lastPhotoError.current]?.body}
        testID="profile-photo-error"
        buttons={
          lastPhotoError.current === 'denied'
            ? [
                {
                  label: 'Open Settings',
                  // In a sheet the confirm button is blue, alone or in a pair (Max, 2026-12-15); with
                  // no variant the first button of a pair would be the dark second button.
                  variant: 'accent',
                  testID: 'profile-photo-settings',
                  onPress: () => {
                    setPhotoError(null);
                    openSettingsThen(() => {});
                  },
                },
                {label: 'Not now', variant: 'text', onPress: () => setPhotoError(null), testID: 'profile-photo-not-now'},
              ]
            : [{label: 'Close', onPress: () => setPhotoError(null), testID: 'profile-photo-close'}]
        }
      />
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1},
  scroll: {flexGrow: 1, alignItems: 'center', paddingBottom: 24, gap: 12},
  column: {gap: 28, alignItems: 'center', paddingBottom: 18},
  // A short phone: a 120 circle, smaller gaps.
  scrollShort: {gap: 8, paddingBottom: 20},
  scrollTight: {paddingBottom: 12},
  columnShort: {gap: 16, paddingBottom: 8},
  sectionShort: {marginTop: 0},
  sectionText: {color: colors.text},
  section: {marginTop: 8},
  circle: {alignItems: 'center', justifyContent: 'center'},
  circleFill: {backgroundColor: colors.surfaceCard, alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  // The chip's edge in the page colour sets it off the ring.
  chip: {position: 'absolute', right: 2, bottom: 2, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center'},
  // The rows run to the screen edges and scroll sideways; the first item lines up with the column.
  // An explicit height: the sideways scroll view must not measure shorter than its items (QA 3, small
  // phone: the colour row was cut at the bottom edge).
  row: {alignSelf: 'stretch', flexGrow: 0, flexShrink: 0, height: ITEM + 4},
  rowContent: {gap: ITEM_GAP, paddingHorizontal: ROW_PAD, alignItems: 'center'},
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
  itemOn: {borderColor: colors.borderEmojiChosen},
  center: {alignItems: 'center', justifyContent: 'center', borderRadius: ITEM / 2},
  dim: {backgroundColor: colors.dimEmoji},
  itemEmoji: {fontSize: 36, lineHeight: 48, textAlign: 'center'},
  pressed: {opacity: 0.7},
  buttons: {gap: 6, flexShrink: 0},
  // Never squeezed below its tap height (44 pt iOS, 48 dp Android), also when it wraps.
  linkWide: {alignSelf: 'stretch', flexShrink: 0, minHeight: IS_IOS ? 44 : 48, paddingVertical: 8},
  footer: {alignItems: 'center', paddingTop: 12},
}));
