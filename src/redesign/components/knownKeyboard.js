// Android reports the keyboard only when it is fully up (keyboardDidShow). The height it reported
// last is kept here, from the first keyboard of the run (the unlock screen), so a sheet can start
// to rise when its field gets focus, together with the keyboard (Sheet.js).
import {Keyboard, Platform} from 'react-native';

let height = 0;

if (Platform.OS === 'android') {
  Keyboard.addListener('keyboardDidShow', e => {
    const h = e?.endCoordinates?.height ?? 0;
    if (h > 0) height = h;
  });
}

export const knownKeyboardHeight = () => height;
