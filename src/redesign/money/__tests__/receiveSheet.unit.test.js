// The Receive sheet, step by step: the Figma address state, copy, the address switch, the request
// (Figma state 3) and Share; from the Money tab the asset choice comes first. Redux, the QR
// drawing, the sheet chrome and logos are stubbed; the request is the real Verus Mobile port.
import React from 'react';
import {Clipboard, Share, Text} from 'react-native';
import {act, create} from 'react-test-renderer';
import BigNumber from 'bignumber.js';
import {primitives} from 'verusid-ts-client';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import ReceiveSheet from '../ReceiveSheet';

let mockState;
jest.mock('react-redux', () => ({useSelector: selector => selector(mockState)}));
jest.mock('react-native-svg', () => {
  const {View} = require('react-native');
  const Stub = ({children}) => <View>{children}</View>;
  return {__esModule: true, default: Stub, Svg: Stub, SvgXml: () => null, Defs: Stub, LinearGradient: Stub, Rect: Stub, Stop: Stub};
});
jest.mock('react-native-qrcode-svg', () => {
  const {View} = require('react-native');
  return ({value, getRef}) => {
    getRef?.({toDataURL: cb => cb('cG5n')});
    return <View testID="qr" value={value} />;
  };
});
jest.mock('react-native-fs', () => ({
  CachesDirectoryPath: '/cache',
  writeFile: jest.fn(() => Promise.resolve()),
  exists: jest.fn(() => Promise.resolve(true)),
  unlink: jest.fn(() => Promise.resolve()),
}));
jest.mock('@react-native-camera-roll/camera-roll', () => ({CameraRoll: {save: jest.fn(() => Promise.resolve('ok'))}}));
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  return {
    SheetFrame: ({visible, children, testID, onBack}) => (visible ? <View testID={testID} onBack={onBack}>{children}</View> : null),
    SheetDragArea: ({children}) => <View>{children}</View>,
    SheetScroll: ({children}) => <View>{children}</View>,
  };
});
jest.mock('../../components/Layout', () => {
  const {Text: T} = require('react-native');
  return {ErrorText: ({children}) => (children ? <T>{children}</T> : null)};
});
jest.mock('../../accounts/AccountUi', () => ({GradientOutline: () => null}));
jest.mock('../../../utils/CoinData/Graphics', () => ({getSimpleLogo: () => ({Logo: null})}));
jest.mock('../../logic/assetPresentation', () => ({
  assetPresentation: coin => ({name: coin.display_name, ticker: coin.display_ticker, logoId: coin.id, badgeTicker: null}),
}));

import {shortAddress} from '../moneyLogic';
const R1 = 'RDCr3h5wYGoMh2QF7akoZy2GNsjCeSqgpu';
const R2 = 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU';
const I1 = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const VRSC = coinsList.VRSC;
const card = (id, channel, extra = {}) => ({
  id,
  name: extra.name ?? id,
  channel,
  network: VRSC.system_id,
  compatible_apps: ['wallet-receive'],
  api_channels: {get_addresses: channel, get_balances: channel},
  ...extra,
});

const stateWith = cards => ({
  coins: {activeCoinsForUser: [VRSC]},
  coinMenus: {allSubWallets: {VRSC: cards}, activeSubWallets: {}},
  errors: {},
  ledger: {balances: {}},
  authentication: {
    activeAccount: {accountHash: 'h', keys: {VRSC: {vrpc: {addresses: [R1, R2]}, [`vrpc.${I1}.x`]: {addresses: [I1]}}}},
  },
});

const texts = tree =>
  tree.root.findAllByType(Text).map(t => [].concat(t.props.children).filter(c => typeof c === 'string').join(''));
const byId = (tree, id) => tree.root.findAllByProps({testID: id}).pop();
const press = (tree, id) =>
  act(() => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress());
