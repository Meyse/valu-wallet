// Verus to Ethereum in one step: convert and send on. The node proposes the transfer (sendcurrency), and
// the wallet checks it against what was asked before it is funded and signed.
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true})}}));
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../convertedCoin', () => ({addConvertedCoin: jest.fn(), completeConvertedCoins: jest.fn()}));
const mockNode = {};
jest.mock('../../../../utils/api/channels/vrpc/requests/getSendCurrencyTransaction', () => ({SEND_CURRENCY_PARENT_FEE: 0.0001, getSendCurrencyTransaction: (...a) => mockNode.propose(...a)}));
import {networks, smarttxs, Transaction} from '@bitgo/utxo-lib';
import {BigNumber as BN, DEST_ETH, DEST_PKH, FLAG_DEST_AUX, FLAG_DEST_GATEWAY, fromBase58Check, TransferDestination} from 'verus-typescript-primitives';
import {chain, define, definitionOf, getState, MINE, resetChain, SYSTEM} from '../testKit';
import {transferAssets} from '../assets';
import {hasExportFee, loadExportFee} from '../fees';
import {conversionTargets} from '../routes';
import {prepareReview} from '../review';
import {submitReview} from '../submit';
import {stopFollowing} from '../balances';

const VETH = 'iCtawpxUiCc2sEupt7Z4u8SDAncGZpgSKm';
const BRIDGE = 'iSojYsotVzXz4wh2eJriASGo6UidJDDhL2';
const ETH_ADDRESS = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const yes = async () => ({status: 'confirmed'});
define(VETH, 'vETH', {options: 128, gatewayid: VETH, gatewayconverterid: BRIDGE, nativecurrencyid: {type: DEST_ETH.toNumber(), address: '0xcaa98a4ec79dac8a06cb3bfdcf5351b6576d939f'}});
define(BRIDGE, 'Bridge.vETH', {options: 33, currencies: [SYSTEM, VETH]});

const propose = to => async (system, currency, amount) => {
  const pay = Math.round(amount * 1e8);
  const destination = new TransferDestination({
    type: DEST_ETH.or(FLAG_DEST_AUX).or(FLAG_DEST_GATEWAY),
    destinationBytes: Buffer.from(to.slice(2), 'hex'),
    auxDests: [new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(MINE).hash})],
    gatewayID: VETH,
    gatewayCode: 'i3UXS5QPRQGNRDDqVnyWTnmFCTHDbzmsYk',
    fees: new BN(30000),
  });
  const tx = Transaction.fromHex(
    smarttxs.createUnfundedCurrencyTransfer(SYSTEM, [{currency: SYSTEM, satoshis: String(pay), address: destination, convertto: VETH, via: BRIDGE, feecurrency: SYSTEM, feesatoshis: '20000'}], networks.verus, 6000),
    networks.verus,
  );
  tx.outs[0].value = pay + 50000;
  return {result: {hextx: tx.toHex(), outputtotals: {[SYSTEM]: 0.0005}}};
};

const form = () => {
  const source = transferAssets(getState()).assets.find(a => a.id === 'VRSCTEST').ready[0];
  const [target] = conversionTargets(source, {[VETH]: [{destination: definitionOf(VETH), via: definitionOf(BRIDGE), exportto: definitionOf(VETH), gateway: true, price: 0.0001}]});
  const network = target.networks[0];
  return {source, target: network, route: network.routes[0], amount: '3', recipient: ETH_ADDRESS, estimateSource: {systemId: SYSTEM, currencyId: SYSTEM}};
};

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetChain();
  mockNode.propose = propose(ETH_ADDRESS);
  chain.price[`${SYSTEM}>${VETH}>${BRIDGE}`] = 0.0001;
});
afterEach(() => {
  stopFollowing();
  jest.restoreAllMocks();
});

it('shows the bridge fee and the network fee, and sends what was reviewed', async () => {
  const asked = form();
  expect(asked.target).toMatchObject({networkId: '.eth', ticker: 'ETH'});
  const {review, problem} = await prepareReview(asked);
  expect(problem).toBeUndefined();
  expect(review).toMatchObject({
    pay: {amount: '3'},
    to: {address: ETH_ADDRESS},
    network: {to: {name: 'Ethereum (testnet)'}, crossChain: true},
    receive: {amount: '0.0003'},
    total: [{amount: '3.0006'}],
    arrives: '1-3 hours',
  });
  expect(review.fees.map(f => [f.kind, f.amount])).toEqual([['conversion', '0.0015'], ['bridge', '0.0005'], ['network', '0.0001']]);
  expect((await submitReview(review, {confirm: yes})).status).toBe('sent');
  expect(chain.offered).toHaveLength(1);
});

it('a node that proposes another recipient is stopped before anything is signed', async () => {
  mockNode.propose = propose('0x2222222222222222222222222222222222222222');
  expect((await prepareReview(form())).problem.kind).toBe('prepare');
  expect(chain.funded).toBe(0);
});

it('the fee for MAX, without the amount', async () => {
  const {source, target, route} = form();
  expect(hasExportFee({source, route})).toBe(true);
  expect(await loadExportFee({source, target, route})).toEqual({currencyId: SYSTEM, amount: '0.0006'});
});
