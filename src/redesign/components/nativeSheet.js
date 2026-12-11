// The credential sheets (Receive Credential, Share Request; on iOS also Scan QR) are system sheets
// from the native stack in home/HomeShell.js.
// iOS: UISheetPresentationController. iOS draws the rounded top, the grabber, the dim of the
// screen behind and the swipe down that closes.
// Android: the Material 3 bottom sheet of react-native-screens. Android draws the rounded top, the
// scrim, the drag down and the tap outside that close; the screen draws the drag handle. Scan QR
// is a full-screen page there (DESIGN.md, Platform: Android).
import {Platform} from 'react-native';

// iOS only: the system draws the grabber, and Scan QR is a sheet too.
export const NATIVE_SHEET = Platform.OS === 'ios';

// Top of the header row inside a system sheet, below the system grabber (Figma: the X 16 below the
// sheet edge). A system sheet starts below the status bar, so no safe area is added.
export const NATIVE_SHEET_TOP = 16;
