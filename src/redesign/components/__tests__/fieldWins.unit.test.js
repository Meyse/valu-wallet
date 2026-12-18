// The field wins (Max, 2026-12-18): on the import screens a focused field stays in view above the
// keyboard at the largest text, before its label, hint or Continue. Android 360 x 640 at font 2.0
// and the largest display size: about 159 dp from the screen top to the keyboard, 55 under the top bar.
import {CRAMPED_ROOM, FIELD_EDGE, fieldInView, footerInContentAtRest, isCramped, revealScrollTo, revealTarget} from '../revealTarget';

describe('fieldInView', () => {
  it('leaves a target that already shows the field alone', () => {
    // Field 400 to 450 in a 300 view: 190 shows it with its room.
    expect(fieldInView({to: 190, fieldTop: 400, fieldHeight: 50, visible: 300})).toBe(190);
  });

  it('scrolls on until the field bottom is in view, when the label room would cut it', () => {
    // Phrase slot (52) in a 59 high area above the word bar: the label cap (fieldTop - 40) cut it.
    const field = {fieldTop: 400, fieldHeight: 50, visible: 59};
    const capped = revealTarget({...field, end: 0, tailRoom: Infinity});
    expect(capped).toBe(360);
    expect(fieldInView({...field, to: capped})).toBe(400 + 50 + FIELD_EDGE - 59);
  });

  it('keeps the field top when the area is shorter than the field', () => {
    expect(fieldInView({to: 0, fieldTop: 400, fieldHeight: 160, visible: 119})).toBe(400 - FIELD_EDGE);
  });

  it('brings a field back whose top went above the view', () => {
    expect(fieldInView({to: 500, fieldTop: 400, fieldHeight: 50, visible: 300})).toBe(400 - FIELD_EDGE);
  });
});

describe('isCramped (Android, pinFooter)', () => {
  it('the key field under the top bar with Continue pinned at font 2.0 does not fit', () => {
    // 55 under the top bar minus the pinned Continue (12 + 65 + 12): no room at all.
    expect(isCramped({visible: 0, fieldHeight: 78})).toBe(true);
    expect(isCramped({visible: 55, fieldHeight: 78})).toBe(true);
  });

  it('normal text on the same phone keeps the top bar and Continue pinned', () => {
    // Key screen: about 170 above Continue for the key field.
    expect(isCramped({visible: 170, fieldHeight: 78})).toBe(false);
  });

  it('the phrase screen at default text on 360 x 640 with the word chips keeps the top bar and Continue pinned', () => {
    // Android check of 091b7440 and f14042ea (word 1 focused, "ac" typed), in dp. The keyboard's top
    // edge is at 312 (the screenshot; its height and the navigation bar are the system's).
    const keyboardTop = 312;
    // Layout.js: the scroll area starts under the top bar, marginTop top + BACK_SIZE + 8, where
    // top = useTopBarTop() = status bar 24 + 8 and BACK_SIZE = 48 on Android.
    const scrollTop = 24 + 8 + 48 + 8;
    // Layout.js styles.footer paddingTop 12, Continue (ValuButton BUTTON_HEIGHT) 50, then
    // KEYBOARD_GAP 12 above the keyboard bar.
    const footer = 12 + 50 + 12;
    // PhraseGrid.js WordSuggestionBar at default text: three chips wrap to two rows of 32
    // (styles.chip minHeight), paddingVertical 8 and gap 8 (styles.chips).
    const chipBar = 8 + 32 + 8 + 32 + 8;
    const visible = keyboardTop - scrollTop - chipBar - footer;
    expect(visible).toBe(62);
    // PhraseGrid.js: the focused input is 50 (styles.input minHeight) in the 52 slot (styles.slot).
    expect(isCramped({visible, fieldHeight: 50})).toBe(false);
    expect(isCramped({visible, fieldHeight: 52})).toBe(false);
    // Pinned, the slot then shows whole with its edge, under the top bar and above Continue.
    const fieldTop = 400;
    const to = fieldInView({to: revealTarget({fieldTop, fieldHeight: 50, visible, end: 0, tailRoom: Infinity}), fieldTop, fieldHeight: 50, visible});
    expect(to).toBeLessThanOrEqual(fieldTop - FIELD_EDGE);
    expect(to + visible).toBeGreaterThanOrEqual(fieldTop + 50 + FIELD_EDGE);
  });

  it('the label room is no part of the fit, the field box with its edge is', () => {
    expect(isCramped({visible: 50 + 2 * FIELD_EDGE, fieldHeight: 50})).toBe(false);
    expect(isCramped({visible: 50 + 2 * FIELD_EDGE - 1, fieldHeight: 50})).toBe(true);
    expect(CRAMPED_ROOM).toBe(2 * FIELD_EDGE);
  });
});

