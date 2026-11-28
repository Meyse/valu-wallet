// The five tabs (Max, 2026-11-28, as the team's Figma): Home, Credentials, Money, Agents, Your ID.
// Android draws the Paper SVG icons. The iOS Liquid Glass bar takes SF Symbols or bitmap images,
// not SVG: it gets the same Paper icons as PNGs (assets/tabs, rendered from the SVGs in Icon.js),
// tinted by the bar. Your ID: the team's tab shows the user's photo; the wallet has none, so iOS
// shows the SF Symbol of a person in a circle and Android the same shape as an SVG.
export const TAB_NAMES = ['Home', 'Credentials', 'Money', 'Agents', 'YourId'];

export const TAB_ICONS = {
  Home: {icon: 'tabHome', activeAndroid: 'tabHomeActiveAndroid', image: require('../assets/tabs/tabHome.png')},
  Credentials: {icon: 'tabCredentials', image: require('../assets/tabs/tabCredentials.png')},
  Money: {icon: 'tabMoney', image: require('../assets/tabs/tabMoney.png')},
  Agents: {icon: 'tabAgents', image: require('../assets/tabs/tabAgents.png')},
  YourId: {icon: 'tabYourId', sfSymbol: 'person.crop.circle'},
};

export const TAB_TITLES = {YourId: 'Your ID'};

export const PLACEHOLDERS = {
  Credentials: 'Your credentials will show here.',
  Agents: 'Your agents will show here.',
};
