import {HEX_SCALE_MIN, INTRO_FAN_MIN, flowEnd, flowOverflows, hexScaleFor, introFanWidth, isShortScreen} from '../shortScreen';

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

// Welcome at large text (Android 360 x 640 at font 2.0 and density 360: 320 x 569 dp, gesture bar 24,
// bottomGap 24 + 16 = 40): the column of logo, title and actions is about 70 dp taller than the screen.
describe('Welcome scrolling column', () => {
  it('overflows only when the content is taller than the scroll area', () => {
    expect(flowOverflows({content: 639, viewport: 569})).toBe(true);
    // flexGrow: a column that fits is as tall as the area.
    expect(flowOverflows({content: 569, viewport: 569})).toBe(false);
    expect(flowOverflows({content: 569.5, viewport: 569})).toBe(false);
    expect(flowOverflows({content: 639, viewport: 0})).toBe(false);
  });

  it('ends the scroll area at the system bar when the column scrolls, with the actions at the same spot', () => {
    const end = flowEnd({overflow: true, insetBottom: 24, bottomGap: 40});
    expect(end).toEqual({marginBottom: 24, paddingBottom: 16});
    // Scrolled to the end: "Profile recovery" ends 24 + 16 = 40 above the screen edge, as before.
    expect(end.marginBottom + end.paddingBottom).toBe(40);
    // The same overflow answer after the change: content and area both lose the 24.
    expect(flowOverflows({content: 639 - 24, viewport: 569 - 24})).toBe(true);
  });

  it('changes nothing when the column fits', () => {
    expect(flowEnd({overflow: false, insetBottom: 24, bottomGap: 40})).toEqual({marginBottom: 0, paddingBottom: 40});
    expect(flowEnd({overflow: false, insetBottom: 34, bottomGap: 32})).toEqual({marginBottom: 0, paddingBottom: 32});
  });

  it('never pads below zero (iPhone: home indicator 34, bottomGap 32; home button: 0 and 16)', () => {
    expect(flowEnd({overflow: true, insetBottom: 34, bottomGap: 32})).toEqual({marginBottom: 34, paddingBottom: 0});
    expect(flowEnd({overflow: true, insetBottom: 0, bottomGap: 16})).toEqual({marginBottom: 0, paddingBottom: 16});
  });
});
