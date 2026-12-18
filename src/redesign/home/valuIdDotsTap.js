// The page dots' tap zones (no React Native imports: the sheet and its unit test share it). The dots
// sit together in the middle of the row, so the zones follow the dots, not thirds of the row: the
// zone of dot N is centred on dot N, neighbours split the space at the midpoint between their
// centres, and the outer zones reach out to the row's edges.
export const DOT_SIZE = 8;
export const DOT_GAP = 10;

// The page (0-based) for a tap at x dp from the row's left edge, in a row `rowWidth` wide.
export const dotsTapPage = (x, rowWidth, count = 3) => {
  const step = DOT_SIZE + DOT_GAP;
  const first = rowWidth / 2 - ((count - 1) * step) / 2;
  const page = Math.floor((x - first) / step + 0.5);
  return Math.max(0, Math.min(count - 1, page));
};
