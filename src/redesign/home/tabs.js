// The five tabs (Max, 2026-12-08): Home, Credentials, Money, Agents, Account. The Account tab shows
// a tile with the first letter of the open account (AccountTabIcon), not an icon of this table.
// Android draws the Paper SVG icons. The iOS Liquid Glass bar takes SF Symbols or bitmap images,
// not SVG: it gets the same Paper icons as PNGs (assets/tabs, rendered from the SVGs in Icon.js),
// tinted by the bar.
export const TAB_ICONS = {
  Home: {icon: 'tabHome', activeAndroid: 'tabHomeActiveAndroid', image: require('../assets/tabs/tabHome.png')},
  Credentials: {icon: 'tabCredentials', image: require('../assets/tabs/tabCredentials.png')},
  Money: {icon: 'tabMoney', image: require('../assets/tabs/tabMoney.png')},
  Agents: {icon: 'tabAgents', image: require('../assets/tabs/tabAgents.png')},
  Account: {},
};

// iOS: the system tab bar takes SF Symbols, not views. A letter in a filled circle stands for the
// letter tile ("a.circle.fill" ... "z.circle.fill"); other first letters get a person symbol.
export const iosAccountSymbol = initial => {
  const letter = String(initial ?? '').toLowerCase();
  return /^[a-z]$/.test(letter) ? `${letter}.circle.fill` : 'person.crop.circle.fill';
};

export const PLACEHOLDERS = {
  Credentials: 'Your credentials will show here.',
  Money: 'Your money accounts will show here.',
  Agents: 'Your agents will show here.',
};
