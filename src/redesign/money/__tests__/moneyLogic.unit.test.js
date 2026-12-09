import BigNumber from 'bignumber.js';
import {
  BAR_COUNT,
  coinTransactions,
  fiatText,
  flatSeries,
  fundedPlaces,
  historyState,
  isBridgedFromEthereum,
  moneyTotal,
  parseTransaction,
  pendingOf,
  placesOf,
  sampleSeries,
  txTime,
} from '../moneyLogic';

const bn = n => new BigNumber(n);

describe('Total Balance', () => {
  it('adds the priced assets and is $0.00 when no asset has a price (testnet)', () => {
    expect(moneyTotal([{fiat: bn(10.5)}, {fiat: null}, {fiat: bn(2)}]).toString()).toBe('12.5');
    const none = moneyTotal([{fiat: null, crypto: bn(415)}]);
    expect(fiatText('$', none)).toBe('$0.00');
    expect(fiatText('$', null)).toBe('$0.00');
    expect(fiatText('€', bn(1234.567))).toBe('€1,234.57');
  });
});

describe('places with funds', () => {
  const coin = {id: 'VRSCTEST', proto: 'vrsc'};
  const subWallets = [
    {id: 'SUBWALLET_vrpc.RAddr1234567890abcdef.iSys', channel: 'vrpc.RAddr1234567890abcdef.iSys', name: 'RAddr...cdef'},
    {id: 'PRIVATE_WALLET', channel: 'dlight_private', name: 'Private'},
    {id: 'SUBWALLET_vrpc.iIdAddr1234567890abcd.iSys', channel: 'vrpc.iIdAddr1234567890abcd.iSys', name: 'alice@'},
  ];

  it('names each place and counts only the ones with funds', () => {
    const balances = {
      [subWallets[0].id]: {total: '300', pending: '0'},
      [subWallets[1].id]: {total: '0', pending: '1.5'},
      [subWallets[2].id]: {total: '15'},
    };
    const places = placesOf({coin, subWallets, balances});
    expect(places.map(p => [p.kind, p.title, p.sub])).toEqual([
      ['transparent', 'Transparent', 'RAddr1…0abcdef'],
      ['private', 'Private', 'Private address'],
      ['verusid', 'alice@', 'iIdAdd…890abcd'],
    ]);
    expect(fundedPlaces(places).map(p => p.kind)).toEqual(['transparent', 'verusid']);
    expect(pendingOf(subWallets, balances).toString()).toBe('1.5');
  });

  it('has no place with funds at a zero or not yet loaded balance', () => {
    const places = placesOf({coin, subWallets, balances: {[subWallets[0].id]: {total: '0'}}});
    expect(fundedPlaces(places)).toHaveLength(0);
    expect(places.filter(p => p.known)).toHaveLength(1);
  });

  it('calls the main wallet of a non-Verus coin "Address" with its own address', () => {
    const [place] = placesOf({
      coin: {id: 'ETH', proto: 'eth'},
      subWallets: [{id: 'MAIN_WALLET', channel: 'eth', name: 'Main'}],
      balances: {MAIN_WALLET: {total: '0.1'}},
      mainAddress: '0x1234567890abcdef1234',
    });
    expect(place).toMatchObject({kind: 'address', title: 'Address', sub: '0x1234…def1234'});
  });
});

describe('bridged from Ethereum', () => {
  const veth = new Set(['iVeth']);
  it('marks vETH and the currencies of the vETH chain, not Verus itself', () => {
    expect(isBridgedFromEthereum({proto: 'vrsc', id: 'iVeth', currency_id: 'iVeth', system_id: 'iVrsc', mapped_to: 'ETH'}, veth)).toBe(true);
    expect(isBridgedFromEthereum({proto: 'vrsc', id: 'iUsdc', currency_id: 'iUsdc', system_id: 'iVeth', mapped_to: 'USDC'}, veth)).toBe(true);
    expect(isBridgedFromEthereum({proto: 'vrsc', id: 'VRSC', currency_id: 'iVrsc', system_id: 'iVrsc', mapped_to: '0xabc'}, veth)).toBe(false);
    expect(isBridgedFromEthereum({proto: 'erc20', id: 'USDC', system_id: 'iVeth', mapped_to: 'x'}, veth)).toBe(false);
  });
});

