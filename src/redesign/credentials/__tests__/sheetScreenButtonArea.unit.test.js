// The button area of a full-height sheet never covers the end of the page, whatever its height: one button,
// two buttons, an error line above them, the largest text.
// iOS 26 and later: the scroll view is the first view of the sheet, and react-native-screens gives such a scroll
// view the size of the whole sheet (RNSScreen.mm, applyFrameCorrectionForDescendantScrollView): it then lies under
// the button area. Jest lays nothing out, so `endOfPage` does that sum with the same rule.
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: mockSafeBottom, left: 0, right: 0})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
let mockSafeBottom = 34;
let mockSystemBar = true;
jest.mock('../../components/nativeSheet', () => ({
  ...jest.requireActual('../../components/nativeSheet'),
  NATIVE_SHEET: true,
  get SYSTEM_BAR() {
    return mockSystemBar;
  },
}));

import React from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {act, create} from 'react-test-renderer';
import {NavigationContext} from '@react-navigation/native';
import SheetScreen, {SheetButton} from '../SheetScreen';

const SHEET = 812;
const flat = style => StyleSheet.flatten(style) ?? {};
const navigation = {isFocused: () => true, addListener: () => () => {}, setOptions: () => {}};

async function open(props) {
  let tree;
  await act(async () => {
    tree = create(
      <NavigationContext.Provider value={navigation}>
        <SheetScreen title="Sign" onClose={() => {}} confirmAtBottom testID="sheet" {...props}>
          <Text>Expires</Text>
        </SheetScreen>
      </NavigationContext.Provider>,
    );
  });
  const root = tree.root.findAll(n => n.type === View && n.props.testID === 'sheet')[0];
  const parts = root.children.filter(c => typeof c !== 'string');
  const scroll = root.findAllByType(ScrollView)[0];
  // The button area: the view of the sheet after the scroll view.
  const area = root.findAll(n => n.type === View && flat(n.props.style).paddingTop === 16 && flat(n.props.style).paddingHorizontal === 20)[0];
  return {tree, root, parts, scroll, area};
}

// The end of the last row and the top of the button area, from the top of the sheet, with a long page scrolled to
// its end.
async function endOfPage(props, areaHeight) {
  const {root, scroll, area} = await open(props);
  await act(async () => area.props.onLayout?.({nativeEvent: {layout: {height: areaHeight}}}));
  // The first view of the sheet: the first child all the way down.
  let first = root;
  while (first && first.type !== ScrollView) first = first.children.find(c => typeof c !== 'string');
  const forced = first?.type === ScrollView && mockSystemBar;
  const viewportEnd = forced ? SHEET : SHEET - areaHeight;
  const automatic = scroll.props.contentInsetAdjustmentBehavior === 'automatic' && forced ? mockSafeBottom : 0;
  const {paddingBottom} = flat(scroll.props.contentContainerStyle);
  return {rowEnd: viewportEnd - automatic - paddingBottom, areaTop: SHEET - areaHeight};
}

const button = {label: 'Sign 4 items', onPress: () => {}};
const two = <><SheetButton label="Try again" /><SheetButton second label="Close" /></>;
const AREAS = [
  ['one button', {confirm: button}, 16 + 50],
  ['two buttons', {footer: two}, 16 + 50 + 16 + 50],
  ['an error above the button', {confirm: button, notice: <Text>This did not work.</Text>}, 16 + 40 + 12 + 50],
  ['a long error in the largest text', {confirm: button, notice: <Text>This did not work.</Text>}, 16 + 320 + 12 + 84],
  ['only an error', {notice: <Text>This did not work.</Text>}, 16 + 40],
];

describe.each([['iOS 26 and later', true], ['earlier iOS, and Android', false]])('%s', (_, systemBar) => {
  describe.each([['a home indicator', 34], ['no safe area', 0]])('with %s', (__, safeBottom) => {
    beforeEach(() => {
      mockSystemBar = systemBar;
      mockSafeBottom = safeBottom;
    });
    it.each(AREAS)('%s: the last row ends above it', async (___, props, inner) => {
      const {rowEnd, areaTop} = await endOfPage(props, inner + Math.max(safeBottom, 16) + 8);
      // 24: the space under the last row, not more and not less.
      expect(areaTop - rowEnd).toBe(24);
    });
  });
});

describe('the button area over the page (iOS 26 and later)', () => {
  beforeEach(() => {
    mockSystemBar = true;
    mockSafeBottom = 34;
  });
  it('is not see-through: a disabled button stands on the sheet colour, not on the text', async () => {
    const {area, root} = await open({confirm: {...button, disabled: true}});
    expect(flat(area.props.style).backgroundColor).toBe(flat(root.props.style).backgroundColor);
    expect(flat(area.props.style)).toMatchObject({position: 'absolute', left: 0, right: 0, bottom: 0});
  });
  it('a very long error scrolls in its own place, so the area leaves room for the page', async () => {
    const {area} = await open({confirm: button, notice: <Text>A long error</Text>});
    const own = area.findByType(ScrollView);
    const {height} = require('react-native').Dimensions.get('window');
    expect(flat(own.props.style)).toMatchObject({flexGrow: 0, maxHeight: Math.round(height * 0.3)});
    expect(own.findByType(Text).props.children).toBe('A long error');
  });
  it('a page with no button area keeps its own space at the end', async () => {
    const {scroll, area} = await open({});
    expect(area).toBeUndefined();
    expect(flat(scroll.props.contentContainerStyle).paddingBottom).toBe(34 + 8);
  });
});
