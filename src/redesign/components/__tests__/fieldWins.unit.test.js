// The field wins (Max, 2026-12-18): on the import screens a focused field stays in view above the
// keyboard at the largest text, before its label, hint or Continue. Android 360 x 640 at font 2.0
// and the largest display size: about 159 dp from the screen top to the keyboard, 55 under the top bar.
import {CRAMPED_ROOM, FIELD_EDGE, fieldInView, isCramped, revealTarget} from '../revealTarget';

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
