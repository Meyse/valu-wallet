// Scroll state of a sheet with a button bar (SheetScreen). No React Native imports: unit tested.

// True when the end of the content is in view: nothing is under the button bar.
export function contentEndInView({offset, viewport, content}) {
  return offset + viewport >= content - 1;
}

// The space that keeps the end of the page above a button area that lies over the scroll view. area: the height of
// the button area, with its part of the safe area. automatic: the system adds safeBottom to the inset by itself.
export const endInset = ({area, safeBottom = 0, automatic = false}) => Math.max(0, area - (automatic ? safeBottom : 0));

// How far to scroll (0: not) so that a field with its label and status line shows between viewTop and viewBottom (all in
// the window). Its end needs `room` under it. When it does not fit, its start wins: the label and the field.
export const revealDelta = ({top, bottom, viewTop, viewBottom, room = 16}) => {
  const toTop = top - viewTop;
  const over = bottom + room - viewBottom;
  if (toTop < 0) return toTop;
  return over > 1 ? Math.min(over, toTop) : 0;
};
