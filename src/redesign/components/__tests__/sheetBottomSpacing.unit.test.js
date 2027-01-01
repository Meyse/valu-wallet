// Bottom spacing of a question sheet (device rounds 2026-12-15, DESIGN.md "Sheet and alert" item
// 5): the sheets with no button (identity S2, S3, S6) ended near the home bar / gesture bar, and the
// S5 text button "Hide" sat far below the body text. The last text of every question ends the same
// distance above the end of the content: the card padding (24) plus the inset of a filled button's
// label in its box (16). A sheet whose only button is a text button puts its label's top where a
// filled button's top would be.
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, null, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
// Reanimated as in sheetDrawnDefault.unit.test.js: the drawn sheet (Android 14 and older) needs it.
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
    const g = {};
    ['activeOffsetY', 'failOffsetX', 'onTouchesDown', 'onUpdate', 'onEnd'].forEach(k => {
      g[k] = () => g;
    });
    return g;
  };
  return {Gesture: {Pan}, GestureDetector: ({children}) => React.createElement(View, null, children), GestureHandlerRootView: View};
});

const flat = style => Object.assign({}, ...[].concat(style || []).flat(Infinity).filter(Boolean));

function render(os, buttons, api, title = 'Identity check in review') {
  jest.resetModules();
  const RN = require('react-native');
  RN.Platform.OS = os;
  Object.defineProperty(RN.Platform, 'Version', {value: api, configurable: true});
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 390, height: 800, scale: 3, fontScale: 1});
  const React = require('react');
  const renderer = require('react-test-renderer');
  const {default: Sheet} = require('../Sheet');
  let tree;
  renderer.act(() => {
    tree = renderer.create(<Sheet visible title={title} body="We tell you here when it is done." buttons={buttons} onClose={() => {}} />);
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  const scroll = tree.root.findByType(RN.ScrollView);
  return {tree, RN, content: flat(scroll.props.contentContainerStyle)};
}

// The view that holds the buttons: the parent of the first button.
const buttonGroup = (tree, testID) => {
  let node = tree.root.find(n => n.props.testID === testID && typeof n.type !== 'string');
  while (node && !(typeof node.type === 'string' && flat(node.props.style).gap === 8)) node = node.parent;
  return flat(node.props.style);
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

// iOS and Android 15+ (API 35): the system sheet. Android 14 (API 34) and older: the drawn sheet.
// Button label sizes (Max, 2026-12-16): iOS 17 / 22 in a 50 button and a 44 text button touch area,
// so the filled label is 14 inside its box and the text label 11 inside its touch area. Android
// 16 / 19 in a 50 button and a 48 touch area: 16 (15.5 rounded) and 15 (14.5 rounded).
describe.each([
  ['ios', 'ios', 18, 14, 11],
  ['android 15 (system sheet)', 'android', 35, 16, 15],
  ['android 14 (drawn sheet)', 'android', 34, 16, 15],
])('%s', (_name, os, api, labelInset, linkInset) => {
  it('no button: the content ends lower by the inset of a filled button label', () => {
    const {content} = render(os, [], api);
    expect(content.paddingBottom).toBe(labelInset);
  });

  it('a filled button: no extra space under the text, the button group as before', () => {
    const {tree, content} = render(os, [{label: 'Try again', onPress: () => {}, testID: 'b1'}], api);
    expect(content.paddingBottom).toBeUndefined();
    const group = buttonGroup(tree, 'b1');
    expect(group.marginTop).toBeUndefined();
    expect(group.paddingBottom).toBeUndefined();
  });

  it('only a text button: its label starts where a filled button would start, and ends as a filled label', () => {
    const {tree, content} = render(os, [{label: 'Hide', variant: 'text', onPress: () => {}, testID: 'b1'}], api);
    expect(content.paddingBottom).toBeUndefined();
    const group = buttonGroup(tree, 'b1');
    expect(group.marginTop).toBe(-linkInset);
    expect(group.paddingBottom).toBe(labelInset - linkInset);
  });
});

// iPhone, 2026-12-30: "Disconnect ... VRSCTE / ST@?". The screen reader gets the plain name.
it.each([['ios', 26], ['android', 36]])('%s: a long ID name in the title breaks after a dot', (os, api) => {
  const {tree} = render(os, [], api, 'Disconnect chat.Champions.VRSCTEST@?');
  const title = tree.root.findAll(n => n.type === 'Text' && n.props.accessibilityRole === 'header')[0];
  expect(title.props.children).toBe('Disconnect chat.\u200bChampions.\u200bVRSCTEST@?');
  expect(title.props.accessibilityLabel).toBe('Disconnect chat.Champions.VRSCTEST@?');
});
