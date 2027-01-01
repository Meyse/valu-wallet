// The private address step inside a connect request, from the page to the connection. Real: the step, the ID update of the
// change-ID request with its funding checks and signatures, the connect engine. Faked: the node, the storage and the
// native Sapling calls (requests/chainKit.js).
import {act} from 'react-test-renderer';

jest.mock('axios', () => require('../../requests/testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../../requests/testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../../requests/chainKit').mockAuthBox);
jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../../requests/chainKit').mockServiceStorage);
jest.mock('react-native-verus', () => require('../../requests/chainKit').mockSapling);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../../requests/testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../../requests/testKit').mockAttestations);
jest.mock('../../../utils/asyncStore/authDataStorage', () => require('../../requests/chainKit').mockUserStorage);
jest.mock('../../../actions/actions/coins/Coins', () => ({setUserCoins: () => ({type: 'SET_USER_COINS'})}));
jest.mock('../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager', () => ({initDlightWallet: jest.fn(async () => {})}));
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({refreshActiveChainLifecycles: jest.fn(), clearChainLifecycle: jest.fn()}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../../requests/testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {chain, connectRequest, GIFTED, identityNow, makeGift, MAYA, mine, OTHER_Z, pay, putPrivate, rAddress, register, KEYS, resetChain, WALLET, WALLET_Z, WORDS_12} from '../../requests/chainKit';
import {closeSheets, find, hexOf, mockStore, openSheet, press, problemIn, textOf, until, world} from '../../requests/testKit';
import * as requests from '../../credentials/credentialRequests';
import {initDlightWallet} from '../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager';

let unbind = () => {};
// A profile with MAYA, an ID with no private address (or `z`).
const start = ({z = null, primary, ...options} = {}) => {
  requests.clearRequests();
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [MAYA], privateKeys: false, coins: true, ...options}));
  register(MAYA, KEYS.user, {z, primary});
};
beforeEach(() => jest.clearAllMocks());
afterEach(async () => {
  jest.restoreAllMocks();
  await closeSheets();
});

const props = (tree, id) => find(tree, id)?.props;
const button = tree => props(tree, 'request-confirm');
const facts = tree => props(tree, 'private-confirm-facts').rows.filter(Boolean).map(r => [r.label, r.value]);
const offered = tree => until(() => button(tree)?.label === 'Add private address' && !button(tree).disabled && !button(tree).loading);
const openOffer = async request => {
  const {tree} = await openSheet(hexOf(request ?? (await connectRequest())));
  await offered(tree);
  return tree;
};
const toConfirm = async tree => {
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'private-confirm'));
};
const comeToFront = () => {
  // The poll looks when the app comes to the front.
  const {AppState} = require('react-native');
  return act(async () => AppState.addEventListener.mock.calls.filter(([name]) => name === 'change').forEach(([, fn]) => fn('active')));
};
const listen = () => jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(() => ({remove: () => {}}));

it.each([[320, 'Add address'], [360, 'Add private address']])('names the button to fit at %i dp with 200 %% text', async (width, label) => {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width, height: 640, scale: 2, fontScale: 2});
  start();
  const {tree} = await openSheet(hexOf(await connectRequest()));
  await until(() => button(tree)?.label === label && !button(tree).disabled && !button(tree).loading);
  await toConfirm(tree);
  expect(props(tree, 'private-confirm-add').label).toBe(label);
});

