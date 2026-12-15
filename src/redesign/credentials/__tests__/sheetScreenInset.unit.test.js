// The top row of the tall credential sheets (SheetScreen) on Android. Below API 35 HomeShell sets
// sheetShouldOverflowTopInset, so the sheet starts at y 0 under the status bar and this screen moves
// its top row down by the larger of the safe-area top (cutout included) and the status bar height.
// From API 35 the library does it: no padding. Mocked: the back button, the icons, the insets.
/* eslint-disable global-require */

let mockInsetTop = 0;
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: mockInsetTop, bottom: 0, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_LEFT_ANDROID: 20, BACK_SIZE: 44, BackButton: () => null}));

function rootPaddingTop({api, inset, statusBar}) {
  jest.resetModules();
  mockInsetTop = inset;
  const RN = require('react-native');
  RN.Platform.OS = 'android';
  Object.defineProperty(RN.Platform, 'Version', {value: api, configurable: true});
  RN.StatusBar.currentHeight = statusBar;
  const React2 = require('react');
  const {create: create2, act} = require('react-test-renderer');
  const SheetScreen = require('../SheetScreen').default;
  let tree;
  act(() => {
    tree = create2(React2.createElement(SheetScreen, {title: 'Receive Credential', onClose: () => {}, testID: 'sheet'}, null));
  });
  const root = tree.root.findAll(n => n.props.testID === 'sheet' && typeof n.type === 'string')[0];
  return RN.StyleSheet.flatten(root.props.style).paddingTop;
}

describe('SheetScreen top inset on Android', () => {
  it('API 34: the status bar height when it is the larger (24 vs 30 -> 30)', () => {
    expect(rootPaddingTop({api: 34, inset: 24, statusBar: 30})).toBe(30);
  });
  it('API 34: the safe-area top when it is the larger (cutout: 48 vs 30 -> 48)', () => {
    expect(rootPaddingTop({api: 34, inset: 48, statusBar: 30})).toBe(48);
  });
  it('API 35: no extra padding, as before', () => {
    expect(rootPaddingTop({api: 35, inset: 48, statusBar: 30})).toBeUndefined();
  });
});
