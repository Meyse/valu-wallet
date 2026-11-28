// DEMO CONTENT, NOT WALLET DATA. The Money tab parts that the wallet has no data for yet.
// - Recent activity: the code lists transactions per asset only; one list for all assets does not
//   exist. The rows below are the Paper rows (p-8-0, O00 and O02). They show only when DEMO_HOME
//   (demoHome.js) is on; with it off, Money has no Recent activity section.
// - Money preview (debug builds only, Settings > Debug build only): shows the Paper states that a
//   test wallet cannot show by itself. It never changes an address, a key or a balance in the wallet.
// To remove: delete this file and its imports in MoneyScreen.js and SettingsScreen.js.
import {useEffect, useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {DEMO_HOME} from '../home/demoHome';

export const DEMO_MONEY = DEMO_HOME;

// Paper O00: Sent first, then Received. Values are the Paper sample values.
const SENT = {key: 'demo-sent', direction: 'out', title: 'Sent', detail: 'To marcus@', time: '2 m ago', amount: '-200 VRSC', fiat: '$41.10'};
const RECEIVED = {key: 'demo-received', direction: 'in', title: 'Received', detail: null, time: '10 m ago', amount: '+615 VRSC', fiat: '$126.38'};
// Paper O02: an incoming payment that is not confirmed yet. It shows here only, never in the total
// or the asset rows (Max, 2026-11-28).
const PENDING = {...RECEIVED, key: 'demo-pending', pending: true, time: '1 m ago'};

export const DEMO_ACTIVITY = [SENT, RECEIVED];
export const DEMO_ACTIVITY_PENDING = [PENDING, SENT];

// Paper O04: the assets after vETH in the long list, with their letter tiles.
// catalogue: the display ticker of the CoinsList entry whose logo and name the row borrows.
export const DEMO_LONG_ASSETS = [
  {id: 'demo-vdai', name: 'vDAI.vETH', catalogue: 'DAI.vETH', letter: 'D', color: '#F5AC37', price: '1', amount: '120.5'},
  {id: 'demo-tbtc', name: 'tBTC.vETH', catalogue: 'tBTC.vETH', letter: 'T', color: '#F7931A', price: '97000', amount: '0.0005'},
  {id: 'demo-eurc', name: 'EURC.vETH', catalogue: 'EURC.vETH', letter: '€', color: '#2B6CD9', price: '1.09', amount: '50'},
  {id: 'demo-varrr', name: 'vARRR', catalogue: 'vARRR', letter: 'A', color: '#C98A1B', price: '0.11', amount: '300'},
  {id: 'demo-bridge', name: 'Bridge.vETH', catalogue: 'Bridge.vETH', letter: 'B', color: '#7A5AF8', price: '5.9', amount: '4'},
  {id: 'demo-mkr', name: 'MKR.vETH', catalogue: 'MKR.vETH', letter: 'M', color: '#1AAB9B', price: '1500', amount: '0.01'},
];

// Paper sample unit prices, for test coins that have no price (testnet coins have none). Preview only.
export const DEMO_PRICES = {VRSC: '0.2055', VRSCTEST: '0.2055'};

// Debug preview of the Money tab. 'live' = the wallet as it is.
export const MONEY_PREVIEWS = ['live', 'prices', 'pending', 'empty', 'one', 'long'];
export const PREVIEW_LABELS = {
  live: 'Off: the wallet as it is',
  prices: 'Sample prices for test coins',
  pending: 'Sample prices, pending payment in activity',
  empty: 'Empty wallet: zero balance, no activity',
  one: 'Sample prices, first asset only',
  long: 'Sample prices, long asset list',
};

const DEV = typeof __DEV__ !== 'undefined' && __DEV__;
const KEY = 'valu.debug.moneyPreview';
let preview = 'live';
const listeners = new Set();

export async function readMoneyPreview() {
  if (!DEV) return 'live';
  try {
    const stored = await AsyncStorage.getItem(KEY);
    if (MONEY_PREVIEWS.includes(stored)) preview = stored;
  } catch (e) {
    // Keep the last value.
  }
  return preview;
}

export async function setMoneyPreview(next) {
  if (!DEV || !MONEY_PREVIEWS.includes(next)) return;
  preview = next;
  listeners.forEach(listener => listener(next));
  try {
    await AsyncStorage.setItem(KEY, next);
  } catch (e) {
    // The preview still applies for this session.
  }
}

export function useMoneyPreview() {
  const [value, setValue] = useState(DEV ? preview : 'live');
  useEffect(() => {
    if (!DEV) return undefined;
    let alive = true;
    readMoneyPreview().then(v => alive && setValue(v));
    listeners.add(setValue);
    return () => {
      alive = false;
      listeners.delete(setValue);
    };
  }, []);
  return value;
}
