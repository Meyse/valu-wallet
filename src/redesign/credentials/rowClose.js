// The close button of a Home row (Max, 2026-12-16; home/IdentityRow.js). Pure, no imports (the
// Valu ID row loads it with no service). `close` of a row says what the button does:
// 'dismiss': a success row goes (the Valu ID ready row; later the HumanPass ready row).
// 'notNow': the same as the sheet's "Not now" (hidden until the next app start).
// Failure and in-progress rows have none: they keep the way to the fix, or say that the app waits.
export const ROW_CLOSE = Object.freeze({DISMISS: 'dismiss', NOT_NOW: 'notNow'});

// The screen reader name of a row's close button: what it closes ("Dismiss, Your Valu ID is ready").
export const rowCloseLabel = row => (row ? `Dismiss, ${row.title}` : 'Dismiss');
// "Not now" comes back at the next app start: the hint says it.
export const rowCloseHint = row => (row?.close === ROW_CLOSE.NOT_NOW ? 'Shows again the next time you open the app' : undefined);
