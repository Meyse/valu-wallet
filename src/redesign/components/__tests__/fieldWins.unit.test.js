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
    // Key screen about 170, phrase screen about 115 above Continue and the word bar.
    expect(isCramped({visible: 170, fieldHeight: 78})).toBe(false);
    expect(isCramped({visible: 115, fieldHeight: 50})).toBe(false);
  });

  it('needs the field and a little room', () => {
    expect(isCramped({visible: 50 + CRAMPED_ROOM, fieldHeight: 50})).toBe(false);
    expect(isCramped({visible: 50 + CRAMPED_ROOM - 1, fieldHeight: 50})).toBe(true);
  });
});
