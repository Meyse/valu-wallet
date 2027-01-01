// Profile, Connected apps, on the real engine and the small chain of the request sheets (requests/chainKit.js):
// the list, one app, and a disconnect with its fee and its result.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';

jest.mock('axios', () => require('../../requests/testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../../requests/testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../../requests/chainKit').mockAuthBox);
jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../../requests/chainKit').mockServiceStorage);
jest.mock('react-native-verus', () => require('../../requests/chainKit').mockSapling);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, TopBar: () => null, useTopBarTop: () => 55, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../../requests/testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 47, bottom: 0, left: 0, right: 0})}));

import {chain, connectRequest, KEYS, MAYA, mine, PENNY, PHONE, PHONE2, quickConnect, resetChain, serviceData, setServiceData, STORE, VALUCHAT} from '../../requests/chainKit';
import {find, mockStore, press, until} from '../../requests/testKit';
import ConnectedApps, {appLine, ConnectedApp, pageStart} from '../ConnectedApps';

// Every text on the page.
const textOf = tree => {
  const collect = n => (n == null ? [] : typeof n === 'string' ? [n] : Array.isArray(n) ? n.flatMap(collect) : collect(n.children));
  // Without the invisible places where a name may wrap (breakAtDots).
  return collect(tree.toJSON()).join(' ').replaceAll('\u200b', '');
};
const trees = [];
const show = async (Screen, params) => {
  let tree;
  const navigation = {navigate: jest.fn(), goBack: jest.fn()};
  await act(async () => { tree = create(<Provider store={mockStore}><Screen navigation={navigation} route={{params}} /></Provider>); });
  trees.push(tree);
  return {tree, navigation};
};
// The list, then the page of the app above it, as the stack has them.
const openApp = async () => {
  const list = await show(ConnectedApps);
  await until(() => find(list.tree, 'connected-apps-list'));
  await press(list.tree, `connected-app-${VALUCHAT.iAddress}`);
  const [name, params] = list.navigation.navigate.mock.calls[0];
  expect(name).toBe('RedesignConnectedApp');
  const app = await show(ConnectedApp, params);
  return {list, app};
};
afterEach(async () => {
  await act(async () => trees.splice(0).reverse().forEach(t => t.unmount()));
});

it('says that no app is connected, and how to connect one', async () => {
  resetChain();
  const {tree} = await show(ConnectedApps);
  await until(() => find(tree, 'connected-apps-empty'));
  expect(textOf(tree)).toContain('To connect an app, start in the app.');
});

it('never says that no app is connected when a read failed', async () => {
  resetChain();
  const failed = jest.spyOn(require('../../../utils/appAuthorization/connectedApps'), 'loadConnectedApps').mockResolvedValue({
    apps: [],
    unassignedStorage: [],
    errors: [{user: {title: PENNY.fqn}, message: `${PENNY.fqn}: It broke. Its approvals and storage are not shown.`}],
  });
  const {tree} = await show(ConnectedApps);
  await until(() => find(tree, 'connected-apps-unread'));
  failed.mockRestore();
  expect(find(tree, 'connected-apps-empty')).toBeUndefined();
  expect(textOf(tree)).toContain('Your apps could not be read');
  expect(textOf(tree)).toContain(`${PENNY.fqn}: its connections could not be read`);
});

it('scrolls under the top bar, not through it (the list and one app are the same page)', async () => {
  resetChain();
  const {tree} = await show(ConnectedApps);
  const {ScrollView, StyleSheet} = require('react-native');
  const page = tree.root.findByType(ScrollView);
  // iOS: the content ends at the status bar (47), and the glass button floats over it.
  expect(page.props.style.marginTop).toBe(47);
  expect(page.props.style.marginTop + StyleSheet.flatten(page.props.contentContainerStyle).paddingTop).toBe(55 + 44 + 40);
  // Android: it ends under the top bar.
  expect(pageStart({ios: false, top: 32, statusBar: 24})).toBe(32 + 44);
});

