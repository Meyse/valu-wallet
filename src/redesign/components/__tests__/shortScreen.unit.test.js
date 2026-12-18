import {HEX_SCALE_MIN, INTRO_FAN_MIN, hexScaleFor, introFanWidth, isShortScreen} from '../shortScreen';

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

describe('Write down your phrase on a short phone', () => {
  const {compactPhrasePage} = require('../shortScreen');
  it('only a short phone (360 x 640, an iPhone SE) leaves out the step icon and the step list', () => {
    expect(compactPhrasePage(640)).toBe(true);
    expect(compactPhrasePage(667)).toBe(true);
    expect(compactPhrasePage(915)).toBe(false);
    expect(compactPhrasePage(923)).toBe(false);
  });
});
