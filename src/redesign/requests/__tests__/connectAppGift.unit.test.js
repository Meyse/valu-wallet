// Connect app with a gift in the request: a key that spends, which can pay for the connection and hold an ID.
// Real and faked parts: as in connectApp.unit.test.js.
import {act} from 'react-test-renderer';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../chainKit').mockAuthBox);
jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../chainKit').mockServiceStorage);
jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {chain, connectRequest, GIFTED, KEYS, makeGift, mine, PENNY, PHONE2, quickConnect, readConnectAnswer, resetChain, serviceData, spendable} from '../chainKit';
import {closeSheets, find, hexOf, openSheet, press, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

let unbind;
beforeEach(() => {
  requests.clearRequests();
  const scope = resetChain();
  unbind = requests.bindKeptRequests(scope);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await closeSheets();
  unbind();
});

const props = (tree, id) => find(tree, id)?.props;
const done = tree => (props(tree, 'request-done')?.visible ? props(tree, 'request-done') : null);
const button = tree => props(tree, 'request-confirm');
const ready = tree => until(() => button(tree) && !button(tree).disabled);
const jobOf = () => Object.values(serviceData().authorizationJobs?.jobs ?? {})[0];
const openReady = async request => {
  const sheet = await openSheet(hexOf(request));
  await ready(sheet.tree);
  return sheet;
};

describe('a gift in the request', () => {
  it('pays for the connection: the page says what is in it, who gets it and that it pays the fee', async () => {
    unbind();
    unbind = requests.bindKeptRequests(resetChain({funds: 0}));
    const {gift, to} = await makeGift();
    const request = await connectRequest({gift});
    const {tree} = await openReady(request);
    expect(props(tree, 'connect-gift').value).toContain('VRSCTEST');
    expect(props(tree, 'connect-fee')).toMatchObject({sub: 'Paid from the gift'});
    expect(find(tree, 'connect-gift-facts').props.rows[0]).toMatchObject({label: `Stays at ${PENNY.fqn}`});
    await press(tree, 'request-confirm');
    await until(() => done(tree));
    expect(chain.sent).toHaveLength(1);
    mine();
    // All of it moved: nothing stays under the key of the app.
    expect(spendable(to)).toBe(0);
    await press(tree, 'connect-check');
    await until(() => done(tree).title === 'Connected');
    await press(tree, 'connect-notify');
    await until(() => done(tree).title === 'App connected');
    expect((await readConnectAnswer(world.posts[0].body, request, PENNY)).valid).toBe(true);
    // The key of the gift is in no place that the sheet writes, and leaves the job with the answer.
    expect(JSON.stringify(world.file)).not.toContain(hexOf(request));
    expect(jobOf().giftDiscovery).toBeUndefined();
  });

  it('gives a profile its first ID, and connects it', async () => {
    unbind();
    unbind = requests.bindKeptRequests(resetChain({linked: [], funds: 0}));
    const {gift} = await makeGift({identity: GIFTED});
    const {tree} = await openReady(await connectRequest({gift}));
    expect(props(tree, 'request-id').accessibilityLabel).toContain(GIFTED.fqn);
    await press(tree, 'request-confirm');
    await until(() => done(tree));
    mine();
    await press(tree, 'connect-check');
    await until(() => done(tree).title === 'Connected');
    expect(serviceData().linked_ids.VRSCTEST[GIFTED.iAddress]).toBe(GIFTED.fqn);
  });

  it('stays with the app when the user is connected already, unless the user asks for it', async () => {
    await quickConnect(await connectRequest());
    const {gift, to} = await makeGift();
    const {tree} = await openReady(await connectRequest({gift}));
    expect(button(tree).label).toBe('Sign in');
    expect(props(tree, 'connect-gift').value).toContain('The gift stays with the app.');
    await press(tree, 'connect-gift');
    await press(tree, 'connect-gift-on');
    await until(() => find(tree, 'connect-gift-off'));
    await press(tree, 'connect-gift-off');
    const back = tree.root.findAll(n => typeof n.props.onBack === 'function')[0];
    await act(async () => back.props.onBack());
    await ready(tree);
    await press(tree, 'request-confirm');
    await until(() => done(tree));
    expect(done(tree).title).toBe('You are signed in');
    expect(spendable(to)).toBe(5000000);
  });

  it('shows the fee of the gift after the fee of an ID that was connected before', async () => {
    await quickConnect(await connectRequest());
    const {gift} = await makeGift({identity: GIFTED});
    // Another phone of the app: first the ID that has the app already, without the gift.
    const {tree} = await openReady(await connectRequest({gift, phone: PHONE2, key: KEYS.otherPhone}));
    expect(props(tree, 'request-id').accessibilityLabel).toContain(PENNY.fqn);
    expect(props(tree, 'connect-fee').sub).toContain('Paid from your wallet');
    await press(tree, 'connect-gift');
    await press(tree, 'connect-gift-on');
    await until(() => find(tree, 'connect-gift-list'));
    await act(async () => tree.root.findAll(n => typeof n.props.onBack === 'function')[0].props.onBack());
    await ready(tree);
    expect(props(tree, 'request-id').accessibilityLabel).toContain(GIFTED.fqn);
    expect(props(tree, 'connect-fee').sub).toBe('Paid from the gift');
    expect(find(tree, 'connect-fee-error')).toBeUndefined();
    await press(tree, 'request-confirm');
    await until(() => done(tree));
    expect(chain.sent).toHaveLength(2);
  }, 15000);

  it('asks for the password of a locked gift, one level down, and says when it is wrong', async () => {
    const {gift} = await makeGift({password: 'claim password'});
    const {tree} = await openSheet(hexOf(await connectRequest({gift})));
    await until(() => button(tree)?.label === 'Unlock gift');
    expect(props(tree, 'connect-gift').value).toBe('It needs a password.');
    await press(tree, 'request-confirm');
    await act(async () => props(tree, 'connect-gift-password').onChangeText('not it'));
    await press(tree, 'connect-gift-unlock');
    await until(() => find(tree, 'connect-gift-wrong'), 15000);
    await act(async () => props(tree, 'connect-gift-password').onChangeText('claim password'));
    await press(tree, 'connect-gift-unlock');
    await until(() => find(tree, 'connect-gift-list'), 15000);
    // The password is in no store and no file.
    const {mockStore} = require('../testKit');
    expect(JSON.stringify([mockStore.getState(), world.file, chain.services, world.actions])).not.toContain('claim password');
    await act(async () => tree.root.findAll(n => typeof n.props.onBack === 'function')[0].props.onBack());
    await ready(tree);
    expect(props(tree, 'connect-fee').sub).toBe('Paid from the gift');
  }, 40000);
});
