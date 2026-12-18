// The space under a text button that ends a pinned group of actions (Max, 2026-12-17: "Do it later"
// sat on the home indicator zone of the iPhone). Expected values are worked by hand from the rule:
// the 44-high text button ends 4 above the home indicator zone.
import {actionsBottomPad, linkBottomGap} from '../shortScreen';

describe('linkBottomGap (iOS)', () => {
  it('iPhone with a home indicator (inset 34, bottom gap 32): 38, not 24', () => {
    expect(linkBottomGap(34, 32)).toBe(38);
  });

  it('iPhone with a home button (inset 0, bottom gap 16): 8, as before', () => {
    expect(linkBottomGap(0, 16)).toBe(8);
  });
});

// The bottom action area (Max, 2026-12-18). Expected values from the Paper numbers (Layout.js,
// useBottomGap): the button ends 32 above the screen edge on an iPhone with a home indicator (T792 +
// 50 on 874), 16 on an iPhone with a home button, bottom inset + 16 on Android. With a text button
// the group ends at the text button's gap (linkBottomGap: 38 and 8; Android inset + 8) and the
// filled button sits one row higher: 6 and the text button (44 pt iOS, 48 dp Android).
describe('actionsBottomPad', () => {
  it('iPhone with a home indicator, filled button alone: at the Paper spot, 32 above the edge', () => {
    expect(actionsBottomPad({link: false, bottomGap: 32, linkGap: 38})).toBe(32);
  });

  it('iPhone with a home button, filled button alone: 16 above the edge', () => {
    expect(actionsBottomPad({link: false, bottomGap: 16, linkGap: 8})).toBe(16);
  });

  it('Android, gesture bar (inset 24), filled button alone: inset + 16 = 40', () => {
    expect(actionsBottomPad({link: false, bottomGap: 24 + 16, linkGap: 24 + 8})).toBe(40);
  });

  it('iPhone with a home indicator, with a text button: the group ends 38 above the edge, the filled button 88', () => {
    const pad = actionsBottomPad({link: true, bottomGap: 32, linkGap: 38});
    expect(pad).toBe(38);
    // The text button's touch area ends 4 above the home indicator zone (34).
    expect(pad).toBeGreaterThanOrEqual(34 + 4);
    expect(pad + 44 + 6).toBe(88);
  });

  it('Android, 3-button bar (inset 48), with a text button: the group ends at 56, the filled button at 110', () => {
    const pad = actionsBottomPad({link: true, bottomGap: 48 + 16, linkGap: 48 + 8});
    expect(pad).toBe(56);
    expect(pad + 48 + 6).toBe(110);
  });
});
