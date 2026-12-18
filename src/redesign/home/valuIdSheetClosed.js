// The ready Valu IDs whose tall sheet (ValuIdSheet.js) was closed in this app run. Home leaves out
// their row at once: the stored "seen" is written in the background, and Home gets the focus back
// before it lands (without this, Home would show the row once more, as a first showing, with its
// shine). No React Native imports: Home and the sheet share it.
const closedReady = new Set();
export const noteValuIdSheetClosed = fqn => {
  if (fqn) closedReady.add(fqn);
};
export const valuIdClosedInSheet = fqn => !!fqn && closedReady.has(fqn);
