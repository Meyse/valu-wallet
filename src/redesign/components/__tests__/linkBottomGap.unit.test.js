// The space under a text button that ends a pinned group of actions (Max, 2026-12-17: "Do it later"
// sat on the home indicator zone of the iPhone). Expected values are worked by hand from the rule:
// the 44-high text button ends 4 above the home indicator zone.
import {linkBottomGap} from '../shortScreen';

describe('linkBottomGap (iOS)', () => {
  it('iPhone with a home indicator (inset 34, bottom gap 32): 38, not 24', () => {
    expect(linkBottomGap(34, 32)).toBe(38);
  });

  it('iPhone with a home button (inset 0, bottom gap 16): 8, as before', () => {
    expect(linkBottomGap(0, 16)).toBe(8);
  });
});
