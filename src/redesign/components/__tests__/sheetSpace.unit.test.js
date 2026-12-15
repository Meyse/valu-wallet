// The bottom room of the drawn sheet, with the numbers of the Android 14 check (1080 x 2400, density
// 2.625): gesture bar 63 px = 24 dp, three-button bar 126 px = 48 dp. That the sheet reads the inset
// inside its Modal: sheetModalInset.unit.test.js.
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: 'View'}}));
jest.mock('react-native-gesture-handler', () => ({}));
const {sheetSpace} = require('../drawnSheet');

const D = 2.625;

describe('sheetSpace', () => {
  test('gesture: bar 63 px = 24 dp', () => {
    expect(sheetSpace({bar: 63 / D}).padding).toBeCloseTo(24, 5);
  });
  test('three-button: bar 126 px = 48 dp', () => {
    expect(sheetSpace({bar: 126 / D}).padding).toBeCloseTo(48, 5);
  });
  test('no bar: the margin is at least 16 dp', () => {
    expect(sheetSpace({bar: 0})).toEqual({padding: 16});
  });
});
