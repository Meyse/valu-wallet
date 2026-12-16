// The photo of Customize your profile (Figma ap-19): "Take photo" (the camera) or "Choose photo" (the
// system photo picker), with react-native-image-picker (already in the app). The picker gives a
// small JPEG (at most 512 px) in a temporary folder; state/profileLook.js keeps a copy.
// Returns {uri} | {cancelled: true} | {error: 'denied' | 'noCamera' | 'failed'}. Never throws.
import {requestCameraPermission} from '../components/safeCamera';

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
