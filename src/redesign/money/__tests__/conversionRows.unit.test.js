// The history of a coin with real conversions of VRSCTEST (fixtures): the rows as the network gives them, then what the
// chain says about each. The server does not know getimports, as the public one.
const mockAsked = [];
const mockChain = {transactions: {}, offline: false, wait: null};
jest.mock('../../../utils/vrpc/vrpcInterface', () => {
  const answer = ({cmd, ...req}) => {
    const {definitions} = require('../../transfer/engine/__tests__/fixtures/conversions.json');
    const found =
      cmd === 'getrawtransaction'
        ? mockChain.transactions[req.txid]
        : cmd === 'getcurrency'
          ? req.currencyname === mockIds.bridge ? {currencyid: mockIds.bridge, fullyqualifiedname: mockNames.bridge} : Object.values(definitions).find(d => d.currencyid === req.currencyname)
          : cmd === 'getidentity' && req.nameOrAddress === mockIds.bob ? {friendlyname: mockNames.bob, status: 'active', identity: {identityaddress: mockIds.bob}} : null;
    return found ? {result: found} : {result: null, error: {code: -5, message: 'Not found'}};
  };
  return {
    __esModule: true,
    default: {
      getEndpoint: () => ({
        requestMany: async requests => {
          mockAsked.push(requests.map(r => r.cmd));
          await mockChain.wait;
          if (mockChain.offline) throw new Error('Network Error');
          return requests.map(answer);
        },
        getAddressBalance: async () => ({result: {balance: 0, currencybalance: {}}}),
      }),
    },
  };
});
const mockIds = {bridge: 'iSojYsotVzXz4wh2eJriASGo6UidJDDhL2', bob: 'iGHXn8mvh9kutBNotJ2LCNz3zDxvemEb2i'};
const NAMES = {bridge: 'Bridge.vETH', bob: 'TestBob.antafri@'};
const mockNames = {...NAMES};
jest.mock('../../../store', () => require('../../transfer/engine/testKit').mockStoreModule);
jest.mock('../../../utils/auth/authBox', () => require('../../transfer/engine/testKit').mockAuthBox);
jest.mock('react-native-svg', () => ({__esModule: true, default: () => null, SvgXml: () => null, Path: () => null}));
jest.mock('../parts', () => ({CoinAvatar: () => null, MoneyIcon: () => null, ActionRow: () => null, BalanceBlock: () => null, BarChart: () => null, RangeRow: () => null, chartWidth: () => 300, useChartPoint: () => ({shown: -1})}));
jest.mock('../../accounts/AccountUi', () => ({GradientOutline: () => null}));
jest.mock('../../components/Sheet', () => {
  const Pass = ({children}) => children;
  return {BackdropSourceContext: require('react').createContext(null), SheetFrame: ({visible, children}) => (visible ? children : null), SheetDragArea: Pass, SheetScroll: Pass};
});
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 28}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('@react-navigation/native', () => ({useFocusEffect: work => require('react').useEffect(work, [work]), useIsFocused: () => true}));
jest.mock('../../../actions/actionDispatchers', () => ({conditionallyUpdateWallets: async () => []}));
jest.mock('../ReceiveSheet', () => () => null);
jest.mock('../../transfer/LaunchPanel', () => ({__esModule: true, default: () => null, useLaunch: () => null}));
jest.mock('../../transfer/NothingSheet', () => () => null);
import React from 'react';
import {Provider} from 'react-redux';
import {act, create} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {updateVrpcTransactions} from '../../../actions/actions/wallet/dispatchers/vrpc/updates';
import {cardOf, getState, mockStoreModule, patchAuth, patchState, resetChain, SYSTEM, VRSCTEST} from '../../transfer/engine/testKit';
import {changeConversions, coinCameIn, followConversions, getConversions, keepConversion, openConversions} from '../../transfer/engine/conversions';
import {ownAddresses} from '../../transfer/engine';
import {deltas, transactions} from '../../transfer/engine/__tests__/fixtures/conversions.json';
import {coinTransactions} from '../moneyLogic';
import {conversionRow} from '../conversionRows';
import CoinDetailScreen from '../CoinDetailScreen';