it('adds it to the profile and to the ID with one confirm, waits for the block, and the same request connects', async () => {
  start();
  listen();
  const before = identityNow(MAYA).identity;
  const tree = await openOffer();
  expect(props(tree, 'private-why').text).toBe('maya.VRSCTEST@ has no private address. The connection is saved encrypted on your ID, so your ID needs one.');
  await toConfirm(tree);
  expect(props(tree, 'private-confirm')).toMatchObject({title: 'Add a private address?', body: 'Valu Wallet adds it to your profile and to maya.VRSCTEST@.'});
  expect(facts(tree)).toEqual([['Made from', 'Your recovery phrase'], ['Network fee', '0.0001 VRSCTEST']]);
  expect(textOf(tree)).toContain('No new words to save.');
  // Nothing is saved or sent before the confirm.
  expect([chain.savedSeeds, chain.sent]).toEqual([[], []]);

  await act(async () => {
    const {onPress} = props(tree, 'private-confirm-add');
    onPress();
    onPress(); // a double tap
  });
  await until(() => find(tree, 'private-waiting'));
  expect(chain.savedSeeds).toEqual(['dlight_private']);
  expect(chain.sent).toHaveLength(1);
  expect(textOf(tree)).toContain('This takes about 1 minute. You can close this: the request waits on Home.');
  // The key is loaded in the open profile, and its light wallet starts.
  expect(mockStore.getState().authentication.activeAccount.keys.VRSCTEST.dlight_private.addresses).toEqual([WALLET_Z]);
  expect(initDlightWallet).toHaveBeenCalledTimes(1);

  mine();
  await comeToFront();
  await until(() => button(tree)?.label === 'Connect app' && !button(tree).disabled);
  expect(textOf(tree)).toContain('Private address added.');
  const {privateaddress, ...rest} = identityNow(MAYA).identity;
  expect(privateaddress).toBe(WALLET_Z);
  expect(rest).toEqual((({privateaddress: none, ...r}) => r)(before));

  await press(tree, 'request-confirm');
  await until(() => props(tree, 'request-done')?.title === 'Connection sent');
  expect(chain.sent).toHaveLength(2);
});

it('sends nothing again after a restart while the update waits, then goes on', async () => {
  start({privateKeys: true});
  listen();
  const request = await connectRequest();
  const tree = await openOffer(request);
  await toConfirm(tree);
  expect(props(tree, 'private-confirm').body).toBe('Valu Wallet adds the private address of this profile to maya.VRSCTEST@.');
  expect(facts(tree)).toEqual([['Network fee', '0.0001 VRSCTEST']]);
  // The answer of the network is lost, the transaction is not.
  chain.loseAnswer = true;
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-waiting'));
  chain.loseAnswer = false;
  await closeSheets();

  const again = await openSheet(hexOf(request));
  await until(() => find(again.tree, 'private-waiting'));
  expect(button(again.tree)).toMatchObject({loading: true});
  await press(again.tree, 'request-confirm');
  expect(find(again.tree, 'private-confirm')).toBeUndefined();
  expect(chain.sent).toHaveLength(1);
  mine();
  await comeToFront();
  await until(() => button(again.tree)?.label === 'Connect app' && !button(again.tree).disabled);
  expect(chain.sent).toHaveLength(1);
});

it('keeps a good profile when the network refuses the update after the seed was saved, and a retry sends only the update', async () => {
  start();
  const tree = await openOffer();
  await toConfirm(tree);
  chain.refuse = true;
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-error'));
  expect(chain.savedSeeds).toHaveLength(1);
  expect(identityNow(MAYA).identity.privateaddress).toBeUndefined();
  chain.refuse = false;
  await press(tree, 'private-retry');
  await until(() => find(tree, 'private-confirm'));
  expect(props(tree, 'private-confirm').body).toBe('Valu Wallet adds the private address of this profile to maya.VRSCTEST@.');
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-waiting'));
  expect(chain.savedSeeds).toHaveLength(1);
});

it('sends no update when the seed cannot be saved', async () => {
  start();
  const tree = await openOffer();
  await toConfirm(tree);
  chain.seedFails = true;
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-error'));
  expect(chain.sent).toHaveLength(0);
  expect(mockStore.getState().authentication.activeAccount.keys.VRSCTEST.dlight_private).toBeUndefined();
});

it('says what it costs and where to send money, saves nothing, and goes on after a top up', async () => {
  start({funds: 0});
  const tree = await openOffer();
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'private-error'));
  expect(props(tree, 'private-error').text).toBe('Balance too low. Adding the private address costs about 0.0001 VRSCTEST. Send VRSCTEST to your address below.');
  expect(props(tree, 'private-pay-to').rows[0].value).toBe(WALLET);
  expect(button(tree).disabled).toBe(true);
  expect(chain.savedSeeds).toEqual([]);
  pay(WALLET, 50000);
  await press(tree, 'private-retry');
  await until(() => find(tree, 'private-confirm'));
});

