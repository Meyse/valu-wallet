// Where a long Valu ID may wrap on iOS (iOS QA 2026-12-15): after each "_" and before ".valuid@",
// never inside a word. Without these points the line broke anywhere ("...5492.va" / "luid@", a lone
// "@"). A zero-width space is only a break point: it shows nothing, and the accessibility labels and
// the copied text use the plain ID. Android keeps its own wrapping (round 4 and 5 passed there).
import {Platform} from 'react-native';

export const ZWSP = '​';

export const breakableId = (id, platform = Platform.OS) => {
  const text = String(id ?? '');
  if (platform !== 'ios') return text;
  return text.replace(/_/g, `_${ZWSP}`).replace(/\.(?=[^.]*@$)/, `${ZWSP}.`);
};
