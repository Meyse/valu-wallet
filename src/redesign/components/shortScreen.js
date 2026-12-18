// A short phone (QA 2: 360 x 640 dp, Android 16): screens with a large picture make it smaller, or
// leave out the logo tile, so the title, the text and the buttons fit or scroll. Pure.
// The fan artwork (credentials/PassFan.js FAN_ART, PASS_FAN_WIDTH.intro), kept here so this file
// stays pure.
const FAN_ART = {width: 150, height: 112};
const INTRO_FAN = 300;

// Window heights (dp / pt) under this are short. A Pixel 9 (923) and every iPhone since the SE
// (667 is the smallest) are not; the 360 x 640 test phone is.
export const SHORT_SCREEN_H = 680;
export const isShortScreen = height => height < SHORT_SCREEN_H;

// The smallest intro fan (the HumanPass intro): below it the text scrolls instead.
export const INTRO_FAN_MIN = 120;
// What the HumanPass intro needs besides the fan at text size 1 on a short phone: the top bar,
// the title (one line), three lines of text, the gaps and the pinned buttons.
const INTRO_REST = 450;
// More text: about this much more height per step of text size.
const INTRO_TEXT_GROWTH = 180;

// The width of the intro fan (the HumanPass intro): 300, at most the step column; on a short phone
// as large as the room left by the title, the text and the buttons allows, never under
// INTRO_FAN_MIN.
export const introFanWidth = ({width, height, fontScale = 1}) => {
  const full = Math.min(INTRO_FAN, Math.min(342, width - 60));
  if (!isShortScreen(height)) return full;
  const room = height - INTRO_REST - Math.max(0, fontScale - 1) * INTRO_TEXT_GROWTH;
  const byHeight = (room * FAN_ART.width) / FAN_ART.height;
  return Math.round(Math.max(INTRO_FAN_MIN, Math.min(full, byHeight)));
};

// The "Get your HumanPass" sheet (VerifyIdentity, mode sheet; SheetScreen with fill). What its
// content needs besides the fan at text size 1, in dp, measured on a 360 x 640 Android phone
// (gesture bar, status bar 24): the handle and the top row 84, the content's top padding 24, the gap
// above the block 24, the block without the fan (the gap, the title 36, the gap, three lines of text
// 57) 133, the bottom padding 24, the button bar without the bottom inset (16, the button 50, 6, the
// text button 48, 8) 128. The fan box is 118 high per 150 of art width (PassFan FAN_BOX).
const SHEET_REST = 417;
// A short sheet drops the top padding to 8 and the gap above the block (24 + 16).
const SHEET_TIGHT_SAVING = 40;
const SHEET_MARGIN = 8;
const FAN_BOX_RATIO = 118 / 150;

// The fan width and the spacing of that sheet. `tight`: the full fan does not fit with the normal
// spacing, so the spacing is cut first (the content has no more room above the block), then the
// fan gets smaller, never under INTRO_FAN_MIN (then the content scrolls above the pinned buttons,
// as at a very large text size). A phone with the room keeps the full fan and the normal spacing.
// insetTop, insetBottom: the status bar and the bottom inset.
export const sheetFanLayout = ({width, height, fontScale = 1, insetTop = 0, insetBottom = 0}) => {
  const full = Math.min(INTRO_FAN, Math.min(342, width - 60));
  const free = height - insetTop - insetBottom - Math.max(0, fontScale - 1) * INTRO_TEXT_GROWTH - SHEET_MARGIN;
  if (free - SHEET_REST >= full * FAN_BOX_RATIO) return {fanWidth: full, tight: false};
  const byHeight = (free - (SHEET_REST - SHEET_TIGHT_SAVING)) / FAN_BOX_RATIO;
  return {fanWidth: Math.floor(Math.max(INTRO_FAN_MIN, Math.min(full, byHeight))), tight: true};
};

// Welcome to ValuMe: the scale of the hexagon, the pictures and the gaps of its card (1, smaller when
// the screen does not hold it with the title, the text and the button). The texts keep their size:
// at 0.8 the card is still about 180 wide inside, room for a full Valu ID on one line. viewport: the height of the scroll area; rest: the height of
// everything in it but the hexagon; hexHeight: the hexagon at scale 1. min: below it, the screen
// scrolls.
export const HEX_SCALE_MIN = 0.8;
export const hexScaleFor = ({viewport, rest, hexHeight, min = HEX_SCALE_MIN}) => {
  if (!(viewport > 0) || !(hexHeight > 0)) return 1;
  const fit = (viewport - rest) / hexHeight;
  return Math.max(min, Math.min(1, Math.floor(fit * 100) / 100));
};

// iOS: the space under a text button that ends a pinned group of actions (Layout.js,
// useLinkBottomGap). With a home indicator the button ends 4 above its zone; never less than the
// space under a filled button (bottomGap - 8).
export const linkBottomGap = (insetBottom, bottomGap) => Math.max(bottomGap - 8, insetBottom > 0 ? insetBottom + 4 : 0);

// The bottom actions of a step (Max, 2026-12-17: the buttons moved between Lock ValuMe and Create a
// Valu@ address). The room is a filled button, 6, and a text button. The filled button keeps one
// place on every step: when the group is shorter (no text button), the missing height goes under it.
// linkGap: the space under a text button that ends the group (useLinkBottomGap); natural: the
// height of the group; room: the height of a filled button, 6 and a text button.
export const actionsBottomPad = (linkGap, natural, room) => linkGap + Math.max(0, room - natural);