it('says so when the IDs of the profile could not be read, and Refresh reads them again', async () => {
  resetChain();
  const auth = require('../../../utils/auth/authBox');
  const read = jest.spyOn(auth, 'requestServiceStoredData').mockRejectedValueOnce(new Error('It cannot be decrypted.'));
  const {tree} = await show(ConnectedApps);
  await until(() => find(tree, 'connected-apps-error'));
  expect(textOf(tree)).not.toContain('No connected apps');
  await press(tree, 'connected-apps-refresh');
  await until(() => find(tree, 'connected-apps-empty'));
  expect(find(tree, 'connected-apps-error')).toBeUndefined();
  read.mockRestore();
});

it('lists the app with its phones, and disconnects one phone after the user saw the fee', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  await quickConnect(await connectRequest({phone: PHONE2, key: KEYS.otherPhone}));
  const {list, app} = await openApp();
  expect(textOf(list.tree)).toContain('2 phones');
  const page = textOf(app.tree);
  for (const words of [PHONE.fqn, PHONE2.fqn, PENNY.fqn, 'VRSCTEST']) expect(page).toContain(words);
  const sent = chain.sent.length;
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  // The question is there at once; its button waits for the fee.
  expect(find(app.tree, 'connected-action').props.title).toBe(`Disconnect ${PHONE.fqn}?`);
  await until(() => find(app.tree, 'connected-action-fee'));
  expect(textOf(app.tree)).toContain('0.0001 VRSCTEST');
  expect(chain.sent).toHaveLength(sent);
  await act(async () => {
    find(app.tree, 'connected-action-confirm').props.onPress();
    find(app.tree, 'connected-action-confirm').props.onPress();
  });
  await until(() => find(app.tree, 'connected-action').props.title === 'Disconnect sent');
  expect(chain.sent).toHaveLength(sent + 1);
  // As on every other result: the transaction ID, and the link to the block explorer.
  expect(find(app.tree, 'connected-action-txid-id-explorer').props.url).toContain(find(app.tree, 'connected-action-txid-id-copy').props.value);
  await press(app.tree, 'connected-action-done');
  expect(find(app.tree, `connected-phone-tx-${PHONE.iAddress}-id-explorer`)).toBeTruthy();
  // The phone stays, marked, until the chain shows it gone.
  expect(textOf(app.tree)).toContain('Disconnect sent. It ends after one block.');
  expect(find(app.tree, `connected-disconnect-${PHONE.iAddress}`)).toBeUndefined();
  mine();
  await press(app.tree, 'connected-apps-refresh');
  await until(() => !find(app.tree, `connected-phone-${PHONE.iAddress}`));
  expect(find(app.tree, `connected-phone-${PHONE2.iAddress}`)).toBeTruthy();
});

it('names the ID that pays the fee, not its address', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  const engine = jest.spyOn(require('../../../utils/appAuthorization/storageManagement'), 'removeAccess').mockImplementation(async (user, what, {confirmFees}) => {
    await confirmFees({systemID: user.systemID, payer: PENNY.iAddress, fees: [{currency: user.systemID, atomic: '10000', coins: '0.0001', ticker: 'VRSCTEST'}]});
    throw Object.assign(new Error('No'), {code: 'AUTHORIZATION_FEES_DECLINED'});
  });
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await until(() => find(app.tree, 'connected-action-fee')?.props.rows[1].value === PENNY.fqn);
  await press(app.tree, 'connected-action-close');
  engine.mockRestore();
});

it('sends nothing when the user cancels, before and after the fee is known', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  const sent = chain.sent.length;
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await press(app.tree, 'connected-action-close');
  expect(find(app.tree, 'connected-action')).toBeUndefined();
  // A tap right after it waits until the engine heard "no", and then asks for its own fee.
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await until(() => find(app.tree, 'connected-action-fee'));
  await press(app.tree, 'connected-action-close');
  await act(async () => { await new Promise(r => setTimeout(r, 100)); });
  expect(chain.sent).toHaveLength(sent);
  expect(textOf(app.tree)).not.toContain('Disconnect sent');
});

