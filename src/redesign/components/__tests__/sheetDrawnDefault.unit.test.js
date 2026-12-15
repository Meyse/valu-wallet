// An ORDINARY sheet (no holdsAction) on Android 14 (API 34): below API 35 every sheet is drawn by
// the app (sheetKind.js), so Back, the dim and the keyboard act as for the sheets that hold an
// action. Mocked as in sheetLock.unit.test.js: the Modal, Reanimated, the gesture handler.
// onRequestClose), Reanimated (no animation), and the pan gesture (the test calls its onUpdate and
// onEnd as the gesture handler would). What a real finger does can only be seen on a device.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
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

function load(api) {
  jest.resetModules();
  mockBack.length = 0;
  require('react-native').Platform.OS = 'android';
  Object.defineProperty(require('react-native').Platform, 'Version', {value: api, configurable: true});
  return {React: require('react'), renderer: require('react-test-renderer'), Sheet: require('../Sheet').default};
}
const modals = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.onRequestClose === 'function' && n.props.visible);
const systemSheets = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('screen-valu-sheet'));
const settle = renderer => {
  for (let i = 0; i < 6; i++) renderer.act(() => jest.advanceTimersByTime(500));
};

function show({api = 34, swipe = true}) {
  const {React, renderer, Sheet} = load(api);
  const onClose = jest.fn();
  const onDismiss = jest.fn();
  let tree;
  const element = visible => <Sheet visible={visible} onClose={onClose} onDismiss={onDismiss} swipe={swipe} title="Plain" testID="plain" buttons={[{label: 'OK', onPress: onClose}]} />;
  renderer.act(() => {
    tree = renderer.create(element(true));
  });
  settle(renderer);
  return {tree, renderer, onClose, onDismiss, element};
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('Android 14: an ordinary sheet', () => {
  it('is drawn by the app (a Modal), not a system sheet', () => {
    const {tree} = show({});
    expect(modals(tree)).toHaveLength(1);
    expect(systemSheets(tree)).toHaveLength(0);
  });
  it('API 35 keeps the system sheet', () => {
    const {tree} = show({api: 35});
    expect(modals(tree)).toHaveLength(0);
    expect(systemSheets(tree).length).toBeGreaterThan(0);
  });
  it('a non-dismissible sheet does not close on Back or on a tap on the dim', () => {
    const {tree, renderer, onClose} = show({swipe: false});
    renderer.act(() => modals(tree)[0].props.onRequestClose());
    renderer.act(() => tree.root.findByProps({testID: 'sheet-scrim'}).props.onPress());
    settle(renderer);
    expect(onClose).not.toHaveBeenCalled();
    expect(modals(tree)).toHaveLength(1);
  });
  it('Back calls onClose once; onDismiss comes once after the sheet is gone', () => {
    const {tree, renderer, onClose, onDismiss, element} = show({});
    renderer.act(() => modals(tree)[0].props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
    renderer.act(() => tree.update(element(false)));
    settle(renderer);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(modals(tree)).toHaveLength(0);
  });
});
