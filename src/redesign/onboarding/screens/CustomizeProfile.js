// Customize your profile ("I'm new to Valu", Figma "Your ID" a to c, ap-18 to ap-20; Max 2026-12-15).
// After the identity check step: the wallet is made and signed in, under the default name that
// Creating gave it (logic/profileName.js). Here the user sets the name, a photo (take or choose; the
// sheet of ap-19 without "Generate with ValuGuru") and the icon and color (ap-21, ap-22,
// ChooseProfileIcon). The free ValuID is made from the name (credentials/freeValuId.js,
// freeIdLabel: "Bob Stones" -> bob_stones_4821.valuid@): the full ID with its four digits shows
// live under the field (Max: the exact ID the user registers). The digits stay while the user
// types; new ones only after a refusal. Continue claims the ID (a refusal shows at the field) and
// goes on while the chain registers it; Continue is off while no ID can be made from the name.
// Skip goes on with no ID. Both keep the name, photo and icon (state/profileLook.js), which show on
// the Profile tab, in "Select profile" and in "Manage profiles".
// Buttons (DESIGN.md, one filled button per view; Figma has "Choose photo" blue and "Skip" white):
// "Continue" is the filled button, "Skip" the text button, and the photo has its own text button
// under the picture. No way back: the wallet is made.
import React, {useEffect, useRef, useState} from 'react';
import {Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector, useStore} from 'react-redux';
import {captureSessionScope} from '../../../actions/actions/updates/sessionRequests';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, TopBar, useRevealOnFocus} from '../../components/Layout';
import {SheetFrame} from '../../components/Sheet';
import Sheet from '../../components/Sheet';
import Icon from '../../components/Icon';
import {AFTER_DISMISS, useAfterDismiss} from '../../components/useAfterDismiss';
import {RIPPLE, pressedStyle, rippleClip} from '../../components/press';
import {ProfileIcon} from '../../accounts/AccountUi';
import {placeholderIcon, validProfileIcon} from '../../accounts/accountList';
import {PROFILE_NAME_MAX} from '../../logic/profileName';
import {ID_NAME_HINT, ID_REFUSALS, checkFreeId, claimFreeValuId, freeIdFqn, freeIdLabel, randomIdDigits} from '../../credentials/freeValuId';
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

// Room under the name field for the free ID preview ("Your free ID" and the ID on up to two lines):
// with the keyboard open the screen scrolls so the preview shows too, when it fits (Android QA
// 2026-12-15, a 360 x 640 dp phone).
const ID_PREVIEW_ROOM = 72;

const PHOTO_ERRORS = {
  denied: {title: 'Camera access is off', body: 'Turn it on in Settings to take a photo.'},
  noCamera: {title: 'No camera', body: 'This phone has no camera that the app can use. Choose a photo instead.'},
  failed: {title: 'Photo not added', body: 'Something went wrong. Try again.'},
};

