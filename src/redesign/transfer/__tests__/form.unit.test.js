// What a choice keeps and what it clears.
import {emptyConvert, emptySend, holdSource, moveAdvanced, pickConvertSource, pickSendNetwork, pickSendSource, pickTarget, sendNetwork, setRecipient, startState, visibleFields, withoutPrice} from '../form';
import {feeText, forKind, ownTitle, wrapName} from '../words';
import {toBech32} from 'verus-typescript-primitives/dist/utils/sapling';

jest.mock('../ui', () => ({HIDDEN: '***'}));
jest.mock('../engine', () => ({
  ...jest.requireActual('../engine/addressType'), ...jest.requireActual('../engine/core'), ...jest.requireActual('../engine/amounts'),
  // Of the advanced form: Ethereum has "Receive as", only a token can be burned.
  FIELD: {CONVERT_TO: 'convertTo', VIA: 'via', EXPORT_TO: 'exportTo', RECEIVE_AS: 'receiveAs'},
  emptyForm: () => ({address: '', amount: '', convertTo: '', via: '', exportTo: '', receiveAs: '', preconvert: false}),
  advancedFields: ({coin}) => ({convertTo: coin.id !== 'BTC', via: coin.id !== 'BTC', exportTo: coin.id !== 'BTC', receiveAs: coin.proto === 'eth', preconvert: coin.proto === 'vrsc', burn: coin.id === 'iToken'}),
}));

const VERUS = 'RFFU6jtJyMxetgNpXMAF3QrjYSv9qpb59y';
const ETH = '0x52908400098527886E0F7030069857D2E4169EE7';
const vrsc = {coin: {id: 'VRSC', proto: 'vrsc'}, channel: 'vrpc.RA.i5', address: 'RA'};
const vrscOther = {...vrsc, channel: 'vrpc.RB.i5', address: 'RB'};
const hidden = {coin: vrsc.coin, channel: 'dlight_private', address: 'zs1'};
const token = {coin: {id: 'iToken', proto: 'vrsc'}, channel: 'vrpc.RA.i5', address: 'RA'};
const btc = {coin: {id: 'BTC', proto: 'btc'}, channel: 'electrum', address: '1A'};
const filled = {...emptySend(), source: vrsc, picked: true, recipient: VERUS, text: '5', memo: 'hi', note: 'Table 4', scanNotice: 'other', networkId: 'i5'};

describe('Send', () => {
  it('another address of the same coin keeps the entry and asks for the network again', () => {
    expect(pickSendSource(filled, vrscOther)).toMatchObject({source: vrscOther, recipient: VERUS, text: '5', networkId: null, memo: ''});
    expect(pickSendSource({...filled, source: hidden}, hidden)).toMatchObject({memo: 'hi', text: '5'});
  });

  it('another coin clears amount, memo and scanned note; the recipient stays when the coin can reach it', () => {
    expect(pickSendSource(filled, token)).toEqual({...emptySend(), source: token, picked: true, recipient: VERUS});
    expect(pickSendSource(filled, btc)).toEqual({...emptySend(), source: btc, picked: true});
  });

  it('the first coin of a scanned address keeps the request', () => {
    const {send} = startState({request: {address: VERUS, coinId: null, amount: null, note: 'Table 4', notice: null}});
    expect(pickSendSource(send, vrsc)).toMatchObject({recipient: VERUS, note: 'Table 4', source: vrsc});
  });

  it('another recipient ends the scanned request; another network keeps amount and recipient', () => {
    expect(setRecipient(filled, ETH)).toMatchObject({recipient: ETH, note: null, scanNotice: null, memo: '', networkId: null, text: '5'});
    expect(pickSendNetwork(filled, '.eth')).toEqual({...filled, networkId: '.eth'});
  });

  it('the network follows the address until the user picks one', () => {
    const own = {networkId: 'i5', sameNetwork: true, routes: [{addressType: 'verus'}]};
    const eth = {networkId: '.eth', sameNetwork: false, routes: [{addressType: 'ethereum'}]};
    expect(sendNetwork([own, eth], {networkId: null, recipient: VERUS})).toBe(own);
    expect(sendNetwork([own, eth], {networkId: null, recipient: ETH})).toBe(eth);
    expect(sendNetwork([own], {networkId: null, recipient: ETH})).toBe(own);
    expect(sendNetwork([own, eth], {networkId: '.eth', recipient: VERUS})).toBe(eth);
  });
});

describe('the coin of a payment', () => {
  const assets = [{id: 'VRSC', ready: [vrsc, hidden]}, {id: 'BTC', ready: [btc]}];
  const PRIVATE = toBech32('zs', Buffer.alloc(43, 7));
  const BTC = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';

  it('is held once a page shows it, and follows the recipient only while the user chose and typed nothing', () => {
    expect(holdSource(emptySend(), vrsc).source).toBe(vrsc);
    expect(holdSource({...emptySend(), source: vrsc}, btc).source).toBe(vrsc);
    const seen = {...emptySend(), source: vrsc, recipient: VERUS};
    expect(setRecipient(seen, '', {assets}).source).toBeNull();
    expect(setRecipient({...seen, text: '5'}, '', {assets})).toMatchObject({source: vrsc, text: '5'});
    expect(setRecipient({...seen, picked: true}, '', {assets}).source).toBe(vrsc);
  });

  it('a recipient that it cannot pay: another address of the coin keeps the amount, else coin and amount go', () => {
    expect(setRecipient(filled, PRIVATE, {assets})).toMatchObject({source: hidden, text: '5'});
    expect(setRecipient(filled, BTC, {assets})).toEqual({...emptySend(), recipient: BTC});
    // The page of one coin has no other coin: the address is wrong, the amount stays.
    expect(setRecipient(filled, BTC, {assets, pageCoin: 'VRSC'})).toMatchObject({source: vrsc, text: '5'});
  });
});

