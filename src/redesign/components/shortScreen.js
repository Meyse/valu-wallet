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

// Welcome to Valu Wallet: the scale of the hexagon, the pictures and the gaps of its card (1, smaller when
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

// Backup > Write down your phrase (backup/screens/WritePhrase.js) on a short phone (QA, 2026-12-18,
// Android 360 x 640, default text: 4 of the 8 words of a page showed under the step icon, the done
// step, the text and the next step, above the pinned button). On a short phone the page leaves out
// the step icon and the step list, so the heading and the 8 words come first (about 400 dp of
// content at default text, which the room between the top bar and the button holds); at larger text
// the words scroll inside the page, with a scroll bar that shows there is more. A tall phone keeps
// the design as it is.
export const compactPhrasePage = height => isShortScreen(height);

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

// Welcome at large text, a column taller than the screen (Max, 2026-12-18; Android 320 x 569 dp at
// font 2.0: "Profile recovery" was below the fold on arrival). The column gives up, in this order
// and only as much as it must: the space under the title (group paddingBottom 54 down to 0; the 24
// of centerFlow stays above the buttons), the logo-to-title gap (40 down to 24), then the logo
// frame (112 down to 84, the tile scales with it). The 12 between the buttons and the 6 above
// "Profile recovery" stay. need: how much taller than the screen the full column is (dp), measured
// from parts the cuts do not change, so the result does not feed back into the next measure. miss:
// what is still too tall after every cut; the column then scrolls (flowEnd).
export const WELCOME_COLUMN = {pad: 54, gap: 40, gapMin: 24, logo: 112, logoMin: 84};
export const welcomeColumnFit = need => {
  const {pad, gap, gapMin, logo, logoMin} = WELCOME_COLUMN;
  // The same 1 dp slack as flowOverflows: a column that fits by that is left as it is.
  let left = need > 1 ? Math.ceil(need) : 0;
  const cut = most => {
    const c = Math.min(left, most);
    left -= c;
    return c;
  };
  return {pad: pad - cut(pad), gap: gap - cut(gap - gapMin), logo: logo - cut(logo - logoMin), miss: left};
};

// That need: the column as drawn at full size (paddingTop, logo, gap, the title block, the space
// under it, the actions without their bottom pad) plus the space the actions end above the screen
// edge, less the height of the screen area. endGap: Math.max(bottomGap, insetBottom), the larger of
// the two ends of flowEnd, so a column that fits here also fits once it stops scrolling.
export const welcomeColumnNeed = ({screen, paddingTop, copy, actions, endGap}) => {
  if (!(screen > 0) || !(copy > 0) || !(actions > 0)) return 0;
  const {pad, gap, logo} = WELCOME_COLUMN;
  const under = 24; // centerFlow paddingBottom, kept
  return paddingTop + logo + gap + copy + pad + under + actions + endGap - screen;
};
