// The Private address page and the row on the Profile tab: what they say of each ID is what the chain says. Real: the step
// and the ID update. Faked: as connectStep.unit.test.js.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';

jest.mock('axios', () => require('../../requests/testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../../requests/testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../../requests/chainKit').mockAuthBox);
jest.mock('react-native-verus', () => require('../../requests/chainKit').mockSapling);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../../requests/testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../../requests/testKit').mockAttestations);
jest.mock('../../../utils/asyncStore/authDataStorage', () => require('../../requests/chainKit').mockUserStorage);
jest.mock('../../../actions/actions/coins/Coins', () => ({setUserCoins: () => ({type: 'SET_USER_COINS'})}));
jest.mock('../../../actions/actions/channels/dlight/dispatchers/LightWalletReduxManager', () => ({initDlightWallet: jest.fn(async () => {})}));
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({refreshActiveChainLifecycles: jest.fn()}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, TopBar: () => null, useTopBarTop: () => 0}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../../requests/testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('@react-navigation/native', () => ({...jest.requireActual('@react-navigation/native'), useFocusEffect: fn => require('react').useEffect(fn, [fn])}));

import {chain, KEEPER, KEYS, MAYA, mine, OTHER_Z, PENNY, register, resetChain, WORDS_12} from '../../requests/chainKit';
import {find, mockStore, press, textOf, until, world} from '../../requests/testKit';
import PrivateAddressScreen, {usePrivateRowValue} from '../PrivateAddressScreen';

let tree;
const show = async Screen => {
  await act(async () => {
    tree = create(<Provider store={mockStore}><Screen navigation={{goBack: () => {}, navigate: () => {}}} /></Provider>);
  });
  return tree;
};
afterEach(async () => act(async () => tree?.unmount()));

const rowOf = who => find(tree, `private-id-${who.iAddress}`)?.props;
const states = (...ids) => ids.map(i => rowOf(i)?.accessibilityLabel.split(', ').slice(1).join(', '));
const Row = () => <row value={usePrivateRowValue()} />;
const rowValue = () => tree.root.findByType('row').props.value;
// PENNY has the address of the profile, MAYA has none, KEEPER has another one.
const start = options => {
  resetChain({linked: [PENNY, MAYA, KEEPER], coins: true, ...options});
  register(MAYA, KEYS.user);
  register(KEEPER, KEYS.user, {z: OTHER_Z});
};

it('says of each ID what the chain says, and a tap on the one that has none adds it', async () => {
  start();
  await show(PrivateAddressScreen);
  await until(() => rowOf(MAYA));
  expect(states(PENNY, MAYA, KEEPER)).toEqual(['Added', 'Not added', 'Has another private address, not from this profile']);
  expect([PENNY, MAYA, KEEPER].map(i => rowOf(i).accessibilityRole)).toEqual(['text', 'button', 'text']);
  await press(tree, `private-id-${MAYA.iAddress}`);
  await until(() => find(tree, 'private-confirm'));
  expect(find(tree, 'private-confirm').props.body).toBe('Valu Wallet adds the private address of this profile to maya.VRSCTEST@.');
  await press(tree, 'private-confirm-add');
  await until(() => find(tree, 'private-waiting') && states(MAYA)[0] === 'On its way');
  expect(textOf(tree)).toContain('You can leave this page.');
  expect(rowOf(MAYA).onPress).toBeUndefined();
  expect(chain.sent).toHaveLength(1);

  // The page opens again after the block.
  await act(async () => tree.unmount());
  mine();
  await show(PrivateAddressScreen);
  await until(() => rowOf(MAYA));
  await until(() => states(MAYA)[0] === 'Added');
  expect(chain.sent).toHaveLength(1);
});

it('an update that the network never took: the ID can be tapped again after its last block', async () => {
  start();
  const look = jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(() => ({remove: () => {}}));
  await show(PrivateAddressScreen);
  await until(() => rowOf(MAYA));
  await press(tree, `private-id-${MAYA.iAddress}`);
  await until(() => find(tree, 'private-confirm'));
  await press(tree, 'private-confirm-add');
  await until(() => states(MAYA)[0] === 'On its way' && find(tree, 'private-waiting'));
  chain.waiting.splice(0).forEach(txid => chain.txs.delete(txid));
  mine(40);
  // The app reuses a height for one second.
  require('../../../utils/vrpc/vrpcInterface').default.lastNetworkResponseTimes.clear();
  await act(async () => look.mock.calls.filter(([n]) => n === 'change').forEach(([, fn]) => fn('active')));
  await until(() => states(MAYA)[0] === 'Not added' && rowOf(MAYA).onPress);
  await press(tree, `private-id-${MAYA.iAddress}`);
  await until(() => find(tree, 'private-confirm'));
  look.mockRestore();
});

it('offers nothing to a profile with 12 words, and says why', async () => {
  start({privateKeys: false, words: WORDS_12});
  await show(PrivateAddressScreen);
  await until(() => rowOf(MAYA));
  expect(rowOf(MAYA).onPress).toBeUndefined();
  expect(find(tree, 'private-address-refused').props.children).toContain('24 words');
});

it.each([
  ['Not added', 'the profile has none', {privateKeys: false}, [PENNY]],
  ['Not added', 'one ID has none', {}, [PENNY, MAYA]],
  ['Added', 'every ID has it', {}, [PENNY]],
  ['Another on an ID', 'an ID has another one', {}, [PENNY, KEEPER]],
])('the row says "%s" when %s', async (value, name, options, linked) => {
  start({...options, linked});
  await show(Row);
  await until(() => rowValue() === value);
});

it('the row says nothing while it is not known', async () => {
  start({linked: [PENNY]});
  world.offline = true;
  await show(Row);
  await act(async () => { await new Promise(r => setTimeout(r, 50)); });
  expect(rowValue()).toBeNull();
});