const ME = 'RWj77AfeU6osP7zdcF4Zh1khrBjAWTpzbJ';
const CHANNEL = `vrpc.${ME}.${SYSTEM}`;
const PLAIN = '3c1b2d6fb5ce8e0770492e92e01ab17434f73a930ffeaa67670379b27af2f619';
const BRIDGE_COIN = {...VRSCTEST, id: mockIds.bridge, currency_id: mockIds.bridge, display_ticker: 'Bridge.vETH'};
const place = {title: 'Transparent', kind: 'transparent', address: ME, channel: CHANNEL};
const idOf = name => transactions[name].txid;
let profile = 0;
let hash;

// The page of a coin: its history from the network, with what is known of the conversions.
const page = async (coin = VRSCTEST, {mempool = [], hidden = false, book = null} = {}) => {
  const answer = {result: deltas.filter(d => !mempool.some(m => m.txid === d.txid))};
  const {body} = await updateVrpcTransactions(coin, CHANNEL, {vrpcRefresh: {getTransactions: async () => [answer, {result: {longestchain: 1383976}}, {result: mempool}]}});
  const own = ownAddresses(getState(), {addressType: 'verus'});
  const rows = coinTransactions([body], undefined, [place]).map(row => conversionRow(row, getConversions(hash)[row.txid], {coin, own, hidden, labelOf: () => book}));
  return name => rows.find(row => row.txid === (transactions[name]?.txid ?? name) && row.kind === 'sent');
};
const follow = (...names) => followConversions({rows: names.map(name => ({txid: idOf(name), systemId: SYSTEM})), getState});
const fact = (row, id) => row.facts.find(f => f.id === id)?.value ?? null;
const later = ms => jest.spyOn(Date, 'now').mockReturnValue(new Date().getTime() + ms);

beforeEach(async () => {
  await AsyncStorage.clear();
  resetChain();
  hash = `profile-${(profile += 1)}`;
  const {activeAccount} = getState().authentication;
  patchAuth({activeAccount: {...activeAccount, accountHash: hash}});
  patchState({coinMenus: {allSubWallets: {VRSCTEST: [cardOf(CHANNEL, 'RWj77...TpzbJ')]}}});
  mockAsked.length = 0;
  mockChain.offline = false;
  mockChain.wait = null;
  Object.assign(mockNames, NAMES);
  mockChain.transactions = Object.fromEntries(Object.values(transactions).map(tx => [tx.txid, tx]));
});
afterEach(() => jest.restoreAllMocks());

it('before anything is loaded, no conversion says that it went to the user or that it is complete', async () => {
  const row = await page();
  for (const name of ['toBob', 'toDai', 'toNative']) {
    expect(row(name)).toMatchObject({title: 'Conversion or transfer', to: [], status: 'block', pending: false});
  }
  // A payment to a plain address stays as it is.
  expect(row(PLAIN)).toMatchObject({title: 'Sent to iGHXn8…', status: 'confirmed', label: 'You sent', to: [mockIds.bob, ME]});
  expect(row(PLAIN).facts).toBeUndefined();
});

it('a conversion for somebody else names them, with what they got', async () => {
  await follow('toBob');
  const row = (await page())('toBob');
  expect(row).toMatchObject({title: 'Conversion', sub: 'To Bridge.vETH for TestBob.antafri@', status: 'confirmed', label: 'You paid', amountText: '0.1', gets: '0.00757349 Bridge.vETH', to: [mockIds.bob], note: null});
  expect(row.amount.toFixed()).toBe('0.10035');
  expect(fact(row, 'to-name')).toBe('TestBob.antafri@');
  expect(row.fees.map(f => [f.label, f.value])).toEqual([['Conversion fee, part of the amount', '0.000025 VRSCTEST'], ['Network fee', '0.00035 VRSCTEST']]);
  expect((await page(VRSCTEST, {book: 'Bob'}))('toBob')).toMatchObject({sub: 'To Bridge.vETH for Bob', spoken: 'Conversion to Bridge.vETH for Bob'});
});

