// Spec: the fan stays inside its box, so no parent that clips (the sheet's ScrollView) cuts a turned card.
import {FAN_BOX, FAN_CARDS} from '../PassFan';

const CARD = {width: 118.4, height: 74};
const WIDEST_STROKE_HALF = 2.4 / 2; // the HumanPass stroke, the widest, in px (design units at k = 1)

describe('PassFan box', () => {
  it.each(Object.keys(FAN_CARDS))('keeps the turned %s card with its stroke inside the box', kind => {
    const {x, y, rotate} = FAN_CARDS[kind];
    const cx = x + CARD.width / 2;
    const cy = y + CARD.height / 2;
    const a = (rotate * Math.PI) / 180;
    const hw = CARD.width / 2 + WIDEST_STROKE_HALF;
    const hh = CARD.height / 2 + WIDEST_STROKE_HALF;
    [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(([dx, dy]) => {
      const px = cx + dx * Math.cos(a) - dy * Math.sin(a);
      const py = cy + dx * Math.sin(a) + dy * Math.cos(a);
      expect(px).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(FAN_BOX.width);
      expect(py).toBeGreaterThanOrEqual(0);
      expect(py).toBeLessThanOrEqual(FAN_BOX.height);
    });
  });
});
