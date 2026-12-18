// The scroll target of the iOS DenseScreen for a focused field (Layout.js). A file of its own, so
// tests can read it without the native modules of Layout.js.

// Room under the focused text input: the rest of its pill (about 14) and a one-line error (22).
export const REVEAL_MARGIN = 40;
// The label above a field: its top shows with the field.
export const FIELD_LABEL_ROOM = 40;

// Where the scroll goes for a focused field (iOS DenseScreen): as far as the content goes, so what
// follows the field (a hint, and with large text the button that ends the content) shows too, but
// never so far that the field's own top and its label leave the view; at least so far that the room
// under the field (REVEAL_MARGIN and the field's extra) shows. iOS QA of mockup v2: on the SE the
// password hint was cut under Continue, and at the largest text Continue (the end of the content)
// stayed under the keyboard because the scroll stopped at the field.
// end: the scroll position at which the end to show (the step's block, or all the content) is in view.
// A field with extra room (the password field: meter, next field, hint) may give up most of its
// label room: the hint under the fields must not stay under the button (iOS re-check, SE, Create
// password with the first field focused: the hint was half cut by Continue).
export const FIELD_LABEL_ROOM_MIN = 16;
// A tall field (a long name over several lines at large text) may scroll up too, as long as its last
// FIELD_TAIL_ROOM stays in view, so the button after it shows whole and never as a strip (iOS
// re-check, SE at the largest text: Continue was a 24 pt strip above the keyboard).
export const FIELD_TAIL_ROOM = 72;
// Android, largest text, button in the content (Android QA, 360 x 640): about 224 visible above the
// keyboard. The address field (Create a Valu@ address) passes no cap: its end is the button (Layout.js),
// and the name's lines may go under the top bar, so Continue shows whole. With the one-line status the
// ".valuid@" row and the status stay in view; a status of 3 or more lines (offline, mainnet) leaves no
// room for all, and Continue wins (Android QA: with a cap at the field's bottom Continue stayed under
// the keyboard). iOS passes no tailRoom.
export const ADDRESS_TAIL_ROOM = -Infinity;
export const revealTarget = ({fieldTop, fieldHeight, extra = 0, visible, end = 0, tailRoom = FIELD_TAIL_ROOM}) => {
  const labelTop =
    extra > 0
      ? Math.max(fieldTop - FIELD_LABEL_ROOM_MIN, fieldTop + fieldHeight - tailRoom)
      : fieldTop - FIELD_LABEL_ROOM;
  const fieldRoom = fieldTop + fieldHeight + REVEAL_MARGIN + extra - visible;
  return Math.min(Math.max(fieldRoom, end), labelTop);
};

// The field wins (Max, 2026-12-18, import screens at the largest text): whatever else the scroll
// would show (a hint, the button, the label), the focused field's own box stays in view, its edge
// FIELD_EDGE inside the scroll area. When the area is shorter than the field, its top wins (the
// start of the key, the slot number). to: the target so far; visible: the scroll area's height.
export const FIELD_EDGE = 4;
export const fieldInView = ({to, fieldTop, fieldHeight, visible}) =>
  Math.min(Math.max(to, fieldTop + fieldHeight + FIELD_EDGE - visible), fieldTop - FIELD_EDGE);

// Android, pinFooter (the import screens): with the keyboard open, the scroll area between the top
// bar and the pinned Continue (and the word bar) cannot hold the focused field's own box with its
// FIELD_EDGE on both sides, the room fieldInView keeps (360 x 640 at font 2.0 and the largest display
// size: about 55 dp under the top bar, a key field of 80). Then the screen is cramped: Continue ends
// the content and the top bar scrolls with it (DenseScreenAndroid), until the keyboard closes.
// The label room is no part of the fit: the pinned layout gives it up (fieldInView) before the top
// bar or Continue. A check that asked for it too made the phrase screen cramped at default text on
// 360 x 640 (62 dp for the 50 dp slot input: Android check of f14042ea, the top bar scrolled away).
export const CRAMPED_ROOM = 2 * FIELD_EDGE;
export const isCramped = ({visible, fieldHeight}) => visible < fieldHeight + CRAMPED_ROOM;

// pinFooter at rest (Max, 2026-12-18: the largest text on 360 x 640, keyboard closed: the pinned
// Continue and its room took the screen, only the icon and half the title showed). The footer stays
// pinned while what must show on arrival (the heading and the first field: end, from the top of the
// scrolling content) fits above it. Else it ends the scrolling content until the keyboard opens.
// area: the height from the top of the scroll area to the screen's end with the footer in the
// content; footer: the height of the pinned footer (its gaps included). The two add up the same in
// either place, so the answer does not change when the footer moves.
export const footerInContentAtRest = ({end, area, footer}) => end > area - footer;

// Where a reveal scrolls to (pinFooter, Android): on to when that is further down than the scroll
// now, and back up when the field's top has gone above the area's top (Android check, 360 x 640,
// word 23 focused, "ac" typed: the slot's top edge was cut under the top bar, because a reveal only
// ever scrolled down). Else null: stay. offset: the scroll position now.
export const revealScrollTo = ({to, offset, fieldTop}) => {
  if (to > offset + 1) return to;
  const topEdge = fieldTop - FIELD_EDGE;
  return offset > topEdge + 1 ? Math.min(to, topEdge) : null;
};