it('through a basket, next to another conversion in the same import; and back to the coin of the chain', async () => {
  await follow('toDai', 'toNative');
  const row = await page();
  expect(row('toDai')).toMatchObject({title: 'Conversion', sub: 'To DAI', status: 'confirmed', gets: '+0.53691128 DAI via Bridge.vETH', to: [ME]});
  expect(fact(row('toDai'), 'to-name')).toBe('You, Main address');
  // On the page of VRSCTEST this conversion of another coin is only a fee.
  expect(row('toNative')).toMatchObject({title: 'Network fee', sub: 'Conversion of Bridge.vETH to VRSCTEST', label: 'Network fee', gets: null, fees: [expect.objectContaining({label: 'Conversion fee, part of the amount'})]});
  expect([fact(row('toNative'), 'paid'), fact(row('toNative'), 'receive')]).toEqual(['0.07574579 Bridge.vETH', '0.99963276 VRSCTEST']);
  expect((await page(BRIDGE_COIN))('toNative')).toMatchObject({title: 'Conversion', sub: 'To VRSCTEST', amountText: '0.07574579', gets: '+0.99963276 VRSCTEST'});
  // Hidden balances: no amount in a line that the sheet does not mask.
  expect(JSON.stringify((await page(VRSCTEST, {hidden: true}))('toNative').facts)).not.toMatch(/0\.0757|0\.9996/);
});

it('is pending until the import has paid, and says no more than it knows when that cannot be read', async () => {
  const {toDai, toDaiExport, toDaiImport} = transactions;
  jest.spyOn(Date, 'now').mockReturnValue((toDai.blocktime + 90) * 1000);
  const without = (tx, n) => ({...tx, vout: tx.vout.map(o => (o.n === n ? {...o, spentTxId: undefined} : o))});
  mockChain.transactions[toDai.txid] = without(toDai, 1);
  await follow('toDai');
  expect((await page())('toDai')).toMatchObject({title: 'Conversion', sub: 'To DAI', status: 'pending', gets: 'DAI via Bridge.vETH', note: 'The coins are on their way.'});

  // In the export, and the import is in no block yet.
  Date.now.mockReturnValue((toDai.blocktime + 150) * 1000);
  mockChain.transactions[toDai.txid] = toDai;
  mockChain.transactions[toDaiImport.txid] = {...toDaiImport, confirmations: 0};
  await follow('toDai');
  expect((await page())('toDai').status).toBe('pending');

  // The import pays nothing that fits.
  Date.now.mockReturnValue((toDai.blocktime + 210) * 1000);
  mockChain.transactions[toDaiImport.txid] = {...toDaiImport, confirmations: 1, vout: toDaiImport.vout.filter(o => o.n !== 2)};
  await follow('toDai');
  expect((await page())('toDai')).toMatchObject({status: 'block', note: 'This transaction is in a block. The wallet could not check whether the coins arrived.'});

  // Two amounts of this coin for this address in one import: it arrived, but nobody knows which amount is this one.
  Date.now.mockReturnValue((toDai.blocktime + 270) * 1000);
  const other = {n: 20, value: 0, scriptPubKey: {addresses: [ME], reserveoutput: {currencyvalues: {[transactions.toDai.vout[1].scriptPubKey.reservetransfer.destinationcurrencyid]: 1.5}}}};
  mockChain.transactions[toDaiImport.txid] = {...toDaiImport, vout: [...toDaiImport.vout, other]};
  await follow('toDai');
  expect((await page())('toDai')).toMatchObject({status: 'confirmed', gets: 'DAI via Bridge.vETH', note: expect.stringContaining('together with another conversion')});
  expect(toDaiExport.vout[2].spentTxId).toBe(toDaiImport.txid);
});

