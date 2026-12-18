// The ready Valu IDs whose tall sheet (ValuIdSheet.js) was just closed, while their "seen" write
// runs. Home leaves out their row at once: Home gets the focus back before the write lands (without
// this, Home would show the row once more, as a first showing, with its shine). Per profile and ID;
// the mark goes when the write settles (done: the stored "seen" hides the row; failed: the row
// shows again). No React Native imports: Home and the sheet share it.
const pending = new Map();
const keyOf = (accountHash, fqn) => `${accountHash}\u0000${fqn}`;

// Returns the function to call when the write settles.
export const noteValuIdSheetClosed = (accountHash, fqn) => {
  if (!accountHash || !fqn) return () => {};
  const key = keyOf(accountHash, fqn);
  const n = (pending.get(key) ?? 0) + 1;
  pending.set(key, n);
  let settled = false;
  return () => {
    if (settled) return;
    settled = true;
    const left = (pending.get(key) ?? 1) - 1;
    if (left > 0) pending.set(key, left);
    else pending.delete(key);
  };
};
export const valuIdClosedInSheet = (accountHash, fqn) => !!accountHash && !!fqn && pending.has(keyOf(accountHash, fqn));
