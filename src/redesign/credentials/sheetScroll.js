// Scroll state of a sheet with a button bar (SheetScreen). No React Native imports: unit tested.

// True when the end of the content is in view: nothing is under the button bar.
export function contentEndInView({offset, viewport, content}) {
  return offset + viewport >= content - 1;
}

// The space that keeps the end of the page above a button area that lies over the scroll view. area: the height of
// the button area, with its part of the safe area. automatic: the system adds safeBottom to the inset by itself.
export const endInset = ({area, safeBottom = 0, automatic = false}) => Math.max(0, area - (automatic ? safeBottom : 0));
