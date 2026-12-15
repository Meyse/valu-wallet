// Android: a pair of sheet buttons is one row. When the row wraps to two lines (narrow phone, large
// text) the pair stacks at full width (QA 2026-12-15: a wrapped row left two right-aligned buttons).

// One module registry per platform: ValuButton reads Platform.OS when it loads.
let renderer;
const load = os => {
  let mod;
  jest.isolateModules(() => {
    const rn = require('react-native');
    rn.Platform.OS = os;
    renderer = require('react-test-renderer');
    mod = require('../ValuButton');
  });
  return mod;
};
const box = tree => tree.root.findAll(n => typeof n.type === 'string')[0];
const direction = tree => Object.assign({}, ...[box(tree).props.style].flat(3).filter(Boolean)).flexDirection;
const layout = (tree, width, height) =>
  renderer.act(() => box(tree).props.onLayout({nativeEvent: {layout: {width, height}}}));

it('android: one line of buttons stays a row, two lines become a stack, a wider sheet tries the row again', () => {
  const {PairRow} = load('android');
  let tree;
  renderer.act(() => {
    tree = renderer.create(<PairRow />);
  });
  layout(tree, 312, 48);
  expect(direction(tree)).toBe('row-reverse');
  layout(tree, 312, 104);
  expect(direction(tree)).toBe('column');
  layout(tree, 312, 104);
  expect(direction(tree)).toBe('column');
  layout(tree, 600, 104);
  expect(direction(tree)).toBe('row-reverse');
});

it('ios: the pair keeps the layout of the caller', () => {
  const {PairRow} = load('ios');
  let tree;
  renderer.act(() => {
    tree = renderer.create(<PairRow style={{gap: 12}} />);
  });
  expect([box(tree).props.style].flat(3).filter(Boolean)).toEqual([{gap: 12}]);
  expect(box(tree).props.onLayout).toBeUndefined();
});
