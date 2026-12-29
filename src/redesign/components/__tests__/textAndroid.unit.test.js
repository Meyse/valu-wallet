// Android 14 and later scale large text less than small text: a line height then grows less than the letters, and the
// lower part of g and y in the last line was cut (QA round 1 of the request sheets, 320 dp wide, largest font).
/* eslint-disable global-require */

function styleAt(fontScale, version, el) {
  jest.resetModules();
  const RN = require('react-native');
  RN.Platform.OS = 'android';
  Object.defineProperty(RN.Platform, 'Version', {value: version, configurable: true});
  jest.spyOn(RN, 'useWindowDimensions').mockReturnValue({width: 320, height: 569, scale: 2, fontScale});
  const React = require('react');
  const {act, create} = require('react-test-renderer');
  const {Text, TextInput} = require('../Text');
  const {input, ...props} = el;
  let tree;
  act(() => {
    tree = create(React.createElement(input ? TextInput : Text, props));
  });
  return RN.StyleSheet.flatten(tree.root.findByType(input ? RN.TextInput : RN.Text).props.style);
}
const title = {style: [{fontSize: 22, lineHeight: 28}, {color: 'red'}], children: 'Sign In'};

it('lets the font set the line height when the text is larger', () => {
  const style = styleAt(2, 36, title);
  expect(style).toEqual({fontSize: 22, color: 'red', includeFontPadding: false});
  expect(styleAt(2, 36, {input: true, style: {fontSize: 16, lineHeight: 19}}).lineHeight).toBeUndefined();
});

it('keeps the design at the normal size, before Android 14, and for a text that does not grow', () => {
  expect(styleAt(1, 36, title).lineHeight).toBe(28);
  expect(styleAt(2, 33, title).lineHeight).toBe(28);
  expect(styleAt(2, 36, {style: {fontSize: 36, lineHeight: 44}, maxFontSizeMultiplier: 1, children: 'A'}).lineHeight).toBe(44);
});
