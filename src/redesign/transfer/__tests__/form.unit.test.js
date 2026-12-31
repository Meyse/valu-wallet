// What a choice keeps and what it clears.
import {emptyConvert, emptySend, pickConvertSource, pickSendNetwork, pickSendSource, pickTarget, sendNetwork, setRecipient, shownEntry, startState} from '../form';
import {feeText} from '../words';

jest.mock('../ui', () => ({HIDDEN: '***'}));
jest.mock('../engine', () => ({...jest.requireActual('../engine/addressType'), ...jest.requireActual('../engine/core'), ...jest.requireActual('../engine/amounts')}));

const VERUS = 'RFFU6jtJyMxetgNpXMAF3QrjYSv9qpb59y';
const ETH = '0x52908400098527886E0F7030069857D2E4169EE7';
const vrsc = {coin: {id: 'VRSC', proto: 'vrsc'}, channel: 'vrpc.RA.i5', address: 'RA'};
const vrscOther = {...vrsc, channel: 'vrpc.RB.i5', address: 'RB'};
const hidden = {coin: vrsc.coin, channel: 'dlight_private', address: 'zs1'};
const token = {coin: {id: 'iToken', proto: 'vrsc'}, channel: 'vrpc.RA.i5', address: 'RA'};
const btc = {coin: {id: 'BTC', proto: 'btc'}, channel: 'electrum', address: '1A'};
const filled = {...emptySend(), source: vrsc, recipient: VERUS, label: 'Shop', text: '5', memo: 'hi', note: 'Table 4', scanNotice: 'other', networkId: 'i5'};

describe('Send', () => {
  it('another address of the same coin keeps the entry and asks for the network again', () => {
    expect(pickSendSource(filled, vrscOther)).toMatchObject({source: vrscOther, recipient: VERUS, text: '5', networkId: null, memo: ''});
    expect(pickSendSource({...filled, source: hidden}, hidden)).toMatchObject({memo: 'hi', text: '5'});
  });

  it('another coin clears amount, memo and scanned note; the recipient stays when the coin can reach it', () => {
    expect(pickSendSource(filled, token)).toEqual({...emptySend(), source: token, recipient: VERUS, label: 'Shop'});
    expect(pickSendSource(filled, btc)).toEqual({...emptySend(), source: btc});
  });

  it('the first coin of a scanned address keeps the request', () => {
    const {send} = startState({request: {address: VERUS, coinId: null, amount: null, note: 'Table 4', notice: null}});
    expect(pickSendSource(send, vrsc)).toMatchObject({recipient: VERUS, note: 'Table 4', source: vrsc});
  });

  it('another recipient ends the scanned request; another network keeps amount and recipient', () => {
    expect(setRecipient(filled, ETH)).toMatchObject({recipient: ETH, label: null, note: null, scanNotice: null, memo: '', networkId: null, text: '5'});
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

it('without a price money is no entry: the exact coins behind it show, else nothing', () => {
  const kept = {amount: '1', text: '0.23'};
  expect(shownEntry({text: '0.23', fiat: true, kept}, 0.22852)).toEqual({text: '0.23', fiat: true, kept});
  expect(shownEntry({text: '0.23', fiat: true, kept}, null)).toEqual({text: '1', fiat: false, kept: null});
  expect(shownEntry({text: '228.52', fiat: true, kept: null}, null)).toMatchObject({text: '', fiat: false});
  expect(shownEntry({text: '5', fiat: false, kept: null}, null)).toMatchObject({text: '5', fiat: false});
});

it('a fee never shows less than it can cost', () => {
  expect(feeText({upTo: true, amount: '0.003456780000000001', ticker: 'ETH'})).toBe('up to 0.00345679 ETH');
  expect(feeText({amount: '0.0001', ticker: 'VRSC', fiatText: 'less than $0.01'})).toBe('0.0001 VRSC, less than $0.01');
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
