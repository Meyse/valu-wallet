// Accessibility rules 1 and 2 (WCAG 2.2 AA): each real colour pair of the redesign meets its
// minimum contrast. The pairs and the minimums are in theme/contrastPairs.js.
import {colors} from '../tokens';
import {pairRatio, ratio, parseHex} from '../contrast';
import {MINIMUM, PAIRS} from '../contrastPairs';

const label = (fg) => (typeof fg === 'string' ? fg : `${fg.color} at ${fg.opacity * 100} %`);

describe('WCAG contrast formula', () => {
  // Fixed examples, measured in the design (handoff "accessibility-rules.md").
  it.each([
    ['#737373', '#292929', 3.07],
    ['#FFFFFF', '#1F89FA', 3.49],
    ['#1F89FA', '#292929', 4.17],
    ['#FFFFFF', '#000000', 21],
  ])('%s on %s is %s:1', (fg, bg, expected) => {
    expect(ratio(parseHex(fg), parseHex(bg))).toBeCloseTo(expected, 2);
  });
});

describe('Redesign colour pairs meet the WCAG AA minimum', () => {
  it.each(PAIRS.map((p) => [`${label(p.fg)} on ${p.bg.join(' + ')} (${p.kind}): ${p.where}`, p]))(
    '%s',
    (_name, pair) => {
      const measured = pairRatio(pair.fg, pair.bg, colors);
      expect(Math.floor(measured * 100) / 100).toBeGreaterThanOrEqual(MINIMUM[pair.kind]);
    },
  );
});
