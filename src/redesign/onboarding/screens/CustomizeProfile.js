// Customize your profile ("I'm new to Valu"; Figma B1 2224:10888, B2 10928, B3 10909; Max's review
// 2026-12-15). After the identity check step: the wallet is made and signed in, under the name of
// its Valu ID in readable form (Creating, logic/profileName.js). The Valu ID is not the profile
// name: the profile name (an edit control, "Edit name") shows first, the Valu ID under it, read-only,
// with "Registering" until the chain has it (state/valuIdClaim.js claims it in the background). A
// refused claim shows here, with "Choose another Valu ID" (Create your Valu ID in retry mode).
// Then the photo: "Choose photo" opens the platform's photo sheet (iOS: the system action sheet;
// Android: the Material 3 bottom sheet) with Take photo and Choose photo (Figma's "Generate with
// ValuGuru" is left out). With a photo the buttons are "Continue" and "Change photo". "Continue" and
// "Skip" (no photo) open the icon and colour step (ChooseProfileIcon, Figma B4, B5), which ends with
// Welcome to ValuMe. DESIGN.md, one filled button per view: Figma's blue "Choose photo" and
// "Continue" are the white filled button here, "Skip" and "Change photo" the text button.
// No way back: the wallet is made.
import React, {useEffect, useRef, useState} from 'react';
import {ActionSheetIOS, Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import Svg, {Path} from 'react-native-svg';
import {TEXT_FIELD_LABEL, Text, TextInput} from '../../components/Text';
import ValuButton, {TextLink} from '../../components/ValuButton';
import {DenseScreen, ErrorText, TopBar, useRevealOnFocus} from '../../components/Layout';
import Sheet, {SheetFrame} from '../../components/Sheet';
import Icon from '../../components/Icon';
import {AFTER_DISMISS, useAfterDismiss} from '../../components/useAfterDismiss';
import {RIPPLE, pressedStyle, rippleClip} from '../../components/press';
import {useShownProfile} from '../../accounts/AccountUi';
import {PROFILE_NAME_MAX} from '../../logic/profileName';
import {ID_REFUSALS} from '../../credentials/freeValuId';
import {ROUTES} from '../../logic/steps';
import {discardPhoto, keepPickedPhoto, saveProfileLook, useProfileLook} from '../../state/profileLook';
import {RowTile, WaySheetTitle, sheetStyles} from '../import/ImportWaySheet';
import {pickProfilePhoto} from '../profilePhoto';
import {CenteredTitle, ProfileAvatar, ValuIdLine, useNoWayBack} from '../profileParts';
import {colors, radius, type} from '../../theme/tokens';
import {openSettingsThen} from '../../cloud/openSettingsThen';

const IS_IOS = Platform.OS === 'ios';

const NO_AUTOFILL = Platform.select({
  ios: {textContentType: 'none', autoCorrect: false},
  default: {autoComplete: 'off', importantForAutofill: 'no', autoCorrect: false},
});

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

function Pencil() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path
        d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"
        stroke={colors.text}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// Inside the DenseScreen: while the name is edited, the status line under it ("Registering") shows
// above the button too (iOS QA: its bottom was cut under Choose photo).
function NameReveal({extra, active}) {
  const reveal = useRevealOnFocus(extra);
  useEffect(() => {
    if (active) reveal();
  }, [active, reveal]);
  return null;
}

export default function CustomizeProfile({navigation}) {
  const account = useSelector(state => state.authentication.activeAccount);
  const accountHash = account?.accountHash ?? null;
  const shown = useShownProfile();
  const look = useProfileLook(accountHash);
  // The profile name: the look's name, else the stored one (the ID name in readable form).
  const [name, setName] = useState(shown.name || account?.id || '');
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const field = useRef(null);
  const [photo, setPhoto] = useState(null);
  const photoRef = useRef(null);
  // 'save' (the look did not save) | null
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [under, setUnder] = useState(0);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [photoError, setPhotoError] = useState(null);
  const lastPhotoError = useRef(null);
  if (photoError) lastPhotoError.current = photoError;
  const leaving = useRef(false);
  const next = useAfterDismiss();
  useNoWayBack(navigation, leaving);

  // The look loads after the first frame: its name wins until the user edits it.
  const edited = useRef(false);
  useEffect(() => {
    if (!edited.current && look?.name) setName(look.name);
  }, [look?.name]);

  const valuId = look?.valuId ?? null;
  const refused = valuId?.status === 'refused';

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
          userInterfaceStyle: 'dark',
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

  const startEdit = () => {
    if (busy) return;
    setDraft(name);
    setEditing(true);
    requestAnimationFrame(() => field.current?.focus());
  };
  // An empty name keeps the one before.
  const endEdit = () => {
    const cut = draft.trim().slice(0, PROFILE_NAME_MAX);
    if (cut) {
      edited.current = true;
      setName(cut);
    }
    setEditing(false);
  };

  // Continue (with a photo) and Skip (without): keep the name and the photo, then the icon step.
  const goOn = async () => {
    if (busy) return;
    if (editing) endEdit();
    const shownName = (editing ? draft.trim() || name : name).trim().slice(0, PROFILE_NAME_MAX) || account?.id || '';
    setError(null);
    setBusy(true);
    await copying.current.catch(() => {});
    try {
      await saveProfileLook(accountHash, {name: shownName, icon: look?.icon ?? null, photo: photoRef.current});
    } catch (e) {
      setBusy(false);
      setError('save');
      return;
    }
    setBusy(false);
    navigation.navigate(ROUTES.profileIcon, {name: shownName});
  };

  const chooseOtherId = () => !busy && navigation.navigate(ROUTES.valuId, {retry: true});

  return (
    <DenseScreen
      topBar={<TopBar />}
      footer={
        <View style={styles.footer}>
          {photo ? (
            <>
              <ValuButton label="Continue" onPress={goOn} loading={busy} testID="profile-continue" />
              <TextLink label="Change photo" onPress={openPhotoSheet} testID="profile-change-photo" />
            </>
          ) : (
            <>
              <ValuButton label="Choose photo" onPress={openPhotoSheet} disabled={busy} testID="profile-choose-photo" />
              <TextLink label="Skip" onPress={goOn} testID="profile-skip" />
            </>
          )}
        </View>
      }>
      <NameReveal extra={IS_IOS ? under + 4 : 0} active={editing} />
      <View style={styles.content}>
        <CenteredTitle>Customize your profile</CenteredTitle>
        <View style={styles.avatar}>
          <ProfileAvatar photo={photo} />
        </View>
        <View style={styles.nameBlock}>
          {editing ? (
            <View style={styles.editGroup}>
              <Text {...TEXT_FIELD_LABEL} style={[type.labelSmall, styles.fieldLabel]}>
                Profile name
              </Text>
              <View style={[styles.field, styles.focused]}>
                <TextInput
                  ref={field}
                  value={draft}
                  onChangeText={setDraft}
                  onBlur={endEdit}
                  onSubmitEditing={endEdit}
                  maxLength={PROFILE_NAME_MAX}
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
            </View>
          ) : (
            <Pressable
              onPress={startEdit}
              accessibilityRole="button"
              accessibilityLabel={`Profile name ${name}. Edit name`}
              hitSlop={4}
              android_ripple={RIPPLE}
              testID="profile-name-edit"
              style={({pressed}) => [rippleClip, styles.nameRow, pressedStyle(pressed, styles.pressed)]}>
              <Text style={[type.titleSmall, styles.name]} numberOfLines={2} testID="profile-name">
                {name}
              </Text>
              <Pencil />
            </Pressable>
          )}
          <View style={styles.underName} onLayout={e => setUnder(Math.ceil(e.nativeEvent.layout.height))}>
            <ValuIdLine valuId={valuId} />
            {refused ? (
              <View style={styles.refused}>
                <ErrorText style={styles.center}>{ID_REFUSALS[valuId.refusal] ?? ID_REFUSALS.failed}</ErrorText>
                <TextLink label="Choose another Valu ID" onPress={chooseOtherId} testID="profile-other-id" />
              </View>
            ) : null}
            <ErrorText reveal style={styles.center}>
              {error === 'save' ? 'Your profile was not saved. Try again.' : null}
            </ErrorText>
          </View>
        </View>
      </View>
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
  content: {gap: 24, alignItems: 'stretch'},
  avatar: {alignItems: 'center', paddingTop: 8},
  nameBlock: {alignItems: 'center', gap: 4},
  underName: {alignItems: 'center', gap: 4, alignSelf: 'stretch'},
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    maxWidth: '100%',
  },
  name: {color: colors.text, textAlign: 'center', flexShrink: 1},
  editGroup: {alignSelf: 'stretch', gap: 8},
  fieldLabel: {color: colors.text},
  field: {
    minHeight: 50,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: radius.field,
    backgroundColor: colors.fillField,
    borderWidth: 1,
    borderColor: colors.borderField,
  },
  focused: {borderColor: colors.accent},
  input: {color: colors.text, paddingVertical: 12, paddingHorizontal: 0},
  refused: {alignItems: 'center', gap: 0, paddingTop: 8},
  center: {textAlign: 'center'},
  pressed: {opacity: 0.7},
  footer: {gap: 6},
});
