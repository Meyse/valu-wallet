// Connect app on the request sheet, from the link to the answer at the app. Real: the engine
// (utils/appAuthorization), the client library, the request and response classes, the transactions with their
// funding checks and signatures, and the delivery. Faked: the node, the app's server, the profile's storage and
// the native Sapling calls (chainKit.js, testKit.js).
import {act} from 'react-test-renderer';
import {Clipboard} from 'react-native';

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

import {sheetIsHeld} from '../oneSheet';
import {chain, connectRequest, disconnect, KEYS, MAYA, mine, pay, PENNY, PHONE2, rAddress, readConnectAnswer, register, resetChain, serviceData, STORE, WALLET, WORDS_12} from '../chainKit';
import {coveredBy} from '../connectAppFlow';
import {closeSheets, find, hexOf, openSheet, press, problemIn, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {planOf, routeForDeeplink} from '../registry';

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

// The client library turns "Block height out of range" into "this signature does not hold" for this type.
it('a request signed with a block that the server does not have yet: waits for it, and does not say "Do not trust this request"', async () => {
  const quick = global.setTimeout;
  let waits = 0;
  jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...args) => {
    if (ms === 2000) waits += 1;
    return quick(fn, ms === 2000 ? 0 : ms, ...args);
  });
  const {getblock} = world.node;
  world.node = {...world.node, getblock: params => {
    if (waits < 2) throw Object.assign(new Error('Block height out of range'), {code: -8});
    return getblock(params);
  }};
  const {tree} = await openReady(await connectRequest());
  expect(problemIn(tree)).toBeUndefined();
  expect(waits).toBe(2);
});

it('goes from the link to a connected app: the fee is on the page, one tap pays once, then the app gets the answer', async () => {
  const request = await connectRequest();
  const hex = hexOf(request);
  const {tree} = await openReady(request);
  const page = textOf(tree);
  for (const words of ['cara.valuchat.VRSCTEST@', 'Request: Connect valuchat.VRSCTEST@', 'Until you disconnect it', 'Connect only if you started this. Your app must show the name cara.valuchat.VRSCTEST@.']) expect(page).toContain(words);
  expect(props(tree, 'request-id').accessibilityLabel).toContain(PENNY.fqn);
  expect(props(tree, 'connect-fee')).toMatchObject({value: '0.0001 VRSCTEST', sub: `Paid from your wallet ${WALLET}`});
  expect(button(tree).label).toBe('Connect app');
  // Nothing is signed or sent for the fee.
  expect(chain.sent).toHaveLength(0);
  // The sheet keeps nothing of the request: the engine has it.
  expect(requests.openRequests()).toEqual([]);
  expect(jobOf().requestHex).toBe(hex);
  // Another request may take its place now (its row is on Home), and not from the tap on.
  expect(sheetIsHeld()).toBe(false);

  await act(async () => {
    button(tree).onPress();
    button(tree).onPress(); // a double tap
    expect(sheetIsHeld()).toBe(true);
  });
  await until(() => done(tree));
  expect(done(tree)?.title).toBe('Connection sent');
  expect(chain.sent).toHaveLength(1);
  expect(world.posts).toHaveLength(0);

  mine();
  await press(tree, 'connect-check');
  await until(() => done(tree)?.title === 'Connected');
  await press(tree, 'connect-notify');
  await until(() => done(tree)?.title === 'App connected');
  expect(world.posts).toHaveLength(1);
  expect(world.posts[0].url).toBe('https://chat.example/answer');
  const answer = await readConnectAnswer(world.posts[0].body, request, PENNY);
  expect(answer).toMatchObject({valid: true, version: 1, signer: PENNY.iAddress, outcome: 'success'});
  expect(chain.sent).toHaveLength(1);
  expect(requests.sharedActivity()).toMatchObject([{title: 'valuchat.VRSCTEST@', line: `You connected this app as ${PENNY.fqn}`}]);

  // The same link again: the state it is in, no new approval.
  await closeSheets();
  const again = await openSheet(hex);
  await until(() => done(again.tree));
  expect(done(again.tree).title).toBe('App connected');
  expect(chain.sent).toHaveLength(1);
});

// The connection made in the shortest way, for the tests that start after it.
const connect = async request => {
  const sheet = await openReady(request);
  await press(sheet.tree, 'request-confirm');
  await until(() => done(sheet.tree));
  mine();
  await press(sheet.tree, 'connect-check');
  await until(() => done(sheet.tree)?.title === 'Connected');
  return sheet;
};

