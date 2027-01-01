// Press feedback, per platform (DESIGN.md, "Platform: iOS" and "Platform: Android").
// Android: the Material ripple and no style change. iOS: the pressed style of the component.
import {Platform} from 'react-native';
import {useColors} from '../theme/theme';

const IS_ANDROID = Platform.OS === 'android';

// The ripple is the content colour at a low alpha: white on a dark fill, black on a light fill.
// It is the foreground of the Pressable. React Native does not shape a ripple to the corner radius:
// `rippleClip` in the style of the same Pressable cuts it to the rounded shape. Always use the two
// together. (A background ripple ignores `overflow`: its square corners show outside a pill.)
export const rippleClip = IS_ANDROID ? {overflow: 'hidden'} : null;

// A pressable row inside a rounded card that has padding at its sides: the row reaches the edges of the card, so its
// ripple fills the card's whole width. `rippleClip` on the card cuts the ripple of the first and the last row at the
// rounded corners. The content does not move. rowInCard.left: only its left side (a button follows at the right).
const reach = side => ({left: {marginLeft: -side, paddingLeft: side}, both: {marginHorizontal: -side, paddingHorizontal: side}});
const NO_REACH = {left: null, both: null};
export const rowInCard = side => (IS_ANDROID ? reach(side) : NO_REACH);

// RIPPLE: on the page, a card or a sheet. RIPPLE_ON_PRIMARY: on the primary fill.
// RIPPLE_ICON: an icon with no fill (the eye in a password field): a round ripple around the icon.
// It is drawn by the icon's own view, so it also shows inside a sheet.
const ripplesOf = colors => ({
  RIPPLE: {color: colors.ripple, foreground: true},
  RIPPLE_ON_PRIMARY: {color: colors.rippleOnPrimary, foreground: true},
  RIPPLE_ON_ACCENT: {color: colors.rippleOnAccent, foreground: true},
  RIPPLE_ICON: {color: colors.ripple, borderless: true, radius: 20, foreground: true},
});
const RIPPLES = new Map();
const NONE = {};
export function useRipples() {
  const colors = useColors();
  if (!IS_ANDROID) return NONE;
  if (!RIPPLES.has(colors)) RIPPLES.set(colors, ripplesOf(colors));
  return RIPPLES.get(colors);
}

// Use in a Pressable style function: `pressedStyle(pressed, styles.pressed)`.
export const pressedStyle = (pressed, style) => (pressed && !IS_ANDROID ? style : null);
