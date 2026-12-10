// Of the Money tab cards and the coin actions only Receive responds: it opens the Receive sheet. The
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
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 20, bottom: 0, left: 0, right: 0})}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return {
    BackdropSourceContext: require('react').createContext(null),
    SheetFrame: ({visible, children, testID}) => (visible ? <View testID={testID}>{children}</View> : null),
    SheetDragArea: ({children}) => <View>{children}</View>,
  };
});
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 28}));
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));
jest.mock('../../logic/assetPresentation', () => ({assetPresentation: () => ({logoId: 'VRSCTEST', badgeTicker: null})}));
jest.mock('../ReceiveSheet', () => {
  const {View} = require('react-native');
  return ({visible, coinId}) => (visible ? <View testID="receive-sheet-stub" coinId={coinId ?? null} /> : null);
});
jest.mock('../moneyPreview', () => ({useSampleChart: () => false}));
jest.mock('../useMoneyData', () => ({
  useMoneyOverview: () => ({assets: [], total: new (require('bignumber.js'))(0), symbol: '$', showBalance: true}),
  useCoinDetail: jest.fn(),
}));

const {useCoinDetail} = require('../useMoneyData');
const texts = tree =>
  tree.root.findAllByType(Text).map(t => [].concat(t.props.children).filter(c => typeof c === 'string').join(''));
const nav = {navigate: jest.fn(), goBack: jest.fn()};

it('Money tab: Total Balance, See details, four Figma cards; only Receive responds and opens Receive', () => {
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
      'Send Verus to another wallet user',
      'Buy',
      'Purchase Verus from our trusted exchange',
      'Sell',
      'Cash out in your preferred currency',
    ]),
  );
  for (const kind of ['transfer', 'buy', 'sell']) {
    const card = tree.root.findByProps({testID: `money-action-${kind}`});
    expect(card.props.onPress).toBeUndefined();
    expect(card.findAll(n => typeof n.props.onPress === 'function')).toHaveLength(0);
  }
  expect(tree.root.findAllByProps({testID: 'receive-sheet-stub'})).toHaveLength(0);
  act(() => tree.root.findByProps({testID: 'money-action-receive'}).props.onPress());
  // No coin: the sheet starts with the asset choice.
  expect(tree.root.findByProps({testID: 'receive-sheet-stub'}).props.coinId).toBeNull();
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
  for (const kind of ['transfer', 'convert']) {
    const card = tree.root.findByProps({testID: `money-coin-action-${kind}`});
    expect(card.findAll(n => typeof n.props.onPress === 'function')).toHaveLength(0);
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
  expect(texts(tree)).toEqual(expect.arrayContaining(['Receive', 'Transfer', 'Convert', 'Sell']));
  act(() => tree.unmount());
});
