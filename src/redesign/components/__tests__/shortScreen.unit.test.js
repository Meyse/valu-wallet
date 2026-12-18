import {
  HEX_SCALE_MIN,
  INTRO_FAN_MIN,
  flowEnd,
  flowOverflows,
  hexScaleFor,
  introFanWidth,
  isShortScreen,
  sheetFanLayout,
  welcomeColumnFit,
  welcomeColumnNeed,
} from '../shortScreen';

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

// Hand-worked from the Android tree of Welcome at 320 x 569 dp, font 2.0, before the cut
// (pass2-worst-x1.xml, 2.25 px per dp): status bar 24, so paddingTop 40; title [432, 726] px =
// 130.67 dp; actions from "I'm new to Valu" top 902 px to the end of the 48 dp "Profile recovery"
// (1240 + 108 = 1348 px) = 198.22 dp; screen 1280 px = 568.89 dp. Gesture bar 24, bottomGap 40.
// 40 + 112 + 40 + 130.67 + 54 + 24 + 198.22 + 40 - 568.89 = 70.
describe('Welcome column at the largest text', () => {
  const tree = {screen: 1280 / 2.25, paddingTop: 40, copy: 294 / 2.25, actions: 446 / 2.25};

  it('measures 70 dp too tall with the gesture bar, 94 with 3-button navigation (bar 48)', () => {
    expect(welcomeColumnNeed({...tree, endGap: 40})).toBeCloseTo(70, 5);
    expect(welcomeColumnNeed({...tree, endGap: 64})).toBeCloseTo(94, 5);
  });

  it('gesture bar: the 54 under the title, then 16 of the logo gap; the logo keeps its size', () => {
    expect(welcomeColumnFit(70)).toEqual({pad: 0, gap: 24, logo: 112, miss: 0});
  });

  it('3-button navigation: also the logo frame, 112 to 88', () => {
    expect(welcomeColumnFit(94)).toEqual({pad: 0, gap: 24, logo: 88, miss: 0});
  });

  it('cuts only what it must, from the space under the title first', () => {
    expect(welcomeColumnFit(10.2)).toEqual({pad: 43, gap: 40, logo: 112, miss: 0});
  });

  it('a column that fits (or fits within 1 dp) does not change', () => {
    expect(welcomeColumnFit(0)).toEqual({pad: 54, gap: 40, logo: 112, miss: 0});
    expect(welcomeColumnFit(-200)).toEqual({pad: 54, gap: 40, logo: 112, miss: 0});
    expect(welcomeColumnFit(1)).toEqual({pad: 54, gap: 40, logo: 112, miss: 0});
  });

  it('past every cut (98 dp) it says how much it misses, and the column scrolls', () => {
    expect(welcomeColumnFit(100)).toEqual({pad: 0, gap: 24, logo: 84, miss: 2});
  });

  it('no measure yet: no cut', () => {
    expect(welcomeColumnNeed({screen: 0, paddingTop: 40, copy: 130, actions: 198, endGap: 40})).toBe(0);
    expect(welcomeColumnNeed({...tree, copy: 0, endGap: 40})).toBe(0);
  });
});
