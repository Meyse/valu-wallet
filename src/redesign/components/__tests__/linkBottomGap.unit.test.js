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

// One bottom action area (Max, 2026-12-17): the filled button keeps one place on every step. Worked
// by hand: the room is button 50 + 6 + text button (44 iOS, 48 Android).
describe('actionsBottomPad', () => {
  it('iPhone with a home indicator, button and text button (100): the group ends 38 above the edge', () => {
    expect(actionsBottomPad(38, 100, 100)).toBe(38);
  });

  it('iPhone with a home indicator, filled button only (50): 88, so the button ends 88 above the edge as with a text button', () => {
    expect(actionsBottomPad(38, 50, 100)).toBe(88);
  });

  it('Android, 3-button bar (inset 48, gap inset + 8 = 56), filled button only: 110', () => {
    expect(actionsBottomPad(56, 50, 104)).toBe(110);
  });

  it('a taller group (an error above, large text): no room is added, the group ends at the gap', () => {
    expect(actionsBottomPad(38, 160, 100)).toBe(38);
  });
});
