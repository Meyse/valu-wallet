// Amounts are exact: the keypad, a fiat entry, MAX with the bridge fee kept back, and the checks.
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
import {coinsList} from '../../../../utils/CoinData/CoinsList';
import {amountDecimals, checkAmount, coinAmount, editAmount, estimateText, maximumAmount, maximumEntry, pastedAmount, switchUnit} from '../amounts';

const VRSC = coinsList.VRSC;
const ETH = coinsList.ETH;
const USDC = {id: 'USDC', proto: 'erc20', decimals: 6, currency_id: '0xa', display_ticker: 'USDC'};
const type = keys => [...keys].reduce((text, key) => editAmount(text, key === '.' ? 'decimal' : key === '<' ? 'delete' : key, {maxDecimals: 2}).value, '');

describe('the keypad', () => {
  it.each([
    ['12.345', '12.34'],
    ['.5', '0.5'],
    ['007', '7'],
    ['1..2', '1.2'],
    ['10<<5', '5'],
  ])('%s gives %s', (keys, text) => expect(type(keys)).toBe(text));

  it('a key replaces the selected text', () => {
    expect(editAmount('228.52', '4', {selection: {start: 0, end: 6}})).toEqual({value: '4', selection: {start: 1, end: 1}});
  });

  it('pasted text: only a plain amount with one meaning', () => {
    expect(['1 000,5', '1,234.50', ' 0.1 ', '1,000', '12abc', '-1', '1e5', ''].map(pastedAmount)).toEqual(['1000.5', '1234.50', '0.1', null, null, null, null, null]);
  });
});

describe('the coin amount', () => {
  it('keeps every digit that a float would lose', () => {
    expect(coinAmount({text: '90071992.54740993', decimals: 8}).toFixed()).toBe('90071992.54740993');
    expect(coinAmount({text: '0.1', fiat: true, rate: '0.3', decimals: 8}).toFixed()).toBe('0.33333333');
  });

  it('a fiat entry never asks for more than was typed', () => {
    // 250 / 0.22852 = 1093.99615... : cut, not rounded.
    expect(coinAmount({text: '250', fiat: true, rate: '0.22852', decimals: 2}).toFixed()).toBe('1093.99');
  });

  it('decimals per coin and per route', () => {
    expect(amountDecimals({coin: VRSC})).toBe(8);
    expect(amountDecimals({coin: ETH})).toBe(18);
    expect(amountDecimals({coin: ETH, isConversion: true})).toBe(8);
    expect(amountDecimals({coin: USDC, isCrossChain: true})).toBe(6);
  });

  it('switches the unit of the same entry', () => {
    expect(switchUnit({text: '1000', fiat: false, rate: 0.22852, decimals: 8})).toMatchObject({text: '228.52', fiat: true});
    expect(switchUnit({text: '', fiat: true, rate: 2, decimals: 8})).toEqual({text: '', fiat: false});
    expect(switchUnit({text: '1', fiat: false, rate: null, decimals: 8})).toBeNull();
  });

  it('a switch to money and back never changes the coin amount, until the user edits', () => {
    const rate = 0.22852;
    const check = entry => checkAmount({coin: VRSC, channel: 'vrpc.R.i', balance: '1', rate, ...entry});
    // Without a price money waits, also with exact coins behind it: its digits never count as coins.
    expect(check({text: '0.5', fiat: true, rate: null, kept: {amount: '1', text: '0.5'}})).toMatchObject({amount: '', valid: false, problem: {message: expect.stringContaining('price')}});
    expect(check({text: '', fiat: true, rate: null}).problem).toBeNull();
    const money = switchUnit({text: '1', fiat: false, rate, decimals: 8});
    // $0.22852 shows as $0.23, which alone would be 1.0064 coins: more than the balance.
    expect(money.text).toBe('0.23');
    expect(check(money)).toMatchObject({amount: '1', valid: true, problem: null});
    expect(check({...money, rate: 0.25})).toMatchObject({amount: '1', valid: true});
    expect(switchUnit({...money, rate, decimals: 8})).toEqual({text: '1', fiat: false});
    expect(check({...money, text: '0.2'})).toMatchObject({amount: '0.87519691', valid: true});
    // So small that the money shows zero: still the same amount.
    const dust = switchUnit({text: '0.001', fiat: false, rate, decimals: 8});
    expect(dust.text).toBe('0');
    expect(check(dust)).toMatchObject({amount: '0.001', valid: true});
    expect(check({...dust, rate: null}).valid).toBe(false);
    // A route with fewer decimals cuts it.
    expect(checkAmount({coin: ETH, channel: 'eth', balance: '1', rate, isConversion: true, ...switchUnit({text: '0.123456789', fiat: false, rate, decimals: 18})}).amount).toBe('0.12345678');
  });
});

