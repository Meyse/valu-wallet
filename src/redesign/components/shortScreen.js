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

// The space under the bottom actions of a step (Max, 2026-12-18, after "one bottom action area" of
// 2026-12-17). A filled button without a text button under it ends at bottomGap, the Paper spot
// (useBottomGap). With a text button the group ends at linkGap (useLinkBottomGap), so the filled
// button sits one row (6 and the text button) higher. link: the group ends with a text button.
export const actionsBottomPad = ({link, bottomGap, linkGap}) => (link ? linkGap : bottomGap);

// Welcome at large text (its one scrolling column, Welcome.js WelcomeLayout): true when the column is
// taller than the scroll area, so the actions are reached by a scroll. content and viewport: the
// heights of the scrolling content (at least the area, flexGrow) and of the scroll area.
export const flowOverflows = ({content, viewport}) => viewport > 0 && content > viewport + 1;

// The end of that column (Max, 2026-12-18; Android 360 x 640 at font 2.0 and the largest display
// size: "Profile recovery" sat under the gesture bar at the screen's foot, 18 dp of it showing). When
// the column scrolls, the scroll area ends at the system bar (marginBottom: the bottom inset), so no
// action is ever drawn in its zone, and the actions end bottomGap above the screen edge as before
// (paddingBottom: what is left of bottomGap above the bar). When it fits, nothing changes: the area
// runs to the screen edge and the actions end bottomGap above it.
export const flowEnd = ({overflow, insetBottom, bottomGap}) =>
  overflow
    ? {marginBottom: insetBottom, paddingBottom: Math.max(0, bottomGap - insetBottom)}
    : {marginBottom: 0, paddingBottom: bottomGap};
