import {dotsTapPage} from '../valuIdDotsTap';

describe('dotsTapPage', () => {
  // Row 144 wide: dot centres at 54, 72, 90; boundaries at 63 and 81.
  it('maps a tap on a visible dot to its page', () => {
    expect(dotsTapPage(54, 144)).toBe(0);
    expect(dotsTapPage(72, 144)).toBe(1);
    expect(dotsTapPage(90, 144)).toBe(2);
  });
  it('splits at the midpoints and extends the outer zones to the edges', () => {
    expect(dotsTapPage(62.9, 144)).toBe(0);
    expect(dotsTapPage(63, 144)).toBe(1);
    expect(dotsTapPage(80.9, 144)).toBe(1);
    expect(dotsTapPage(81, 144)).toBe(2);
    expect(dotsTapPage(0, 144)).toBe(0);
    expect(dotsTapPage(144, 144)).toBe(2);
    expect(dotsTapPage(-5, 144)).toBe(0);
  });
});