const qr = tree => byId(tree, 'qr').props.value;
const androidBack = tree => act(() => tree.root.findAll(n => n.props.testID === 'receive-sheet' && n.props.onBack)[0].props.onBack());
const destinationOf = uri => primitives.GenericRequest.fromWalletDeeplinkUri(uri).details[0].data.destination.getAddressString();

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Clipboard, 'setString').mockImplementation(() => {});
  jest.spyOn(Share, 'share').mockResolvedValue({action: 'sharedAction'});
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('coin detail: "Your address" with the first address, copy, switch, request and share', async () => {
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'})]);
  let tree;
  const onClose = jest.fn();
  act(() => {
    tree = create(<ReceiveSheet visible onClose={onClose} coinId="VRSC" />);
  });
  expect(texts(tree)).toEqual(expect.arrayContaining(['Your address', R1, 'Copy address', 'Request amount']));
  expect(qr(tree)).toBe(R1);

  press(tree, 'receive-copy');
  expect(Clipboard.setString).toHaveBeenCalledWith(R1);
  expect(texts(tree)).toContain('Copied');
  act(() => jest.advanceTimersByTime(1500));
  expect(texts(tree)).toContain('Copy address');

  // One card with two addresses: the address opens "Choose an address".
  press(tree, 'receive-change');
  expect(texts(tree)).toEqual(expect.arrayContaining(['Choose an address', shortAddress(R1), shortAddress(R2)]));
  expect(texts(tree)).not.toContain('Address 2');
  press(tree, 'receive-address-1');
  expect(qr(tree)).toBe(R2);

  press(tree, 'receive-request');
  expect(texts(tree)).toContain('Request amount');
  expect(byId(tree, 'receive-create').props.accessibilityState.disabled).toBe(true);
  act(() => byId(tree, 'receive-amount').props.onChangeText('615'));
  press(tree, 'receive-create');
  expect(texts(tree)).toEqual(expect.arrayContaining(['615', 'VRSC', R2, 'Share', 'Done']));
  // The request pays the address that was chosen, not the first one.
  expect(destinationOf(qr(tree))).toBe(R2);

  await act(async () => tree.root.findAll(n => n.props.testID === 'receive-share' && n.props.onPress)[0].props.onPress());
  expect(Share.share).toHaveBeenCalledWith({message: `Please pay me 615 VRSC with ${qr(tree)}`});

  // Android Back from the request returns to the amount, which keeps its value.
  androidBack(tree);
  expect(byId(tree, 'receive-amount').props.value).toBe('615');
  press(tree, 'receive-create');
  expect(onClose).not.toHaveBeenCalled();
  press(tree, 'receive-done');
  // Done closes the whole sheet.
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

it('Money tab: asset first; a coin with two cards asks which; a VerusID shows its name', () => {
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'}), card('ID_1', `vrpc.${I1}.x`, {name: 'alice@'})]);
  const assets = [{key: 'VRSC', coin: VRSC, name: 'Verus', ticker: 'VRSC', crypto: new BigNumber(3), known: true}];
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} assets={assets} />);
  });
  expect(texts(tree)).toEqual(expect.arrayContaining(['Receive', 'Verus', '3 VRSC']));
  press(tree, 'receive-asset-VRSC');
  expect(texts(tree)).toEqual(expect.arrayContaining(['Choose an address', shortAddress(R1), 'alice@']));
  expect(texts(tree)).not.toContain('Transparent');
  expect(texts(tree).join('|')).not.toContain(I1);
  press(tree, 'receive-card-ID_1');
  expect(texts(tree)).toEqual(expect.arrayContaining(['Your address', 'alice@']));
  // The i-address is not shown; the QR still encodes it.
  expect(texts(tree).join('|')).not.toContain(I1);
  expect(qr(tree)).toBe(I1);
  press(tree, 'receive-copy');
  expect(Clipboard.setString).toHaveBeenCalledWith('alice@');

  // The request names the VerusID, as Verus Mobile's slip.
  press(tree, 'receive-request');
  act(() => byId(tree, 'receive-amount').props.onChangeText('1.5'));
  press(tree, 'receive-create');
  expect(byId(tree, 'receive-request-address').props.children).toBe('alice@');
  act(() => tree.unmount());
});

it('no address: says so, and offers neither copy nor a request', () => {
  mockState = stateWith([card('MAIN_WALLET', 'none')]);
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} coinId="VRSC" />);
  });
  expect(texts(tree)).toContain('No address is available.');
  expect(tree.root.findAllByProps({testID: 'receive-copy'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID: 'receive-request'})).toHaveLength(0);
  act(() => tree.unmount());
});