it('to another network: in a block is all that this chain knows', async () => {
  const [payer] = transactions.toEthereum.vin;
  // Its wallet took the change to another address; this one never does.
  const tx = {...transactions.toEthereum, vout: transactions.toEthereum.vout.map(o => (o.n === 1 ? {...o, scriptPubKey: {...o.scriptPubKey, addresses: [payer.address]}} : o))};
  const row = (await page())(PLAIN);
  const shown = async (coin = VRSCTEST) => conversionRow({...row, txid: tx.txid, transfer: true, place: {...place, address: payer.address}}, getConversions(hash)[tx.txid], {coin, own: [], labelOf: () => null, hidden: false});
  await follow('toEthereum');
  expect(await shown()).toMatchObject({title: 'Conversion or transfer', status: 'block'});
  mockChain.transactions[tx.txid] = tx;
  await changeConversions(hash, () => ({}));
  later(60000);
  await follow('toEthereum');
  expect(getConversions(hash)[tx.txid].chain).toMatchObject({arrival: 'unknown', paid: null, transfer: {kind: 'send', pay: {amount: '0.1'}, fees: [{kind: 'bridge', amount: '0.0079'}, {kind: 'network', amount: '0.0001'}]}});
  expect(await shown()).toMatchObject({title: 'Network fee', sub: 'Transfer of vETH to Ethereum (testnet) for 0x9e5f…', status: 'block', note: 'In a block. This wallet cannot see when the coins arrive on Ethereum (testnet).'});
  expect(await shown({...VRSCTEST, id: 'vETH', currency_id: 'iCtawpxUiCc2sEupt7Z4u8SDAncGZpgSKm'})).toMatchObject({title: 'Sent', sub: 'To Ethereum (testnet) for 0x9e5f…', spoken: 'Sent to Ethereum (testnet) for 0x9e5f…'});
});

it('one step to Ethereum: the transfer names only a gateway, and both its fees are of the bridge', async () => {
  const veth = 'iCtawpxUiCc2sEupt7Z4u8SDAncGZpgSKm';
  const {toEthereum} = transactions;
  const [payer] = toEthereum.vin;
  const reservetransfer = {
    convert: true,
    currencyvalues: {[SYSTEM]: 3},
    destination: {address: '0x9e5fdc733eefcb6929a16dedf099bea26ae72057', type: 137, gateway: veth, fees: 0.0003},
    destinationcurrencyid: veth,
    feecurrencyid: SYSTEM,
    fees: 0.0002,
    flags: 1027,
    via: mockIds.bridge,
  };
  const [transfer, change] = toEthereum.vout;
  mockChain.transactions[toEthereum.txid] = {
    ...toEthereum,
    vout: [
      {...transfer, value: 3.0005, scriptPubKey: {...transfer.scriptPubKey, reservetransfer}},
      {...change, value: 6.00271507, scriptPubKey: {addresses: [payer.address]}},
    ],
  };
  await follow('toEthereum');
  const record = getConversions(hash)[toEthereum.txid];
  expect(record.chain).toMatchObject({arrival: 'unknown', transfer: {kind: 'convert', exportTo: veth, fees: [{kind: 'bridge', currencyId: SYSTEM, amount: '0.0005'}, {kind: 'network', currencyId: SYSTEM, amount: '0.0001'}]}});
  const row = {...(await page())(PLAIN), txid: toEthereum.txid, transfer: true, place: {...place, address: payer.address}};
  const shown = conversionRow(row, record, {coin: VRSCTEST, own: [], labelOf: () => null, hidden: false});
  expect(shown.note).toBe('In a block. This wallet cannot see when the coins arrive on Ethereum (testnet).');
  expect(shown.fees.map(f => [f.label, f.value])).toEqual([['Conversion fee, part of the amount', '0.0015 VRSCTEST'], ['Bridge fee', '0.0005 VRSCTEST'], ['Network fee', '0.0001 VRSCTEST']]);
});

it('a switch of profile: what waits for the profile before is not asked, and is not kept under the new one', async () => {
  let release;
  mockChain.wait = new Promise(resolve => (release = resolve));
  const first = follow('toBob');
  while (!mockAsked.length) await new Promise(setImmediate);
  const second = follow('toDai');
  const asked = mockAsked.length;
  hash = `${hash}-other`;
  const {activeAccount, sessionEpoch} = getState().authentication;
  patchAuth({sessionEpoch: sessionEpoch + 1, activeAccount: {...activeAccount, accountHash: hash}});
  await openConversions(hash);
  mockChain.transactions = {[idOf('toDai')]: transactions.toDai};
  release();
  await Promise.all([first, second]);
  expect(mockAsked).toHaveLength(asked);
  expect(getConversions(hash)).toEqual({});
});

