// Who gets it: every kind of address on every kind of network, VerusID lookups, and scanned codes.
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
import {toBech32} from 'verus-typescript-primitives/dist/utils/sapling';
import {writeRequest} from 'verus-pay-utils';
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {ALICE, CHANNEL, chain, getState, OLD, patchState, resetChain, SHOP, TOKEN, VRSCTEST} from '../testKit';
import {checkMemo, checkRecipient, lookUpRecipient, memoApplies, readCode, recipientFromCode, savedRecipients} from '../recipient';

const verus = {source: {coin: VRSCTEST, channel: CHANNEL}, route: {addressType: 'verus'}};
const secret = {source: {coin: VRSCTEST, channel: 'dlight_private'}, route: {addressType: 'verus'}};
const ethereum = {source: {coin: coinsList.ETH, channel: 'eth'}, route: {addressType: 'ethereum'}};
const bitcoin = {source: {coin: coinsList.BTC, channel: 'electrum'}, route: {addressType: 'generic'}};
const ETH_ADDRESS = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const BECH = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const sapling = prefix => toBech32(prefix, Buffer.alloc(43, 7));
const PRIVATE = sapling('zs');

beforeEach(() => resetChain());

describe('without the network', () => {
  it.each([
    ['an R-address', SHOP, verus, 'valid'],
    ['a name', 'alice@', verus, 'lookup'],
    ['an i-address', ALICE, verus, 'lookup'],
    ['an Ethereum address', ETH_ADDRESS, ethereum, 'valid'],
    ['a Bitcoin address', BECH, bitcoin, 'valid'],
    ['a private address from the private address', PRIVATE, secret, 'valid'],
    ['nothing', '  ', verus, 'empty'],
  ])('%s', (_, text, context, state) => expect(checkRecipient(text, context).state).toBe(state));

  it.each([
    [ETH_ADDRESS, verus, 'This is an Ethereum address. Enter a Verus address or VerusID.'],
    ['hello', verus, 'Enter a valid Verus address or VerusID.'],
    [`${SHOP.slice(0, -1)}1`, verus, 'Enter a valid Verus address or VerusID.'],
    [PRIVATE, verus, 'Only your private address can send to a private address.'],
    // One letter, the length, and the test network of another chain.
    [`${PRIVATE.slice(0, -1)}${PRIVATE.endsWith('q') ? 'p' : 'q'}`, secret, 'Enter a valid Verus address or VerusID.'],
    [toBech32('zs', Buffer.alloc(42, 7)), secret, 'Enter a valid Verus address or VerusID.'],
    [sapling('ztestsapling'), secret, 'Enter a valid Verus address or VerusID.'],
    ['alice@:private', verus, 'Only your private address can send to a private address.'],
    [SHOP, ethereum, 'Enter a valid Ethereum address.'],
    // One letter in the wrong case: the checksum is wrong.
    [ETH_ADDRESS.replace('C7656', 'c7656'), ethereum, 'Enter a valid Ethereum address.'],
    [SHOP, bitcoin, 'Enter an address supported by this network.'],
    [ETH_ADDRESS, bitcoin, 'Enter an address supported by this network.'],
  ])('%s is refused', (text, context, message) => {
    expect(checkRecipient(text, context)).toMatchObject({state: 'invalid', address: null, problem: {message}});
  });

  it('every accepted spelling of an Ethereum address becomes one exact address', () => {
    const spellings = [ETH_ADDRESS, ETH_ADDRESS.toLowerCase(), ETH_ADDRESS.slice(2).toLowerCase()];
    expect(spellings.map(a => checkRecipient(a, ethereum).address)).toEqual([ETH_ADDRESS, ETH_ADDRESS, ETH_ADDRESS]);
  });

  it('the blocklist, in any case and spelling', () => {
    const blocklist = [{address: ETH_ADDRESS.toLowerCase()}];
    for (const text of [ETH_ADDRESS, ETH_ADDRESS.slice(2)]) expect(checkRecipient(text, {...ethereum, blocklist}).problem.kind).toBe('blocked');
  });

  it('saved addresses that this route can pay', () => {
    const entries = [SHOP, 'alice@', ETH_ADDRESS, BECH, PRIVATE].map(address => ({address}));
    const found = context => savedRecipients(entries, context).map(e => e.address);
    expect(found(verus)).toEqual([SHOP, 'alice@']);
    expect(found(ethereum)).toEqual([ETH_ADDRESS]);
    expect(found(bitcoin)).toEqual([BECH]);
    expect(found(secret)).toEqual([SHOP, 'alice@', PRIVATE]);
  });
});

describe('a VerusID', () => {
  it('gives the exact address and the name to show', async () => {
    expect(await lookUpRecipient('alice@', verus)).toMatchObject({state: 'valid', address: ALICE, name: 'alice@'});
    expect(await lookUpRecipient(ALICE, verus)).toMatchObject({state: 'valid', address: ALICE, name: 'alice.VRSCTEST@'});
  });
  it.each([
    ['old@', 'old@ can’t receive funds right now.'],
    [OLD, 'old.VRSCTEST@ can’t receive funds right now.'],
    ['nobody@', 'VerusID not found. Check the name and try again.'],
  ])('%s is refused', async (text, message) => expect(await lookUpRecipient(text, verus)).toMatchObject({state: 'invalid', problem: {message}}));
  it('without a private address, or without an answer', async () => {
    expect(await lookUpRecipient('alice@:private', secret)).toMatchObject({state: 'invalid', problem: {message: 'alice@ has no private address.'}});
    chain.offline = true;
    expect(await lookUpRecipient('alice@', verus)).toMatchObject({state: 'unavailable', problem: {kind: 'connection'}});
  });
  it('a blocked address behind a name', async () => {
    expect(await lookUpRecipient('alice@', {...verus, blocklist: [{address: ALICE}]})).toMatchObject({state: 'invalid', problem: {kind: 'blocked'}});
  });
});

