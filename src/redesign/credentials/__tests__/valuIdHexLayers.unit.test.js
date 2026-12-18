// The Valu ID hexagon in the row tile while the ready look is revealed (and after it): the ready
// layer lies over the layer before it, filling the 40 x 40 tile, so the hexagon is in the middle as
// in the "Making your Valu ID" row. React Native 0.88 has no StyleSheet.absoluteFillObject: its
// spread left the layer in the flow, below the first one (QA 2026-12-18, the ready hexagon low).
// Mocked: the SVG library (host views) and Animated.timing (no timer: the layout is what is tested).
jest.mock('react-native-svg', () => {
  const R = require('react');
  const make = name => props => R.createElement(name, props, props.children);
  return {__esModule: true, default: make('Svg'), Circle: make('Circle'), Defs: make('Defs'), LinearGradient: make('LinearGradient'), Path: make('Path'), Stop: make('Stop')};
});

const React = require('react');
const {Animated, StyleSheet} = require('react-native');
const {create, act} = require('react-test-renderer');
const ValuIdHex = require('../ValuIdHex').default;
const {VALU_ID_ROW} = require('../valuIdRow');

function render(props) {
  let tree;
  act(() => {
    tree = create(React.createElement(ValuIdHex, {size: 'tile', testID: 'art', ...props}));
  });
  return tree;
}
const hosts = (tree, type) => tree.root.findAll(n => n.type === type);

describe('ValuIdHex tile layers', () => {
  beforeEach(() => {
    jest.spyOn(Animated, 'timing').mockReturnValue({start: () => {}, stop: () => {}});
  });
  afterEach(() => jest.restoreAllMocks());
  it('reveal: the ready layer is absolute and fills the tile, centred; the tile is 40 x 40', () => {
    const tree = render({state: VALU_ID_ROW.READY, reveal: true});
    const tile = tree.root.findAll(n => n.props.testID === 'art' && typeof n.type === 'string')[0];
    expect(StyleSheet.flatten(tile.props.style)).toMatchObject({width: 40, height: 40, alignItems: 'center', justifyContent: 'center'});
    const layers = tile.children.filter(c => typeof c !== 'string');
    expect(layers).toHaveLength(2);
    const over = StyleSheet.flatten(layers[1].props.style.filter ? layers[1].props.style.filter(Boolean) : layers[1].props.style);
    expect(over).toMatchObject({position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'});
    // The first layer stays in the flow (centred by the tile): same place as the plain row.
    expect(StyleSheet.flatten(layers[0].props.style).position).toBeUndefined();
  });
  it('no reveal (Reduce Motion, or a plain state): one hexagon in the tile, no second layer', () => {
    const tree = render({state: VALU_ID_ROW.READY, reveal: false});
    expect(hosts(tree, 'Svg').length).toBeGreaterThan(0);
    const tile = tree.root.findAll(n => n.props.testID === 'art' && typeof n.type === 'string')[0];
    expect(tile.children.filter(c => typeof c !== 'string')).toHaveLength(1);
  });
});