describe('transactions', () => {
  it('reads the kinds of the old Overview: received, sent less fee, interest, fee', () => {
    expect(parseTransaction({type: 'received', amount: '1.5', confirmed: false, txid: 'a', timestamp: null})).toMatchObject({
      title: 'Received',
      sign: '+',
      pending: true,
    });
    const sent = parseTransaction({type: 'sent', amount: '20.0001', fee: '0.0001', address: 'bob@', txid: 'b', timestamp: 10});
    expect(sent).toMatchObject({title: 'Sent to bob@', sign: '−', pending: false});
    expect(sent.amount.toString()).toBe('20');
    expect(parseTransaction({type: 'self', amount: '-3', txid: 'c'})).toMatchObject({kind: 'interest', title: 'Interest', sign: '+'});
    // Electrum self-send: amount and fee are both the fee; the row shows the fee, not 0.
    const fee = parseTransaction({type: 'self', amount: '0.0001', fee: '0.0001', txid: 'd'});
    expect(fee).toMatchObject({title: 'Network fee', ticker: null});
    expect(fee.amount.toString()).toBe('0.0001');
    const gas = parseTransaction({type: 'self', amount: '0', fee: '0.002', feeCurr: 'ETH', txid: 'g'});
    expect(gas).toMatchObject({ticker: 'ETH'});
    expect(gas.amount.toString()).toBe('0.002');
    expect(parseTransaction({type: 'odd', amount: '??', txid: 'e'})).toMatchObject({title: 'Unknown transaction', sign: ''});
  });

  it('merges the sub-wallet lists newest first, pending on top, one row per address', () => {
    const tx = (txid, timestamp, type = 'received') => ({txid, timestamp, type, amount: '5'});
    // 'new' paid 5 to each of two own addresses: two rows, 10 in all.
    const rows = coinTransactions([[tx('old', 100), tx('new', 300)], null, [tx('new', 300), tx('mid', 200), tx('mem', null)]]);
    expect(rows.map(r => r.key.split(':')[1])).toEqual(['mem', 'new', 'new', 'mid', 'old']);
    expect(new Set(rows.map(r => r.key)).size).toBe(rows.length);
    expect(coinTransactions([[], null])).toEqual([]);
  });

  it('says "No transactions yet" only when every list loaded empty', () => {
    expect(historyState([[], []], [false, false])).toBe('empty');
    expect(historyState([[], null], [false, true])).toBe('error');
    expect(historyState([[], null], [false, false])).toBe('loading');
    expect(historyState([null, [{}]], [true, false])).toBe('rows');
  });

  it('writes the time as the mockup does', () => {
    const now = new Date(2026, 11, 9, 23, 0);
    const at = d => d.getTime() / 1000;
    expect(txTime(at(new Date(2026, 11, 9, 10, 42)), now)).toBe('Today, 10:42');
    expect(txTime(at(new Date(2026, 11, 8, 9, 0)), now)).toBe('Yesterday');
    expect(txTime(at(new Date(2026, 10, 2, 9, 0)), now)).toBe('Mon, 2 Nov');
    expect(txTime(null, now)).toBeNull();
  });
});

describe('chart', () => {
  it('is flat with no scrub values unless the sample preview draws it', () => {
    const flat = flatSeries();
    expect(flat.values).toBeNull();
    expect(new Set(flat.heights).size).toBe(1);
    const sample = sampleSeries('1W', 185.27);
    expect(sample.heights).toHaveLength(BAR_COUNT);
    expect(sample.values[BAR_COUNT - 1]).toBeCloseTo(185.27);
  });
});
