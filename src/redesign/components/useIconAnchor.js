// Tells the background where the logo tile is, so the light set's halo (iconHalo.js) sits behind it
// on every phone and text size. Put ref and onLayout on a plain view around the tile (not the view
// that animates), and onLayout also on the group that places it.
import {useCallback, useRef} from 'react';

export default function useIconAnchor(background) {
  const ref = useRef(null);
  const onLayout = useCallback(() => {
    ref.current?.measureInWindow?.((x, y, w, h) => {
      if (h > 0 && background?.iconY) background.iconY.value = y + h / 2;
    });
  }, [background?.iconY]);
  return {ref, onLayout};
}
