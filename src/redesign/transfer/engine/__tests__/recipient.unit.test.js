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
  describe('the amount is read exactly, or the code is refused', () => {
    const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
    const {id, system_id, display_name, display_ticker} = VRSCTEST;
    const verusPay = amount => writeRequest(id, system_id, display_name, display_ticker, SHOP, amount, null, null, 'Lunch', true);
    const json = more => JSON.stringify({verusQR: '1.0', coinTicker: 'VRSCTEST', address: SHOP, ...more});
    beforeEach(() => patchState({coins: {...getState().coins, activeCoinsForUser: [VRSCTEST, ...['BTC', 'ETH', 'USDT'].map(c => ({...coinsList[c], apps: {wallet: {}}}))]}}));

    it.each([
      ['wei', `ethereum:${ETH_ADDRESS}?value=1000000000000000000`, 'ETH', '1'],
      ['wei, with the chain and as a power', `ethereum:pay-${ETH_ADDRESS}@1?value=2.014e18&gas=21000`, 'ETH', '2.014'],
      ['every wei', `ethereum:${ETH_ADDRESS}@1?value=1000000000000000001`, 'ETH', '1.000000000000000001'],
      ['units of a token', `ethereum:${USDT}@1/transfer?address=${ETH_ADDRESS}&uint256=1500001`, 'USDT', '1.500001'],
      ['coins of a token', `ethereum:${USDT}/transfer?address=${ETH_ADDRESS}&amount=1.5`, 'USDT', '1.5'],
      ['a label with a space', `bitcoin:${BECH}?label=My shop&amount=0.5`, 'BTC', '0.5'],
      ['a label with the marks of a link', `bitcoin:${BECH}?label=a:b?c&amount=0.5`, 'BTC', '0.5'],
      ['capitals', `BITCOIN:${BECH}?AMOUNT=0.5`, 'BTC', '0.5'],
      ['the name of a VerusID', 'verustest:alice@?amount=0.5', 'VRSCTEST', '0.5'],
      ['satoshi in JSON', json({amount: 150000001}), 'VRSCTEST', '1.50000001'],
      ['none', `ethereum:${ETH_ADDRESS}@1`, 'ETH', null],
      ['none in JSON', json(), 'VRSCTEST', null],
      ['zero is none', `ethereum:${ETH_ADDRESS}?value=0`, 'ETH', null],
      ['a bare number in JSON', `{"address":"${SHOP}","coin":"VRSCTEST","amount":1.5}`, 'VRSCTEST', '1.5'],
      ['a bare number with zeros at the end', `{"address":"${SHOP}","coin":"VRSCTEST","amount":1.50}`, 'VRSCTEST', '1.5'],
      ['a long number that is not the amount', `{"id":12345678901234567890,"address":"${SHOP}","coin":"VRSCTEST","amount":1.5}`, 'VRSCTEST', '1.5'],
      ['units of a token, and no ETH', `ethereum:${USDT}@1/transfer?address=${ETH_ADDRESS}&uint256=1500001&value=0`, 'USDT', '1.500001'],
    ])('%s', (_, raw, coinId, amount) => expect(read(raw)).toMatchObject({type: 'payment', coinId, amount}));

    it.each([
      ['a part of a wei', `ethereum:${ETH_ADDRESS}?value=1.5`],
      ['a hexadecimal value', `ethereum:${ETH_ADDRESS}?value=0xde0b6b3a7640000`],
      ['two amounts', `ethereum:${ETH_ADDRESS}?amount=2&value=1000000000000000000`],
      ['the same field twice', `bitcoin:${BECH}?amount=1&amount=2`],
      ['a decimal comma', `bitcoin:${BECH}?amount=1,5`],
      ['a value for another coin', `bitcoin:${BECH}?value=150000`],
      ['a required field that is unknown', `bitcoin:${BECH}?req-amount=1`],
      ['ETH next to a token', `ethereum:${USDT}/transfer?address=${ETH_ADDRESS}&uint256=1&value=5`],
      ['less than nothing', `bitcoin:${BECH}?amount=-1`],
      ['a word in JSON', json({amount: 'one'})],
      ['more digits than a number of JSON holds', `{"address":"${SHOP}","coin":"VRSCTEST","amount":1.23456789012345678}`],
      ['a bare number in JSON that is cut to 1', `{"address":"${SHOP}","coin":"VRSCTEST","amount":1.000000000000000001}`],
      ['the same after a text with a quote', `{"note":"\\"amount\\":1","address":"${SHOP}","coin":"VRSCTEST","amount":1.000000000000000001}`],
      ['satoshi in JSON that are cut', `{"verusQR":"1.0","coinTicker":"VRSCTEST","address":"${SHOP}","amount":100000000.000000001}`],
      ['a word in a Verus payment code', verusPay('one')],
    ])('refused: %s', (_, raw) => expect(read(raw)).toMatchObject({type: 'problem', problem: {message: 'The amount in this QR code cannot be read. Ask for a new code.'}}));

    it('the zero address is no token: such a transfer is not read as ETH', () => {
      for (const units of ['uint256=1000000000000000000', 'amount=1']) expect(read(`ethereum:0x${'0'.repeat(40)}@1/transfer?address=${ETH_ADDRESS}&${units}`).type).toBe('problem');
    });
    it('another chain, or another call of a contract, is no payment', () => {
      for (const raw of [`ethereum:${ETH_ADDRESS}@137?value=1`, `ethereum:${USDT}/transferFrom?address=${ETH_ADDRESS}&uint256=1`]) expect(read(raw).type).toBe('problem');
    });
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
