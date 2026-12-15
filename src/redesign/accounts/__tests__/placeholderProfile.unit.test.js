// Placeholder Valu ID until profiles have a real one (Max, 2026-12-15).
import {placeholderIcon, placeholderValuId, profileValuId} from '../accountList';

describe('placeholder Valu ID', () => {
  it('makes a lower-case ID from the profile name', () => {
    expect(placeholderValuId('Profile QA')).toBe('profile_qa.valu@');
    expect(placeholderValuId('  Café  Savings! ')).toBe('cafe_savings.valu@');
  });

  it('falls back to "profile" when the name has no letters or digits', () => {
    expect(placeholderValuId('🎉')).toBe('profile.valu@');
    expect(placeholderValuId('')).toBe('profile.valu@');
  });

  it('keeps a real Valu ID and ignores a plain address', () => {
    expect(profileValuId({id: 'Main', publicId: 'penelope_kourias.valu@'})).toBe('penelope_kourias.valu@');
    expect(profileValuId({id: 'Main', publicId: 'RMk4abcdefghijklmnopx8Qe'})).toBe('main.valu@');
  });

  it('gives the same profile the same icon every time', () => {
    expect(placeholderIcon('hash-1')).toEqual(placeholderIcon('hash-1'));
  });
});
