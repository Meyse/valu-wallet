// The credential sheets (Receive Credential, Share Request; on iOS also Scan QR) are system sheets
// from the native stack in home/HomeShell.js.
// iOS: UISheetPresentationController. iOS draws the rounded top, the grabber, the dim of the
// screen behind and the swipe down that closes.
// Android: the Material 3 bottom sheet of react-native-screens. Android draws the rounded top, the
// scrim, the drag down and the tap outside that close; the screen draws the drag handle. Scan QR
// is a full-screen page there (DESIGN.md, Platform: Android).
import {Platform} from 'react-native';
import {colors} from '../theme/tokens';

// iOS only: the system draws the grabber, and Scan QR is a sheet too.
export const NATIVE_SHEET = Platform.OS === 'ios';

// iOS 26 and later: Receive Credential, Share Request and the credential view have the system
// navigation bar of the sheet as their top row (credentials/SheetScreen.js). The system draws the
// close and confirm buttons as Liquid Glass bar buttons and blurs the content that scrolls behind
// the bar, as in Apple's own sheets.
export const SYSTEM_BAR = NATIVE_SHEET && parseInt(Platform.Version, 10) >= 26;

// Fill of a full-height sheet. iOS: the dark card colour of the design. Android: the page colour,
// as the partial sheets. The scrim darkens the page behind to about #1A1A1A, so the dark card
// colour (#1F1F1F) did not stand apart from it (measured 2026-12-12).
export const FULL_SHEET_FILL = NATIVE_SHEET ? colors.surfaceCard : colors.surface;

// Top of the header row inside a system sheet, below the system grabber (Figma: the X 16 below the
// sheet edge). A system sheet starts below the status bar, so no safe area is added.
export const NATIVE_SHEET_TOP = 16;