it('the note of a scanned request is the memo of a private payment, and only a note for another one', () => {
  const to = address => startState({request: {address, note: 'Table 4', networkId: 'i6'}}).send;
  expect(to(toBech32('zs', Buffer.alloc(43, 7)))).toMatchObject({memo: 'Table 4', note: null});
  expect(to(VERUS)).toMatchObject({memo: '', note: 'Table 4', askedNetworkId: 'i6', asScanned: true});
});

it('own addresses: a Verus and an Ethereum one are both the main address; two of one kind show themselves', () => {
  const [verus, eth, id] = [{address: VERUS}, {address: ETH}, {address: 'iX', name: 'max@'}];
  expect([verus, eth, id].map(o => ownTitle(o, [verus, eth, id]))).toEqual(['Main address', 'Main address', 'max@']);
  expect(ownTitle(verus, [verus, {address: 'RTqQe58LSj2yr5CrwYFwcsAQ1edQwmrkUU'}, eth])).toBe('RFFU…b59y');
});

it('the end of a VerusID stays together when it wraps', () => {
  const lines = name => wrapName(name).split('\u200B');
  expect(lines('TestBob.antafri@')).toEqual(['TestBob', '.antafri@']);
  expect(lines('averyveryverylongname@')).toEqual(['averyveryverylongn', 'ame@']);
  expect(lines('RFFU')).toEqual(['RFFU']);
});

it('an unclear conversion speaks of a conversion', () => {
  const {BROADCAST_STATUS_UNKNOWN_MESSAGE: text} = require('../../../utils/network/connectionErrors');
  expect(forKind(text, true)).toContain('before starting another conversion.');
  expect(forKind(text, false)).toBe(text);
});

it('money without a price becomes the exact coins behind it, else nothing', () => {
  const kept = {amount: '1', text: '0.23'};
  expect(withoutPrice({text: '0.23', fiat: true, kept})).toEqual({text: '1', fiat: false, kept: null});
  expect(withoutPrice({text: '228.52', fiat: true, kept: null})).toEqual({text: '', fiat: false, kept: null});
});

describe('the advanced form', () => {
  const eth = {coin: {id: 'ETH', proto: 'eth'}, channel: 'eth', address: ETH};
  const all = {address: VERUS, amount: '5', convertTo: '', via: 'basket', exportTo: 'x', receiveAs: 'typo', preconvert: true};
  const {advancedFields: fields, emptyForm} = require('../engine');

  it('what is hidden is not sent: "Receive as" under a conversion, and what the coin does not have', () => {
    expect(visibleFields({...all, convertTo: 'vUSDC'}, fields(eth))).toMatchObject({convertTo: 'vUSDC', via: 'basket', receiveAs: '', preconvert: false});
    expect(visibleFields(all, fields(eth))).toMatchObject({receiveAs: 'typo'});
  });

  it('another coin clears all but an address that it can pay; another address of the coin keeps the form', () => {
    expect(moveAdvanced({form: all, burn: true}, token, vrsc)).toEqual({form: {...emptyForm(), address: VERUS}, burn: false});
    expect(moveAdvanced({form: all, burn: false}, token, btc).form).toEqual(emptyForm());
    expect(moveAdvanced({form: all, burn: true}, token, {...token, address: 'RB'})).toEqual({form: {...all, receiveAs: ''}, burn: true});
  });
});

it('a fee never shows less than it can cost', () => {
  expect(feeText({upTo: true, amount: '0.003456780000000001', ticker: 'ETH'})).toBe('up to 0.00345679 ETH');
  expect(feeText({amount: '0.0001', maximum: '0.0001', ticker: 'VRSC', fiatText: 'less than $0.01'})).toBe('0.0001 VRSC, less than $0.01');
  // Ethereum: the maximum is what is signed.
  expect(feeText({amount: '0.0002', maximum: '0.0004000000000001', ticker: 'ETH', fiatText: '$0.54', maximumFiatText: '$1.08'})).toBe('about 0.0002 ETH, $0.54\nat most 0.00040001 ETH, $1.08');
});

describe('Convert', () => {
  const chosen = {...emptyConvert(), source: vrsc, targetId: 'USDC', networkKey: 'a', text: '5', to: {text: VERUS}};
  it('another coin to pay with starts again; another address of it keeps everything', () => {
    expect(pickConvertSource(chosen, token)).toEqual({...emptyConvert(), source: token});
    expect(pickConvertSource(chosen, vrscOther)).toEqual({...chosen, source: vrscOther});
  });

  it('another target clears amount and recipient; the first target keeps the typed amount', () => {
    expect(pickTarget(chosen, 'ETH', 'b')).toMatchObject({targetId: 'ETH', networkKey: 'b', text: '', to: null});
    expect(pickTarget({...emptyConvert(), text: '5'}, 'ETH')).toMatchObject({targetId: 'ETH', text: '5'});
    // The same coin on another network: the address of the old network does not fit.
    expect(pickTarget(chosen, 'USDC', 'b')).toMatchObject({text: '5', to: null});
  });
});