it('bought before the launch: when the launch has paid, the coin that the wallet does not have waits to join it, once', async () => {
  const {toDai, toDaiImport} = transactions;
  const [, output] = toDai.vout;
  const {reservetransfer} = output.scriptPubKey;
  const dai = reservetransfer.destinationcurrencyid;
  const pre = {...output, scriptPubKey: {...output.scriptPubKey, reservetransfer: {...reservetransfer, preconvert: true, flags: 7}}};
  const at = tx => (mockChain.transactions[toDai.txid] = {...toDai, vout: toDai.vout.map(o => (o === output ? tx : o))});
  mockChain.transactions[toDaiImport.txid] = {...toDaiImport, confirmations: 1};
  const review = {
    kind: 'preconvert',
    mode: 'convert',
    session: {accountHash: hash},
    pay: {currencyId: SYSTEM},
    receive: {currencyId: dai, coinId: dai, atLaunch: true},
    from: {address: ME, channel: CHANNEL},
    to: {address: ME, own: true},
    network: {crossChain: false},
    fees: [],
  };
  await keepConversion(review, toDai.txid, {sent: true, state: getState()});
  at({...pre, spentTxId: undefined});
  await follow('toDai');
  expect(getConversions(hash)[toDai.txid]).toMatchObject({coin: null, chain: {arrival: 'waits'}});
  at(pre);
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 365 * 86400000);
  await follow('toDai');
  expect(getConversions(hash)[toDai.txid]).toMatchObject({coin: {currencyId: dai, systemId: SYSTEM, address: ME}, chain: {arrival: 'paid'}});
  await coinCameIn(hash, [toDai.txid]);
  Date.now.mockReturnValue(Date.now() + 365 * 86400000);
  const before = mockAsked.length;
  await follow('toDai');
  expect(mockAsked.length).toBeGreaterThan(before);
  expect(getConversions(hash)[toDai.txid].coin).toBeNull();
});

it('an answer without the inputs is asked again later, not at each refresh, also for an old transaction', async () => {
  const {toDai} = transactions;
  const now = jest.spyOn(Date, 'now').mockReturnValue((toDai.blocktime + 3600) * 1000);
  mockChain.transactions[toDai.txid] = {...toDai, vin: toDai.vin.map(({txid, vout}) => ({txid, vout}))};
  await follow('toDai');
  expect((await page())('toDai')).toMatchObject({title: 'Conversion or transfer', status: 'block'});
  mockChain.transactions[toDai.txid] = toDai;
  const asked = mockAsked.length;
  now.mockReturnValue((toDai.blocktime + 3660) * 1000);
  await follow('toDai');
  expect(mockAsked).toHaveLength(asked);
  now.mockReturnValue((toDai.blocktime + 7200) * 1000);
  await follow('toDai');
  expect((await page())('toDai')).toMatchObject({title: 'Conversion', sub: 'To DAI', status: 'confirmed'});
});

it('an answer about another transaction, or a name of another currency or VerusID, is not used', async () => {
  const {toBob, toDai} = transactions;
  mockChain.transactions[toDai.txid] = toBob;
  await follow('toDai');
  expect(getConversions(hash)[toDai.txid]).toBeUndefined();
  mockNames.bridge = 'USDC.vETH';
  mockNames.bob = 'Alice@';
  await follow('toBob');
  expect(getConversions(hash)[toBob.txid].chain).toMatchObject({arrival: 'paid', names: {}});
});

it('three calls for some conversions together, and never again for what is complete', async () => {
  await follow('toBob', 'toDai', 'toNative');
  expect(mockAsked.map(batch => batch.filter(cmd => cmd === 'getrawtransaction').length)).toEqual([3, 3, 3]);
  later(3600000);
  await follow('toBob', 'toDai', 'toNative');
  expect(mockAsked).toHaveLength(3);
});

