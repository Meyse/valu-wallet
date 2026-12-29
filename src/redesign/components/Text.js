// Text and TextInput of the redesign. They follow the system text size (accessibility rule 6,
// .claude/skills/accessibility/SKILL.md): iOS Larger Text, Android font size.
// The app turns font scaling off for every Text and TextInput by default
// (patches/react-native+0.88.1.patch, see App.js) so that the old wallet screens keep their
// layout; the redesign turns it on here. Every file in src/redesign imports Text and TextInput from
// this file, not from react-native (`corepack pnpm a11y` fails otherwise).
//
// With a larger system text size a line limit (numberOfLines) would cut words off, so the text
// wraps instead and its row grows. Kept: a text that shrinks to fit (adjustsFontSizeToFit, it loses
// nothing), and a part that cannot grow, which says so with `fixedLines` and an "a11y-reason:"
// comment (the gate lists them). A part that cannot grow also caps its size with
// maxFontSizeMultiplier and an "a11y-reason:" comment.
//
// Caps (round 3). The default cap is 200 %: WCAG 1.4.4 asks for 200 % without loss of content or
// function, and the iOS accessibility sizes go to about 310 %, where a word no longer fits a phone
// column. Display text (DISPLAY_SIZE and up: screen and sheet titles, balances) is capped at 150 %:
// it is already large text (WCAG: 24 px and up), and at 150 % a 28 title is 42, three times the 14
// body text, while a 200 % title split single words ("Credenti / als"). A caller's own lower cap
// wins.
import React, {createContext, useCallback, useContext, useRef} from 'react';
import {useColors, useScheme} from '../theme/theme';
import {Platform, PixelRatio, StyleSheet, Text as NativeText, TextInput as NativeTextInput, useWindowDimensions} from 'react-native';

// a11y-reason: WCAG 1.4.4 asks for 200 %; past it the text keeps its 200 % size.
export const MAX_TEXT_SCALE = 2;
// a11y-reason: display text (24 and up) is large text already; 150 % keeps whole words on a phone.
export const DISPLAY_TEXT_SCALE = 1.5;
export const DISPLAY_SIZE = 24;
// From this system text size on (iOS: the largest normal size "XXXL" is 135 %, Android: 130 %),
// parts that sit side by side in a row stack (label above value, title above badge) and two-column
// grids take one column, so no column gets too narrow for a word. Below it the layout is the
// design's. At the default size (100 %) nothing changes.
export const STACK_SCALE = 1.3;

const capFor = (style, own) => {
  const size = StyleSheet.flatten(style)?.fontSize ?? 14;
  const cap = size >= DISPLAY_SIZE ? DISPLAY_TEXT_SCALE : MAX_TEXT_SCALE;
  return own != null ? Math.min(own, cap) : cap;
};

// Android 14 and later make large text grow less than small text, so a line height (a larger number than its font size)
// grows less than the letters: at 200 % a 22 / 28 title is drawn as 35 / 37, less than the 1.21 that Inter needs, and
// Android cuts the last line at the line height: the lower part of g and y was gone (QA on 320 dp, 2026-12-29). So with a
// larger system text size the line is as high as the font itself says. A text that does not grow keeps its line height.
const CURVED_SCALE = Platform.OS === 'android' && Platform.Version >= 34;
const wholeLines = (style, cap, fontScale) => {
  if (!CURVED_SCALE || !(fontScale > 1) || cap <= 1) return style;
  const {lineHeight, ...rest} = StyleSheet.flatten(style) ?? {};
  return lineHeight == null ? style : {...rest, includeFontPadding: false};
};

// The system text scale as the text uses it (capped at 200 %).
export function useTextScale() {
  const {fontScale} = useWindowDimensions();
  return Math.min(fontScale, MAX_TEXT_SCALE);
}

// true from STACK_SCALE on: shared rows, tiles and headers stack their parts.
export function useStacked() {
  return useWindowDimensions().fontScale >= STACK_SCALE;
}