it('says why a disconnect did not work, and lets the user try again', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await until(() => find(app.tree, 'connected-action-fee'));
  chain.refuse = true;
  await press(app.tree, 'connected-action-confirm');
  await until(() => find(app.tree, 'connected-action').props.title === 'This did not work');
  chain.refuse = false;
  await press(app.tree, 'connected-action-retry');
  await until(() => find(app.tree, 'connected-action-fee'));
  await press(app.tree, 'connected-action-confirm');
  await until(() => find(app.tree, 'connected-action').props.title === 'Disconnect sent');
});

it('shows every transaction of a removal on several networks, also in the row', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  const [one, two] = ['ab'.repeat(32), 'cd'.repeat(32)];
  jest.spyOn(require('../../../utils/appAuthorization/storageManagement'), 'removeAccess').mockImplementationOnce(async () => ({txid: two, sent: [{systemID: PENNY.parent, txid: one}, {systemID: 'iOther', txid: two}]}));
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await until(() => find(app.tree, 'connected-action')?.props.title === 'Disconnect sent');
  const ids = name => [0, 1].map(i => find(app.tree, `${name}-${i}-copy`).props.value);
  expect(ids('connected-action-txid')).toEqual([one, two]);
  await press(app.tree, 'connected-action-done');
  expect(ids(`connected-phone-tx-${PHONE.iAddress}`)).toEqual([one, two]);
  jest.restoreAllMocks();
});

it('the reply to the only transaction is lost: it says so, with the transaction, and offers no second try at once', async () => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  const txid = 'cd'.repeat(32);
  jest.spyOn(require('../../../utils/appAuthorization/storageManagement'), 'removeAccess').mockImplementationOnce(async (user, what, {confirmFees}) => {
    await confirmFees({systemID: PENNY.parent, identityID: PENNY.iAddress, fees: [{currency: PENNY.parent, atomic: '10000', coins: '0.0001', ticker: 'VRSCTEST'}]});
    // As storageManagement.js wraps it: `submitted` is on the cause only.
    throw Object.assign(new Error('The network did not answer.'), {sent: [], txid, cause: Object.assign(new Error('timeout'), {submitted: true, txid})});
  });
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await until(() => find(app.tree, 'connected-action-fee'));
  await press(app.tree, 'connected-action-confirm');
  await until(() => find(app.tree, 'connected-action')?.props.title === 'Not confirmed yet');
  expect(find(app.tree, 'connected-action').props.body).toContain('It may have gone out');
  expect(find(app.tree, 'connected-action-part-unsure-id-explorer').props.url).toContain(txid);
  expect(find(app.tree, 'connected-action-retry')).toBeUndefined();
  jest.restoreAllMocks();
});

it('takes shared storage back, then adds it to the wallet without a payment', async () => {
  resetChain({linked: [PENNY, STORE]});
  await quickConnect(await connectRequest({requiresSharedStorage: true}), {who: PENNY, store: STORE});
  const {app} = await openApp();
  await until(() => find(app.tree, `connected-take-back-${STORE.iAddress}`));
  expect(textOf(app.tree)).toContain('The app can sign for it and spend its funds.');
  await press(app.tree, `connected-take-back-${STORE.iAddress}`);
  await until(() => find(app.tree, 'connected-action-fee'));
  await press(app.tree, 'connected-action-confirm');
  await until(() => find(app.tree, 'connected-action').props.title === 'Take back sent');
  await press(app.tree, 'connected-action-done');
  mine();
  await press(app.tree, 'connected-apps-refresh');
  await until(() => find(app.tree, `connected-add-${STORE.iAddress}`));
  const sent = chain.sent.length;
  await press(app.tree, `connected-add-${STORE.iAddress}`);
  await until(() => find(app.tree, 'connected-action').props.title === 'Added to your wallet');
  expect(chain.sent).toHaveLength(sent);
  expect(serviceData().linked_ids.VRSCTEST[STORE.iAddress]).toBe(STORE.fqn);
}, 12000);

