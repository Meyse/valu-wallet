// The five tabs (Max, 2026-12-08): Home, Credentials, Money, Agents, Account. The Account tab
// (shown as "Profile") shows the profile look (profileTabSpec), not an icon of this table.
// Android draws the same Paper icons as animated parts (AndroidTabIcon.js). The iOS Liquid Glass bar takes SF Symbols or bitmap images,
// not SVG: it gets the same Paper icons as PNGs (assets/tabs, rendered from the SVGs in Icon.js),
// tinted by the bar.
export const TAB_ICONS = {
  Home: {
    icon: 'tabHome',
    image: require('../assets/tabs/tabHome.png'),
    imageFilled: require('../assets/tabs/tabHomeFilled.png'),
  },
  Credentials: {
    icon: 'tabCredentials',
    image: require('../assets/tabs/tabCredentials.png'),
    imageFilled: require('../assets/tabs/tabCredentialsFilled.png'),
  },
  Money: {
    icon: 'tabMoney',
    image: require('../assets/tabs/tabMoney.png'),
    imageFilled: require('../assets/tabs/tabMoneyFilled.png'),
  },
  Agents: {
    icon: 'tabAgents',
    image: require('../assets/tabs/tabAgents.png'),
    imageFilled: require('../assets/tabs/tabAgentsFilled.png'),
  },
  Account: {},
};

// iOS: the system tab bar takes SF Symbols, not views. A letter in a filled circle stands for the
// letter tile ("a.circle.fill" ... "z.circle.fill"); other first letters get a person symbol.
export const iosAccountSymbol = (initial, filled = true) => {
  const letter = String(initial ?? '').toLowerCase();
  const base = /^[a-z]$/.test(letter)
    ? `${letter}.circle`
    : 'person.crop.circle';
  return filled ? `${base}.fill` : base;
};

// The look the Profile tab shows (Option B, Max 2026-12-16; icon first, Max 2026-12-16 15:05): the
// icon (an emoji on its colour); the photo only when the profile has no icon. The photo shows on the
// Profile screen. shown: useShownProfile() (accounts/AccountUi.js). null: no look, the tab keeps the
// letter.
export const profileTabSpec = shown => {
  const icon = shown?.icon;
  if (icon && typeof icon.emoji === 'string' && icon.emoji.length > 0 && typeof icon.color === 'string') {
    return {kind: 'emoji', emoji: icon.emoji, color: icon.color};
  }
  if (typeof shown?.photo === 'string' && shown.photo.length > 0) return {kind: 'photo', photo: shown.photo};
  return null;
};

// Raise when the drawing changes: the files of the old drawing are then made again.
const PROFILE_TAB_DRAWING = 1;

// FNV-1a, 32 bit, as 8 hex digits.
/* eslint-disable no-bitwise */
const hash32 = text => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};
/* eslint-enable no-bitwise */

// One key per look, ring colour and pixel scale: a new look gets new file names (the image loader
// caches by URL), the same look finds its files again.
export const profileTabKey = (spec, {ring, scale}) =>
  hash32(JSON.stringify([PROFILE_TAB_DRAWING, spec.kind, spec.photo ?? null, spec.emoji ?? null, spec.color ?? null, ring, scale]));

export const profileTabFiles = key => ({plain: `tab-${key}.png`, selected: `tab-${key}-selected.png`});

// The icon of an iOS tab (accessibility rule 3, WCAG 1.4.1: colour is not the only sign of the
// selected tab). On every iOS version the selected tab has a filled icon and the others a line
// icon (Max, 2026-12-14: also on iOS 26, on the system capsule).
// Profile (route Account): the look as a full-colour image (profileImages: {plain, selected}
// image sources, useProfileTabImages.js); the selected one has the ring (the shape cue). Until the
// images exist, or when they cannot be made, the letter symbol.
export const iosTabIcon = (name, initial, focused, profileImages = null) => {
  if (name === 'Account') {
    if (profileImages?.plain && profileImages?.selected) {
      return {type: 'image', source: focused ? profileImages.selected : profileImages.plain, tinted: false};
    }
    return {type: 'sfSymbol', name: iosAccountSymbol(initial, focused)};
  }
  const {image, imageFilled} = TAB_ICONS[name];
  return {type: 'image', source: focused ? imageFilled : image};
};

export const PLACEHOLDERS = {
  Credentials: 'Your credentials will show here.',
  Agents: 'Your agents will show here.',
};