describe('MAX', () => {
  const fee = {currencyId: VRSC.currency_id, amount: '14.2'};
  it('is the balance, and keeps back a bridge fee of the same coin', () => {
    expect(maximumAmount({coin: VRSC, balance: '4180.25'})).toEqual({amount: '4180.25', disabled: false, exact: false});
    expect(maximumAmount({coin: VRSC, balance: '4180.25', isCrossChain: true, exportFee: fee})).toEqual({amount: '4166.05', disabled: false, exact: true});
    expect(maximumAmount({coin: VRSC, balance: '14', exportFee: fee}).disabled).toBe(true);
    expect(maximumAmount({coin: VRSC, balance: '14', exportFeeLoading: true}).disabled).toBe(true);
    expect(maximumAmount({coin: {...VRSC, currency_id: 'other'}, balance: '14', exportFee: fee}).amount).toBe('14');
  });

  it('writes fiat only when no fee depends on it, and never above the balance', () => {
    expect(maximumEntry({maximum: {amount: '10.999', exact: false}, fiat: true, rate: '1'})).toMatchObject({text: '10.99', fiat: true});
    expect(maximumEntry({maximum: {amount: '4166.05', exact: true}, fiat: true, rate: '1'})).toEqual({text: '4166.05', fiat: false});
  });

  it('in money it is still the whole balance', () => {
    const entry = maximumEntry({maximum: maximumAmount({coin: VRSC, balance: '10.999'}), fiat: true, rate: '1'});
    expect(checkAmount({coin: VRSC, channel: 'vrpc.R.i', balance: '10.999', rate: '1', ...entry})).toMatchObject({amount: '10.999', valid: true});
  });
});

describe('the check', () => {
  const check = more => checkAmount({coin: VRSC, channel: 'vrpc.R.i', text: '1', balance: '10', ...more});
  it('a right amount: exact text and units', () => {
    expect(check({text: '0.00000001'})).toEqual({amount: '0.00000001', sats: '1', valid: true, problem: null});
  });
  it.each([
    [{text: '1.123456789'}, 'Use no more than 8 decimal places.'],
    [{text: '1.234', fiat: true, rate: 1}, 'Use no more than 2 decimal places.'],
    [{text: '10.1'}, 'The amount exceeds this address’s spendable balance.'],
    [{text: 'x'}, 'Enter a valid amount.'],
    [{text: '0.00000545', coin: coinsList.BTC, channel: 'electrum'}, 'Send at least 0.00000546 BTC. The network refuses smaller payments.'],
    [{text: '9', exportFee: {currencyId: VRSC.currency_id, amount: '1.0001'}}, 'Not enough VRSC for the bridge fee (about 1.01 VRSC).'],
  ])('%j', (more, message) => {
    expect(check(more)).toMatchObject({valid: false, problem: {message}});
  });
  it('an unfinished entry has no problem, and a loading fee holds the page', () => {
    expect(check({text: ''})).toMatchObject({valid: false, problem: null});
    expect(check({text: '0.0'})).toMatchObject({valid: false, problem: null});
    expect(check({exportFeeLoading: true})).toMatchObject({valid: false, problem: null});
  });
  it('an estimate shows no false precision', () => {
    expect([estimateText('14602.123456789'), estimateText('0.123456789'), estimateText(null)]).toEqual(['14,602.1234', '0.12345678', null]);
  });
});
