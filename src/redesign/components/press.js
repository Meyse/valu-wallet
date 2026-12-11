// Press feedback, per platform (DESIGN.md, "Platform: iOS" and "Platform: Android").
// Android: the Material ripple and no style change. iOS: the pressed style of the component.
import {Platform} from 'react-native';

const IS_ANDROID = Platform.OS === 'android';

// The ripple is the content colour at a low alpha: white on a dark fill, black on a light fill.
// It is the foreground of the Pressable. React Native does not shape a ripple to the corner radius:
// `rippleClip` in the style of the same Pressable cuts it to the rounded shape. Always use the two
// together. (A background ripple ignores `overflow`: its square corners show outside a pill.)
export const RIPPLE = IS_ANDROID ? {color: '#FFFFFF29', foreground: true} : undefined;
export const RIPPLE_ON_LIGHT = IS_ANDROID ? {color: '#00000029', foreground: true} : undefined;
export const rippleClip = IS_ANDROID ? {overflow: 'hidden'} : null;
// For an icon with no fill (the eye in a password field): a round ripple around the icon. It is
// drawn by the icon's own view, so it also shows inside a sheet.
export const RIPPLE_ICON = IS_ANDROID ? {color: '#FFFFFF29', borderless: true, radius: 20, foreground: true} : undefined;

// Use in a Pressable style function: `pressedStyle(pressed, styles.pressed)`.
export const pressedStyle = (pressed, style) => (pressed && !IS_ANDROID ? style : null);
