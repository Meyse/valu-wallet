// The photo of Customize your profile (Figma ap-19): "Take photo" (the camera) or "Choose photo" (the
// system photo picker), with react-native-image-picker (already in the app). The picker gives a
// small JPEG (at most 512 px) in a temporary folder; state/profileLook.js keeps a copy.
// Returns {uri} | {cancelled: true} | {error: 'denied' | 'noCamera' | 'failed'}. Never throws.
import {Platform} from 'react-native';
import {requestCameraPermission} from '../components/safeCamera';
import {currentTheme} from '../theme/theme';

const OPTIONS = {
  mediaType: 'photo',
  maxWidth: 512,
  maxHeight: 512,
  quality: 0.8,
  includeBase64: false,
  selectionLimit: 1,
  saveToPhotos: false,
  cameraType: 'front',
};

// The image picker module, loaded at the first use (tests replace it).
const pickerLib = () => require('react-native-image-picker');

export async function pickProfilePhoto(source, lib = pickerLib) {
  try {
    if (source === 'camera') {
      // Android: the app declares the camera permission, so the picker needs it granted first. iOS:
      // the same system prompt, asked here before the camera opens.
      const status = await requestCameraPermission();
      if (status !== 'granted' && status !== 'unavailable') return {error: 'denied'};
    }
    const picker = lib();
    const result = source === 'camera' ? await picker.launchCamera(OPTIONS) : await picker.launchImageLibrary(OPTIONS);
    if (result?.didCancel) return {cancelled: true};
    if (result?.errorCode === 'permission') return {error: 'denied'};
    if (result?.errorCode === 'camera_unavailable') return {error: 'noCamera'};
    if (result?.errorCode) return {error: 'failed'};
    const uri = result?.assets?.[0]?.uri;
    return uri ? {uri} : {error: 'failed'};
  } catch (e) {
    return {error: 'failed'};
  }
}

// Edit profile (Max 2026-12-17): the round crop step after Take photo or Choose photo, with
// react-native-image-crop-picker (iOS TOCropViewController, Android uCrop): a round mask, move and
// zoom, then Set. The result is a square JPEG of at most 512 px; the app draws it in a circle.
// Returns {uri} | {cancelled: true} | {error: 'failed'}. Never throws. The crop's file is removed by
// cleanCrop once state/profileLook.js has a copy.
const CROP_SIZE = 512;
const cropLib = () => {
  const m = require('react-native-image-crop-picker');
  return m?.default ?? m;
};

// iOS: the photo picker can answer before its own dismissal has ended; the crop screen is presented
// after it is gone (a present during the dismissal can fail and leave the crop's promise open).
const IOS_PICKER_GONE_MS = 600;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function cropProfilePhoto(uri, lib = cropLib, os = Platform.OS) {
  try {
    if (os === 'ios') await wait(IOS_PICKER_GONE_MS);
    const cropper = lib();
    const {scheme, colors} = currentTheme();
    const light = scheme === 'light';
    const image = await cropper.openCropper({
      path: uri,
      mediaType: 'photo',
      width: CROP_SIZE,
      height: CROP_SIZE,
      cropperCircleOverlay: true,
      freeStyleCropEnabled: false,
      cropperRotateButtonsHidden: true,
      cropperToolbarTitle: 'Move and scale',
      cropperChooseText: 'Set',
      cropperCancelText: 'Cancel',
      cropperToolbarColor: colors.surface,
      // uCrop: true is a light status bar (dark icons), for the light toolbar.
      cropperStatusBarLight: light,
      cropperNavigationBarLight: light,
      cropperToolbarWidgetColor: colors.text,
      cropperActiveWidgetColor: colors.accent,
      // No second compression: the crop's own JPEG (at most 512 px) is the result, one file that
      // cleanCrop removes (Android: a compression wrote a second file in external app storage).
      forceJpg: true,
      includeBase64: false,
      includeExif: false,
    });
    const path = image?.path;
    if (!path) return {error: 'failed'};
    return {uri: path.startsWith('file://') ? path : `file://${path}`};
  } catch (e) {
    if (e?.code === 'E_PICKER_CANCELLED') return {cancelled: true};
    return {error: 'failed'};
  }
}

// Removes the crop's temporary file (in the app's cache folder). Never throws. RNFS, not the
// library's cleanSingle: on Android that one asks for the storage permission first.
const fsLib = () => {
  const m = require('react-native-fs');
  return m?.default ?? m;
};

export async function cleanCrop(uri, fs = fsLib) {
  if (typeof uri !== 'string' || !uri) return;
  try {
    await fs().unlink(uri.replace(/^file:\/\//, ''));
  } catch (e) {
    // It stays in the cache folder, which the system clears.
  }
}
