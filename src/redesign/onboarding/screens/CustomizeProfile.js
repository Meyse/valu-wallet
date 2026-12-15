// Customize your profile ("I'm new to Valu", Figma "Your ID" a to c, ap-18 to ap-20; Max 2026-12-15).
// After the identity check step: the wallet is made and signed in, under the default name that
// Creating gave it (logic/profileName.js). Here the user sets the shown name, a photo (take or
// choose; the sheet of ap-19 without "Generate with ValuGuru") and the icon and color (ap-21, ap-22,
// ChooseProfileIcon). The look is stored per profile (state/profileLook.js) and shows on the
// Profile tab, in "Select profile" and in "Manage profiles".
// Buttons (DESIGN.md, one filled button per view; the Figma blue and white pair differs): with no
// photo "Choose photo" and the text button "Skip" (go on without a photo; the name and icon are
// kept); with a photo "Continue" and "Change photo". No way back: the wallet is made.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, TopBar} from '../../components/Layout';
import {SheetFrame} from '../../components/Sheet';
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import {AFTER_DISMISS, useAfterDismiss} from '../../components/useAfterDismiss';
import {RIPPLE, pressedStyle, rippleClip} from '../../components/press';
import {ProfileIcon} from '../../accounts/AccountUi';
import {placeholderIcon, validProfileIcon} from '../../accounts/accountList';
import {PROFILE_NAME_MAX} from '../../logic/profileName';
import {ROUTES} from '../../logic/steps';
import {discardPhoto, keepPickedPhoto, saveProfileLook} from '../../state/profileLook';
import {RowTile, WaySheetTitle, sheetStyles} from '../import/ImportWaySheet';
import {pickProfilePhoto} from '../profilePhoto';
import {CenteredTitle, ProfileAvatar, useNoWayBack} from '../profileParts';
import {colors, radius, type} from '../../theme/tokens';
import {openSettingsThen} from '../../cloud/openSettingsThen';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false},
});

const PHOTO_ERRORS = {
  denied: {title: 'Camera access is off', body: 'Turn it on in Settings to take a photo.'},
  noCamera: {title: 'No camera', body: 'This phone has no camera that the app can use. Choose a photo instead.'},
  failed: {title: 'Photo not added', body: 'Something went wrong. Try again.'},
};

export default function CustomizeProfile({navigation, route}) {
  const account = useSelector(state => state.authentication.activeAccount);
  const accountHash = account?.accountHash ?? null;
  const [name, setName] = useState(account?.id ?? '');
  const [icon, setIcon] = useState(null);
  const [photo, setPhoto] = useState(null);
  const photoRef = useRef(null);
  const [focused, setFocused] = useState(false);
  // 'empty' (no name) | 'save' (the look did not save) | null
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const lastPhotoError = useRef(null);
  if (photoError) lastPhotoError.current = photoError;
  const leaving = useRef(false);
  const next = useAfterDismiss();
  useNoWayBack(navigation, leaving);

  // The icon picker gives its choice back in the params (popTo).
  const picked = route?.params?.icon;
  useEffect(() => {
    const valid = validProfileIcon(picked);
    if (valid) setIcon(valid);
  }, [picked]);

  const shownIcon = icon ?? placeholderIcon(accountHash);

  const runPick = async source => {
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

  // The picker is a screen of the system: it opens once the sheet is gone (useAfterDismiss).
  const choose = source => {
    setPhotoSheet(false);
    next.after('photo', () => runPick(source), AFTER_DISMISS);
  };

  const finish = async () => {
    if (busy) return;
    const shownName = name.trim();
    if (shownName.length === 0) {
      setError('empty');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (accountHash) await saveProfileLook(accountHash, {name: shownName, icon, photo: photoRef.current});
    } catch (e) {
      setBusy(false);
      setError('save');
      return;
    }
    leaving.current = true;
    navigation.replace(ROUTES.welcomeDone);
  };

  const openIcons = () => navigation.navigate(ROUTES.profileIcon, {name: name.trim() || account?.id, icon: shownIcon});

  const errorText =
    error === 'empty'
      ? 'Enter a name for your profile.'
      : error === 'save'
        ? 'Your profile was not saved. Try again.'
        : null;

  return (
    <DenseScreen
      topBar={<TopBar />}
      footer={
        <View style={styles.footer}>
          {photo ? (
            <>
              <ValuButton label="Continue" onPress={finish} loading={busy} testID="profile-continue" />
              <TextLink label="Change photo" onPress={() => setPhotoSheet(true)} testID="profile-change-photo" />
            </>
          ) : (
            <>
              <ValuButton label="Choose photo" onPress={() => setPhotoSheet(true)} disabled={busy} testID="profile-choose-photo" />
              <TextLink label="Skip" onPress={finish} testID="profile-skip" />
            </>
          )}
        </View>
      }>
      <View style={styles.content}>
        <CenteredTitle>Customize your profile</CenteredTitle>
        <View style={styles.avatar}>
          <ProfileAvatar photo={photo} />
        </View>
        <View style={styles.group}>
          <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.label]}>
            Profile name
          </Text>
          <View style={[styles.field, focused && styles.focused, error === 'empty' && styles.error]}>
            <TextInput
              value={name}
              onChangeText={text => {
                setName(text);
                if (error === 'empty') setError(null);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              maxLength={PROFILE_NAME_MAX}
              placeholder="For example, Alex"
              placeholderTextColor={colors.textPlaceholder}
              autoCapitalize="words"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              accessibilityLabel="Profile name"
              style={[type.bodyLarge, styles.input]}
              testID="profile-name-input"
              {...NO_AUTOFILL}
            />
          </View>
          <ErrorText reveal>{errorText}</ErrorText>
        </View>
        <Pressable
          onPress={openIcons}
          accessibilityRole="button"
          accessibilityLabel="Icon and color"
          accessibilityHint="Opens the icon and color choice."
          android_ripple={RIPPLE}
          testID="profile-icon-row"
          style={({pressed}) => [rippleClip, styles.row, pressedStyle(pressed, styles.pressed)]}>
          <ProfileIcon icon={shownIcon} size={40} />
          <Text style={[type.label, styles.rowText]}>Icon and color</Text>
          <Icon name="chevronRightSmall" />
        </Pressable>
      </View>
      <SheetFrame
        visible={photoSheet}
        onClose={() => setPhotoSheet(false)}
        onDismiss={() => next.dismissed('photo')}
        grabber
        cardStyle={sheetStyles.card}
        testID="profile-photo-sheet">
        <WaySheetTitle>Add a photo</WaySheetTitle>
        <RowTile icon="camera28" title="Take photo" body="Use the camera" onPress={() => choose('camera')} testID="profile-photo-camera" />
        <RowTile icon="photo28" title="Choose photo" body="From your photos" onPress={() => choose('library')} testID="profile-photo-library" />
      </SheetFrame>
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
    </DenseScreen>
  );
}

const styles = StyleSheet.create({
  content: {gap: 24},
  avatar: {alignItems: 'center', paddingVertical: 8},
  group: {gap: 8},
  label: {color: colors.text},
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
  focused: {borderColor: colors.accent},
  error: {borderColor: colors.error},
  input: {color: colors.text, padding: 0},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rowText: {flex: 1, color: colors.text},
  pressed: {opacity: 0.7},
  footer: {gap: 6},
});
