// Edit profile (Max 2026-12-17, spec "Edit profile, option A"): the photo, the profile name, the
// icon and its colour, after sign-up. Opened from the Profile tab (a tap on the photo, the "Edit
// profile" row). It replaces the Profile name page (RenameProfile.js).
// iOS: a full-height system sheet (credentials/SheetScreen.js) with Cancel and Done in the system
// navigation bar (iOS 26 and later; earlier iOS: the drawn top row with the close mark and Done).
// Android: a full-screen page of the Home stack (DESIGN.md, Platform: Android): the back arrow in
// its soft 40 dp circle, the title next to it on the left, and Save at the right.
// Order: the photo with Add photo / Change photo, Name, Icon, Color (the rows of Customize your
// profile), and the Valu ID, read only (left out when the profile has none).
// Done / Save is off until something changes, and while the name is empty or taken. Cancel, Back or
// a swipe down with changes asks "Discard changes?" (native alert). A rename changes only the shown
// name; the stored account id stays (accounts/profileRename.js saveProfileEdit).
// Photo: Take photo / Choose photo (onboarding/profilePhoto.js), then the round crop step, then Set.
// Remove photo goes back to the letter placeholder (AccountUi.js ProfilePhoto).
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActionSheetIOS, Alert, Keyboard, Platform, ScrollView, View} from 'react-native';
import {usePreventRemove} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../components/Text';
import {TextLink} from '../components/ValuButton';
import {BACK_LEFT_ANDROID, BackButton, ErrorText, HeaderButton, useTopBarTop} from '../components/Layout';
import {SheetFrame} from '../components/Sheet';
import {holdNoWindowPan} from '../components/windowPan';
import {AFTER_DISMISS, useAfterDismiss} from '../components/useAfterDismiss';
import SheetScreen from '../credentials/SheetScreen';
import {PROFILE_NAME_MAX} from '../logic/profileName';
import {discardPhoto, keepPickedPhoto, useProfileLooks} from '../state/profileLook';
import {IconColorRows} from '../onboarding/screens/CustomizeProfile';
import {RowTile, WaySheetTitle, useSheetStyles} from '../onboarding/import/ImportWaySheet';
import {cleanCrop, cropProfilePhoto, pickProfilePhoto} from '../onboarding/profilePhoto';
import {openSettingsThen} from '../cloud/openSettingsThen';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {ProfileIcon, ProfilePhoto} from './AccountUi';
import {placeholderIcon, profileShown, profileValuId, validProfileIcon} from './accountList';
import {EDIT_COPY, askDiscard, editState, nameFooter, photoActions, revealOffset} from './profileEdit';
import {saveProfileEdit} from './profileRename';

const IS_IOS = Platform.OS === 'ios';
const PHOTO = 112;
const CHIP = 40;

// No autofill suggestion in the Name field. Android keeps the normal text keyboard (automatic
// capitals and suggestions): a name field without capitals is worse than a possible email
// suggestion (Max's orchestrator, 2026-12-18; the visible-password variation was removed).
const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false},
});
// Room kept between the helper line under the Name field and the keyboard.
const KEYBOARD_ROOM = 16;

const PHOTO_ERRORS = {
  denied: {title: 'Camera access is off', body: 'Turn it on in Settings to take a photo.'},
  noCamera: {title: 'No camera', body: 'This phone has no camera that the app can use. Choose a photo instead.'},
  failed: {title: 'Photo not added', body: 'Something went wrong. Try again.'},
};

// The photo (or the letter) with the icon chip, and Add photo / Change photo under it. Both open
// the photo actions.
function PhotoHead({photo, name, icon, onPress}) {
  const styles = useStyles();
  const label = photo ? EDIT_COPY.changePhoto : EDIT_COPY.addPhoto;
  return (
    <View style={styles.head}>
      <View style={styles.photoBox}>
        <ProfilePhoto size={PHOTO} uri={photo} name={name} />
        <View pointerEvents="none" style={styles.chip} testID="edit-profile-chip">
          <ProfileIcon icon={icon} size={CHIP - 6} />
        </View>
      </View>
      <TextLink label={label} onPress={onPress} testID="edit-profile-photo" />
    </View>
  );
}

