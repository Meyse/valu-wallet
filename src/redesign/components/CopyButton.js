// The one copy control next to a value (an address, a transaction id, a message): a round icon
// button (DESIGN.md, Icon button: 44 x 44, fill #FFFFFF1A, no border). After a press the icon is a
// check mark for a moment and screen readers hear "Copied". A sheet whose main action is the copy
// (Receive: "Copy address") uses a full button with the same two icons and the same hook (useCopy).
// The copied values are sensitive: nothing here logs them.
import React from 'react';
import {Pressable} from 'react-native';
import {SvgXml} from 'react-native-svg';
import {themedStyles, useColors} from '../theme/theme';
import {themedSvg} from '../theme/themedSvg';
import {pressedStyle, rippleClip, useRipples} from './press';
import {useCopy} from './useCopy';

// Figma "Copy address": two overlapping rounded squares; the check mark of its "Copied" state.
export const COPY_ICON =
  '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="7" y="7" width="9.5" height="9.5" rx="2" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M13 7V5.5C13 4.4 12.1 3.5 11 3.5H5.5C4.4 3.5 3.5 4.4 3.5 5.5V11C3.5 12.1 4.4 13 5.5 13H7" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const COPIED_ICON =
  '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4.5 10.5L8 14L15.5 6.5" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// value: the text to copy. label: what it is, for screen readers ("address", "transaction ID").
export default function CopyButton({value, label, testID}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const {copied, copy} = useCopy(value);
  return (
    <Pressable
      onPress={copy}
      accessibilityRole="button"
      accessibilityLabel={copied ? `Copied ${label}` : `Copy ${label}`}
      testID={testID}
      hitSlop={2}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.button, pressedStyle(pressed, styles.pressed)]}>
      <SvgXml xml={themedSvg(copied ? COPIED_ICON : COPY_ICON, colors)} width={20} height={20} />
    </Pressable>
  );
}

const useStyles = themedStyles(colors => ({
  button: {width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fillIconButton, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.8},
}));