it('shows a higher fee and asks for another tap: nothing is sent for the first one', async () => {
  const {tree} = await openReady(await connectRequest());
  chain.fee = 20000;
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('The network fee is now 0.0002 VRSCTEST. Nothing was sent.');
  expect(props(tree, 'connect-fee').value).toBe('0.0002 VRSCTEST');
  expect(chain.sent).toHaveLength(0);
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(chain.sent).toHaveLength(1);
});

it('pays a lower fee without another tap', async () => {
  chain.fee = 20000;
  const {tree} = await openReady(await connectRequest());
  chain.fee = 10000;
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(chain.sent).toHaveLength(1);
});

it('says how much is missing when the wallet cannot pay the fee, and goes on after a top up', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({funds: 0}));
  const {tree} = await openSheet(hexOf(await connectRequest()));
  await until(() => find(tree, 'connect-fee-error'));
  expect(textOf(tree)).toContain('Not enough VRSCTEST to pay the network fee');
  expect(textOf(tree)).toContain(WALLET);
  expect(props(tree, 'connect-fee')).toMatchObject({value: 'Balance too low'});
  expect(button(tree).disabled).toBe(true);
  pay(WALLET, 50000);
  await press(tree, 'connect-fee-retry');
  await ready(tree);
  expect(props(tree, 'connect-fee').value).toBe('0.0001 VRSCTEST');
});

it('never sends a second approval when the answer of the network is lost', async () => {
  const request = await connectRequest();
  const {tree} = await openReady(request);
  chain.loseAnswer = true;
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(done(tree).title).toBe('Connection sent');
  expect(chain.sent).toHaveLength(1);
  // Closed and opened again, still waiting: no button that pays.
  await closeSheets();
  chain.loseAnswer = false;
  const again = await openSheet(hexOf(request));
  await until(() => done(again.tree));
  expect(done(again.tree).title).toBe('Connection sent');
  expect(button(again.tree)).toBeUndefined();
  mine();
  await press(again.tree, 'connect-check');
  await until(() => done(again.tree).title === 'Connected');
  expect(chain.sent).toHaveLength(1);
});

it('lets the user tap again when the network refused the transaction', async () => {
  const {tree} = await openReady(await connectRequest());
  chain.refuse = true;
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('The network refused the transaction. Nothing was sent.');
  expect(jobOf().receipts).toBeUndefined();
});

it('an app that was not told yet: Later keeps it for Home, and it goes on after a restart from the job alone', async () => {
  const request = await connectRequest();
  const {tree, navigation} = await connect(request);
  world.onPost = () => { throw Object.assign(new Error('500'), {response: {status: 500}}); };
  await press(tree, 'connect-notify');
  await until(() => done(tree).body.includes('The app did not take the answer (HTTP 500).'));
  expect(done(tree).title).toBe('Connected');
  await press(tree, 'connect-later');
  expect(navigation.goBack).toHaveBeenCalled();
  await closeSheets();
  // A new session of the profile: the engine knows only what it saved.
  const {patchAuth} = require('../testKit');
  await act(async () => patchAuth({sessionEpoch: 2}));
  world.onPost = null;
  const again = await openSheet(undefined, {jobId: jobOf().id});
  await until(() => done(again.tree)?.title === 'Connected');
  await press(again.tree, 'connect-notify');
  await until(() => done(again.tree).title === 'App connected');
  expect(chain.sent).toHaveLength(1);
  expect((await readConnectAnswer(world.posts[1].body, request, PENNY)).valid).toBe(true);
});

it('answers after the request expired when the approval was sent in time, and refuses a new approval then', async () => {
  // The clock is real here: the pacing of the reads waits on it.
  // Long enough for the approval and the second page on a slow machine.
  const expires = Math.floor(Date.now() / 1000) + 8;
  const request = await connectRequest({expires});
  await connect(request);
  await closeSheets();
  const late = await openReady(await connectRequest({phone: PHONE2, key: KEYS.otherPhone, expires}));
  await until(() => Date.now() > expires * 1000 + 50, 10000);
  await press(late.tree, 'request-confirm');
  await until(() => find(late.tree, 'request-error'));
  expect(textOf(late.tree)).toContain('Request expired');
  expect(chain.sent).toHaveLength(1);
  const again = await openSheet(hexOf(request));
  await until(() => done(again.tree)?.title === 'Connected');
  await press(again.tree, 'connect-notify');
  await until(() => done(again.tree).title === 'App connected');
}, 25000);

