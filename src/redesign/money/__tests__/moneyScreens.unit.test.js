// Receive opens the Receive sheet; Transfer, Send and Convert open the transfer sheet; Buy and Sell do not respond. The
// coin actions sit on one row. The coin screen counts the places with funds, lists them in its
// sheet, and shows the empty transaction state. Wallet data, logos, the sheet chrome, the Receive
// sheet and the top bar are stubbed.
import React from 'react';
import {Text} from 'react-native';
import {act, create} from 'react-test-renderer';
import BigNumber from 'bignumber.js';
import MoneyScreen from '../MoneyScreen';
import CoinDetailScreen from '../CoinDetailScreen';

jest.mock('react-native-svg', () => {
  const {View} = require('react-native');
  const Stub = ({children}) => <View>{children}</View>;
  return {__esModule: true, default: Stub, Svg: Stub, SvgXml: () => null, Defs: Stub, LinearGradient: Stub, Rect: Stub, Stop: Stub};
});
// The default text size layout unless a test turns large text on (React Native's test screen has a
// font scale of 2).
let mockStacked = false;
jest.mock('../../components/Text', () => ({...jest.requireActual('../../components/Text'), useStacked: () => mockStacked}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 20, bottom: 0, left: 0, right: 0})}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return {
    BackdropSourceContext: require('react').createContext(null),
    SheetFrame: ({visible, children, testID}) => (visible ? <View testID={testID}>{children}</View> : null),
    SheetDragArea: ({children}) => <View>{children}</View>,
    SheetScroll: ({children}) => <View>{children}</View>,
  };
});
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 28}));
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));
jest.mock('../../logic/assetPresentation', () => ({assetPresentation: () => ({logoId: 'VRSCTEST', badgeTicker: null})}));
jest.mock('../ReceiveSheet', () => {
  const {View} = require('react-native');
  return ({visible, coinId}) => (visible ? <View testID="receive-sheet-stub" coinId={coinId ?? null} /> : null);
});
const mockCan = {canSend: true, canConvert: true, reason: null};
jest.mock('../../transfer/engine', () => ({MODE: {SEND: 'send', CONVERT: 'convert'}, useTransferAvailability: () => mockCan}));
const mockOpen = jest.fn();
jest.mock('../../transfer/openTransfer', () => ({openTransfer: (...a) => mockOpen(...a), transferRuns: () => false}));
jest.mock('../../transfer/LaunchPanel', () => ({__esModule: true, default: () => null, useLaunch: () => null}));
jest.mock('../../transfer/NothingSheet', () => {
  const {View} = require('react-native');
  return ({visible}) => (visible ? <View testID="nothing-stub" /> : null);
});
jest.mock('../moneyPreview', () => ({useSampleChart: () => false}));
jest.mock('../useMoneyData', () => ({
  useMoneyOverview: () => ({assets: [], total: new (require('bignumber.js'))(0), symbol: '$', showBalance: true}),
  useCoinDetail: jest.fn(),
}));

jest.mock('../../../utils/CoinData/CoinData', () => ({explorers: {VRSCTEST: 'https://testex.verus.io'}}));
jest.mock('../../../utils/linking', () => ({openUrl: jest.fn()}));

const {useCoinDetail} = require('../useMoneyData');
const {openUrl} = require('../../../utils/linking');
const texts = tree =>
  tree.root.findAllByType(Text).map(t => [].concat(t.props.children).filter(c => typeof c === 'string').join(''));
const nav = {navigate: jest.fn(), goBack: jest.fn()};

