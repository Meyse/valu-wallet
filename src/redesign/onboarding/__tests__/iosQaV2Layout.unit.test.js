// iOS QA of mockup v2 (2026-12-16): the layout rules behind the fixes.
// - A focused field scrolls as far as its step's content goes (the password hint, and with large
//   text the Continue that ends the content), never so far that the field's label leaves the view.
// - Welcome to Valu Wallet keeps its hexagon at every text size on iOS; with large text the frame grows
//   taller around the card.
import {ADDRESS_TAIL_ROOM, revealTarget} from '../../components/revealTarget';
import {HEX_H, HEX_SLANT, HEX_W, hexPathSized} from '../../components/hexPath';
import {hexFrameFor} from '../../components/hexPath';

describe('revealTarget (iOS DenseScreen, a focused field)', () => {
  const field = {fieldTop: 400, fieldHeight: 50, visible: 300};

  it('shows the room under the field at least', () => {
    // 400 + 50 + 40 - 300 = 190; nothing more to show.
    expect(revealTarget({...field, end: 0})).toBe(190);
  });

  it('goes on to the end of the content (the hint, the inline Continue) while the label stays in view', () => {
    expect(revealTarget({...field, end: 300})).toBe(300);
  });

  it('never so far that the field top and its label leave the view', () => {
    // The label room above the field is 40: at most 400 - 40.
    expect(revealTarget({...field, end: 900})).toBe(360);
    // A field with extra room (password: meter, next field, hint) gives up all but 16 of it.
    expect(revealTarget({...field, extra: 500, end: 0})).toBe(384);
  });
});

describe('revealTarget (Android, tall field with the button at the end of the content)', () => {
  // 360 x 640 at the largest text: a 4-line field, then 200 of status line and Continue; 270 visible.
  const field = {fieldTop: 300, fieldHeight: 200, extra: 28, visible: 270, end: 500 + 200 + 24 - 270};

  it('the 72 under the field cap the scroll short of the button (iOS and before)', () => {
    expect(revealTarget(field)).toBe(428);
  });

  it('the address field (its last row under the name stays) lets the end show whole', () => {
    expect(revealTarget({...field, tailRoom: ADDRESS_TAIL_ROOM})).toBe(454);
  });
});

describe('Welcome to Valu Wallet hexagon with large text (iOS)', () => {
  it('a small card keeps the Figma proportions', () => {
    const frame = hexFrameFor({column: 293, cardHeight: 100});
    expect(frame.width).toBe(HEX_W);
    expect(frame.height).toBe(HEX_H);
  });

  it('takes the column up to 115 % of the Figma width, and grows taller around a tall card', () => {
    const frame = hexFrameFor({column: 335, cardHeight: 420});
    expect(frame.width).toBe(335);
    // The card and the room inside both pointed ends.
    expect(frame.height).toBeGreaterThanOrEqual(420 + 335 * HEX_SLANT);
    expect(hexFrameFor({column: 600, cardHeight: 0}).width).toBe(Math.round(HEX_W * 1.15));
  });

  it('errorRoom: the error text, the widest line of the card, stays inside the lower slanted sides', () => {
    for (const column of [234, 258, 293, 330, 337]) {
      const normal = hexFrameFor({column, cardHeight: 300});
      expect(normal.padTop).toBe(0);
      expect(normal.padBottom).toBe(0);
      const frame = hexFrameFor({column, cardHeight: 300, errorRoom: true});
      expect(frame.height).toBe(300 + frame.padTop + frame.padBottom);
      // The card is as wide as the frame minus 64 (WelcomeValuMe card maxWidth); at the distance r
      // from the bottom point the hexagon is width * r / slant wide inside its outline.
      const cardWidth = frame.width - 64;
      const slant = frame.width * HEX_SLANT;
      const inner = (frame.width * frame.padBottom) / slant;
      // 4 pt stroke and 12 of room on each side (rounding of the padding: 1).
      expect(inner).toBeGreaterThanOrEqual(cardWidth + 2 * 16 - 2);
      expect(frame.padBottom).toBeLessThanOrEqual(Math.round(slant));
    }
  });

  it('the taller path stays inside its box', () => {
    const d = hexPathSized(335, 520);
    const numbers = d.match(/-?\d+(\.\d+)?/g).map(Number);
    const xs = numbers.filter((n, i) => i % 2 === 0);
    const ys = numbers.filter((n, i) => i % 2 === 1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(335);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(520);
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });
});