export default function CustomizeProfile({navigation, route}) {
  const account = useSelector(state => state.authentication.activeAccount);
  const store = useStore();
  const accountHash = account?.accountHash ?? null;
  const [name, setName] = useState(account?.id ?? '');
  // The four digits of the free ID (secure random, 1000 to 9999), shown before the claim; new ones
  // only after a refusal.
  const [digits, setDigits] = useState(null);
  const alive = useRef(true);
  const reroll = () =>
    randomIdDigits()
      .then(d => alive.current && setDigits(d))
      .catch(() => {});
  useEffect(() => {
    alive.current = true;
    reroll();
    return () => {
      alive.current = false;
    };
  }, []);
  // A plain text from freeValuId.js (ID_REFUSALS), at the field.
  const [idError, setIdError] = useState(null);
  // The ID claimed by this screen: a second Continue (after a failed save) does not claim again.
  const claimed = useRef(null);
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
  const revealPreview = useRevealOnFocus(ID_PREVIEW_ROOM);

  // The icon picker gives its choice back in the params (popTo).
  const picked = route?.params?.icon;
  useEffect(() => {
    const valid = validProfileIcon(picked);
    if (valid) setIcon(valid);
  }, [picked]);

  const shownIcon = icon ?? placeholderIcon(accountHash);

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

  // The picker is a screen of the system: it opens once the sheet is gone (useAfterDismiss).
  const choose = source => {
    setPhotoSheet(false);
    next.after('photo', () => runPick(source), AFTER_DISMISS);
  };

  // withId: Continue (claim the free ID first); Skip goes on with no ID. An ID that this screen
  // claimed already is kept by both (a save that failed after the claim never drops it, and never
  // claims a second one).
  const finish = async ({withId}) => {
    if (busy) return;
    const shownName = name.trim();
    if (shownName.length === 0) {
      setError('empty');
      return;
    }
    // The profile this screen is for: the claim and the save belong to it, or nothing happens.
    const scope = captureSessionScope(store.getState());
    if (!accountHash || scope.accountHash !== accountHash) return;
    setError(null);
    setIdError(null);
    setBusy(true);
    await copying.current.catch(() => {});
    let valuId = claimed.current ? {...claimed.current, status: 'registering'} : null;
    if (withId && !claimed.current) {
      const label = freeIdLabel(shownName, digits);
      if (!label) {
        setBusy(false);
        return;
      }
      try {
        await checkFreeId(label);
        claimed.current = await claimFreeValuId(label, {getState: store.getState, sessionScope: scope});
        valuId = {...claimed.current, status: 'registering'};
      } catch (e) {
        setBusy(false);
        if (e?.code === 'SESSION_CHANGED') return;
        // A refused name: new digits too (the same name can be free with other digits).
        if (e?.refusal === 'unavailable') reroll();
        setIdError(ID_REFUSALS[e?.refusal] ?? ID_REFUSALS.failed);
        return;
      }
    }
    try {
      await saveProfileLook(scope.accountHash, {name: shownName, icon, photo: photoRef.current, valuId});
    } catch (e) {
      setBusy(false);
      setError('save');
      return;
    }
    leaving.current = true;
    navigation.replace(ROUTES.welcomeDone);
  };

  const openIcons = () => !busy && navigation.navigate(ROUTES.profileIcon, {name: name.trim() || account?.id, icon: shownIcon});
  // After a claim the ID is fixed (the name field too): the claimed ID shows.
  const done = claimed.current;
  const label = done?.label ?? freeIdLabel(name, digits);
  const fullId = done?.fqn ?? (label ? freeIdFqn(label) : null);
  // A name with no letter or number: no ID (Skip still goes on).
  const noId = name.trim().length > 0 && digits != null && !label;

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
          <ValuButton label="Continue" onPress={() => finish({withId: true})} loading={busy} disabled={!label} testID="profile-continue" />
          <TextLink label="Skip" onPress={() => finish({withId: false})} testID="profile-skip" />
        </View>
      }>
      <View style={styles.content}>
        <CenteredTitle>Customize your profile</CenteredTitle>
        <View style={styles.avatar}>
          <ProfileAvatar photo={photo} />
          <TextLink
            label={photo ? 'Change photo' : 'Add photo'}
            onPress={() => !busy && setPhotoSheet(true)}
            testID={photo ? 'profile-change-photo' : 'profile-choose-photo'}
          />
        </View>
        <View style={styles.group}>
          <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.label]}>
            Your name
          </Text>
          <View style={[styles.field, focused && styles.focused, error === 'empty' && styles.error]}>
            <TextInput
              value={name}
              editable={!busy && !done}
              onChangeText={text => {
                setName(text);
                if (error === 'empty') setError(null);
                setIdError(null);
              }}
              onFocus={() => {
                setFocused(true);
                revealPreview();
              }}
              onBlur={() => setFocused(false)}
              maxLength={PROFILE_NAME_MAX}
              placeholder="For example, Alex"
              placeholderTextColor={colors.textPlaceholder}
              autoCapitalize="words"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              accessibilityLabel="Your name"
              style={[type.bodyLarge, styles.input]}
              testID="profile-name-input"
              {...NO_AUTOFILL}
            />
          </View>
          <ErrorText reveal>{idError ?? errorText}</ErrorText>
          {noId ? (
            <Text style={[type.body, styles.idLabel]} testID="profile-free-id-hint">
              {ID_NAME_HINT}
            </Text>
          ) : null}
          {fullId ? (
            <View style={styles.idBox} testID="profile-free-id">
              <Text style={[type.body, styles.idLabel]}>Your free ID</Text>
              <Text style={[type.label, styles.idText]} testID="profile-free-id-text">
                {fullId}
              </Text>
            </View>
          ) : null}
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
  avatar: {alignItems: 'center', paddingTop: 8, gap: 4},
  idBox: {gap: 4, paddingHorizontal: 4},
  idLabel: {color: colors.textSecondary},
  idText: {color: colors.text},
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