it('Money tab: Total Balance, See details, four Figma cards; Receive and Transfer open their sheets', () => {
  let tree;
  act(() => {
    tree = create(<MoneyScreen navigation={nav} />);
  });
  expect(texts(tree)).toEqual(
    expect.arrayContaining([
      'Total Balance',
      '$0.00',
      'See details',
      'Receive',
      'Get your personal QR code to receive Verus',
      'Transfer',
      'Send or convert your coins',
      'Buy',
      'Purchase Verus from our trusted exchange',
      'Sell',
      'Cash out in your preferred currency',
    ]),
  );
  for (const kind of ['buy', 'sell']) {
    const card = tree.root.findByProps({testID: `money-action-${kind}`});
    expect(card.props.onPress).toBeUndefined();
    expect(card.findAll(n => typeof n.props.onPress === 'function')).toHaveLength(0);
  }
  expect(tree.root.findAllByProps({testID: 'receive-sheet-stub'})).toHaveLength(0);
  act(() => tree.root.findByProps({testID: 'money-action-receive'}).props.onPress());
  // No coin: the sheet starts with the asset choice.
  expect(tree.root.findByProps({testID: 'receive-sheet-stub'}).props.coinId).toBeNull();
  act(() => tree.root.findByProps({testID: 'money-action-transfer'}).props.onPress());
  expect(mockOpen).toHaveBeenCalledWith(nav);
  // Nothing to send: the sheet that says so.
  mockOpen.mockClear();
  Object.assign(mockCan, {canSend: false, canConvert: false, reason: 'empty'});
  act(() => tree.update(<MoneyScreen navigation={{...nav}} />));
  act(() => tree.root.findByProps({testID: 'money-action-transfer'}).props.onPress());
  expect(mockOpen).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({testID: 'nothing-stub'}).length).toBeGreaterThan(0);
  Object.assign(mockCan, {canSend: true, canConvert: true, reason: null});
  act(() => tree.root.findByProps({testID: 'money-see-details'}).props.onPress());
  expect(nav.navigate).toHaveBeenCalledWith('RedesignMoneyDetails');
  act(() => tree.unmount());
});

it('coin detail: "In 2 addresses" opens the places, actions on one row, Receive opens Receive, empty list says so', () => {
  const place = (key, kind, title, sub, amount) => ({key, kind, title, sub, crypto: new BigNumber(amount), known: true});
  useCoinDetail.mockReturnValue({
    coin: {id: 'VRSCTEST', proto: 'vrsc'},
    name: 'Verus Testnet',
    ticker: 'VRSCTEST',
    crypto: new BigNumber(315),
    known: true,
    fiat: null,
    rate: null,
    symbol: '$',
    showBalance: true,
    places: [place('t', 'transparent', 'Transparent', 'RAddr1…0abcdef', 300), place('p', 'private', 'Private', 'Private address', 0), place('i', 'verusid', 'alice@', null, 15)],
    pending: new BigNumber(0),
    bridged: false,
    history: 'empty',
    transactions: [],
  });
  let tree;
  act(() => {
    tree = create(<CoinDetailScreen navigation={nav} route={{params: {coinId: 'VRSCTEST'}}} />);
  });
  const shown = texts(tree);
  expect(shown).toEqual(expect.arrayContaining(['Verus Testnet', '$0.00', '315 VRSCTEST', 'In 2 addresses', 'No transactions yet']));
  expect(tree.root.findAllByProps({testID: 'money-coin-pending'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID: 'money-coin-bridged'})).toHaveLength(0);
  // One row of three equal columns.
  const row = tree.root.findAllByProps({testID: 'money-coin-action'}).pop();
  expect(row.props.style).toEqual(expect.objectContaining({flexDirection: 'row'}));
  expect(row.children.map(cell => cell.props.style)).toEqual([{flex: 1}, {flex: 1}, {flex: 1}]);
  for (const kind of ['send', 'convert']) {
    act(() => tree.root.findByProps({testID: `money-coin-action-${kind}`}).props.onPress());
    expect(mockOpen).toHaveBeenLastCalledWith(nav, {mode: kind, coinId: 'VRSCTEST'});
  }
  expect(tree.root.findAllByProps({testID: 'money-coin-action-sell'})).toHaveLength(0);
  act(() => tree.root.findByProps({testID: 'money-coin-action-receive'}).props.onPress());
  expect(tree.root.findByProps({testID: 'receive-sheet-stub'}).props.coinId).toBe('VRSCTEST');

  act(() => tree.root.findByProps({testID: 'money-coin-places'}).props.onPress());
  const sheet = texts(tree);
  expect(sheet).toEqual(expect.arrayContaining(['Where your Verus Testnet is', 'Transparent', '300 VRSCTEST', 'alice@', '15 VRSCTEST']));
  expect(sheet).not.toContain('Private address');
  act(() => tree.unmount());
});

