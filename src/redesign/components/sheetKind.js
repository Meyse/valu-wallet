// Which form an Android sheet takes (Sheet.js). The system sheet (react-native-screens formSheet)
// follows the keyboard only through window IME insets, which the app window gets only when it is
// edge to edge (Android 15 and later, API 35). Below that the window is not edge to edge and
// windowPan.js holds adjustNothing while a system sheet is open, so no inset arrives and a sheet with
// a text input stays under the keyboard. The drawn sheet (drawnSheet.js) rises by the Keyboard
// events, so it needs no insets: it is the sheet on API below 35. iOS: always the system sheet.
export const EDGE_TO_EDGE_API = 35;

export const isDrawnSheet = ({ios, holdsAction, apiLevel}) => {
  if (ios) return false;
  return !!holdsAction || !(Number(apiLevel) >= EDGE_TO_EDGE_API);
};

// Extra top padding of a tall (detent 1.0) credential sheet. Below API 35 HomeShell sets
// sheetShouldOverflowTopInset, so the sheet is the full window height and starts at y 0 under the
// translucent status bar: its top row moves down by the status bar height. From API 35 the
// library takes the top inset off the height itself; iOS has its own sheet: 0.
export const tallSheetTopInset = ({ios, apiLevel, topInset}) => (!ios && Number(apiLevel) < EDGE_TO_EDGE_API ? Math.max(0, topInset || 0) : 0);