it('a phone that is connected already signs in: no fee, no transaction', async () => {
  await connect(await connectRequest());
  await closeSheets();
  const request = await connectRequest();
  const {tree} = await openReady(request);
  expect(button(tree).label).toBe('Sign in');
  expect(props(tree, 'connect-fee').value).toBe('None. This phone is already connected.');
  expect(props(tree, 'request-id').accessibilityLabel).toMatch(/^Sign in as/);
  expect(textOf(tree)).not.toMatch(/Connect App|Connect as/);
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(done(tree)).toMatchObject({title: 'You are signed in'});
  expect(chain.sent).toHaveLength(1);
  expect(await readConnectAnswer(world.posts[0].body, request, PENNY)).toMatchObject({valid: true, outcome: 'success'});
});

it('says when another phone of a connected app asks, and connects it to the same ID', async () => {
  chain.services = {};
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [PENNY, MAYA]}));
  // Two IDs fit: the user picks one.
  const first = await openSheet(hexOf(await connectRequest()));
  await until(() => button(first.tree));
  expect(button(first.tree).label).toBe('Choose an ID');
  await press(first.tree, 'request-confirm');
  await press(first.tree, `connect-ids-${MAYA.iAddress}`);
  await ready(first.tree);
  await press(first.tree, 'request-confirm');
  await until(() => done(first.tree));
  mine();
  await press(first.tree, 'connect-check');
  await until(() => done(first.tree).title === 'Connected');
  await closeSheets();
  const {tree} = await openReady(await connectRequest({phone: PHONE2, key: KEYS.otherPhone}));
  expect(props(tree, 'request-id').accessibilityLabel).toContain(MAYA.fqn);
  expect(props(tree, 'connect-what').label).toBe('A new phone of this app');
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(chain.sent).toHaveLength(2);
});

it('says when the profile has no private keys, and when it does not hold the ID the app asks for', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({privateKeys: false, words: WORDS_12}));
  const keys = await openSheet(hexOf(await connectRequest()));
  await until(() => problemIn(keys.tree));
  expect(problemIn(keys.tree).title).toBe('Needs a profile with 24 words');
  expect(textOf(keys.tree)).not.toContain('Add private address');
  await closeSheets();
  unbind();
  unbind = requests.bindKeptRequests(resetChain());
  const {CompactIAddressObject, RecipientConstraint} = require('verus-typescript-primitives');
  const recipientConstraints = [new RecipientConstraint({type: RecipientConstraint.REQUIRED_ID, identity: CompactIAddressObject.fromAddress(MAYA.iAddress)})];
  const other = await openSheet(hexOf(await connectRequest({recipientConstraints})));
  await until(() => problemIn(other.tree));
  expect(problemIn(other.tree)).toMatchObject({title: 'Another ID needed'});
  await until(() => problemIn(other.tree).text.includes('maya'));
  expect(chain.sent).toHaveLength(0);
});

it('says in the list which ID cannot connect, and does not let the user pick it', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [MAYA, PENNY]}));
  // Two keys, and this profile has one of them (anotherverusid.VRSCTEST@, 2026-12-29).
  register(MAYA, KEYS.user, {primary: [WALLET, rAddress(KEYS.stranger)]});
  const {tree} = await openReady(await connectRequest());
  // The ID that can connect is there at once.
  expect(props(tree, 'request-id').accessibilityLabel).toContain(PENNY.fqn);
  await press(tree, 'request-id');
  const refused = props(tree, `connect-ids-${MAYA.iAddress}`);
  expect(refused).toMatchObject({disabled: true, detail: 'This profile does not hold all the keys of this ID, so it cannot connect.'});
  expect(props(tree, `connect-ids-${PENNY.iAddress}`).disabled).toBe(false);
  await closeSheets();
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [MAYA]}));
  register(MAYA, KEYS.user, {primary: [WALLET, rAddress(KEYS.stranger)]});
  const none = await openSheet(hexOf(await connectRequest()));
  await until(() => problemIn(none.tree));
  expect(problemIn(none.tree)).toMatchObject({title: 'No ID to connect'});
  expect(problemIn(none.tree).text).toContain('does not hold all the keys');
  await closeSheets();
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [MAYA]}));
  register(MAYA, KEYS.user, {more: {flags: 32768}});
  const revoked = await openSheet(hexOf(await connectRequest()));
  await until(() => problemIn(revoked.tree));
  expect(problemIn(revoked.tree).text).toContain('This ID is revoked');
  expect(chain.sent).toHaveLength(0);
});

