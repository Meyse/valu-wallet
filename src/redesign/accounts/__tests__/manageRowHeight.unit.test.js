// Manage profiles: the drag step follows the measured row height. On a phone with a non-integer
// density (2.625, 2.8125) Android puts each row on whole pixels, so the same row measures a little
// more or less at another place (73 dp: 72.76 or 73.14). Rounded up, that flipped the step between
// 73 and 74 on each frame and the card and "Add profile" moved up and down (Monkins, 2026-12-17).
import {storeRowHeight} from '../accountList';

describe('storeRowHeight', () => {
  it('stores the first height of a row, rounded up', () => {
    expect(storeRowHeight({}, 'a', 72.76)).toEqual({a: 73});
  });

  it('keeps the stored height when the row only moves to other pixels', () => {
    const stored = storeRowHeight({}, 'a', 72.76);
    expect(storeRowHeight(stored, 'a', 73.14)).toBe(stored);
    expect(storeRowHeight(stored, 'a', 72.5)).toBe(stored);
  });

  it('takes a real change of the row (larger or smaller system text)', () => {
    expect(storeRowHeight({a: 73}, 'a', 96.4)).toEqual({a: 97});
    expect(storeRowHeight({a: 97}, 'a', 72.76)).toEqual({a: 73});
  });

  it('keeps the other rows', () => {
    expect(storeRowHeight({a: 73}, 'b', 80)).toEqual({a: 73, b: 80});
  });
});