// devphone.VRSCTEST@ on an iPhone, 2026-12-29: the storage records of an ID were on the chain, and this phone did not
// know them yet (a restored profile). The whole read of that ID failed, also after Refresh.
it('lists the app of an ID whose shared storage this phone does not know yet', async () => {
  resetChain({linked: [PENNY, STORE]});
  await quickConnect(await connectRequest({requiresSharedStorage: true}), {who: PENNY, store: STORE});
  const {storage_ids: known, authorizationJobs, ...restored} = serviceData();
  expect(Object.keys(known.VRSCTEST)).toEqual([STORE.iAddress]);
  setServiceData({...restored, linked_ids: {VRSCTEST: {[PENNY.iAddress]: PENNY.fqn}}});
  const {tree} = await show(ConnectedApps);
  await until(() => find(tree, 'connected-apps-refresh'));
  expect(find(tree, 'connected-apps-note')).toBeUndefined();
  expect(textOf(tree)).toContain('1 phone, shared storage');
  expect(Object.keys(serviceData().storage_ids.VRSCTEST)).toEqual([STORE.iAddress]);
}, 12000);

it('names what an app has', () => {
  expect(appLine({instances: [{}], storage: []})).toBe('1 phone');
  expect(appLine({instances: [{}, {}], storage: [{}]})).toBe('2 phones, shared storage');
  expect(appLine({instances: [], storage: [{}]})).toBe('No connected phone');
  expect(MAYA.fqn).toBeTruthy();
});

it.each([['the user says no to a later one', false], ['the reply to a later one is lost', true]])('keeps the payment that went out when %s, also in the row', async (name, lost) => {
  resetChain();
  await quickConnect(await connectRequest());
  const {app} = await openApp();
  const MAINNET = 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV';
  const [one, two] = ['ab'.repeat(32), 'cd'.repeat(32)];
  const fee = systemID => ({systemID, identityID: PENNY.iAddress, fees: [{currency: systemID, atomic: '10000', coins: '0.0001', ticker: 'VRSC'}]});
  jest.spyOn(require('../../../utils/appAuthorization/storageManagement'), 'removeAccess').mockImplementationOnce(async (user, what, {confirmFees}) => {
    await confirmFees(fee(PENNY.parent));
    const yes = await confirmFees(fee(MAINNET));
    expect(yes).toBe(lost);
    const cause = Object.assign(new Error('x'), lost ? {submitted: true, txid: two} : {code: 'AUTHORIZATION_FEES_DECLINED'});
    throw Object.assign(new Error('The removal was sent on one but not on two.'), {sent: [{systemID: PENNY.parent, txid: one}], txid: cause.txid, cause});
  });
  await press(app.tree, `connected-disconnect-${PHONE.iAddress}`);
  await press(app.tree, 'connected-action-confirm');
  await until(() => !find(app.tree, 'connected-action-confirm').props.disabled && !find(app.tree, 'connected-action-confirm').props.loading);
  await press(app.tree, lost ? 'connected-action-confirm' : 'connected-action-close');
  await until(() => find(app.tree, 'connected-action')?.props.title === 'Sent in part');
  const {body} = find(app.tree, 'connected-action').props;
  if (lost) expect(body).toContain('not all were confirmed by the network. The last one may have gone out too.');
  else expect(body).toContain('not all were sent.');
  const shows = id => {
    expect(find(app.tree, `${id}-id-explorer`).props.url).toBe(`https://testex.verus.io/tx/${one}`);
    // The one the network did not answer for is named apart, on its own network.
    if (lost) expect(find(app.tree, `${id}-unsure-id-explorer`).props.url).toMatch(new RegExp(`^https://(?!testex).*${two}$`));
    else expect(find(app.tree, `${id}-unsure-id-explorer`)).toBeUndefined();
    expect(textOf(app.tree).includes('Not confirmed by the network')).toBe(lost);
  };
  shows('connected-action-part');
  await press(app.tree, 'connected-action-done');
  shows(`connected-phone-tx-${PHONE.iAddress}`);
  expect(textOf(app.tree)).toContain('Sent in part.');
  expect(textOf(app.tree)).not.toContain('It ends after one block');
  jest.restoreAllMocks();
});
