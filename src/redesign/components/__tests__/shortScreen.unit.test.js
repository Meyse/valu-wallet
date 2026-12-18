import {HEX_SCALE_MIN, INTRO_FAN_MIN, hexScaleFor, introFanWidth, isShortScreen, sheetFanLayout} from '../shortScreen';

describe('short phone sizes (QA 2, 360 x 640)', () => {
  it('only the short phone is short', () => {
    expect(isShortScreen(640)).toBe(true);
    expect(isShortScreen(667)).toBe(true);
    expect(isShortScreen(923)).toBe(false);
  });

  it('the intro fan keeps its size on a tall phone and shrinks on a short one', () => {
    expect(introFanWidth({width: 412, height: 923})).toBe(300);
    const small = introFanWidth({width: 360, height: 640});
    expect(small).toBeLessThan(300);
    expect(small).toBeGreaterThanOrEqual(INTRO_FAN_MIN);
    // More text: a smaller fan, never under the minimum.
    expect(introFanWidth({width: 360, height: 640, fontScale: 1.3})).toBeLessThan(small);
    expect(introFanWidth({width: 360, height: 640, fontScale: 2})).toBe(INTRO_FAN_MIN);
  });

  it('the hexagon scales to the room left, between the minimum and 1', () => {
    expect(hexScaleFor({viewport: 900, rest: 300, hexHeight: 326})).toBe(1);
    expect(hexScaleFor({viewport: 590, rest: 300, hexHeight: 326})).toBe(0.88);
    expect(hexScaleFor({viewport: 300, rest: 300, hexHeight: 326})).toBe(HEX_SCALE_MIN);
    expect(hexScaleFor({viewport: 0, rest: 300, hexHeight: 326})).toBe(1);
  });
});

describe('the HumanPass sheet fan (SheetScreen with a pinned button bar)', () => {
  const bars = {insetTop: 24, insetBottom: 24};
  it('a normal phone keeps the full fan and the normal spacing', () => {
    expect(sheetFanLayout({width: 412, height: 923, ...bars})).toEqual({fanWidth: 300, tight: false});
  });
  it('the 360 x 640 phone at the default text size cuts the spacing and the fan so the content fits', () => {
    expect(sheetFanLayout({width: 360, height: 640, ...bars})).toEqual({fanWidth: 263, tight: true});
  });
  it('a phone a little too low for the full fan only cuts the spacing', () => {
    expect(sheetFanLayout({width: 360, height: 700, ...bars})).toEqual({fanWidth: 300, tight: true});
    expect(sheetFanLayout({width: 360, height: 710, ...bars}).tight).toBe(false);
  });
  it('a larger bottom inset or text size shrinks the fan, never under the minimum', () => {
    expect(sheetFanLayout({width: 360, height: 640, insetTop: 24, insetBottom: 48}).fanWidth).toBeLessThan(263);
    expect(sheetFanLayout({width: 360, height: 640, fontScale: 2, ...bars}).fanWidth).toBe(INTRO_FAN_MIN);
  });
});
