// The question content of a sheet scrolls at every text size (a ScrollView, on iOS and Android).
// iOS: react-native-screens takes the first ScrollView on the first-subview path of a form sheet for
// the sheet's own scroll and sets its frame to the frame of the sheet, which drops the offset the
// ScrollView has in its parent (the padding of a question, the space of the grabber; simulator,
// round 3b). A real view (collapsable={false}) before the ScrollView ends that path, so the padding
// stays. A `fit` sheet that brings its own ScrollView keeps its old tree. What the sheet looks like
// can only be seen on a device; these tests hold the tree that was seen to be right.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, null, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: require('react-native').View}}));
jest.mock('react-native-gesture-handler', () => ({}));

function render(os, fontScale, fit = false) {
  jest.resetModules();
  const RN = require('react-native');
  RN.Platform.OS = os;
  Object.defineProperty(RN.Platform, 'Version', {value: 35, configurable: true}); // Android 15: system sheet (sheetKind.js)
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 390, height: 800, scale: 3, fontScale});
  const React = require('react');
  const renderer = require('react-test-renderer');
  const {default: Sheet, SheetFrame} = require('../Sheet');
  let tree;
  renderer.act(() => {
    tree = renderer.create(fit ? <SheetFrame visible fit onClose={() => {}} /> : <Sheet visible title="Remove Alice?" onClose={() => {}} />);
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  return {tree, RN};
}

const styleOf = n => Object.assign({}, ...[].concat(n.props.style || []).flat(Infinity).filter(Boolean));
const viewsWith = (tree, test) => tree.root.findAll(n => typeof n.type === 'string' && test(styleOf(n)));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it.each([1, 2])('iOS, text scale %s: the question content scrolls and the card keeps its padding', fontScale => {
  const {tree, RN} = render('ios', fontScale);
  expect(tree.root.findAllByType(RN.ScrollView)).toHaveLength(1);
  expect(viewsWith(tree, s => s.padding === 24).length).toBeGreaterThan(0);
});

it.each([1, 2])('iOS, text scale %s: the grabber space is a real view, so the system finds no ScrollView first', fontScale => {
  const {tree} = render('ios', fontScale);
  const space = viewsWith(tree, s => s.height === 14);
  expect(space).toHaveLength(1);
  expect(space[0].props.collapsable).toBe(false);
});

it('iOS: a `fit` sheet keeps its old tree (its grabber space may collapse)', () => {
  const {tree} = render('ios', 1, true);
  const space = viewsWith(tree, s => s.height === 14);
  expect(space).toHaveLength(1);
  expect(space[0].props.collapsable).toBe(true);
});

it('Android: no grabber space, the drawn handle instead, and the content scrolls', () => {
  const {tree, RN} = render('android', 1);
  expect(viewsWith(tree, s => s.height === 14)).toHaveLength(0);
  expect(viewsWith(tree, s => s.height === 36).length).toBeGreaterThan(0);
  expect(tree.root.findAllByType(RN.ScrollView)).toHaveLength(1);
});

// Request sheets, QA round 1 on 360 x 640: the total, the warning or the fee was under the edge, and nothing said so.
describe('a question with facts', () => {
  const at = (height, facts) => {
    jest.resetModules();
    const RN = require('react-native');
    RN.Platform.OS = 'ios';
    jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 360, height, scale: 3, fontScale: 1});
    const React = require('react');
    const renderer = require('react-test-renderer');
    const {default: Sheet} = require('../Sheet');
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Sheet visible title="Pay 0.01?" facts={facts} icon={<RN.View testID="mark" />} buttons={[{label: 'Pay'}, {label: 'Cancel'}]} onClose={() => {}} />);
    });
    renderer.act(() => jest.runOnlyPendingTimers());
    renderer.act(() => jest.runOnlyPendingTimers());
    return {tree, RN, act: renderer.act};
  };
  const mark = tree => tree.root.findAll(n => n.props.testID === 'mark')[0].props.size;

  it('takes less space on a short screen, and only there', () => {
    expect(mark(at(640, true).tree)).toBe(32);
    expect(viewsWith(at(640, true).tree, s => s.gap === 48)).toHaveLength(0);
    expect(mark(at(915, true).tree)).toBeUndefined();
    expect(mark(at(640, false).tree)).toBeUndefined();
  });

  it('shows a line above the buttons while there is more to read', () => {
    const {tree, RN, act} = at(640, true);
    const scroll = () => tree.root.findByType(RN.ScrollView);
    const line = () => styleOf(scroll()).borderBottomColor;
    act(() => {
      scroll().props.onLayout({nativeEvent: {layout: {height: 300}}});
      scroll().props.onContentSizeChange(312, 280);
    });
    expect(line()).toBe('transparent');
    act(() => scroll().props.onContentSizeChange(312, 420));
    expect(line()).not.toBe('transparent');
    expect(scroll().props.persistentScrollbar).toBe(true);
    act(() => scroll().props.onScroll({nativeEvent: {contentOffset: {y: 120}}}));
    expect(line()).toBe('transparent');
  });
});
