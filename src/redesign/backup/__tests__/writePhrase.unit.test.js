// Backup > Write down your phrase on a short phone (QA 2026-12-18, Android 360 x 640: 4 of the 8
// words of a page showed). Layout is measured on a device; this test keeps what the code decides: all
// 8 words of a page are on the page, a short phone has no step icon and no step list and shows the
// scroll bar, a normal phone is as before (step icon, done and next steps, no extra scroll bar).
// Words are not logged or copied: the screen has no copy button and no log call.
import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';

let mockHeight = 640;
let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({width: 360, height: mockHeight, scale: 3, fontScale: mockFontScale}),
}));
const mockWords = Array.from({length: 24}, (_, i) => `word${i + 1}`);
jest.mock('../BackupContext', () => ({
  ...jest.requireActual('../BackupContext'),
  useBackup: () => ({phrase: mockWords}),
}));
jest.mock('../../components/useSecureScreen', () => ({__esModule: true, default: () => {}}));
// The dense screen draws its children and keeps its props for the test.
let mockDense = null;
jest.mock('../../components/Layout', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    DenseScreen: props => {
      mockDense = props;
      return <View>{props.children}</View>;
    },
    Heading: props => <View testID="heading" {...{icon: props.icon ? 'icon' : null}} />,
    StepList: ({done, next, children}) => <View testID="step-list" done={done} next={next}>{children}</View>,
    TopBar: () => null,
  };
});
jest.mock('../../components/StepIcons', () => ({__esModule: true, default: () => null}));
jest.mock('../../components/ValuButton', () => ({__esModule: true, default: () => null}));

const WritePhrase = require('../screens/WritePhrase').default;
const navigation = {addListener: () => () => {}, isFocused: () => true, goBack: jest.fn(), navigate: jest.fn()};

const render = () => {
  let tree;
  act(() => {
    tree = TestRenderer.create(<WritePhrase navigation={navigation} route={{}} />);
  });
  return tree;
};
const shownWords = tree => tree.root.findAll(n => typeof n.type === 'string' && /^phrase-shown-\d+$/.test(n.props.testID || '')).map(n => n.props.children);

describe('WritePhrase layout', () => {
  beforeEach(() => {
    mockDense = null;
  });

  it('360 x 640: all 8 words of the page, no step icon, no step list, the scroll bar shows', () => {
    mockHeight = 640;
    const tree = render();
    expect(shownWords(tree)).toEqual(mockWords.slice(0, 8));
    expect(tree.root.findAll(n => n.props.testID === 'step-list')).toHaveLength(0);
    expect(tree.root.find(n => n.props.testID === 'heading').props.icon).toBeNull();
    expect(mockDense.scrollBar).toBe(true);
    act(() => tree.unmount());
  });

  it('412 x 915 (a normal phone): the step icon and the step list as before, no extra scroll bar', () => {
    mockHeight = 915;
    const tree = render();
    expect(shownWords(tree)).toEqual(mockWords.slice(0, 8));
    const list = tree.root.find(n => n.props.testID === 'step-list');
    expect(list.props.done).toEqual(['Keep it secret']);
    expect(list.props.next).toEqual(['Verify it']);
    expect(tree.root.find(n => n.props.testID === 'heading').props.icon).toBe('icon');
    expect(mockDense.scrollBar).toBe(false);
    act(() => tree.unmount());
  });

  it('words per page stay 8 on every screen size; 3 pages of a 24-word phrase', () => {
    for (const height of [640, 915]) {
      mockHeight = height;
      const tree = render();
      // Each page: its own 8 words; "Next words" (the footer button) goes to the next page.
      for (const page of [0, 1, 2]) {
        expect(shownWords(tree)).toEqual(mockWords.slice(page * 8, page * 8 + 8));
        expect(mockDense.footer.props.label).toBe(page < 2 ? 'Next words' : 'Continue');
        if (page < 2) act(() => mockDense.footer.props.onPress());
      }
      act(() => tree.unmount());
    }
  });
});
