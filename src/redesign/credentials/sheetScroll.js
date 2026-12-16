// Scroll state of a sheet with a button bar (SheetScreen). No React Native imports: unit tested.

// True when the end of the content is in view: nothing is under the button bar.
export function contentEndInView({offset, viewport, content}) {
  return offset + viewport >= content - 1;
}
