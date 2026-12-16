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
// Android (Android QA, 360 x 640 at the largest text): the viewport above the keyboard is so short
// that the 72 above cut Continue to its top half (field of 4 lines, status line, Continue after it:
// more than visible - 72 under the field). With the button at the end of the content the scroll may
// go on until only the field's last line (FIELD_LAST_LINE_ROOM) is in view. iOS passes no tailRoom.
export const FIELD_LAST_LINE_ROOM = 40;
export const revealTarget = ({fieldTop, fieldHeight, extra = 0, visible, end = 0, tailRoom = FIELD_TAIL_ROOM}) => {
  const labelTop =
    extra > 0
      ? Math.max(fieldTop - FIELD_LABEL_ROOM_MIN, fieldTop + fieldHeight - tailRoom)
      : fieldTop - FIELD_LABEL_ROOM;
  const fieldRoom = fieldTop + fieldHeight + REVEAL_MARGIN + extra - visible;
  return Math.min(Math.max(fieldRoom, end), labelTop);
};