it('the typed amount is kept when leaving the amount step; it resets for another card', () => {
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'}), card('ID_1', `vrpc.${I1}.x`, {name: 'alice@'})]);
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} coinId="VRSC" />);
  });
  press(tree, 'receive-request');
  act(() => byId(tree, 'receive-amount').props.onChangeText('2.5'));
  androidBack(tree);
  expect(texts(tree)).toContain('Your address');
  press(tree, 'receive-request');
  expect(byId(tree, 'receive-amount').props.value).toBe('2.5');
  press(tree, 'receive-amount-back');
  press(tree, 'receive-request');
  expect(byId(tree, 'receive-amount').props.value).toBe('2.5');
  // Another card: the amount is gone.
  press(tree, 'receive-amount-back');
  press(tree, 'receive-change');
  press(tree, 'receive-card-ID_1');
  press(tree, 'receive-request');
  expect(byId(tree, 'receive-amount').props.value).toBe('');
  act(() => tree.unmount());
});

it('a card that goes away under the amount sends the sheet back to the address', () => {
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'}), card('ID_1', `vrpc.${I1}.x`, {name: 'alice@'})]);
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} coinId="VRSC" />);
  });
  press(tree, 'receive-change');
  press(tree, 'receive-card-ID_1');
  press(tree, 'receive-request');
  act(() => byId(tree, 'receive-amount').props.onChangeText('2'));
  // The identity is unlinked while the amount is typed.
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'})]);
  act(() => tree.update(<ReceiveSheet visible onClose={() => {}} coinId="VRSC" />));
  expect(texts(tree)).toContain('Your address');
  expect(qr(tree)).toBe(R1);
  act(() => tree.unmount());
});

it('a coin without VerusPay invoices saves the request QR as an image instead of sharing text', async () => {
  const {CameraRoll} = require('@react-native-camera-roll/camera-roll');
  const RNFS = require('react-native-fs');
  const kmd = coinsList.KMD;
  mockState = {
    ...stateWith([]),
    coins: {activeCoinsForUser: [kmd]},
    coinMenus: {allSubWallets: {KMD: [card('MAIN_WALLET', 'electrum', {network: undefined})]}, activeSubWallets: {}},
    authentication: {activeAccount: {accountHash: 'h', keys: {KMD: {electrum: {addresses: ['RKmdAddress111111111111111111111111']}}}}},
  };
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} coinId="KMD" />);
  });
  press(tree, 'receive-request');
  act(() => byId(tree, 'receive-amount').props.onChangeText('1'));
  press(tree, 'receive-create');
  expect(tree.root.findAllByProps({testID: 'receive-share'})).toHaveLength(0);
  await act(async () => tree.root.findAll(n => n.props.testID === 'receive-save' && n.props.onPress)[0].props.onPress());
  expect(CameraRoll.save).toHaveBeenCalledWith(expect.stringMatching(/^\/cache\/ValuRequest_\d+\.png$/), {type: 'photo'});
  expect(RNFS.unlink).toHaveBeenCalled();
  expect(texts(tree)).toContain('QR image saved');
  expect(Share.share).not.toHaveBeenCalled();
  act(() => tree.unmount());
});

it('an amount that cannot be requested says why while "Create request" is off', () => {
  mockState = stateWith([card('MAIN_WALLET', 'vrpc', {name: 'Main'})]);
  let tree;
  act(() => {
    tree = create(<ReceiveSheet visible onClose={() => {}} coinId="VRSC" />);
  });
  press(tree, 'receive-request');
  const field = () => byId(tree, 'receive-amount');
  act(() => field().props.onFocus());
  // Too many decimals: more typing cannot correct it, so the message shows at once.
  act(() => field().props.onChangeText('0.123456789'));
  expect(tree.root.findAll(n => n.props.testID === 'receive-create' && 'disabled' in n.props)[0].props.disabled).toBe(true);
  expect(texts(tree)).toContain('Use at most 8 decimal places.');
  // "0" can still become "0.5": no message while the field has the focus, the message after it.
  act(() => field().props.onChangeText('0'));
  expect(texts(tree)).not.toContain('Enter an amount greater than 0.');
  act(() => field().props.onBlur());
  expect(texts(tree)).toContain('Enter an amount greater than 0.');
  // An empty field says nothing.
  act(() => field().props.onChangeText(''));
  expect(texts(tree).some(t => t.startsWith('Enter an amount'))).toBe(false);
  act(() => tree.unmount());
});