it('lets the user pick an ID that only lacks the private address: it is not the first choice, and its page asks for it', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [MAYA, PENNY]}));
  register(MAYA, KEYS.user);
  const {tree} = await openReady(await connectRequest());
  expect(props(tree, 'request-id').accessibilityLabel).toContain(PENNY.fqn);
  await press(tree, 'request-id');
  expect(props(tree, `connect-ids-${MAYA.iAddress}`)).toMatchObject({disabled: false, detail: 'No private address yet. You can add one.'});
  await press(tree, `connect-ids-${MAYA.iAddress}`);
  await until(() => find(tree, 'private-why'));
  expect(props(tree, 'private-why').text).toContain('maya.VRSCTEST@ has no private address.');
  expect(button(tree)).toMatchObject({label: 'Add private address', disabled: false});
  expect(chain.sent).toHaveLength(0);
});

it('shows a cancelled request as cancelled, and an expired one as expired', async () => {
  const request = await connectRequest();
  await openReady(request);
  await closeSheets();
  await require('../../../utils/appAuthorization/workflow').cancelAuthorization(jobOf().id);
  expect(problemIn((await openSheet(hexOf(request))).tree).title).toBe('Request cancelled');
  await closeSheets();
  const old = await connectRequest({expires: Math.floor(Date.now() / 1000) - 5});
  expect(problemIn((await openSheet(hexOf(old))).tree).title).toBe('Request expired');
  expect(chain.sent).toHaveLength(0);
});

it('names every key the app gets, and sends the channel in the encrypted answer', async () => {
  const {AppEncryptionRequestDetails} = require('verus-typescript-primitives');
  const {REPLY_TO} = require('../chainKit');
  const base = await connectRequest();
  const appEncryption = new AppEncryptionRequestDetails({requestID: base.requestID, encryptResponseToAddress: REPLY_TO});
  appEncryption.flags = appEncryption.calcFlags().or(AppEncryptionRequestDetails.FLAG_RETURN_ESK);
  const request = await connectRequest({requestID: base.requestID.toIAddress(), appEncryption});
  const {tree} = await openReady(request);
  expect(props(tree, 'connect-channel')).toMatchObject({word: 'High risk', value: expect.stringContaining('spend funds')});
  await press(tree, 'connect-channel');
  expect(textOf(tree)).toContain('The key that spends.');
  await closeSheets();
  const sheet = await connect(request);
  await press(sheet.tree, 'connect-notify');
  await until(() => done(sheet.tree).title === 'App connected');
  const answer = await readConnectAnswer(world.posts[0].body, request, PENNY);
  expect(answer).toMatchObject({valid: true, encrypted: true, outcome: 'success'});
  expect(answer.details).toHaveLength(2);
});

it('sets up shared storage: the app cannot start before each role has an ID, and the answer names the storage', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [PENNY, STORE]}));
  const request = await connectRequest({requiresSharedStorage: true, recipientConstraints: undefined});
  const {tree} = await openSheet(hexOf(request));
  await until(() => button(tree)?.label === 'Choose an ID');
  await press(tree, 'request-confirm');
  await press(tree, `connect-ids-${PENNY.iAddress}`);
  await until(() => button(tree)?.label === 'Choose storage');
  expect(props(tree, 'connect-storage')).toMatchObject({word: 'Choose', value: expect.stringContaining('spend funds sent to it')});
  await press(tree, 'request-confirm');
  await press(tree, 'connect-role-0-storageIdentity');
  await press(tree, `connect-role-choices-${STORE.iAddress}`);
  // Back on the first page.
  const back = tree.root.findAll(n => typeof n.props.onBack === 'function')[0];
  await act(async () => back.props.onBack());
  await ready(tree);
  expect(props(tree, 'connect-storage').sub).toBe(STORE.fqn);
  await press(tree, 'request-confirm');
  await until(() => done(tree));
  expect(chain.sent).toHaveLength(1);
  mine();
  await press(tree, 'connect-check');
  await until(() => done(tree).title === 'Connected');
  await press(tree, 'connect-notify');
  await until(() => done(tree).title === 'App connected');
  expect(await readConnectAnswer(world.posts[0].body, request, PENNY)).toMatchObject({valid: true, storage: [STORE.iAddress]});
});