it('stops when the ID gets another private address between the review and the send', async () => {
  start();
  const tree = await openOffer();
  await toConfirm(tree);
  putPrivate(MAYA, OTHER_Z);
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-error'));
  expect(chain.sent).toHaveLength(0);
  expect(identityNow(MAYA).identity.privateaddress).toBe(OTHER_Z);
});

it('is free and at once when the ID has the address of these words already', async () => {
  start({z: WALLET_Z});
  const tree = await openOffer();
  // The ID has one: only the profile lacks it.
  expect(props(tree, 'private-why').text).toContain('This profile has no private address.');
  await toConfirm(tree);
  expect(props(tree, 'private-confirm').body).toBe('Valu Wallet adds it to your profile.');
  expect(facts(tree)).toEqual([['Made from', 'Your recovery phrase']]);
  await press(tree, 'private-confirm-add');
  await until(() => button(tree)?.label === 'Connect app' && !button(tree).disabled);
  expect(chain.sent).toHaveLength(0);
});

it('with a gift: first the free part for the profile, then the ID of the gift connects', async () => {
  start({funds: 0});
  const {gift} = await makeGift({identity: GIFTED});
  const tree = await openOffer(await connectRequest({gift}));
  expect(props(tree, 'private-why').text).toBe('This profile has no private address. The connection is saved encrypted, so it needs one.');
  expect(textOf(tree)).not.toContain('already connected');
  await toConfirm(tree);
  expect(props(tree, 'private-confirm').body).toBe('Valu Wallet adds it to your profile.');
  await press(tree, 'private-confirm-add');
  await until(() => button(tree)?.label === 'Connect app' && !button(tree).disabled);
  expect(props(tree, 'request-id').accessibilityLabel).toContain(GIFTED.fqn);
  expect(chain.sent).toHaveLength(0);
});

it('offers a retry when the ID cannot be read, and goes on after it', async () => {
  start();
  const read = world.node.getidentity;
  world.node = {...world.node, getidentity: params => {
    if (params[0] === MAYA.iAddress) throw Object.assign(new Error('Loading block index'), {code: -28});
    return read(params);
  }};
  const {tree} = await openSheet(hexOf(await connectRequest()));
  await until(() => find(tree, 'private-failed'));
  world.node = {...world.node, getidentity: read};
  await press(tree, 'private-retry');
  await offered(tree);
});

it('confirms nothing when the server hides a private address that the ID has', async () => {
  start({z: OTHER_Z});
  const read = world.node.getidentity;
  world.node = {...world.node, getidentity: params => {
    const found = read(params);
    const {privateaddress, ...identity} = found.identity;
    return {...found, identity};
  }};
  const tree = await openOffer();
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'private-error'));
  expect(find(tree, 'private-confirm')).toBeUndefined();
  expect([chain.savedSeeds, chain.sent]).toEqual([[], []]);
});

it.each([
  ['12 words', {words: WORDS_12}, 'whose recovery phrase has 24 words'],
  ['a private key', {words: KEYS.user.toWIF()}, 'whose recovery phrase has 24 words'],
  ['another private address on the ID', {z: OTHER_Z}, 'another private address, which is not from this profile'],
  ['another private address on the ID, and a private key in the profile', {z: OTHER_Z, privateKeys: true}, 'another private address, which is not from this profile'],
  ['a private seed apart from the words', {privateKeys: true, ownSeed: WORDS_12}, 'the phrase does not bring it back'],
  ['an ID that needs a key of somebody else', {primary: [WALLET, rAddress(KEYS.stranger)]}, 'does not hold all the keys'],
])('offers nothing for %s', async (name, options, words) => {
  start(options);
  const {tree} = await openSheet(hexOf(await connectRequest()));
  await until(() => problemIn(tree));
  expect(problemIn(tree).text).toContain(words);
  expect(textOf(tree)).not.toContain('Add private address');
  expect(chain.sent).toHaveLength(0);
});