// Styles for a row that stacks (useStacked): the row becomes a column; a part that had a share of the
// row (flex: 1) takes its content's height and the whole width.
export const stackStyles = StyleSheet.create({
  column: {flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start'},
  part: {flexGrow: 0, flexShrink: 0, flexBasis: 'auto', alignSelf: 'stretch', maxWidth: '100%'},
  start: {alignItems: 'flex-start'},
});

// The same outside a component (a style computed once); prefer useStacked, which follows a change.
export const isStacked = () => PixelRatio.getFontScale() >= STACK_SCALE;

// The visible label of a field whose input carries the same accessibilityLabel (accessibility rule 9:
// the label stays on the screen). Screen readers then read the name once, on the field (TalkBack
// round, 2026-12-14: "Account name" was read twice). Spread it on the label: <Text {...FIELD_LABEL}>.
export const FIELD_LABEL = {accessibilityElementsHidden: true, importantForAccessibility: 'no'};
// The same for a plain text field (not a password), on iOS only. TalkBack speaks the value of a
// filled text field and not its name (contentDescription); a password field speaks its name. On
// Android the visible label of a text field stays a stop of its own, so the name is heard.
export const TEXT_FIELD_LABEL = Platform.OS === 'ios' ? FIELD_LABEL : {};

// A sheet (components/Sheet.js) gives a register function here: the first header text inside it
// registers, and the screen reader focus goes to it when the sheet opens. register(node, true / false).
export const HeaderRegisterContext = createContext(null);

export function Text({fixedLines = false, numberOfLines, maxFontSizeMultiplier, ...props}) {
  const {fontScale} = useWindowDimensions();
  const cap = capFor(props.style, maxFontSizeMultiplier);
  const wraps = fontScale > 1 && !fixedLines && !props.adjustsFontSizeToFit;
  const register = useContext(HeaderRegisterContext);
  const shown = useRef(null);
  const headerRef = useCallback(
    node => {
      if (node) register?.(node, true);
      else if (shown.current) register?.(shown.current, false);
      shown.current = node;
    },
    [register],
  );
  const asSheetTitle = register && props.accessibilityRole === 'header' && props.ref == null;
  return (
    // a11y-reason: the default caps of this file (200 %, display text 150 %), see the top.
    <NativeText
      {...props}
      {...(asSheetTitle ? {ref: headerRef} : null)}
      style={wholeLines(props.style, cap, fontScale)}
      numberOfLines={wraps ? undefined : numberOfLines}
      maxFontSizeMultiplier={cap}
      allowFontScaling
    />
  );
}

// keyboardAppearance: dark or light, as the phone is set (the app itself follows the phone too, so the
// keyboard window agrees). Android ignores it: there the keyboard app picks the keyboard colour.
// Every redesign text field is this one (src/redesign/__tests__/systemUi.unit.test.js).
// selectionColor: Android paints it behind the selected text as it is. In the light set the opaque blue
// would leave the dark text at 3.1:1, so the highlight is a pale blue there; the handles stay blue.
export function TextInput({maxFontSizeMultiplier, ...props}) {
  const scheme = useScheme();
  const colors = useColors();
  const {fontScale} = useWindowDimensions();
  const cap = capFor(props.style, maxFontSizeMultiplier);
  const lightSelection =
    Platform.OS === 'android' && scheme === 'light' && props.selectionColor
      ? {selectionColor: colors.selection, selectionHandleColor: props.selectionHandleColor ?? props.selectionColor}
      : null;
  return (
    <NativeTextInput
      keyboardAppearance={scheme}
      {...props}
      {...lightSelection}
      style={wholeLines(props.style, cap, fontScale)}
      // a11y-reason: the default caps of this file (200 %, display text 150 %), see the top.
      maxFontSizeMultiplier={cap}
      allowFontScaling
    />
  );
}

// Focus helpers (TextInput.State.currentlyFocusedInput) stay where the code expects them.
TextInput.State = NativeTextInput.State;
