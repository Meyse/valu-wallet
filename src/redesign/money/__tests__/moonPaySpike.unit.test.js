// MoonPay sheet spike (throwaway): the URL checks and the safe log words.
import {
  destinationCheck,
  hostOf,
  messageWords,
  modesFor,
  ownEvmAddress,
  pickOption,
  pushEvent,
  rampCompleteKind,
  spikeLine,
  urlFacts,
  withStyle,
} from '../moonPaySpike';

const OWN = '0xAbC0000000000000000000000000000000000001';
const account = {keys: {ETH: {eth: {addresses: [OWN]}}, VRSCTEST: {vrpc: {addresses: ['RTestAddress']}}}};
const base = 'https://buy-sandbox.moonpay.com/?apiKey=pk_test_x&currencyCode=eth';

describe('MoonPay spike logic', () => {
  it('accepts only the wallet\'s own destination', () => {
    expect(destinationCheck(`${base}&walletAddress=${OWN.toLowerCase()}&signature=s`, account)).toBe('own');
    expect(destinationCheck(`${base}&walletAddress=0xdead&signature=s`, account)).toBe('other');
    expect(destinationCheck(base, account)).toBe('none');
    const many = encodeURIComponent(JSON.stringify({eth: OWN, btc: 'bc1other'}));
    expect(destinationCheck(`${base}&walletAddresses=${many}`, account)).toBe('other');
  });

  it('picks the account\'s EVM address, none without one', () => {
    expect(ownEvmAddress(account)).toBe(OWN);
    expect(ownEvmAddress({keys: {VRSCTEST: {vrpc: {addresses: ['RTestAddress']}}}})).toBeNull();
    expect(ownEvmAddress(null)).toBeNull();
  });

  it('logs host and flags, never the query', () => {
    const url = `${base}&walletAddress=${OWN}&signature=abc&lockAmount=true&baseCurrencyAmount=100`;
    const facts = urlFacts(url);
    expect(facts).toMatchObject({host: 'buy-sandbox.moonpay.com', signed: true, sandbox: true, lockAmount: true, amount: true, theme: false});
    expect(JSON.stringify(facts)).not.toContain(OWN);
    expect(hostOf('https://user@buy.moonpay.com/x?y=1')).toBe('buy.moonpay.com');
    expect(spikeLine('nav', 'host=a')).toBe('[MoonPaySpike] nav host=a');
  });

  it('describes a widget message by action and type only', () => {
    expect(messageWords(JSON.stringify({action: 'onTransactionCreated', type: 'request', payload: {walletAddress: OWN}}))).toBe('action=onTransactionCreated type=request');
    expect(messageWords('plain')).toBe('text len=5');
  });

  it('picks MoonPay, adds style after the signature, keeps five events', () => {
    expect(pickOption([{provider: 'Other'}, {provider: 'MoonPay'}]).index).toBe(1);
    expect(pickOption([]).option).toBeNull();
    expect(withStyle(base, '#2E91FA')).toBe(`${base}&theme=dark&colorCode=%232E91FA`);
    expect(modesFor('android')).not.toContain('applePay');
    let list = [];
    for (let i = 0; i < 7; i++) list = pushEvent(list, `e${i}`);
    expect(list).toEqual(['e2', 'e3', 'e4', 'e5', 'e6']);
  });

  it('knows the backend return pages, by path only', () => {
    expect(rampCompleteKind('https://api.example.com/onrampcomplete?requestId=1&t=x')).toBe('buy');
    expect(rampCompleteKind('https://api.example.com/offrampcomplete?requestId=1')).toBe('sell');
    expect(rampCompleteKind('https://buy-sandbox.moonpay.com/?redirectURL=https%3A%2F%2Fa%2Fonrampcomplete')).toBeNull();
    expect(rampCompleteKind('not a url')).toBeNull();
  });
});
