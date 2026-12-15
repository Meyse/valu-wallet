import {isDrawnSheet, tallSheetTopInset} from '../sheetKind';

describe('isDrawnSheet', () => {
  it.each([
    // [ios, holdsAction, apiLevel, expected]
    [true, false, 18, false],
    [true, true, 26, false],
    [false, false, 34, true], // Android 14: drawn, so the input stays above the keyboard
    [false, false, 30, true], // Android 11
    [false, false, 24, true], // minSdk
    [false, true, 34, true],
    [false, false, 35, false], // Android 15: system sheet as before
    [false, false, 36, false],
    [false, true, 35, true], // holdsAction is drawn on every version, as before
    [false, true, 36, true],
  ])('ios=%s holdsAction=%s api=%s -> %s', (ios, holdsAction, apiLevel, expected) => {
    expect(isDrawnSheet({ios, holdsAction, apiLevel})).toBe(expected);
  });
});

describe('tallSheetTopInset', () => {
  it('moves the top row below the status bar only on Android below API 35', () => {
    expect(tallSheetTopInset({ios: false, apiLevel: 34, topInset: 48})).toBe(48);
    expect(tallSheetTopInset({ios: false, apiLevel: 35, topInset: 48})).toBe(0);
    expect(tallSheetTopInset({ios: false, apiLevel: 36, topInset: 48})).toBe(0);
    expect(tallSheetTopInset({ios: true, apiLevel: 18, topInset: 59})).toBe(0);
    expect(tallSheetTopInset({ios: false, apiLevel: 33, topInset: undefined})).toBe(0);
  });
});
