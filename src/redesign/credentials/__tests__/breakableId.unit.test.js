import {ZWSP, breakableId} from '../breakableId';

describe('breakableId (iOS wrap points)', () => {
  it('iOS: break points after each _ and before .valuid@, nothing else', () => {
    expect(breakableId('rhea_large_small_5492.valuid@', 'ios')).toBe(`rhea_${ZWSP}large_${ZWSP}small_${ZWSP}5492${ZWSP}.valuid@`);
  });
  it('removes to the plain ID', () => {
    expect(breakableId('a_b_1234.valuid@', 'ios').replace(/​/g, '')).toBe('a_b_1234.valuid@');
  });
  it('a part without the suffix only gets the _ points; Android is unchanged', () => {
    expect(breakableId('a_b', 'ios')).toBe(`a_${ZWSP}b`);
    expect(breakableId('rhea_large_5492.valuid@', 'android')).toBe('rhea_large_5492.valuid@');
  });
});
