// The bottom room and the keyboard lift of the drawn sheet, with the numbers of the Android 14 check
// (1080 x 2400, density 2.625): gesture bar 63 px = 24 dp, three-button bar 126 px = 48 dp, keyboard
// top at y 1517 (883 px from the bottom edge).
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: 'View'}}));
jest.mock('react-native-gesture-handler', () => ({}));
const {sheetSpace} = require('../drawnSheet');

const D = 2.625;
const KEYBOARD_FROM_BOTTOM = 2400 - 1517; // 883 px

// What RN reports: the keyboard top up to the bar (height without the bar), in dp.
const reported = barPx => (KEYBOARD_FROM_BOTTOM - barPx) / D;

describe('sheetSpace', () => {
  test('gesture: bar 63 px = 24 dp, content ends on the keyboard top', () => {
    const s = sheetSpace({bar: 63 / D, keyboard: reported(63)});
    expect(s.padding).toBeCloseTo(24, 5);
    expect((s.padding + s.lift) * D).toBeCloseTo(KEYBOARD_FROM_BOTTOM, 3);
  });
  test('three-button: bar 126 px = 48 dp, content ends on the keyboard top', () => {
    const s = sheetSpace({bar: 126 / D, keyboard: reported(126)});
    expect(s.padding).toBeCloseTo(48, 5);
    expect((s.padding + s.lift) * D).toBeCloseTo(KEYBOARD_FROM_BOTTOM, 3);
  });
  test('no keyboard: the margin is the bar, at least 16 dp', () => {
    expect(sheetSpace({bar: 126 / D, keyboard: 0})).toEqual({padding: 48, lift: 0});
    expect(sheetSpace({bar: 0, keyboard: 0}).padding).toBe(16);
  });
  test('the old value (activity inset 0 in three-button mode) is 84 px short of the bar', () => {
    const old = sheetSpace({bar: 0, keyboard: reported(126)});
    expect(Math.round((126 / D - old.padding) * D)).toBe(84);
  });
});
