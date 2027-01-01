// After a send: the short message and the transaction sheet say what Review showed, and nothing that is hidden.
jest.mock('../../../utils/vrpc/vrpcInterface', () => require('../engine/testKit').mockVrpc);
jest.mock('../../../store', () => require('../engine/testKit').mockStoreModule);
jest.mock('../../../utils/auth/authBox', () => require('../engine/testKit').mockAuthBox);
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  const Pass = ({children}) => <View>{children}</View>;
  return {__esModule: true, SheetFrame: ({visible, children, testID}) => (visible ? <View testID={testID}>{children}</View> : null), SheetDragArea: Pass, SheetScroll: Pass};
});
jest.mock('react-native-reanimated', () => {
  const fade = {duration: () => fade};
  return {__esModule: true, default: {View: require('react-native').View}, FadeIn: fade, FadeOut: fade};
});
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, SvgXml: () => null, Path: () => null}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('../../money/parts', () => ({CoinAvatar: () => null, MoneyIcon: () => null}));
jest.mock('../../accounts/AccountUi', () => ({GradientOutline: () => null}));
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));
import React from 'react';
import {AccessibilityInfo} from 'react-native';
import {Provider} from 'react-redux';
import {act, create} from 'react-test-renderer';
import DoneHost, {doneText, sentTransaction} from '../DoneHost';
import {publishDone} from '../done';
import {getState, mockStoreModule, patchState, resetChain, SHOP, SYSTEM} from '../engine/testKit';

const review = more => ({
  kind: 'send',
  mode: 'send',
  session: {accountHash: 'A', sessionEpoch: 1},
  pay: {coinId: 'VRSCTEST', currencyId: SYSTEM, ticker: 'VRSCTEST', amount: '9.9999', amountText: '9.9999', enteredText: null},
  receive: null,
  from: {kind: 'address', address: 'RMine', channel: 'vrpc.RMine.i5', title: 'RMine'},
  to: {address: SHOP, name: null, own: false, self: false},
  network: {crossChain: false, to: {name: 'Verus Testnet'}},
  route: null,
  fees: [{kind: 'network', amount: '0.0001', maximum: '0.0001', ticker: 'VRSCTEST'}],
  arrives: '1-5 minutes',
  memo: null,
  ...more,
});
const fact = (tx, id) => tx.facts.find(f => f.id === id)?.value ?? null;

let tree;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  resetChain();
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  publishDone(null);
  jest.useRealTimers();
  jest.restoreAllMocks();
});
const show = done => {
  act(() => {
    tree = create(
      <Provider store={mockStoreModule.default}>
        <DoneHost navigation={{navigate: () => {}}} />
      </Provider>,
    );
  });
  act(() => publishDone({kind: 'sent', txid: 'ab', label: null, ...done}));
};
const texts = () => tree.root.findAll(n => n.type === 'Text').map(n => n.children.filter(c => typeof c === 'string').join(''));

it('hidden balances: neither the message, nor what a screen reader says, nor the sheet has an amount', () => {
  patchState({coins: {...getState().coins, showBalance: false}});
  const all = review({pay: {...review().pay, enteredText: '10'}});
  show({review: all});
  expect(texts()).toEqual(['Payment sent']);
  expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Payment sent');
  act(() => jest.advanceTimersByTime(2000));
  expect(texts()).toContain('***');
  expect(texts().join(' ')).not.toMatch(/9\.9999|\b10\b/);
});

it('the message has the amount when balances show, and never the result of a conversion', () => {
  expect(doneText(review())).toBe('Sent 9.9999 VRSCTEST');
  expect(doneText(review({kind: 'burn'}))).toBe('Burned 9.9999 VRSCTEST');
  expect(doneText(review({kind: 'burn'}), true)).toBe('Burn sent');
  expect(doneText(review({mode: 'convert'}), true)).toBe('Conversion sent');
});

it('the sheet: the lowered amount, a coin before its launch, and a payment to the same address', () => {
  expect(fact(sentTransaction({review: review({pay: {...review().pay, enteredText: '10'}}), txid: 'ab'}), 'entered')).toBe('10 VRSCTEST. Lowered for fees');
  const launch = sentTransaction({review: review({kind: 'preconvert', mode: 'convert', receive: {name: 'Harbor', ticker: 'HARBOR', atLaunch: true}, to: {address: 'RMine', name: null, own: true, self: true}}), txid: 'ab'});
  expect(fact(launch, 'launch')).toBe('Harbor, price set at launch');
  expect(launch.note).toBe('You get the new coin when it launches.');
  expect(sentTransaction({review: review({to: {address: 'RMine', name: null, own: true, self: true}}), txid: 'ab'}).note).toBe('It stayed in your wallet. Only the network fee left it.');
  expect(sentTransaction({review: review(), txid: 'ab'}).note).toBeNull();
});

it('an amount below 8 decimals and its fee keep every digit of Review; a coin without a price has no value', () => {
  patchState({ledger: {...getState().ledger, rates: {general: {}}}});
  show({review: review({pay: {...review().pay, amount: '0.000000001', amountText: '0.000000001'}, fees: [{kind: 'network', amount: '0.0002', maximum: '0.0004', ticker: 'ETH'}]})});
  act(() => jest.advanceTimersByTime(2000));
  expect(texts()).toContain('−0.000000001 VRSCTEST');
  expect(texts()).toContain('about 0.0002 ETH\nat most 0.0004 ETH');
  expect(texts().join(' ')).not.toContain('$');
});

it('a conversion lists the fees of Review by name, and hides them with the balances', () => {
  const vrsctest = {ticker: 'VRSCTEST', coinId: 'VRSCTEST', currencyId: SYSTEM};
  const converted = review({
    mode: 'convert',
    fees: [
      {...vrsctest, kind: 'conversion', amount: '0.0005', maximum: '0.0005', takenFromAmount: true},
      {...vrsctest, kind: 'network', amount: '0.00035', maximum: '0.00035', takenFromAmount: false},
    ],
  });
  show({review: converted});
  act(() => jest.advanceTimersByTime(2000));
  const shown = texts();
  expect(shown[shown.indexOf('Conversion fee, part of the amount') + 1]).toBe('0.0005 VRSCTEST');
  expect(shown[shown.indexOf('Network fee') + 1]).toBe('0.00035 VRSCTEST');
  act(() => tree.unmount());
  patchState({coins: {...getState().coins, showBalance: false}});
  show({review: converted});
  act(() => jest.advanceTimersByTime(2000));
  expect(texts()).toContain('Conversion fee, part of the amount');
  expect(texts().join(' ')).not.toMatch(/0\.0005|0\.00035/);
});
