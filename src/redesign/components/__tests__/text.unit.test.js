// Rule 6 (.claude/skills/accessibility/SKILL.md): redesign text follows the system text size, while
// the app's default (patches/react-native+0.88.1.patch) keeps it off for the old wallet screens.
import React from 'react';
import {Text as NativeText, TextInput as NativeTextInput} from 'react-native';
import {act, create} from 'react-test-renderer';
import {Text, TextInput} from '../Text';

const render = (el) => {
  let tree;
  act(() => {
    tree = create(el);
  });
  return tree.root;
};

it('turns font scaling on for Text and TextInput, also when a caller passes false', () => {
  expect(render(<Text allowFontScaling={false}>Balance</Text>).findByType(NativeText).props.allowFontScaling).toBe(true);
  expect(render(<TextInput />).findByType(NativeTextInput).props.allowFontScaling).toBe(true);
});

it('keeps a cap and the focus helpers', () => {
  expect(render(<Text maxFontSizeMultiplier={1.5}>A</Text>).findByType(NativeText).props.maxFontSizeMultiplier).toBe(1.5);
  expect(TextInput.State.currentlyFocusedInput).toBe(NativeTextInput.State.currentlyFocusedInput);
});

describe('a line limit at a larger system text size', () => {
  const ReactNative = require('react-native');
  const at = (fontScale) => jest.spyOn(ReactNative, 'useWindowDimensions').mockReturnValue({width: 393, height: 852, scale: 3, fontScale});
  afterEach(() => jest.restoreAllMocks());
  const lines = (el) => render(el).findByType(NativeText).props.numberOfLines;

  it('keeps it at the default size', () => {
    at(1);
    expect(lines(<Text numberOfLines={1}>Profile name</Text>)).toBe(1);
  });

  it('lifts it at a larger size, so the text wraps instead of being cut', () => {
    at(2);
    expect(lines(<Text numberOfLines={1}>Profile name</Text>)).toBeUndefined();
  });

  it('keeps it for a text that shrinks to fit, and for a part marked fixedLines', () => {
    at(2);
    expect(lines(<Text numberOfLines={1} adjustsFontSizeToFit>12,000.00</Text>)).toBe(1);
    expect(lines(<Text numberOfLines={1} fixedLines>Tab</Text>)).toBe(1);
  });
});
