// Receive sheet logic against the Verus Mobile redesign receive flow. The request strings were made
// by Verus Mobile's own receiveInvoice.js (branch redesign) with the same inputs.
import {primitives} from 'verusid-ts-client';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import {
  addressChoice,
  addressRecords,
  amountError,
  chainName,
  buildPaymentRequest,
  defaultReceiveCard,
  qrTileSize,
  requestShareMessage,
} from '../receiveLogic';

const R_ADDRESS = 'RDCr3h5wYGoMh2QF7akoZy2GNsjCeSqgpu';
const I_ADDRESS = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';

it('opens on a funded card, else the active card, else the first card (Verus Mobile)', () => {
  const cards = [{id: 'MAIN_WALLET'}, {id: 'ID_1'}, {id: 'PRIVATE_WALLET'}];
  expect(defaultReceiveCard({cards, balances: {PRIVATE_WALLET: {confirmed: '2'}}, activeSubWallet: {id: 'ID_1'}}).id).toBe('PRIVATE_WALLET');
  expect(defaultReceiveCard({cards, balances: {MAIN_WALLET: {confirmed: '0'}}, activeSubWallet: {id: 'ID_1'}}).id).toBe('ID_1');
  expect(defaultReceiveCard({cards, balances: {}, activeSubWallet: null}).id).toBe('MAIN_WALLET');
  expect(defaultReceiveCard({cards: []})).toBeNull();
});

it('reads the addresses through the card channel; several cards switch cards, one card switches addresses', () => {
  const card = {id: 'MAIN_WALLET', api_channels: {get_addresses: 'vrpc'}};
  const account = {keys: {VRSC: {vrpc: {addresses: [R_ADDRESS, 'RSecond1111111111111111111111111111']}}}};
  const records = addressRecords(account, 'VRSC', card);
  expect(records).toEqual([
    {address: R_ADDRESS, label: 'Address'},
    {address: 'RSecond1111111111111111111111111111', label: 'Address 2'},
  ]);
  expect(addressChoice([card], records)).toBe('address');
  expect(addressChoice([card, {id: 'ID_1'}], records)).toBe('card');
  expect(addressChoice([card], records.slice(0, 1))).toBeNull();
  expect(addressRecords(null, 'VRSC', card)).toEqual([]);
});

it('requires a plain amount above zero', () => {
  expect(amountError('')).toBe('Enter an amount.');
  expect(amountError('0')).toBe('Enter an amount greater than 0.');
  expect(amountError('1e5')).toBe('Please enter a valid number.');
  expect(amountError('.')).toBe('Please enter a valid number.');
  expect(amountError('615')).toBeNull();
  expect(amountError('0,5')).toBeNull();
  // Finer than the coin's smallest unit would be requested as another amount.
  expect(amountError('0.000000001')).toBe('Use at most 8 decimal places.');
  expect(amountError('0.00000001')).toBeNull();
});

it('a Verus request is the unsigned VerusPay invoice deeplink of Verus Mobile', () => {
  const vrsc = buildPaymentRequest({coin: coinsList.VRSC, card: {id: 'MAIN_WALLET', network: coinsList.VRSC.system_id}, address: R_ADDRESS, amount: '615'});
  expect(vrsc).toEqual({qrString: 'verus://1/AQABATkD_wCHr1EOAAAAAhQrDh4tEsFwzLeJgP4MB-usHf1Nmxr1uAFcZNOatExg6tgxf59am2xM_iChBwA', invoice: true});
  // Read back: 615 VRSC to the R-address, conversions allowed.
  const details = primitives.GenericRequest.fromWalletDeeplinkUri(vrsc.qrString).details[0].data;
  expect(details.amount.toString()).toBe('61500000000');
  expect(details.requestedcurrencyid).toBe(coinsList.VRSC.currency_id);
  expect(details.acceptsConversion()).toBe(true);

  const testnetId = buildPaymentRequest({coin: coinsList.VRSCTEST, card: {id: 'ID_1', network: coinsList.VRSCTEST.system_id}, address: I_ADDRESS, amount: '1,5'});
  expect(testnetId.qrString).toBe('verus://1/ARABATWD_oDR8AgEFKbvnqI1Y14ygST_NCnbn56Rtk4tpu-eojVjXjKBJP80KdufnpG2Ti3-IKEHAA');
});

