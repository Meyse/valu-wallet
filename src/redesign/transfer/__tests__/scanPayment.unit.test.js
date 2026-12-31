// The Scan tab: which codes open Send, and what the others say.
jest.mock('../../../utils/vrpc/vrpcInterface', () => require('../engine/testKit').mockVrpc);
jest.mock('../../../store', () => require('../engine/testKit').mockStoreModule);
jest.mock('../../../utils/auth/authBox', () => require('../engine/testKit').mockAuthBox);
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: jest.fn(), addEventListener: () => () => {}}}));
import {getState, patchState, resetChain, SHOP, VRSCTEST} from '../engine/testKit';
import {readPayment} from '../scanPayment';

beforeEach(() => {
  resetChain({native: 10e8, token: 5e8});
});

it('a plain address opens Send; with one coin that fits there is nothing to choose', () => {
  expect(readPayment(` ${SHOP} `, getState()).entry).toMatchObject({mode: 'send', request: {address: SHOP, coinId: null, amount: null, oneCoin: false}});
  patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST]}});
  expect(readPayment(SHOP, getState()).entry.request.oneCoin).toBe(true);
});

it('says why a code cannot be paid', () => {
  expect(readPayment('hello', getState())).toMatchObject({title: 'Can’t use this QR code'});
  // No Ethereum coin in this wallet.
  expect(readPayment('0x52908400098527886E0F7030069857D2E4169EE7', getState())).toMatchObject({title: 'No coin for this address'});
  resetChain({native: 0});
  expect(readPayment(SHOP, getState()).entry).toBeUndefined();
});
