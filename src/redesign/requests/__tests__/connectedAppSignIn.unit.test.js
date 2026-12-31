// A sign-in that a phone of a connected app signs for its app. Real and faked parts: as in
// connectApp.unit.test.js.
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

import {appSignIn, chain, connectRequest, disconnect, KEYS, MAYA, openAnswer, OTHER_Z, PENNY, PHONE2, quickConnect, register, REPLY_TO, resetChain, STORE, VALUCHAT, WALLET_Z} from '../chainKit';
import {closeSheets, find, hexOf, openSheet, press, problemIn, readAnswer, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

let unbind;
const start = async (options, connection) => {
  unbind?.();
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetChain(options));
  if (connection !== null) await quickConnect(await connectRequest(connection?.request), connection);
};
afterEach(async () => {
  jest.restoreAllMocks();
  await closeSheets();
  unbind();
  unbind = null;
});

it('shows the app and the phone, offers only the ID that approved the phone, and sends one answer that verifies', async () => {
  await start({linked: [MAYA, PENNY]}, {who: PENNY});
  const request = await appSignIn();
  const {tree} = await openSheet(hexOf(request));
  expect(find(tree, 'signin-app').props).toMatchObject({value: 'valuchat.VRSCTEST@', sub: 'Phone: cara.valuchat.VRSCTEST@'});
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(PENNY.fqn);
  expect(find(tree, 'request-id').props.onPress).toBeUndefined();
  const sent = chain.sent.length;
  await act(async () => {
    find(tree, 'request-confirm').props.onPress();
    find(tree, 'request-confirm').props.onPress();
  });
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, PENNY.iAddress]);
  expect(response.signature.version.toNumber()).toBe(1);
  // The answer names the app it is for.
  expect(response.appOrDelegatorID.toIAddress()).toBe(VALUCHAT.iAddress);
  expect(chain.sent).toHaveLength(sent);
});

// Found on Android, 2026-12-31: the notice came with each request, and "Try again" could not take it away.
it.each([
  ['has no private address', () => register(MAYA, KEYS.user)],
  ['has a private address of another wallet', () => register(MAYA, KEYS.user, {z: OTHER_Z})],
  ['needs keys that this profile does not have', () => register(MAYA, KEYS.otherPhone, {z: WALLET_Z})],
])('another ID that %s cannot hold a connection: it is not offered, and nothing is said about it', async (name, prepare) => {
  await start({linked: [MAYA, PENNY]}, {who: PENNY});
  prepare();
  const {tree} = await openSheet(hexOf(await appSignIn()));
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(PENNY.fqn);
  expect(find(tree, 'request-ids-unchecked')).toBeUndefined();
});

it('another ID that the network could not read now: the page says so', async () => {
  await start({linked: [MAYA, PENNY]}, {who: PENNY});
  const real = chain.ids.get(MAYA.iAddress);
  chain.ids.delete(MAYA.iAddress);
  const {tree} = await openSheet(hexOf(await appSignIn()));
  expect(find(tree, 'request-ids-unchecked')).toBeTruthy();
  chain.ids.set(MAYA.iAddress, real);
  await press(tree, 'request-ids-retry');
  await until(() => find(tree, 'request-confirm') && !find(tree, 'request-ids-unchecked'));
});

it('sends the same signed bytes again when the first try did not arrive', async () => {
  await start(undefined, {who: PENNY});
  world.onPost = n => { if (n === 1) throw Object.assign(new Error('500'), {response: {status: 500}}); };
  const {tree} = await openSheet(hexOf(await appSignIn()));
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Answer not delivered');
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(2);
  expect(world.posts[1].body.equals(world.posts[0].body)).toBe(true);
});

it('sends nothing, also no saved answer, when the user disconnected the app before the retry', async () => {
  await start(undefined, {who: PENNY});
  world.onPost = () => { throw Object.assign(new Error('500'), {response: {status: 500}}); };
  const {tree} = await openSheet(hexOf(await appSignIn()));
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  await disconnect(PENNY);
  await press(tree, 'request-retry');
  await until(() => problemIn(tree)?.title !== 'Answer not delivered');
  expect(problemIn(tree).title).toBe('App not connected');
  expect(world.posts).toHaveLength(1);
});

it('refuses a phone that is not connected, and one that another profile connected', async () => {
  await start(undefined, null);
  expect(problemIn((await openSheet(hexOf(await appSignIn()))).tree).title).toBe('App not connected');
  await closeSheets();
  await start(undefined, {who: PENNY});
  const other = await openSheet(hexOf(await appSignIn({phone: PHONE2, key: KEYS.otherPhone})));
  expect(problemIn(other.tree).title).toBe('App not connected');
  expect(world.posts).toHaveLength(0);
});

// As the test link of 2026-12-30 (chattingapp@): a requester that gives the signature data no version signs version 0.
it('refuses a sign-in with signature data version 0, and does not blame the type of the request', async () => {
  await start(undefined, {who: PENNY});
  const {tree} = await openSheet(hexOf(await appSignIn({signatureVersion: 0})));
  expect(problemIn(tree)).toMatchObject({title: 'Request not valid', text: expect.stringContaining('Ask for a new request.')});
});

it('refuses a connected phone that asks for more than a sign-in', async () => {
  await start(undefined, {who: PENNY});
  // A sign-in with an encryption address next to it: a sheet of its own, which connected apps cannot use yet.
  const {AppEncryptionRequestDetails, AppEncryptionRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
  const keys = new AppEncryptionRequestOrdinalVDXFObject({data: new AppEncryptionRequestDetails({encryptResponseToAddress: REPLY_TO})});
  const {validateIncomingRequest} = requests;
  await expect(validateIncomingRequest(await appSignIn({details: [keys]}))).rejects.toThrow('cannot answer this request from a connected app');
  expect(world.posts).toHaveLength(0);
});

it('answers a storage lookup from the approval of the moment, encrypted', async () => {
  await start({linked: [PENNY, STORE]}, {who: PENNY, store: STORE, request: {requiresSharedStorage: true}});
  const {tree} = await openSheet(hexOf(await appSignIn({storage: true})));
  expect(textOf(tree)).toContain('The answer also names the storage IDs that you share with valuchat.VRSCTEST@.');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done') || problemIn(tree));
  const {response, valid} = await readAnswer(world.posts[0].body);
  expect(valid).toBe(true);
  expect(response.detailsAreEncrypted()).toBe(true);
  const [login] = openAnswer(response).details;
  expect(login.data.storageIdentities.map(s => s.identityID)).toEqual([STORE.iAddress]);
});