it('other coins and the private address get the VerusPay v0 request of Verus Mobile', () => {
  const kmd = buildPaymentRequest({coin: coinsList.KMD, card: {id: 'MAIN_WALLET'}, address: '1BoatSLRHtKNngkdXEeobR76b53LETtpyT', amount: '0.25'});
  expect(kmd.invoice).toBe(false);
  expect(kmd.qrString).toBe(
    'dd64ef5a5418752e4219bć96ab08977de62984ę0ħĨĩĩ1dĝĬe865Ĕa6851c63b532acbeĬ7e31e78ŌŁħ7aĪĪ1470617Ėā56Ŋ45f72Ĳ7řŝ573743a76ţŪĻ0fĉŊ3Ąe50Ďcň5edĬ9łŐ811Ŷd0ĉfaeĦ4őħ3ĥ4d44ĨĐĠb6āƛħŭŽŇ23żŽƧŔŤfŘŬľ4cč4ċƚbăŞű6ƟŠĤŨ6Ʈ2čū36ġƨ3ƖcŠĈŬŖŚĈĨĂƟƮāƮ4ǁĨƖƸƙƢŒǠ0',
  );
  const privateCard = buildPaymentRequest({coin: coinsList.VRSC, card: {id: 'PRIVATE_WALLET'}, address: 'zs1exampleaddress', amount: '2'});
  expect(privateCard.invoice).toBe(false);
  expect(() => buildPaymentRequest({coin: coinsList.VRSC, card: {id: 'MAIN_WALLET'}, address: null, amount: '1'})).toThrow('Missing Asset, Card, or address.');
});

it('shares the Verus Mobile text; the QR tile keeps 200 on a 360 x 640 phone', () => {
  expect(requestShareMessage({amount: '615', ticker: 'VRSC', qrString: 'verus://1/x'})).toBe('Please pay me 615 VRSC with verus://1/x');
  expect(qrTileSize(640, 280)).toBe(200);
  expect(qrTileSize(852, 295)).toBe(240);
  expect(qrTileSize(560, 280)).toBe(168);
});

it('names the chain of a card as Verus Mobile', () => {
  expect(chainName({network: coinsList.VRSC.system_id})).toBe('Verus');
  expect(chainName({network: coinsList.VRSCTEST.system_id})).toBe('Verus Testnet');
  expect(chainName({})).toBeNull();
});

describe('one-line rows of "Choose an address"', () => {
  const {cardRowText, addressRowText} = require('../receiveLogic');
  const long = 'RTvMu6hAbCdEfGhJkLmNpQrStUvWxYzvgrSXZx';
  it('an address card shows its short address only', () => {
    expect(cardRowText({id: 'MAIN_WALLET', name: 'Main'}, long)).toBe('RTvMu6…vgrSXZx');
  });
  it('a VerusID shows its name only, in full', () => {
    expect(cardRowText({id: 'ID_1', name: 'subid.dudecoin.VRSCTEST@'}, 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq')).toBe('subid.dudecoin.VRSCTEST@');
  });
  it('the private card keeps "Private", with its short address only when it fits', () => {
    const z = 'zs1' + 'q'.repeat(70);
    const priv = {id: 'PRIVATE_WALLET', name: 'Private'};
    expect(cardRowText(priv, z, 400)).toBe('Private · zs1qqq…qqqqqqq');
    expect(cardRowText(priv, z, 150)).toBe('Private');
    expect(cardRowText(priv, null)).toBe('Private');
  });
  it('an address row is its short address; a custom label goes in front', () => {
    expect(addressRowText({address: long, label: 'Address 2'})).toBe('RTvMu6…vgrSXZx');
    expect(addressRowText({address: long, label: 'Change address'})).toBe('Change address · RTvMu6…vgrSXZx');
  });
});
