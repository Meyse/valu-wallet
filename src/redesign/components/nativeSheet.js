// iOS: the credential sheets (Scan QR, Receive Credential, Share Request) are system sheets
// (UISheetPresentationController through the native stack in home/HomeShell.js). iOS draws the
// rounded top, the grabber, the step-back of the screen behind and the swipe down that closes.
// Android: the JS stack slides the same screens up from the bottom; they draw their own handle.
import {Platform} from 'react-native';

export const NATIVE_SHEET = Platform.OS === 'ios';

// Top of the header row inside a system sheet, below the system grabber (Figma: the X 16 below the
// sheet edge). A system sheet starts below the status bar, so no safe area is added.
export const NATIVE_SHEET_TOP = 16;
