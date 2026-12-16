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
export const revealTarget = ({fieldTop, fieldHeight, extra = 0, visible, end = 0}) => {
  const labelTop = fieldTop - FIELD_LABEL_ROOM;
  const fieldRoom = fieldTop + fieldHeight + REVEAL_MARGIN + extra - visible;
  return Math.min(Math.max(fieldRoom, end), labelTop);
};