it('copies the answer when the request gives no address', async () => {
  const copy = jest.spyOn(Clipboard, 'setString').mockImplementation(() => {});
  const request = await connectRequest({uri: null});
  const {tree} = await connect(request);
  expect(props(tree, 'connect-notify').label).toBe('Copy answer');
  await press(tree, 'connect-notify');
  await until(() => done(tree).title === 'Answer copied');
  expect(world.posts).toHaveLength(0);
  expect((await readConnectAnswer(Buffer.from(copy.mock.calls[0][0], 'hex'), request, PENNY)).valid).toBe(true);
});

it('sends nothing when the profile changes while the fee shows', async () => {
  const {tree} = await openReady(await connectRequest());
  const {patchAuth} = require('../testKit');
  await act(async () => patchAuth({sessionEpoch: 2}));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('The profile changed. Nothing was sent.');
  expect(chain.sent).toHaveLength(0);
});

it('refuses a request whose signature does not hold, before anything of it is saved', async () => {
  const request = await connectRequest();
  request.signature.signatureAsVch[40] ^= 1; // eslint-disable-line no-bitwise
  const {tree} = await openSheet(hexOf(request));
  expect(problemIn(tree).title).toBe('Do not trust this request');
  expect(jobOf()).toBeUndefined();
});

it('is one step, and is never kept by the sheet: it can hold a gift', async () => {
  const request = await connectRequest();
  expect(planOf(request)).toMatchObject({kind: 'steps', steps: [{type: {id: 'connectApp'}, index: 1}]});
  const {GENERIC_REQUEST_DEEPLINK_VDXF_KEY} = require('verus-typescript-primitives');
  expect(routeForDeeplink({id: GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid, data: hexOf(request)})).toMatchObject({route: 'RedesignRequest'});
  requests.rememberRequest(hexOf(request), {title: 'x', kind: 'connectApp'});
  expect(requests.openRequests()).toEqual([]);
});

it('sends nothing for a sheet that the user closed while its approval was on the way', async () => {
  const {tree, leave} = await openReady(await connectRequest());
  const slow = require('../../../utils/appAuthorization/plan');
  const plan = slow.prepareAuthorizationPlan;
  let go;
  jest.spyOn(slow, 'prepareAuthorizationPlan').mockImplementation(async (...args) => {
    await new Promise(resolve => (go = resolve));
    return plan(...args);
  });
  await press(tree, 'request-confirm');
  await until(() => go);
  // The state of a sheet that took too long: closing is allowed again. It is still mounted here.
  tree.root.findAll(n => typeof n.props.flow?.leave === 'function')[0].props.flow.leave();
  await leave();
  await act(async () => go());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 500)); });
  expect(chain.sent).toHaveLength(0);
});

it('sends no answer and no keys to an app that the user disconnected before the answer went out', async () => {
  const {tree} = await connect(await connectRequest());
  await disconnect(PENNY);
  await press(tree, 'connect-notify');
  await until(() => done(tree).body.includes('This connection is gone'));
  expect(world.posts).toHaveLength(0);
});

it('agrees only to the payment that the page showed', () => {
  const shown = {systemID: 'net', identityID: 'user', payer: 'a', fees: [{currency: 'net', atomic: '10000'}]};
  expect(coveredBy({...shown}, shown)).toBe(true);
  expect(coveredBy({...shown, fees: [{currency: 'net', atomic: '9000'}]}, shown)).toBe(true);
  for (const other of [
    {fees: [{currency: 'net', atomic: '10001'}]},
    {fees: [{currency: 'other', atomic: '1'}]},
    {payer: 'b'},
    {systemID: 'net2'},
    {identityID: 'user2'},
    {paidFromGift: true},
    {giftAllocation: {reserve: {identityID: 'x'}}},
  ]) expect(coveredBy({...shown, ...other}, shown)).toBe(false);
  expect(coveredBy(shown, null)).toBe(false);
});
