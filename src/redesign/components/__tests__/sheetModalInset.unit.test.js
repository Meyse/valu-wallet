// The bottom room of the drawn sheet on Android 14 (API 34): below API 35 every sheet is drawn by
// the app (sheetKind.js), so Back, the dim and the keyboard act as for the sheets that hold an
// action. Mocked as in sheetLock.unit.test.js: the Modal, Reanimated, the gesture handler.
// onRequestClose), Reanimated (no animation), and the pan gesture (the test calls its onUpdate and
// onEnd as the gesture handler would). What a real finger does can only be seen on a device.
/* eslint-disable global-require */
// The activity's insets are 0 (three-button bar, API 34); the Modal's own SafeAreaProvider reports 48.
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const Insets = React.createContext({top: 0, bottom: 0, left: 0, right: 0});
  return {
    SafeAreaProvider: ({children}) => React.createElement(Insets.Provider, {value: {top: 0, bottom: 48, left: 0, right: 0}}, children),
    useSafeAreaInsets: () => React.useContext(Insets),
  };
});
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, {testID: 'sheet-stack'}, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const {View} = require('react-native');
  const anim = {duration: () => anim};
  return {
    __esModule: true,
    default: {View},
    FadeIn: anim,
    FadeOut: anim,
    SlideInDown: anim,
    SlideOutDown: anim,
    runOnJS: fn => fn,
    useSharedValue: value => React.useRef({value}).current,
    // Read when the test looks: the card's offset after the gesture handler moved it.
    useAnimatedStyle: fn => ({
      get transform() {
        return fn().transform;
      },
    }),
    withSpring: v => v,
    withTiming: v => v,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const {View} = require('react-native');
  const Pan = () => {
    const g = {handlers: {}};
    g.activeOffsetY = () => g;
    g.failOffsetX = () => g;
    g.onTouchesDown = fn => {
      g.handlers.touchesDown = fn;
      return g;
    };
    g.onUpdate = fn => {
      g.handlers.update = fn;
      return g;
    };
    g.onEnd = fn => {
      g.handlers.end = fn;
      return g;
    };
    return g;
  };
  return {
    Gesture: {Pan},
    GestureDetector: ({gesture, children}) => React.createElement(View, {testID: 'sheet-pan', gesture}, children),
    GestureHandlerRootView: View,
  };
});
// Android Back with no Modal open goes to the BackHandler handlers; the last one added gets it first.
const mockBack = [];
jest.mock('react-native/Libraries/Utilities/BackHandler', () => {
  const BackHandler = {
    addEventListener: (name, fn) => {
      mockBack.push(fn);
      return {remove: () => mockBack.splice(mockBack.indexOf(fn), 1)};
    },
    exitApp: () => {},
  };
  return {__esModule: true, default: BackHandler};
});

function load() {
  jest.resetModules();
  require('react-native').Platform.OS = 'android';
  Object.defineProperty(require('react-native').Platform, 'Version', {value: 34, configurable: true});
  return {React: require('react'), renderer: require('react-test-renderer'), Sheet: require('../Sheet').default};
}
const styleOf = n => Object.assign({}, ...[].concat(n.props.style || []).flat(Infinity).filter(Boolean));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('the bottom padding is the inset measured inside the Modal (48), not the activity inset (0 -> 16)', () => {
  const {React, renderer, Sheet} = load();
  let tree;
  renderer.act(() => {
    tree = renderer.create(<Sheet visible onClose={() => {}} title="Plain" testID="plain" />);
  });
  for (let i = 0; i < 6; i++) renderer.act(() => jest.advanceTimersByTime(500));
  const padded = tree.root.findAll(n => typeof n.type === 'string' && n.props.collapsable === false && styleOf(n).paddingBottom !== undefined);
  expect(padded.map(n => styleOf(n).paddingBottom)).toContain(48);
  expect(padded.map(n => styleOf(n).paddingBottom)).not.toContain(16);
});