// iOS: the inset grouped row (system pattern, as Settings > General > About > Name): the field
// with the clear button; the section header above, the footer under it.
function NameRowIos({value, onChangeText, onSubmit, onFocus, footer, invalid}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.sectionLabel]}>
        {EDIT_COPY.nameLabelIos}
      </Text>
      <View style={[styles.insetRow, invalid && styles.insetRowError]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={onFocus}
          maxLength={Math.max(PROFILE_NAME_MAX, value.length)}
          placeholder={EDIT_COPY.placeholderIos}
          placeholderTextColor={colors.textPlaceholderInset}
          clearButtonMode="while-editing"
          autoCapitalize="sentences"
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={onSubmit}
          selectionColor={colors.accent}
          accessibilityLabel={EDIT_COPY.nameLabelIos}
          accessibilityHint={footer.error ?? footer.help ?? undefined}
          style={[type.bodyLarge, styles.input]}
          testID="edit-profile-name"
          {...NO_AUTOFILL}
        />
      </View>
      {footer.error ? (
        <ErrorText style={styles.footerText}>{footer.error}</ErrorText>
      ) : (
        <Text style={[type.bodySmall, styles.footer, styles.footerText]} testID="edit-profile-name-help">
          {footer.help}
        </Text>
      )}
    </View>
  );
}

// Android: the app's own field (the field of the old name step, RenameProfile.js styles.field;
// onboarding/fieldCard.js fieldStyles): the label above, blue edge when focused, red with an error;
// the help text or the error under it, the count at the right.
function NameFieldAndroid({value, onChangeText, onSubmit, onFocus, footer, invalid}) {
  const colors = useColors();
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.group}>
      <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.label]}>
        {EDIT_COPY.nameLabelAndroid}
      </Text>
      <View style={[styles.field, focused && styles.fieldFocused, invalid && styles.fieldError]}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => setFocused(false)}
          maxLength={Math.max(PROFILE_NAME_MAX, value.length)}
          placeholder={EDIT_COPY.placeholderAndroid}
          placeholderTextColor={colors.textPlaceholder}
          autoCapitalize="sentences"
          returnKeyType="done"
          submitBehavior="blurAndSubmit"
          onSubmitEditing={onSubmit}
          selectionColor={colors.accent}
          cursorColor={colors.accent}
          accessibilityLabel={EDIT_COPY.nameLabelAndroid}
          style={[type.bodyLarge, styles.input]}
          testID="edit-profile-name"
          {...NO_AUTOFILL}
        />
      </View>
      <View style={styles.underField}>
        <View style={styles.flex}>
          {footer.error ? (
            <ErrorText>{footer.error}</ErrorText>
          ) : (
            <Text style={[type.bodySmall, styles.footer]} testID="edit-profile-name-help">
              {footer.help}
            </Text>
          )}
        </View>
        <Text style={[type.bodySmall, styles.footer]} accessibilityLabel={`${footer.count.replace('/', ' of ')} characters`} testID="edit-profile-name-count">
          {footer.count}
        </Text>
      </View>
    </View>
  );
}

function ValuIdBlock({valuId}) {
  const styles = useStyles();
  if (!valuId) return null;
  return (
    <View style={styles.group} testID="edit-profile-valu-id">
      <Text style={[type.labelSmall, IS_IOS ? styles.sectionLabel : styles.label]} accessibilityRole="header">
        {EDIT_COPY.valuIdLabel}
      </Text>
      <View style={[IS_IOS ? styles.insetRow : styles.readOnly]} accessible accessibilityLabel={`${EDIT_COPY.valuIdLabel} ${valuId}`}>
        <Text style={[type.bodyLarge, styles.readOnlyText]} numberOfLines={2}>
          {valuId}
        </Text>
      </View>
      <Text style={[type.bodySmall, styles.footer, IS_IOS && styles.footerText]}>{EDIT_COPY.valuIdNote}</Text>
    </View>
  );
}

