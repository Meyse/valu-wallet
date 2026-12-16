// The iOS tab icon: the selected tab has a filled icon and the others a line icon, on every iOS
// version (accessibility rule 3: colour is not the only sign).
import {TAB_ICONS, iosTabIcon, profileTabFiles, profileTabKey, profileTabSpec} from '../tabs';

describe('iosTabIcon', () => {
  it('selected tab filled, other tabs line', () => {
    expect(iosTabIcon('Home', 'a', true)).toEqual({type: 'image', source: TAB_ICONS.Home.imageFilled});
    expect(iosTabIcon('Home', 'a', false)).toEqual({type: 'image', source: TAB_ICONS.Home.image});
    expect(TAB_ICONS.Money.imageFilled).not.toBe(TAB_ICONS.Money.image);
  });

  it('Account: filled symbol when selected, plain symbol when not', () => {
    expect(iosTabIcon('Account', 'M', true)).toEqual({type: 'sfSymbol', name: 'm.circle.fill'});
    expect(iosTabIcon('Account', 'M', false)).toEqual({type: 'sfSymbol', name: 'm.circle'});
    expect(iosTabIcon('Account', '7', true).name).toBe('person.crop.circle.fill');
    expect(iosTabIcon('Account', '7', false).name).toBe('person.crop.circle');
    expect(iosTabIcon('Account', undefined, false).name).toBe('person.crop.circle');
  });

  it('Profile with its look images: the full-colour image (not tinted), the ring when selected', () => {
    const images = {key: 'k', plain: {uri: 'file:///c/tab-k.png'}, selected: {uri: 'file:///c/tab-k-selected.png'}};
    expect(iosTabIcon('Account', 'M', true, images)).toEqual({type: 'image', source: images.selected, tinted: false});
    expect(iosTabIcon('Account', 'M', false, images)).toEqual({type: 'image', source: images.plain, tinted: false});
    // Not made yet (or failed): the letter.
    expect(iosTabIcon('Account', 'M', true, null)).toEqual({type: 'sfSymbol', name: 'm.circle.fill'});
    expect(iosTabIcon('Account', 'M', false, {plain: images.plain})).toEqual({type: 'sfSymbol', name: 'm.circle'});
    // The other tabs never take the look.
    expect(iosTabIcon('Home', 'M', true, images)).toEqual({type: 'image', source: TAB_ICONS.Home.imageFilled});
  });
});

describe('profileTabSpec: which look the Profile tab draws', () => {
  const icon = {emoji: '☕', color: '#5DB9BA'};
  // Max 2026-12-16 15:05: the tab shows the icon, also when the profile has a photo.
  it('the icon (the emoji on its colour), also when the profile has a photo', () => {
    expect(profileTabSpec({name: 'A', icon, photo: 'file:///d/profilePhotos/ab12cd34-1.jpg'})).toEqual({kind: 'emoji', emoji: '☕', color: '#5DB9BA'});
    expect(profileTabSpec({name: 'A', icon, photo: null})).toEqual({kind: 'emoji', emoji: '☕', color: '#5DB9BA'});
  });
  it('the photo only when the profile has no icon', () => {
    expect(profileTabSpec({name: 'A', icon: null, photo: 'file:///d/profilePhotos/ab12cd34-1.jpg'})).toEqual({
      kind: 'photo',
      photo: 'file:///d/profilePhotos/ab12cd34-1.jpg',
    });
  });
  it('no look: null (the letter stays)', () => {
    expect(profileTabSpec(null)).toBeNull();
    expect(profileTabSpec({name: 'A', icon: null, photo: null})).toBeNull();
    expect(profileTabSpec({name: 'A', icon: {emoji: '', color: '#000000'}})).toBeNull();
    expect(profileTabSpec({name: 'A', icon: {emoji: '☕'}})).toBeNull();
  });
});

describe('profileTabKey: a new file name per look', () => {
  const opts = {ring: '#2E91FA', scale: 3};
  const coffee = {kind: 'emoji', emoji: '☕', color: '#5DB9BA'};
  it('the same look finds the same files', () => {
    expect(profileTabKey({...coffee}, opts)).toBe(profileTabKey(coffee, opts));
    expect(profileTabKey(coffee, opts)).toMatch(/^[0-9a-f]{8}$/);
  });
  it('another emoji, colour, photo, ring or scale: other files', () => {
    const keys = [
      profileTabKey(coffee, opts),
      profileTabKey({...coffee, emoji: '🚀'}, opts),
      profileTabKey({...coffee, color: '#FF2651'}, opts),
      profileTabKey({kind: 'photo', photo: 'file:///p/a-1.jpg'}, opts),
      profileTabKey({kind: 'photo', photo: 'file:///p/a-2.jpg'}, opts),
      profileTabKey(coffee, {...opts, ring: '#6DB4FF'}),
      profileTabKey(coffee, {...opts, scale: 2}),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('two files per look: plain and selected', () => {
    expect(profileTabFiles('0a1b2c3d')).toEqual({plain: 'tab-0a1b2c3d.png', selected: 'tab-0a1b2c3d-selected.png'});
  });
});
