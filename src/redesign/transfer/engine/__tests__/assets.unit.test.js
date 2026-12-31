// What can be sent or converted, and what the hooks give a screen.
jest.mock('@react-native-community/netinfo', () => ({__esModule: true, default: {fetch: async () => ({isConnected: true})}}));
jest.mock('../../../../utils/vrpc/vrpcInterface', () => require('../testKit').mockVrpc);
jest.mock('../../../../store', () => require('../testKit').mockStoreModule);
jest.mock('../../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('react-redux', () => {
  const kit = require('../testKit');
  return {useSelector: fn => fn(kit.getState()), useStore: () => kit.mockStoreModule.default};
});
import React from 'react';
import {toBech32} from 'verus-typescript-primitives/dist/utils/sapling';
import {act, create} from 'react-test-renderer';
import {API_GET_BALANCES, API_SEND} from '../../../../utils/constants/intervalConstants';
import {ALICE, cardOf, CHANNEL, getState, MINE, patchState, resetChain, SHOP, SYSTEM, TOKEN, VRSCTEST} from '../testKit';
import {ownAddresses, transferAssets, transferAvailability} from '../assets';
import {ownNetworkSend} from '../routes';
import {useRecipient, useReview} from '../hooks';

const PRIVATE = toBech32('zs', Buffer.alloc(43, 7));
const ID_CHANNEL = `vrpc.${ALICE}.${SYSTEM}`;
const privateCard = {...cardOf('dlight_private', 'Private', 'PRIVATE_WALLET'), channel: 'dlight_private'};
const withBalances = balances => patchState({ledger: {...getState().ledger, balances}});
const account = more => {
  const {authentication} = getState();
  const own = authentication.activeAccount.keys.VRSCTEST;
  patchState({authentication: {...authentication, activeAccount: {...authentication.activeAccount, keys: {...authentication.activeAccount.keys, VRSCTEST: {...own, [ID_CHANNEL]: {addresses: [ALICE]}, dlight_private: {addresses: ['zs1own']}}, ...more}}}});
};
const setup = () => {
  account();
  patchState({coinMenus: {allSubWallets: {VRSCTEST: [cardOf(CHANNEL), cardOf(ID_CHANNEL, 'alice@'), privateCard], [TOKEN]: [cardOf(CHANNEL)]}}});
  withBalances({
    [CHANNEL]: {VRSCTEST: {confirmed: '10', total: '12'}, [TOKEN]: {confirmed: '900'}},
    [ID_CHANNEL]: {VRSCTEST: {confirmed: '25'}},
    dlight_private: {VRSCTEST: {confirmed: '5'}},
  });
};
beforeEach(() => {
  resetChain();
  setup();
});

describe('the coins', () => {
  it('value first, with every address that has funds; only confirmed funds count', () => {
    const {assets} = transferAssets(getState());
    expect(assets.map(a => [a.id, a.total, a.fiatText])).toEqual([['VRSCTEST', '40', '$20.00'], [TOKEN, '900', null]]);
    expect(assets[0].sources.map(s => [s.title, s.kind, s.balance, s.address])).toEqual([
      ['alice@', 'verusid', '25', ALICE],
      [`${MINE.slice(0, 4)}…${MINE.slice(-4)}`, 'address', '10', MINE],
      ['Private', 'private', '5', 'zs1own'],
    ]);
  });
  it('a conversion leaves out the private address; a VerusID page shows only its own', () => {
    expect(transferAssets(getState(), {mode: 'convert'}).assets[0].sources.map(s => s.kind)).toEqual(['verusid', 'address']);
    const {assets} = transferAssets(getState(), {identityAddress: ALICE});
    expect(assets.map(a => a.sources.map(s => s.title))).toEqual([['alice@']]);
  });
  it('a private address that still syncs shows, but is not ready', () => {
    patchState({ledger: {...getState().ledger, info: {dlight_private: {VRSCTEST: {percent: 64}}}}});
    const [asset] = transferAssets(getState()).assets;
    expect(asset.sources[2]).toMatchObject({state: 'syncing', syncPercent: 64});
    expect(asset.ready.map(s => s.kind)).toEqual(['verusid', 'address']);
  });
  it('a scanned address: only what can pay it', () => {
    const of = address => transferAssets(getState(), {scan: {address}}).assets.map(a => a.sources.map(s => s.kind));
    expect(of(SHOP)).toEqual([['verusid', 'address', 'private'], ['address']]);
    expect(of(PRIVATE)).toEqual([['private']]);
    expect(of('0x71C7656EC7ab88b098defB751B7401B5f6d8976F')).toEqual([]);
  });
  it('hidden balances: the order says nothing about the funds', () => {
    patchState({coins: {...getState().coins, activeCoinsForUser: [...getState().coins.activeCoinsForUser].reverse(), showBalance: false}});
    expect(transferAssets(getState())).toMatchObject({hidden: true, assets: [{id: TOKEN}, {id: 'VRSCTEST'}]});
  });
  it('why nothing can be sent', () => {
    expect(transferAvailability(getState())).toEqual({canSend: true, canConvert: true, reason: null});
    withBalances({});
    expect(transferAvailability(getState())).toEqual({canSend: false, canConvert: false, reason: 'loading'});
    withBalances({[CHANNEL]: {VRSCTEST: {confirmed: '0'}, [TOKEN]: {confirmed: '0'}}, [ID_CHANNEL]: {VRSCTEST: {confirmed: '0'}}, dlight_private: {VRSCTEST: {confirmed: '0'}}});
    expect(transferAvailability(getState(), {coinId: 'VRSCTEST'}).reason).toBe('empty');
  });
  it('own addresses for a route', () => {
    expect(ownAddresses(getState(), {addressType: 'verus'}).map(o => [o.address, o.name])).toEqual([[MINE, null], [ALICE, 'alice@']]);
    expect(ownAddresses(getState(), {addressType: 'generic'})).toEqual([]);
    expect([API_SEND, API_GET_BALANCES, VRSCTEST.id].every(Boolean)).toBe(true);
  });
});

describe('the hooks', () => {
  const source = () => transferAssets(getState()).assets[0].ready[1];
  const mount = async useIt => {
    let value;
    const Probe = () => {
      value = useIt();
      return null;
    };
    await act(async () => {
      create(<Probe />);
    });
    return () => value;
  };
  it('useRecipient looks a VerusID up after a pause', async () => {
    jest.useFakeTimers();
    const from = source();
    const {route} = ownNetworkSend(from);
    const value = await mount(() => useRecipient({text: 'alice@', source: from, route}));
    expect(value()).toMatchObject({state: 'lookup', checking: true, canContinue: false});
    await act(async () => {
      jest.advanceTimersByTime(400);
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    });
    jest.useRealTimers();
    expect(value()).toMatchObject({state: 'valid', address: ALICE, checking: false, canContinue: true, canSave: true});
  });
  it('useReview prepares the form, and gives a problem for a wrong one', async () => {
    const from = source();
    const form = {source: from, ...ownNetworkSend(from), amount: '1', recipient: SHOP};
    const wrong = {...form, recipient: 'nobody@'};
    const good = await mount(() => useReview(form));
    const bad = await mount(() => useReview(wrong));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 200));
    });
    expect(good()).toMatchObject({loading: false, problem: null, review: {to: {address: SHOP}}});
    expect(bad()).toMatchObject({loading: false, review: null, problem: {kind: 'recipient'}});
  });
});