export default function EditProfile({navigation}) {
  const sheetStyles = useSheetStyles();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const barTop = useTopBarTop();
  const openHash = useSelector(state => state.authentication.activeAccount?.accountHash ?? null);
  const stored = useObjectSelector(state => state.authentication.accounts);
  const accounts = useMemo(() => stored ?? [], [stored]);
  const looks = useProfileLooks(accounts.map(a => a.accountHash));
  const record = accounts.find(a => a.accountHash === openHash);
  const names = useMemo(
    () => accounts.map(a => ({hash: a.accountHash, name: profileShown(a, looks[a.accountHash]).name})),
    [accounts, looks],
  );
  const shown = profileShown(record ?? {accountHash: openHash}, looks[openHash]);
  const current = names.find(n => n.hash === openHash)?.name ?? '';
  const others = names.filter(n => n.hash !== openHash).map(n => n.name);
  const valuId = shown.valuId?.fqn ?? profileValuId(record);

  // The saved look: the page's choices are compared with it.
  const first = {icon: validProfileIcon(looks[openHash]?.icon) ?? placeholderIcon(openHash), photo: shown.photo};

  const [value, setValue] = useState(null);
  const [emoji, setEmoji] = useState(null);
  const [color, setColor] = useState(null);
  // undefined: the photo the page opened with; null: removed; a URI: a new pick (a copy, not saved).
  const [photoChoice, setChoiceState] = useState(undefined);
  // The latest choice, also between renders: a save that waited for a photo copy reads it.
  const choiceRef = useRef(undefined);
  const setPhotoChoice = next => {
    choiceRef.current = next;
    setChoiceState(next);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [photoSheet, setPhotoSheet] = useState(false);
  const leaving = useRef(false);
  // The save ran to its end: the chosen photo is the profile's now, never discarded.
  const saved = useRef(false);
  const busyRef = useRef(false);
  const next = useAfterDismiss();

  // The keyboard (QA 2026-12-17, 360 x 640 and iPhone): the Name field AND its helper, counter and
  // error line stay above it, and nothing else scrolls (the photo stayed under the title bar).
  // Android: the window does not pan (as DenseScreen, Layout.js); the page ends at the keyboard top,
  // so the scroll area shrinks. iOS: a bottom content inset of the keyboard's height; the sheet's
  // automatic adjustment scrolled the photo under the title.
  const scrollRef = useRef(null);
  const groupRef = useRef(null);
  const offset = useRef(0);
  const keyboardTop = useRef(0);
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const release = IS_IOS ? null : holdNoWindowPan();
    const subs = [
      Keyboard.addListener(IS_IOS ? 'keyboardWillShow' : 'keyboardDidShow', e => {
        keyboardTop.current = e.endCoordinates?.screenY ?? 0;
        setKeyboard(Math.max(0, e.endCoordinates?.height ?? 0));
      }),
      Keyboard.addListener(IS_IOS ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0)),
    ];
    return () => {
      subs.forEach(sub => sub.remove());
      release?.();
    };
  }, []);
  // Android: from the layout the scroll area reports (its height after the page shrank for the
  // keyboard) and the group's own place in the content. No window measuring and no
  // Keyboard.isVisible(): the old UI's activateKeyboardListener removes React Native's own keyboard
  // listeners, so isVisible() is always false there and the round 1 reveal never ran (QA 360 x 640,
  // 2026-12-18). The same way DenseScreen (Layout.js) scrolls to a field.
  const viewport = useRef(0);
  const groupBox = useRef({y: 0, height: 0});
  const keyboardNow = useRef(0);
  keyboardNow.current = keyboard;
  const revealAndroid = () => {
    const scroll = scrollRef.current;
    if (!scroll || !(keyboardNow.current > 0)) return;
    // The scroll area's own height is what counts; the keyboard top from the keyboard event also
    // limits it, should the page not have shrunk yet.
    scroll.measureInWindow((x, sy) => {
      const above = keyboardTop.current - sy;
      const to = revealOffset({
        groupBottom: groupBox.current.y + groupBox.current.height,
        offset: offset.current,
        viewport: above > 0 ? Math.min(viewport.current, above) : viewport.current,
        room: KEYBOARD_ROOM,
      });
      if (viewport.current > 0 && groupBox.current.height > 0 && to != null) scroll.scrollTo({y: to, animated: true});
    });
  };
  // Scrolls only as far as the group's end needs; nothing moves when it is in view already.
  const revealTimer = useRef(null);
  const revealName = () => {
    clearTimeout(revealTimer.current);
    revealTimer.current = setTimeout(() => {
      if (!IS_IOS) {
        revealAndroid();
        return;
      }
      const scroll = scrollRef.current;
      const group = groupRef.current;
      if (!scroll || !group || !Keyboard.isVisible?.()) return;
      group.measureInWindow((gx, gy, gw, gh) => {
        scroll.measureInWindow((sx, sy, sw, sh) => {
          const limit = keyboardTop.current;
          if (!(limit > 0)) return;
          const over = gy + gh + KEYBOARD_ROOM - limit;
          if (over > 1) scroll.scrollTo({y: offset.current + over, animated: true});
        });
      });
    }, 120);
  };
  useEffect(() => () => clearTimeout(revealTimer.current), []);

  const raw = value ?? current;
  const icon = {emoji: emoji ?? first.icon.emoji, color: color ?? first.icon.color};
  const photo = photoChoice === undefined ? first.photo : photoChoice;
  const state = editState({value, current, others, start: first, now: {icon, photo}, busy, error: error === 'failed' ? null : error});
  const footer = nameFooter({ios: IS_IOS, raw, nameError: state.nameError});
  const shownLetterName = raw.trim() || current;

  // A pick that was not saved (Cancel, Discard, Back): its copy goes when the page goes.
  const startPhoto = useRef(first.photo);
  const pending = useRef(null);
  pending.current = photoChoice && photoChoice !== startPhoto.current ? photoChoice : null;
  useEffect(
    () => () => {
      if (!saved.current && pending.current) discardPhoto(pending.current);
    },
    [],
  );

  // Cancel, Back, a swipe down: with changes, ask first (as iOS Contacts). While a save runs the
  // page stays: it leaves once the save has ended.
  usePreventRemove((state.dirty || busy) && !leaving.current, ({data}) => {
    if (busyRef.current) return;
    if (leaving.current) {
      navigation.dispatch(data.action);
      return;
    }
    askDiscard(Alert.alert, () => {
      leaving.current = true;
      navigation.dispatch(data.action);
    });
  });

  const close = () => navigation.goBack();

  const changeName = text => {
    setValue(text);
    setError(null);
  };

  // The copy of a picked photo that runs now: a save waits for it.
  const copying = useRef(Promise.resolve());
  const pick = async source => {
    const picked = await pickProfilePhoto(source);
    if (picked.error) return showPhotoError(picked.error);
    if (!picked.uri) return;
    const cropped = await cropProfilePhoto(picked.uri);
    // The picker's copy (in the cache folder) is not needed after the crop.
    cleanCrop(picked.uri);
    if (cropped.cancelled) return;
    if (cropped.error || !cropped.uri) return showPhotoError('failed');
    try {
      const kept = await keepPickedPhoto(openHash, cropped.uri);
      const before = pending.current;
      setPhotoChoice(kept);
      if (before) discardPhoto(before);
    } catch (e) {
      showPhotoError('failed');
    } finally {
      cleanCrop(cropped.uri);
    }
  };
  const runAction = key => {
    if (key === 'remove') {
      const before = pending.current;
      setPhotoChoice(null);
      if (before) discardPhoto(before);
      return;
    }
    copying.current = pick(key);
  };

  const showPhotoError = kind => {
    const copy = PHOTO_ERRORS[kind] ?? PHOTO_ERRORS.failed;
    Alert.alert(
      copy.title,
      copy.body,
      kind === 'denied'
        ? [
            {text: 'Not now', style: 'cancel'},
            {text: 'Open Settings', onPress: () => openSettingsThen(() => {})},
          ]
        : [{text: 'OK'}],
    );
  };

  // iOS: the system action sheet (Remove photo in red). Android: the Material 3 bottom sheet; the
  // picker is a system screen and opens once the sheet is gone.
  const actions = photoActions(!!photo);
  const openPhotoActions = () => {
    if (busy) return;
    if (IS_IOS) {
      const removeIndex = actions.findIndex(a => a.key === 'remove');
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...actions.map(a => a.title), EDIT_COPY.cancel],
          cancelButtonIndex: actions.length,
          destructiveButtonIndex: removeIndex >= 0 ? removeIndex : undefined,
        },
        index => {
          const action = actions[index];
          if (action) runAction(action.key);
        },
      );
      return;
    }
    setPhotoSheet(true);
  };
  const chooseAndroid = key => {
    setPhotoSheet(false);
    next.after('photo', () => runAction(key), AFTER_DISMISS);
  };

  const save = async () => {
    if (!state.canSave || leaving.current || busyRef.current || !openHash) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    await copying.current.catch(() => {});
    // The photo chosen last (a copy that ended while the save waited).
    const photoNow = choiceRef.current === undefined ? first.photo : choiceRef.current;
    try {
      const iconChanged = icon.emoji !== first.icon.emoji || icon.color !== first.icon.color;
      const photoChanged = (photoNow ?? null) !== (first.photo ?? null);
      const done = await saveProfileEdit(openHash, raw, {
        ...(iconChanged ? {icon} : null),
        ...(photoChanged ? {photo: photoNow ?? null} : null),
      });
      if (done.status === 'valid' || done.status === 'same') {
        saved.current = true;
        leaving.current = true;
        busyRef.current = false;
        navigation.goBack();
        return;
      }
      setError(done.status === 'duplicate' || done.status === 'tooLong' ? done.status : 'failed');
    } catch (e) {
      setError('failed');
    } finally {
      if (!leaving.current) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  // The helper becomes the error (and the counter changes) while the keyboard is open.
  const footerKey = footer.error ?? footer.help;
  useEffect(() => {
    if (keyboard > 0) revealName();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revealName reads refs only; run on the keyboard and the helper line.
  }, [keyboard, footerKey]);

  const invalid = state.nameError != null && (state.nameError !== 'empty' || !IS_IOS);
  const content = (
    <>
      <PhotoHead photo={photo} name={shownLetterName} icon={icon} onPress={openPhotoActions} />
      <View
        ref={groupRef}
        collapsable={false}
        onLayout={
          IS_IOS
            ? undefined
            : e => {
                groupBox.current = {y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height};
                revealName();
              }
        }>
        {IS_IOS ? (
          <NameRowIos value={raw} onChangeText={changeName} onSubmit={save} onFocus={revealName} footer={footer} invalid={invalid} />
        ) : (
          <NameFieldAndroid value={raw} onChangeText={changeName} onSubmit={save} onFocus={revealName} footer={footer} invalid={invalid} />
        )}
      </View>
      <View style={styles.rows}>
        <IconColorRows emoji={icon.emoji} color={icon.color} onEmoji={setEmoji} onColor={setColor} headingStyle={styles.rowHeading} />
      </View>
      <ValuIdBlock valuId={valuId} />
      <ErrorText reveal>{error === 'failed' ? EDIT_COPY.failed : null}</ErrorText>
    </>
  );

  const photoSheetView = IS_IOS ? null : (
    <SheetFrame
      visible={photoSheet}
      onClose={() => setPhotoSheet(false)}
      onDismiss={() => next.dismissed('photo')}
      grabber
      cardStyle={sheetStyles.card}
      testID="edit-profile-photo-sheet">
      <WaySheetTitle>{EDIT_COPY.photoSheet}</WaySheetTitle>
      {actions.map(a => (
        <RowTile key={a.key} icon={a.icon} title={a.title} body={a.body} danger={a.danger} onPress={() => chooseAndroid(a.key)} testID={`edit-profile-photo-${a.key}`} />
      ))}
    </SheetFrame>
  );

  if (IS_IOS) {
    return (
      <SheetScreen
        title={EDIT_COPY.title}
        onClose={close}
        cancelLabel={EDIT_COPY.cancel}
        confirm={{label: EDIT_COPY.done, onPress: save, disabled: !state.canSave, loading: busy, testID: 'edit-profile-done'}}
        scrollProps={{
          ref: scrollRef,
          onScroll: e => {
            offset.current = e.nativeEvent.contentOffset.y;
          },
          scrollEventThrottle: 16,
          keyboardShouldPersistTaps: 'handled',
          contentInset: {bottom: keyboard},
          scrollIndicatorInsets: {bottom: keyboard},
        }}
        testID="edit-profile">
        {content}
      </SheetScreen>
    );
  }

  return (
    <View style={[styles.page, keyboard > 0 && {paddingBottom: keyboard + insets.bottom}]} testID="edit-profile">
      <View style={[styles.topRow, {paddingTop: barTop}]}>
        <BackButton onPress={close} icon="back" label="Back" testID="edit-profile-back" />
        <Text style={[type.titlePage, styles.title]} accessibilityRole="header" numberOfLines={1} ellipsizeMode="tail">
          {EDIT_COPY.title}
        </Text>
        <HeaderButton label={EDIT_COPY.save} onPress={save} disabled={!state.canSave} testID="edit-profile-save" />
      </View>
      <ScrollView
        ref={scrollRef}
        onScroll={e => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
        // The page shrank for the keyboard (or grew back): show the Name group above it.
        onLayout={e => {
          viewport.current = e.nativeEvent.layout.height;
          if (keyboardNow.current > 0) revealName();
        }}
        scrollEventThrottle={16}
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.pageContent, {paddingBottom: Math.max(insets.bottom, 16) + 24}]}>
        {content}
      </ScrollView>
      {photoSheetView}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  page: {flex: 1, backgroundColor: colors.surface},
  // DESIGN.md, Full-screen page: the circle's left edge at 20, the title next to it, Save at the
  // right.
  topRow: {flexDirection: 'row', alignItems: 'center', paddingLeft: BACK_LEFT_ANDROID, paddingRight: 8, gap: 4, minHeight: 48},
  title: {flex: 1, color: colors.text, marginLeft: 8},
  pageContent: {paddingHorizontal: 20, paddingTop: 16, gap: 24},
  head: {alignItems: 'center', gap: 4},
  photoBox: {width: PHOTO, height: PHOTO},
  // The chip's edge in the page colour sets it off the photo.
  chip: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: CHIP,
    height: CHIP,
    borderRadius: CHIP / 2,
    backgroundColor: IS_IOS ? colors.sheetTall : colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  group: {gap: 8},
  sectionLabel: {color: colors.textSecondary, paddingHorizontal: 16},
  label: {color: colors.text},
  // iOS inset grouped row on the sheet (#1F1F1F): one step lighter, radius as a card row.
  insetRow: {minHeight: 52, justifyContent: 'center', paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.fillInset},
  insetRowError: {borderWidth: 1, borderColor: colors.error},
  footer: {color: colors.textSecondary},
  footerText: {paddingHorizontal: 16},
  // Android: the field of the old name step (RenameProfile.js styles.field).
  field: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    // A field needs an edge of 3:1 (accessibility rule 2).
    borderColor: colors.borderField,
  },
  fieldFocused: {borderColor: colors.accent},
  fieldError: {borderColor: colors.error},
  input: {color: colors.text, paddingVertical: 12, paddingHorizontal: 0},
  underField: {flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 4},
  // The Icon and Color rows run to the screen edges (their own 20 at both ends).
  rows: {marginHorizontal: -20, gap: 12},
  rowHeading: {paddingHorizontal: 20},
  readOnly: {minHeight: 52, justifyContent: 'center', paddingHorizontal: 20, borderRadius: radius.field, backgroundColor: colors.fillSubtle},
  readOnlyText: {color: colors.text, paddingVertical: 8},
}));
