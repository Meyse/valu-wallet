// Welcome shows a sheet again (or leaves Add account) when the user comes back to it from a lane.
// Only a focus that follows a blur is such a return. The first focus of the screen is not: React
// Navigation sends it after the screen's own mount effects (the parent navigator emits it), so in
// Add account it came after `start('create')` had already set the return marker, and the create
// path closed itself before the name step showed (QA 2026-12-08, D1).
import {useEffect, useRef} from 'react';

// What a return to Welcome does. which: the marker the lane left ('choose' | 'start' | 'ways' |
// 'backups' | null). 'exit': leave Add account (Back from its name step, marker 'choose'). 'start':
// Back from Create your Valu ID of "I'm new to Valu": no sheet, the run is dropped. 'ways' | 'backups'
// (the cloud backup list, Back from its password step): show that sheet again. null: nothing.
export const returnAction = ({add, which}) => {
  if (!which) return null;
  if (add && which === 'choose') return 'exit';
  return which;
};

// onReturn runs on each focus that follows a blur of this screen, never on its first focus.
export function useReturnFocus(navigation, onReturn) {
  const handler = useRef(onReturn);
  handler.current = onReturn;
  useEffect(() => {
    let left = false;
    const offBlur = navigation.addListener('blur', () => {
      left = true;
    });
    const offFocus = navigation.addListener('focus', () => {
      if (!left) return;
      left = false;
      handler.current();
    });
    return () => {
      offBlur();
      offFocus();
    };
  }, [navigation]);
}