it('coin detail of USDC on Verus: four actions, Sell included, in four equal columns', () => {
  useCoinDetail.mockReturnValue({
    coin: {id: 'vUSDC', proto: 'vrsc'},
    name: 'USDC on Verus',
    ticker: 'vUSDC.vETH',
    crypto: new BigNumber(0),
    known: true,
    fiat: null,
    rate: null,
    symbol: '$',
    showBalance: true,
    places: [],
    pending: null,
    bridged: true,
    history: 'empty',
    transactions: [],
  });
  let tree;
  act(() => {
    tree = create(<CoinDetailScreen navigation={nav} route={{params: {coinId: 'vUSDC'}}} />);
  });
  const row = tree.root.findAllByProps({testID: 'money-coin-action'}).pop();
  expect(row.children.map(cell => cell.props.style)).toEqual([{flex: 1}, {flex: 1}, {flex: 1}, {flex: 1}]);
  expect(texts(tree)).toEqual(expect.arrayContaining(['Receive', 'Send', 'Convert', 'Sell']));
  act(() => tree.unmount());
});

it('coin detail: a transaction row opens its details; an address copies; the explorer opens', () => {
  const {Clipboard} = require('react-native');
  const setString = jest.spyOn(Clipboard, 'setString').mockImplementation(() => {});
  const {coinTransactions} = require('../moneyLogic');
  const txid = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const transactions = coinTransactions(
    [[{type: 'sent', amount: '20.0001', fee: '0.0001', address: 'RBobAddressExample111111111111111', txid, confirmed: true, timestamp: new Date(2026, 11, 2, 9, 5).getTime() / 1000}]],
    undefined,
    [{title: 'alice@'}],
  );
  useCoinDetail.mockReturnValue({
    coin: {id: 'VRSCTEST', proto: 'vrsc'},
    name: 'Verus Testnet',
    ticker: 'VRSCTEST',
    crypto: new BigNumber(315),
    known: true,
    fiat: null,
    rate: null,
    symbol: '$',
    showBalance: true,
    places: [],
    pending: new BigNumber(0),
    bridged: false,
    history: 'rows',
    transactions,
    explorerSystemId: null,
  });
  let tree;
  act(() => {
    tree = create(<CoinDetailScreen navigation={nav} route={{params: {coinId: 'VRSCTEST'}}} />);
  });
  expect(tree.root.findAllByProps({testID: 'money-tx-sheet'})).toHaveLength(0);
  act(() => tree.root.findAllByProps({testID: 'money-tx-row'})[0].props.onPress());
  const sheet = tree.root.findAllByProps({testID: 'money-tx-sheet'}).pop();
  const shown = sheet.findAllByType(Text).map(t => [].concat(t.props.children).join(''));
  expect(shown).toEqual([
    'Transaction',
    '2 Dec 2026, 09:05',
    'Confirmed',
    '?', // the coin mark (the logos are stubbed)
    'You sent',
    // No price: no value, never a zero.
    '−20 VRSCTEST',
    'From',
    'alice@',
    'To',
    'RBobAddressExample111111111111111',
    'Network fee',
    '0.0001 VRSCTEST',
    'Transaction ID',
    'a1b2c3d4…6d7e8f90',
    'View in explorer',
  ]);
  // The own place is a name: no copy button. The address has one.
  expect(tree.root.findAllByProps({testID: 'money-tx-sheet-From-0-copy'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID: 'money-tx-sheet-To-0-copy'}).length).toBeGreaterThan(0);
  // The short id copies in full.
  act(() => tree.root.findAllByProps({testID: 'money-tx-sheet-txid-copy'}).find(n => n.props.onPress).props.onPress());
  expect(setString).toHaveBeenLastCalledWith(txid);
  act(() => tree.root.findAllByProps({testID: 'money-tx-sheet-explorer'}).find(n => n.props.onPress).props.onPress());
  expect(openUrl).toHaveBeenCalledWith(`https://testex.verus.io/tx/${txid}`);
  act(() => tree.unmount());
  setString.mockRestore();
});

