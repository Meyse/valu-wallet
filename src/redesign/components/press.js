// Press feedback, per platform (DESIGN.md, "Platform: iOS" and "Platform: Android").
// Android: the Material ripple and no style change. iOS: the pressed style of the component.
import {Platform} from 'react-native';

const IS_ANDROID = Platform.OS === 'android';

// The ripple is the content colour at a low alpha: white on a dark fill, black on a light fill.
// It stays inside the Pressable and follows its corner radius.
export const RIPPLE = IS_ANDROID ? {color: '#FFFFFF29'} : undefined;
export const RIPPLE_ON_LIGHT = IS_ANDROID ? {color: '#00000029'} : undefined;
// For an icon with no fill (the eye in a password field): a round ripple around the icon.
export const RIPPLE_ICON = IS_ANDROID ? {color: '#FFFFFF29', borderless: true, radius: 20} : undefined;

// Use in a Pressable style function: `pressedStyle(pressed, styles.pressed)`.
export const pressedStyle = (pressed, style) => (pressed && !IS_ANDROID ? style : null);