describe('a memo', () => {
  it('goes from private to private only, and counts bytes', () => {
    expect([memoApplies('dlight_private', PRIVATE), memoApplies('dlight_private', SHOP), memoApplies(CHANNEL, PRIVATE)]).toEqual([true, false, false]);
    expect(checkMemo('é'.repeat(256))).toMatchObject({left: 0, valid: true, near: true});
    expect(checkMemo('é'.repeat(257)).valid).toBe(false);
  });
});

describe('a scanned code', () => {
  beforeEach(() => patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST, {...coinsList.BTC, apps: {wallet: {}}}]}}));
  const read = raw => readCode(raw, getState());

  it('an address, and a payment with an amount', () => {
    expect(read(SHOP)).toEqual({type: 'payment', address: SHOP, coinId: null, amount: null, note: null, notice: null, networkId: null});
    expect(read(`bitcoin:${BECH}?amount=0.00015`)).toMatchObject({type: 'payment', coinId: 'BTC', address: BECH, amount: '0.00015'});
  });
  it('a link of an app goes to the request sheets', () => {
    expect(read('verus://x-callback-url/iAbc/?iAbc=data').type).toBe('link');
  });
  it('a coin of the other network type, and no code at all', () => {
    expect(read(`litecoin:LQTpS3VaYTjCr4s9Y1t5zbeY26zevf7Fb3?amount=1`)).toMatchObject({type: 'problem', problem: {message: 'This request is for the main network. Your open wallet is a test wallet.'}});
    expect(read('hello')).toMatchObject({type: 'problem', problem: {message: 'It is not an address or a payment request.'}});
    expect(read('x'.repeat(6000)).problem.message).toBe('Could not read this QR code.');
  });
  it('a coin that is not in the wallet yet can be added', () => {
    const {activeAccount} = getState().authentication;
    patchState({authentication: {...getState().authentication, activeAccount: {...activeAccount, testnetOverrides: {}}}});
    expect(read(`litecoin:LQTpS3VaYTjCr4s9Y1t5zbeY26zevf7Fb3?amount=1`)).toMatchObject({type: 'add-coin', coinId: 'LTC', amount: '1'});
  });
  it('the same for a Verus payment code, which has no web form', () => {
    const {id, system_id, display_name, display_ticker} = coinsList.LTC;
    const {activeAccount} = getState().authentication;
    patchState({authentication: {...getState().authentication, activeAccount: {...activeAccount, testnetOverrides: {}}}});
    const code = writeRequest(id, system_id, display_name, display_ticker, 'LQTpS3VaYTjCr4s9Y1t5zbeY26zevf7Fb3', '1.5', null, null, 'Lunch', true);
    expect(read(code)).toMatchObject({type: 'add-coin', coinId: 'LTC', amount: '1.5'});
  });
  it('a payment code can name another network of the coin: the request then says which', () => {
    const {id, system_id, display_name, display_ticker} = VRSCTEST;
    const code = system => writeRequest(id, system, display_name, display_ticker, SHOP, '1.5', null, null, 'Lunch', true);
    expect(read(code(system_id))).toMatchObject({type: 'payment', notice: null, networkId: null});
    expect(read(code(TOKEN))).toMatchObject({type: 'payment', coinId: 'VRSCTEST', amount: '1.5', networkId: TOKEN, notice: expect.stringContaining('Check the network before you send.')});
  });
  it('a private address with a mistake is no address', () => {
    expect(read(`${PRIVATE.slice(0, -1)}${PRIVATE.endsWith('q') ? 'p' : 'q'}`)).toMatchObject({type: 'problem'});
  });
  it('in a field: no part of a request is lost without a word', () => {
    const {id, system_id, display_name, display_ticker} = VRSCTEST;
    const code = (system, amount) => writeRequest(id, system, display_name, display_ticker, SHOP, amount, null, null, 'Lunch', true);
    const own = {currencyId: system_id, ticker: 'VRSCTEST', networkId: system_id, networkName: 'Verus Testnet'};
    const scan = (raw, more) => recipientFromCode(raw, {state: getState(), ...more});
    expect(scan(code(TOKEN, '1.5'), {source: verus.source})).toMatchObject({text: SHOP, request: {coinId: 'VRSCTEST', amount: '1.5', networkId: TOKEN, note: 'Lunch'}});
    expect(scan(code(system_id, null), {target: own})).toMatchObject({text: SHOP});
    expect(scan(code(TOKEN, null), {target: own}).problem.message).toContain('This conversion gives VRSCTEST on Verus Testnet.');
    expect(scan(code(system_id, '1.5'), {target: own}).problem.message).toContain('asks for exactly 1.5 VRSCTEST');
  });
  it('in the recipient field a bare address is only that, and another coin is refused', () => {
    expect(recipientFromCode(SHOP, {source: verus.source, state: getState()})).toEqual({text: SHOP});
    expect(recipientFromCode(`bitcoin:${BECH}?amount=1`, {source: verus.source, state: getState()}).problem.message).toBe('This request is for BTC, not VRSCTEST.');
  });
});