it('offline: what the phone kept at Confirm shows, and what the chain said before stays', async () => {
  mockChain.offline = true;
  const receipt = {
    kind: 'convert',
    mode: 'convert',
    session: {accountHash: hash},
    pay: {coinId: 'VRSCTEST', currencyId: SYSTEM, ticker: 'VRSCTEST', amount: '0.1', amountText: '0.1', enteredText: null},
    receive: {currencyId: mockIds.bridge, coinId: mockIds.bridge, ticker: 'Bridge.vETH', amount: '0.0075', amountText: '0.0075', atLaunch: false},
    from: {address: ME, channel: CHANNEL, kind: 'address', title: 'RWj77A…'},
    to: {address: mockIds.bob, name: 'TestBob.antafri@', own: false, self: false},
    network: {crossChain: false, to: {id: SYSTEM, name: 'Verus Testnet'}},
    route: {via: null, name: 'Direct'},
    fees: [{kind: 'network', currencyId: SYSTEM, ticker: 'VRSCTEST', amount: '0.00035', maximum: '0.00035'}],
    arrives: '2-10 minutes',
  };
  await keepConversion(receipt, idOf('toBob'), {sent: true, state: getState()});
  await openConversions(hash);
  const mempool = deltas.filter(d => d.txid === idOf('toBob'));
  expect((await page(VRSCTEST, {mempool}))('toBob')).toMatchObject({title: 'Conversion', sub: 'To Bridge.vETH for TestBob.antafri@', status: 'pending', gets: '≈ 0.0075 Bridge.vETH', note: 'The final amount can change slightly until it confirms.'});
  await follow('toBob');
  expect((await page())('toBob')).toMatchObject({title: 'Conversion', sub: 'To Bridge.vETH for TestBob.antafri@', status: 'block'});
  mockChain.offline = false;
  later(60000);
  await follow('toBob');
  expect((await page())('toBob')).toMatchObject({status: 'confirmed', gets: '0.00757349 Bridge.vETH'});
  mockChain.offline = true;
  later(7200000);
  await follow('toBob');
  expect((await page())('toBob').status).toBe('confirmed');
});

it('the page of a coin with 20 conversions: the rows on the screen are read in small groups, and the open sheet follows', async () => {
  jest.useFakeTimers({doNotFake: ['setImmediate', 'nextTick', 'Date']});
  const {toDai, toDaiImport} = transactions;
  const ids = Array.from({length: 20}, (_, i) => (i + 1).toString(16).padStart(64, '0'));
  ids.forEach(txid => (mockChain.transactions[txid] = {...toDai, txid}));
  mockChain.transactions[toDaiImport.txid] = {...toDaiImport, confirmations: 1};
  const {body} = await updateVrpcTransactions(VRSCTEST, CHANNEL, {vrpcRefresh: {getTransactions: async () => [{result: deltas}, {result: {}}, {result: []}]}});
  const sample = body.find(tx => tx.txid === toDai.txid);
  const card = cardOf(CHANNEL, 'RWj77...TpzbJ');
  patchState({
    coinMenus: {allSubWallets: {VRSCTEST: [{...card, api_channels: {...card.api_channels, get_transactions: CHANNEL}}]}},
    ledger: {...getState().ledger, transactions: {[CHANNEL]: {VRSCTEST: ids.map(txid => ({...sample, txid}))}}},
    updates: {coinUpdateTracker: {}},
  });
  let tree;
  await act(async () => {
    tree = create(
      <Provider store={mockStoreModule.default}>
        <CoinDetailScreen navigation={{}} route={{params: {coinId: 'VRSCTEST'}}} />
      </Provider>,
    );
  });
  const rows = () => tree.root.findAll(n => n.props.testID === 'money-tx-row' && n.props.onPress);
  const pass = ms =>
    act(async () => {
      jest.advanceTimersByTime(ms);
      for (let i = 0; i < 20; i += 1) await new Promise(setImmediate);
    });
  const said = () => rows()[0].props.accessibilityLabel;
  await act(async () => rows()[0].props.onPress());
  const sheet = () => tree.root.findAll(n => n.type === 'Text').map(n => n.children.filter(c => typeof c === 'string').join(''));
  await pass(200);
  // Five rows at a time, then the export and the names of two coins, then the import (these rows share both).
  expect(rows()).toHaveLength(12);
  expect(mockAsked.map(batch => batch.length)).toEqual([5, 3, 1, 5, 1, 1, 2, 1, 1]);
  expect(said()).toMatch(/^Conversion to DAI, .*, −1\.00035 VRSCTEST$/);
  expect(sheet()).toContain('To DAI');
  expect(sheet()).toEqual(expect.arrayContaining(['Confirmed', 'You paid', '−1 VRSCTEST', '+0.53691128 DAI via Bridge.vETH', 'You, Main address', 'Conversion fee, part of the amount', 'Network fee', 'Arrived']));
  const before = mockAsked.length;
  await pass(15000);
  // Read a moment ago: a refresh of the page asks nothing about them.
  expect(mockAsked).toHaveLength(before);
  act(() => tree.unmount());
  jest.useRealTimers();
});