// pinFooter at rest (Max, 2026-12-18): with the keyboard closed Continue is pinned only while the
// heading and the first field show above it. Heights in dp, worked by hand from the styles:
// the scroll area starts at top + BACK_SIZE + 8 (Layout.js: status bar 24 + 8, 48, 8 = 88); the
// content at CONTENT_TOP 32; Heading: StepIcon 48, gap 16, title (type.title line 36, at most 150 %:
// 54), gap 8, body (type.bodyLarge line 19, at most 200 %: 38); ImportPhrase content gap 24; the
// slot's input 50 inside its 1 dp border. The pinned footer: styles.footer paddingTop 12, Continue,
// then the Paper spot (useBottomGap: gesture bar inset 24 + 16).
describe('footerInContentAtRest (phrase screen, Android 360 x 640)', () => {
  const scrollTop = 24 + 8 + 48 + 8;
  const slotEnd = heading => 32 + heading + 24 + 1 + 50 + FIELD_EDGE;

  it('default text: the heading (title on two lines) and word 1 show, Continue stays pinned', () => {
    const heading = 48 + 16 + 2 * 36 + 8 + 19;
    const area = 640 - scrollTop;
    const footer = 12 + 50 + 24 + 16;
    expect(slotEnd(heading)).toBe(274);
    expect(footerInContentAtRest({end: slotEnd(heading), area, footer})).toBe(false);
  });

  it("Max's case, largest text and display size (about 303 x 536): Continue ends the content, the heading shows whole", () => {
    // Title "Enter / your 24 / words" (3 lines of 54), body 3 lines of 38; Continue about 60 high
    // with its 200 % label (Max's screenshot, 1.48 px a dp).
    const heading = 48 + 16 + 3 * 54 + 8 + 3 * 38;
    const area = 536 - scrollTop;
    const footer = 12 + 60 + 24 + 16;
    expect(footerInContentAtRest({end: slotEnd(heading), area, footer})).toBe(true);
    // In the content, nothing is pinned under the scroll area: the whole heading is above its end.
    expect(32 + heading).toBeLessThanOrEqual(area);
  });

  it('the edge: the end on the pinned footer top still fits, one more dp does not', () => {
    // Area 448 (536 - 88), footer 112: the pinned footer starts 336 below the scroll area top.
    expect(footerInContentAtRest({end: 336, area: 448, footer: 112})).toBe(false);
    expect(footerInContentAtRest({end: 337, area: 448, footer: 112})).toBe(true);
  });
});

describe('revealScrollTo (pinFooter, Android)', () => {
  it('scrolls down when the target is further down', () => {
    expect(revealScrollTo({to: 300, offset: 200, fieldTop: 400})).toBe(300);
  });

  it('scrolls back up when the field top is above the area (the cut edge)', () => {
    // Field top 400: its edge shows from 396. At 405 the top is cut by 9: back to 396.
    expect(revealScrollTo({to: 396, offset: 405, fieldTop: 400})).toBe(396);
    expect(revealScrollTo({to: 380, offset: 405, fieldTop: 400})).toBe(380);
    expect(revealScrollTo({to: 500, offset: 405, fieldTop: 400})).toBe(500);
  });

  it('stays when the field shows', () => {
    expect(revealScrollTo({to: 396, offset: 396, fieldTop: 400})).toBeNull();
    expect(revealScrollTo({to: 396, offset: 397, fieldTop: 400})).toBeNull();
    expect(revealScrollTo({to: 390, offset: 350, fieldTop: 400})).toBe(390);
  });
});
