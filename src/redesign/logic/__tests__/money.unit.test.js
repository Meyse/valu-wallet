import {formatAmount, formatUnitPrice, receiveOptions} from '../money';

describe('Money row formats (Paper O00 and O04)', () => {
  it('shows unit prices as Paper does', () => {
    expect(formatUnitPrice('0.2055')).toBe('0.2055');
    expect(formatUnitPrice(0.11)).toBe('0.1100');
    expect(formatUnitPrice(1)).toBe('1.00');
    expect(formatUnitPrice(3500)).toBe('3,500.00');
    expect(formatUnitPrice(null)).toBe(null);
  });

  it('shows amounts with two to eight decimals and never rounds up', () => {
    expect(formatAmount('415')).toBe('415.00');
    expect(formatAmount('0.12')).toBe('0.12');
    expect(formatAmount('0.0005')).toBe('0.0005');
    expect(formatAmount('1250.5')).toBe('1,250.50');
    expect(formatAmount('0.123456789')).toBe('0.12345678');
    expect(formatAmount(undefined)).toBe('0.00');
  });
});

describe('receiveOptions', () => {
  const main = {id: 'MAIN_WALLET', name: 'Main', api_channels: {get_addresses: 'vrpc'}};
  const priv = {id: 'PRIVATE_WALLET', name: 'Private', channel: 'dlight_private', api_channels: {get_addresses: 'dlight_private'}};
  const id = {id: 'ID_1', name: 'alice@', api_channels: {get_addresses: 'vrpc.iAlice'}};
  const keys = {
    VRSCTEST: {
      vrpc: {addresses: ['RMain', 'RSecond']},
      dlight_private: {addresses: ['zsPrivate']},
      'vrpc.iAlice': {addresses: ['iAlice']},
    },
  };

  it('gives the first address of each type in the order of the control', () => {
    const options = receiveOptions({keys, coinId: 'VRSCTEST', subWallets: [id, priv, main]});
    expect(options).toEqual([
      {kind: 'transparent', subWallet: main, address: 'RMain', name: null},
      {kind: 'private', subWallet: priv, address: 'zsPrivate', name: null},
      {kind: 'verusid', subWallet: id, address: 'iAlice', name: 'alice@'},
    ]);
  });

  it('prefers the main wallet for Transparent', () => {
    const other = {id: 'OTHER', name: 'A other', api_channels: {get_addresses: 'other'}};
    const options = receiveOptions({
      keys: {C: {other: {addresses: ['ROther']}, vrpc: {addresses: ['RMain']}}},
      coinId: 'C',
      subWallets: [other, main],
    });
    expect(options.map(o => o.address)).toEqual(['RMain']);
  });

  it('skips a VerusID with no address when a second one has an address', () => {
    const bob = {id: 'ID_2', name: 'bob@', api_channels: {get_addresses: 'vrpc.iBob'}};
    const options = receiveOptions({
      keys: {VRSCTEST: {'vrpc.iAlice': {addresses: []}, 'vrpc.iBob': {addresses: ['iBob']}}},
      coinId: 'VRSCTEST',
      subWallets: [id, bob],
    });
    expect(options).toEqual([{kind: 'verusid', subWallet: bob, address: 'iBob', name: 'bob@'}]);
  });

  it('gives no address, not a made-up one, when the keys hold none', () => {
    const options = receiveOptions({keys: {VRSCTEST: {vrpc: {addresses: []}}}, coinId: 'VRSCTEST', subWallets: [main]});
    expect(options).toEqual([{kind: 'transparent', subWallet: main, address: null, name: null}]);
    expect(receiveOptions({keys: undefined, coinId: 'ETH', subWallets: []})).toEqual([]);
  });
});