it('large system text: the Money cards take one column, the coin actions two', () => {
  const {ActionGrid, ActionRow} = require('../parts');
  mockStacked = true;
  try {
    let tree;
    act(() => {
      tree = create(<ActionGrid kinds={['receive', 'transfer', 'buy', 'sell']} testID="grid" />);
    });
    // One row per card.
    const host = id => tree.root.find(n => n.type === 'View' && n.props.testID === id);
    expect(host('grid').children).toHaveLength(4);
    act(() => tree.update(<ActionRow kinds={['receive', 'transfer', 'convert']} testID="row" />));
    // Two rows: two tiles, then one tile and an empty cell.
    const rows = host('row').children;
    expect(rows).toHaveLength(2);
    expect(rows[0].findAll(n => /^row-/.test(n.props.testID ?? '') && n.type === 'View')).not.toHaveLength(0);
    expect(['receive', 'transfer', 'convert'].map(k => tree.root.findAllByProps({testID: `row-${k}`}).length > 0)).toEqual([true, true, true]);
    act(() => tree.unmount());
  } finally {
    mockStacked = false;
  }
});

describe('coin detail: the parts of a transaction row', () => {
  const {Dimensions, StyleSheet} = require('react-native');
  const window = Dimensions.get('window');
  const screen = Dimensions.get('screen');
  afterEach(() => Dimensions.set({window, screen}));
  const plain = {key: 'plain', kind: 'received', title: 'alice@', amount: new BigNumber('0.28103028'), sign: '+', timestamp: 1700000000};
  const conversion = {...plain, key: 'conversion', kind: 'sent', title: 'Conversion', sub: 'To DAI for bob@', transfer: true, sign: '−'};
  // Per row: the title and the amount, and whether the amount is under the title.
  const rowsAt = width => {
    Dimensions.set({window: {width, height: 740, scale: 3, fontScale: 1}, screen});
    useCoinDetail.mockReturnValue({
      coin: {id: 'VRSCTEST', proto: 'vrsc'}, name: 'Verus Testnet', ticker: 'VRSCTEST', crypto: new BigNumber(1), known: true, fiat: null, rate: null,
      symbol: '$', showBalance: true, places: [], pending: null, bridged: false, history: 'rows', transactions: [plain, conversion],
    });
    let tree;
    act(() => {
      tree = create(<CoinDetailScreen navigation={nav} route={{params: {coinId: 'VRSCTEST'}}} />);
    });
    const rows = tree.root.findAll(n => n.type === 'View' && n.props.testID === 'money-tx-row').map(row => {
      const amount = row.findAll(n => n.type === 'Text' && /VRSCTEST$/.test(n.children.join('')))[0];
      let box = amount.parent;
      while (box.type !== 'View') box = box.parent;
      const {maxWidth, alignItems} = StyleSheet.flatten(box.props.style);
      return {maxWidth, alignItems, lines: amount.props.numberOfLines};
    });
    act(() => tree.unmount());
    return rows;
  };

  it.each([320, 360, 375, 384])('%i wide: every amount is under its title, on the whole width, and never cut', width => {
    const row = {maxWidth: '100%', alignItems: 'flex-start', lines: undefined};
    expect(rowsAt(width)).toEqual([row, row]);
  });
  it.each([390, 402, 430])('%i wide: next to each other, as before', width => {
    const row = {maxWidth: '50%', alignItems: 'flex-end', lines: 1};
    expect(rowsAt(width)).toEqual([row, row]);
  });
});
