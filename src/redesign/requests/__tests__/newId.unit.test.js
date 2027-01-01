// An ID that the requester makes for the user: from the sign-in with an offer to the signed order, the Home
// row, the chain, the link, and the sign-in with the new ID, also after an app restart. Real: the request
// and response classes, every check, the signing library, the link of the ID. Faked: the RPC server, the
// requester's server, the keys and the profile's files (testKit.js).
import React from 'react';
import {Provider} from 'react-redux';
import {act, create} from 'react-test-renderer';
import {
  CompactIAddressObject,
  LOGIN_CONSENT_PROVISIONING_ERROR_KEY_NAMETAKEN,
  LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED,
  LOGIN_CONSENT_PROVISIONING_RESULT_STATE_PENDINGAPPROVAL,
  ProvisionIdentityDetails,
  ProvisionIdentityDetailsOrdinalVDXFObject,
  RecipientConstraint,
  RequestURI,
  toIAddress,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
let mockService;
jest.mock('../../../utils/auth/authBox', () => ({...require('../testKit').mockAuthBox, requestServiceStoredData: async () => mockService}));
jest.mock('../../../actions/actions/services/dispatchers/services', () => ({
  modifyServiceStoredDataForUser: async change => {
    mockService = JSON.parse(JSON.stringify(change(mockService)));
    return mockService;
  },
}));
// The real checker with a short wait after typing.
jest.mock('../../credentials/freeIdCheck', () => {
  const real = jest.requireActual('../../credentials/freeIdCheck');
  return {...real, createIdChecker: options => real.createIdChecker({delay: 10, ...options})};
});
// The chain timers of the wallet (they would keep the test running).
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({clearChainLifecycle: jest.fn(), refreshActiveChainLifecycles: jest.fn()}));
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../credentials/ValuIdHex', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useFocusEffect: fn => require('react').useEffect(fn, [fn]),
}));

import {ALICE, APP, closeSheets, find, HEIGHT, hexOf, identityResult, KEYS, mockStore, openSheet as open, PARENT, patchAuth, press, problemIn, readAnswer, resetWorld, RPC_URL, signedRequest, signInDetail, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {checkNewIds, dismissNewId, UNCONFIRMED_LIMIT_MS} from '../newId/watch';
import {changeNewIds, forgetNewIds, loadNewIds, NEW_IDS_TYPE} from '../newId/store';
import {NewIdRows, useNewIdRows} from '../newId/HomeRows';
import {planOf} from '../registry';

const WEBHOOK = 'https://kaffee.example/new-id';
const childOf = (parent, name, key = KEYS.user) => ({name, fqn: `${name}.${parent.fqn}`, iAddress: toIAddress(`${name}.${parent.fqn.slice(0, -1)}`, 'VRSCTEST'), key, parent: parent.iAddress});
const DORA = childOf(PARENT, 'dora');

const offer = (extra = {}) =>
  new ProvisionIdentityDetailsOrdinalVDXFObject({
    data: new ProvisionIdentityDetails({
      uri: RequestURI.fromUriString(WEBHOOK),
      systemID: CompactIAddressObject.fromAddress(TESTNET),
      parentID: CompactIAddressObject.fromAddress(PARENT.iAddress),
      ...extra,
    }),
  });
const requestID = CompactIAddressObject.fromFQN('order-1@', 'VRSCTEST');
const inClub = [[RecipientConstraint.REQUIRED_PARENT, PARENT.iAddress]];
const withOffer = ({constraints = inClub, expires, extra, ...rest} = {}) =>
  signedRequest({requestID, details: [signInDetail({constraints, ...(expires ? {expires} : null)}), offer(extra)], ...rest});

// The requester's server: a signed answer to the order.
async function answerOf(order, {state = LOGIN_CONSENT_PROVISIONING_RESULT_STATE_PENDINGAPPROVAL.vdxfid, signer = APP, result = {}, id = DORA} = {}) {
  const {primitives, VerusIdInterface} = require('verusid-ts-client');
  const response = new primitives.LoginConsentProvisioningResponse({
    system_id: TESTNET,
    signing_id: signer.iAddress,
    decision: new primitives.LoginConsentProvisioningDecision({
      decision_id: order.challenge.challenge_id,
      created_at: Math.floor(Date.now() / 1000),
      request: order,
      result: new primitives.LoginConsentProvisioningResult({state, identity_address: id.iAddress, fully_qualified_name: id.fqn, system_id: TESTNET, ...result}),
    }),
  });
  await new VerusIdInterface(TESTNET, RPC_URL).signVerusIdProvisioningResponse(response, signer.key.toWIF(), identityResult(signer), HEIGHT);
  return response.toJson();
}

const scope = () => ({sessionScoped: true, accountHash: 'A', sessionEpoch: 1});
const kept = () => (world.file.A?.[NEW_IDS_TYPE] ? JSON.parse(world.file.A[NEW_IDS_TYPE]).ids : []);
const orders = () => world.posts.filter(p => p.url === WEBHOOK);
let unbind;
const bind = async () => {
  unbind?.();
  const s = {accountHash: 'A', sessionEpoch: 1, getState: mockStore.getState};
  unbind = requests.bindKeptRequests(s);
  await requests.startKeptLoad(s);
};
// The app starts again: the memory is gone, the files stay.
const restart = async () => {
  await closeSheets();
  requests.clearRequests();
  forgetNewIds();
  await bind();
};
beforeEach(async () => {
  requests.clearRequests();
  forgetNewIds();
  resetWorld();
  mockService = {linked_ids: {}};
  world.onPost = async (n, {url, body}) => (url === WEBHOOK ? answerOf(body) : undefined);
  await bind();
});
afterEach(async () => {
  await closeSheets();
  unbind();
  unbind = null;
});

const type = async (tree, text) => {
  await act(async () => find(tree, 'new-id-name').props.onChangeText(text));
  await until(() => !['Checking…'].includes(find(tree, 'new-id-name-message')?.props.children));
};
const messageOf = tree => find(tree, 'new-id-name-message').props.children;
const openForm = async hex => {
  const sheet = await open(hex);
  await until(() => find(sheet.tree, 'new-id-name') || find(sheet.tree, 'new-id-fixed') || find(sheet.tree, 'new-id-problem') || find(sheet.tree, 'new-id-way'));
  return sheet;
};
const askFor = async (tree, name) => {
  await type(tree, name);
  await press(tree, 'new-id-request');
};
const row = async (navigation = {navigate: jest.fn()}) => {
  const Home = () => <NewIdRows rows={useNewIdRows()} navigation={navigation} />;
  let tree;
  await act(async () => { tree = create(<Provider store={mockStore}><Home /></Provider>); });
  await act(async () => { await checkNewIds({getState: mockStore.getState}); });
  return {tree, navigation, close: () => act(async () => tree.unmount())};
};

it('no ID: a name with a live check, one order that is signed right, and a row on Home', async () => {
  const request = await withOffer();
  const hex = hexOf(request);
  const {tree, navigation} = await openForm(hex);
  const page = textOf(tree);
  for (const words of ['Request: Sign in', 'This profile has no VerusID. ', ' can make one for you.', 'Choose a name', '.club.VRSCTEST@', 'Everyone can see this name.', 'Ready in about 5 minutes', 'Home shows when you can sign in', 'Sent to kaffee.example']) expect(page).toContain(words);
  expect(page).not.toMatch(/pays|free of charge/i);
  expect(find(tree, 'new-id-request').props).toMatchObject({label: 'Request this ID', disabled: true});
  await type(tree, 'dora');
  expect(messageOf(tree)).toBe('This name is free.');
  expect(orders()).toHaveLength(0);

  await act(async () => {
    find(tree, 'new-id-request').props.onPress();
    find(tree, 'new-id-request').props.onPress(); // a double tap
  });
  await until(() => find(tree, 'request-done'));
  expect(orders()).toHaveLength(1);
  // The order of the old screens: the profile's address, the request's own ID, the name and its parent.
  const {primitives, VerusIdInterface} = require('verusid-ts-client');
  const order = new primitives.LoginConsentProvisioningRequest(orders()[0].body);
  expect(order).toMatchObject({signing_address: KEYS.user.getAddress(), challenge: {challenge_id: requestID.toIAddress(), name: 'dora', system_id: TESTNET, parent: PARENT.iAddress}});
  expect(await VerusIdInterface.verifyVerusIdProvisioningRequest(order, KEYS.user.getAddress())).toBe(true);
  expect(find(tree, 'request-done').props).toMatchObject({title: 'Your ID is on its way'});
  expect(find(tree, 'request-done').props.body).toContain('dora.club.VRSCTEST@ takes about 5 minutes.');
  await press(tree, 'request-done-button');
  expect(navigation.goBack).toHaveBeenCalledTimes(1);

  // Kept: for the new Home, and as the old screens keep a pending ID.
  expect(kept()).toMatchObject([{iAddress: DORA.iAddress, network: 'VRSCTEST', fqn: 'dora.club.VRSCTEST@', status: 'pending', hex}]);
  expect(mockService.pending_ids.VRSCTEST[DORA.iAddress]).toMatchObject({fqn: DORA.fqn, signingId: APP.iAddress});
  // No key and no signature of the order in the file.
  expect(JSON.stringify(world.file)).not.toContain(KEYS.user.toWIF());
  // The sign-in stays open.
  expect(requests.openRequests()).toMatchObject([{hex, kind: 'signIn'}]);
});

it('keeps no bytes of a request that also holds a key that spends', async () => {
  const {SpendableKeyDetails, SpendableKeyDetailsOrdinalVDXFObject} = require('verus-typescript-primitives');
  const secret = new SpendableKeyDetailsOrdinalVDXFObject({data: new SpendableKeyDetails()});
  const {holdsSecret} = require('../registry');
  const {prunedIds} = require('../newId/store');
  const hex = hexOf(await signedRequest({requestID, details: [signInDetail({constraints: inClub}), offer(), secret]}));
  expect(holdsSecret({hex})).toBe(true);
  const {tree} = await openForm(hex);
  await askFor(tree, 'dora');
  await until(() => find(tree, 'request-done'));
  expect(kept()).toMatchObject([{iAddress: DORA.iAddress, status: 'pending', hex: null}]);
  expect(JSON.stringify(world.file)).not.toContain(hex);
  // One that an earlier version kept is not read back.
  expect(prunedIds({ids: [{...kept()[0], hex}]})[0].hex).toBeNull();
  expect(prunedIds({ids: [{...kept()[0], hex: hexOf(await withOffer())}]})[0].hex).not.toBeNull();
});

it('goes on after an app restart: on its way, ready, and the sign-in with the new ID', async () => {
  const hex = hexOf(await withOffer());
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  await restart();

  let home = await row();
  expect(textOf(home.tree)).toContain('Making your ID');
  expect(textOf(home.tree)).toContain('dora.club.VRSCTEST@');
  expect(textOf(home.tree)).not.toContain('Valu ID');
  await press(home.tree, 'home-new-id-row');
  expect(find(home.tree, 'home-new-id-sheet').props.body).toContain('It usually takes about 5 minutes.');
  await home.close();
  // The request opened again: no second order.
  const again = await openForm(hex);
  expect(textOf(again.tree)).toContain('On its way');
  expect(find(again.tree, 'new-id-request')).toBeUndefined();
  expect(find(again.tree, 'new-id-close')).toBeTruthy();
  await restart();

  world.chain = [DORA];
  home = await row();
  await until(() => kept()[0]?.status === 'ready');
  expect(mockService.linked_ids.VRSCTEST).toEqual({[DORA.iAddress]: 'dora.club.VRSCTEST@'});
  expect(mockService.pending_ids.VRSCTEST).toEqual({});
  expect(textOf(home.tree)).toContain('Your ID is ready');
  expect(textOf(home.tree)).toMatch(/Sign in to .*kaffee.* as dora\.club\.VRSCTEST@/);
  await press(home.tree, 'home-new-id-row');
  const [route, params] = home.navigation.navigate.mock.calls[0];
  expect(route).toBe('RedesignRequest');
  expect(params).toEqual({requestHex: hex, signWith: `VRSCTEST:${DORA.iAddress}`});

  const {tree} = await open(hex, params);
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain('Sign in as dora.club.VRSCTEST@');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
  const answers = world.posts.filter(p => p.url === 'https://kaffee.example/answer');
  expect(answers).toHaveLength(1);
  expect(await readAnswer(answers[0].body)).toMatchObject({valid: true, signer: DORA.iAddress});
  expect(orders()).toHaveLength(1);
  // The row has done its work.
  await act(async () => {});
  expect(find(home.tree, 'home-new-id-row')).toBeUndefined();
  await home.close();
});

it('says that a name is taken, cannot be used, or was not checked', async () => {
  world.chain = [DORA];
  const {tree} = await openForm(hexOf(await withOffer()));
  await type(tree, 'dora');
  expect(messageOf(tree)).toBe('This name is taken. Try another one.');
  expect(find(tree, 'new-id-request').props.disabled).toBe(true);
  for (const bad of ['a.b', 'a@', 'a/b']) {
    await type(tree, bad);
    expect(messageOf(tree)).toContain('A name cannot have these');
    expect(find(tree, 'new-id-request').props.disabled).toBe(true);
  }
  world.offline = true;
  await type(tree, 'nora');
  expect(messageOf(tree)).toContain('could not check this name');
  expect(find(tree, 'new-id-check').props.label).toBe('Check again');
  world.offline = false;
  await press(tree, 'new-id-check');
  await until(() => messageOf(tree) === 'This name is free.');
  expect(orders()).toHaveLength(0);
});

it('a name that was taken between the check and the tap is not asked for', async () => {
  const {tree} = await openForm(hexOf(await withOffer()));
  await type(tree, 'dora');
  world.chain = [DORA];
  await press(tree, 'new-id-request');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('This name is taken. Try another one.');
  expect(orders()).toHaveLength(0);
  expect(kept()).toEqual([]);
});

it.each([
  ['a name', {identityID: CompactIAddressObject.fromFQN('dora.club@', 'VRSCTEST')}, []],
  ['an ID that is on the chain already', {identityID: CompactIAddressObject.fromAddress(DORA.iAddress)}, [{...DORA, key: KEYS.app}]],
])('uses the fixed ID of the request: %s', async (what, extra, chain) => {
  world.chain = chain;
  const {tree} = await openForm(hexOf(await withOffer({extra})));
  await until(() => !find(tree, 'new-id-request').props.disabled);
  expect(find(tree, 'new-id-name')).toBeUndefined();
  expect(textOf(tree)).toContain('dora.club.VRSCTEST@');
  expect(textOf(tree)).toContain('chose this name.');
  await press(tree, 'new-id-request');
  await until(() => find(tree, 'request-done'));
  expect(orders()[0].body.challenge.name).toBe('dora');
  // On the chain, but not this profile's yet: not ready.
  await act(async () => { await checkNewIds({getState: mockStore.getState}); });
  expect(kept()).toMatchObject([{iAddress: DORA.iAddress, status: 'pending'}]);
});

it('a fixed address with no name on the chain takes only the name that belongs to it', async () => {
  const {tree} = await openForm(hexOf(await withOffer({extra: {identityID: CompactIAddressObject.fromAddress(DORA.iAddress)}})));
  await type(tree, 'nora');
  expect(messageOf(tree)).toBe('The requester asks for another name.');
  await type(tree, 'dora');
  expect(messageOf(tree)).toBe('This name is free.');
});

it('with an ID that fits, the sign-in page is first and "Request a new ID" is a choice', async () => {
  mockService = {linked_ids: {VRSCTEST: {[ALICE.iAddress]: ALICE.fqn}}};
  const hex = hexOf(await withOffer({constraints: null}));
  const {tree} = await open(hex);
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
  expect(find(tree, 'new-id-request')).toBeUndefined();
  await press(tree, 'request-id');
  await press(tree, 'request-id-new');
  await until(() => find(tree, 'new-id-name'));
  // The pill says who makes it: no line under the heading.
  expect(find(tree, 'request-summary')).toBeUndefined();
  // Back to the ID that is there.
  await press(tree, 'request-id');
  await press(tree, `request-id-VRSCTEST-${ALICE.iAddress}`);
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
  await press(tree, 'request-id');
  await press(tree, 'request-id-new');
  await until(() => find(tree, 'new-id-name'));
  await askFor(tree, 'dora');
  await until(() => find(tree, 'request-done'));
  await closeSheets();
  // Still the sign-in page first; the new ID is no choice twice.
  const later = (await open(hex)).tree;
  expect(find(later, 'request-confirm').props.label).toBe('Sign in');
  await press(later, 'request-id');
  await until(() => textOf(later).includes('is on its way. Home shows when it is ready.'));
  expect(find(later, 'request-id-new')).toBeUndefined();
});

it('an unclear answer never leads to a second order for the same ID, and ends as "not made"', async () => {
  world.onPost = () => { throw Object.assign(new Error('Request failed with status code 502'), {response: {status: 502}}); };
  const hex = hexOf(await withOffer());
  const {tree} = await openForm(hex);
  await askFor(tree, 'dora');
  await until(() => find(tree, 'request-done'));
  expect(find(tree, 'request-done').props.title).toBe('ID requested');
  expect(kept()).toMatchObject([{status: 'asked'}]);
  await restart();
  expect(find((await openForm(hex)).tree, 'new-id-way')).toBeTruthy();
  // Another request of the same requester for the same ID.
  const other = hexOf(await withOffer({requestID: CompactIAddressObject.fromFQN('order-2@', 'VRSCTEST')}));
  const second = (await openForm(other)).tree;
  await askFor(second, 'dora');
  await until(() => find(second, 'request-error'));
  expect(textOf(second)).toContain('You asked for dora.club.VRSCTEST@ already.');
  expect(orders()).toHaveLength(1);
  // The chain does not have it: after the limit the row says so, and still nobody asks for it again.
  await checkNewIds({getState: mockStore.getState, now: () => Date.now() + UNCONFIRMED_LIMIT_MS - 60000});
  expect(kept()[0].status).toBe('asked');
  await checkNewIds({getState: mockStore.getState, now: () => Date.now() + UNCONFIRMED_LIMIT_MS + 60000});
  expect(kept()[0]).toMatchObject({status: 'failed', reason: 'unsure'});
  const home = await row();
  expect(textOf(home.tree)).toContain('Your ID is not there');
  await press(home.tree, 'home-new-id-row');
  expect(find(home.tree, 'home-new-id-sheet-button').props.label).toBe('Done');
  await press(home.tree, 'home-new-id-sheet-button');
  await until(() => !find(home.tree, 'home-new-id-row'));
  await closeSheets();
  expect(find((await openForm(hex)).tree, 'new-id-way')).toBeTruthy();
  expect(orders()).toHaveLength(1);
  // It comes after all.
  world.chain = [DORA];
  await act(async () => { await checkNewIds({getState: mockStore.getState}); });
  expect(kept()[0]).toMatchObject({status: 'ready', hidden: false});
  await home.close();
});

it('an answer that does not verify, or is about another ID, is not believed', async () => {
  const wrong = [
    order => answerOf(order, {signer: {...APP, key: KEYS.user}}),
    order => answerOf(order, {signer: ALICE}),
    order => answerOf(order, {id: childOf(PARENT, 'eve')}),
  ];
  for (const [i, make] of wrong.entries()) {
    world.onPost = async (n, {body}) => make(body);
    const id = CompactIAddressObject.fromFQN(`order-w${i}@`, 'VRSCTEST');
    const {tree} = await openForm(hexOf(await withOffer({requestID: id})));
    await askFor(tree, `dora${i}`);
    await until(() => find(tree, 'request-done'));
    expect(find(tree, 'request-done').props.title).toBe('ID requested');
    expect(kept()[0].status).toBe('asked');
    expect(mockService.pending_ids).toBeUndefined();
    await closeSheets();
  }
});

it('a signed "no" and a refused order leave nothing behind, and the user may try again', async () => {
  const failed = LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED.vdxfid;
  const answers = [
    [order => answerOf(order, {state: failed, result: {error_key: LOGIN_CONSENT_PROVISIONING_ERROR_KEY_NAMETAKEN.vdxfid, error_desc: 'secret server words'}}), 'This name is taken.'],
    [order => answerOf(order, {state: failed, result: {error_desc: 'secret server words'}}), 'could not make this ID. Try another name'],
    [() => { throw Object.assign(new Error('400'), {response: {status: 400}}); }, 'did not take the request.'],
  ];
  const {tree} = await openForm(hexOf(await withOffer()));
  for (const [make, words] of answers) {
    world.onPost = async (n, {body}) => make(body);
    await askFor(tree, 'dora');
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain(words);
    expect(textOf(tree)).not.toContain('secret server words');
    expect(kept()).toEqual([]);
    await type(tree, 'x');
    expect(find(tree, 'request-error')).toBeUndefined();
  }
  expect(orders()).toHaveLength(3);
  // A signed "no" to another order (an earlier one) says nothing about this one.
  world.onPost = async (n, {body}) => answerOf({...JSON.parse(JSON.stringify(body)), challenge: {...body.challenge, name: 'eve'}}, {state: failed});
  await askFor(tree, 'dora');
  await until(() => find(tree, 'request-done'));
  expect(kept()).toMatchObject([{status: 'asked'}]);
});

it('does not ask for an ID that was asked for on the old screens, or as the free Valu ID', async () => {
  const {NOTIFICATION_TYPE_VERUSID_PENDING} = require('../../../utils/constants/services');
  mockService.pending_ids = {VRSCTEST: {[DORA.iAddress]: {status: NOTIFICATION_TYPE_VERUSID_PENDING, fqn: DORA.fqn}}};
  const {tree} = await openForm(hexOf(await withOffer()));
  await askFor(tree, 'dora');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('You asked for dora.club.VRSCTEST@ already.');
  // The list says "failed", and nobody checked for which order.
  mockService.pending_ids.VRSCTEST[DORA.iAddress].status = require('../../../utils/constants/services').NOTIFICATION_TYPE_VERUSID_FAILED;
  await press(tree, 'new-id-request');
  await until(() => find(tree, 'request-error'));
  expect(orders()).toHaveLength(0);
  mockService.pending_ids = {};
  const look = require('../../state/profileLook');
  const free = jest.spyOn(look, 'readValuIdStrict').mockResolvedValue({identityAddress: DORA.iAddress, status: 'claiming'});
  await press(tree, 'new-id-request');
  await until(() => find(tree, 'request-error'));
  expect(orders()).toHaveLength(0);
  expect(kept()).toEqual([]);
  free.mockRestore();
});

it('an ID that somebody else can also sign with is not linked, and the row says why', async () => {
  const hex = hexOf(await withOffer());
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  world.chain = [{...DORA, also: KEYS.app}];
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0]).toMatchObject({status: 'failed', reason: 'shared'});
  expect(mockService.linked_ids).toEqual({});
  // The old screens cannot link it either.
  expect(mockService.pending_ids.VRSCTEST).toEqual({});
  // The poller wrote it back: it goes again.
  mockService.pending_ids.VRSCTEST[DORA.iAddress] = {status: 'x', notificationUid: kept()[0].uid};
  await checkNewIds({getState: mockStore.getState});
  expect(mockService.pending_ids.VRSCTEST).toEqual({});
  // The old list on the screen is refreshed at each check, also with nothing left to remove.
  world.actions = [];
  await checkNewIds({getState: mockStore.getState});
  expect(world.actions.some(x => x.type === 'SET_PENDING_VERUSIDS')).toBe(true);
  const home = await row();
  expect(textOf(home.tree)).toContain('Your ID is not only yours');
  await home.close();
});

it('an old "failed" of the same ID says nothing about a new order with no answer', async () => {
  const {NOTIFICATION_TYPE_VERUSID_FAILED} = require('../../../utils/constants/services');
  world.onPost = () => { throw Object.assign(new Error('502'), {response: {status: 502}}); };
  await askFor((await openForm(hexOf(await withOffer()))).tree, 'dora');
  await until(() => kept()[0]?.status === 'asked');
  // The poller writes the entry of the earlier order back.
  mockService.pending_ids = {VRSCTEST: {[DORA.iAddress]: {status: NOTIFICATION_TYPE_VERUSID_FAILED, fqn: DORA.fqn, notificationUid: 7, createdAt: Math.floor(Date.now() / 1000) + 1200}}};
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0].status).toBe('asked');
  await checkNewIds({getState: mockStore.getState, now: () => Date.now() + 2 * UNCONFIRMED_LIMIT_MS});
  const {prunedIds} = require('../newId/store');
  // No clear answer: still not asked for again after months.
  expect(prunedIds({ids: kept()}, Date.now() + 90 * 24 * 60 * 60 * 1000)).toMatchObject([{reason: 'unsure'}]);
});

it('a request that is signed again is the same request, also after the row was closed', async () => {
  await askFor((await openForm(hexOf(await withOffer()))).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  world.chain = [DORA];
  await checkNewIds({getState: mockStore.getState});
  await dismissNewId(kept()[0], mockStore.getState);
  expect(kept()).toMatchObject([{status: 'ready', hidden: true}]);
  const {tree} = await open(hexOf(await withOffer({constraints: null, uri: 'https://kaffee.example/second'})));
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
  expect(find(tree, 'request-id').props.onPress).toBeUndefined();
});

it('a network that never answers does not hold the sheet, and sends nothing', async () => {
  const {tree, navigation} = await openForm(hexOf(await withOffer()));
  await type(tree, 'dora');
  world.rpcHold = () => new Promise(() => {});
  jest.useFakeTimers();
  await press(tree, 'new-id-request');
  await act(async () => { await jest.advanceTimersByTimeAsync(requests.CHECK_TIME_LIMIT_MS + 100); });
  jest.useRealTimers();
  await until(() => find(tree, 'request-error'));
  expect(orders()).toHaveLength(0);
  world.rpcHold = null;
  await act(async () => find(tree, 'request-sheet').props.onClose());
  expect(navigation.goBack).toHaveBeenCalled();
});

it('sends nothing when the file cannot be written, the profile changed, or the request expired', async () => {
  const soon = Math.floor(Date.now() / 1000) + 600;
  const {tree} = await openForm(hexOf(await withOffer({expires: soon})));
  expect(textOf(tree)).not.toContain('expires');
  await type(tree, 'dora');
  world.fileFails = true;
  await press(tree, 'new-id-request');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('asked for nothing');
  world.fileFails = false;
  // The write to the file takes the request past its end.
  let clock;
  world.onFile = () => { clock = clock ?? jest.spyOn(Date, 'now').mockReturnValue((soon + 1) * 1000); };
  await press(tree, 'new-id-request');
  await until(() => textOf(tree).includes('The request expired. Nothing was sent.'));
  clock.mockRestore();
  world.onFile = null;
  expect(kept()).toEqual([]);
  await act(async () => patchAuth({sessionEpoch: 2}));
  expect(orders()).toHaveLength(0);
});

it('a requester that says "failed" later: the row says so', async () => {
  const hex = hexOf(await withOffer());
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  const {NOTIFICATION_TYPE_VERUSID_FAILED} = require('../../../utils/constants/services');
  Object.assign(mockService.pending_ids.VRSCTEST[DORA.iAddress], {status: NOTIFICATION_TYPE_VERUSID_FAILED, infoUri: 'https://kaffee.example/info'});
  const order = JSON.parse(JSON.stringify(orders()[0].body));
  const no = {state: LOGIN_CONSENT_PROVISIONING_RESULT_STATE_FAILED.vdxfid};
  // The signed "no" is about an earlier order of the same ID: this one may still come.
  world.onGet = () => answerOf({...order, challenge: {...order.challenge, created_at: order.challenge.created_at - 60}}, no);
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0].status).toBe('pending');
  world.onGet = () => answerOf(order, no);
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0]).toMatchObject({status: 'failed', reason: 'refused'});
  // The user may ask again with the same request. That one is refused at once: the first "no" still counts.
  await closeSheets();
  const retry = (await openForm(hex)).tree;
  const yes = world.onPost;
  world.onPost = async (n, {body}) => answerOf(body, no);
  await askFor(retry, 'dora');
  await until(() => find(retry, 'request-error'));
  expect(kept()).toMatchObject([{status: 'failed', reason: 'refused'}]);
  // Another order (from the old screens) took the place of the entry: not again.
  const uid = mockService.pending_ids.VRSCTEST[DORA.iAddress].notificationUid;
  mockService.pending_ids.VRSCTEST[DORA.iAddress].notificationUid = uid + 1;
  await press(retry, 'new-id-request');
  await until(() => textOf(retry).includes('already. Home shows when it is ready.'));
  mockService.pending_ids.VRSCTEST[DORA.iAddress].notificationUid = uid;
  world.onPost = yes;
  await askFor(retry, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  expect(orders()).toHaveLength(3);
  // The chain has it after all.
  world.chain = [DORA];
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0].status).toBe('ready');
});

it('a confirmed order whose own record says "asked" does not end by time', async () => {
  const hex = hexOf(await withOffer());
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  await changeNewIds(scope(), mockStore.getState, ids => ids.map(r => ({...r, status: 'asked'})));
  await checkNewIds({getState: mockStore.getState, now: () => Date.now() + 2 * UNCONFIRMED_LIMIT_MS});
  expect(kept()[0].status).toBe('asked');
  // Once it is there, the request offers no second one.
  world.chain = [DORA];
  await checkNewIds({getState: mockStore.getState});
  await closeSheets();
  const {tree} = await open(hex);
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
  expect(find(tree, 'request-id').props.onPress).toBeUndefined();
});

it('ready after the sign-in expired: the row says it and offers no sign-in', async () => {
  const hex = hexOf(await withOffer({expires: Math.floor(Date.now() / 1000) + 600}));
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  world.chain = [DORA];
  await checkNewIds({getState: mockStore.getState});
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 700000);
  const home = await row();
  await press(home.tree, 'home-new-id-row');
  expect(home.navigation.navigate).not.toHaveBeenCalled();
  expect(find(home.tree, 'home-new-id-sheet').props.body).toContain('The sign-in request has ended.');
  await press(home.tree, 'home-new-id-sheet-button');
  await until(() => !find(home.tree, 'home-new-id-row'));
  expect(kept()).toMatchObject([{status: 'ready', hidden: true}]);
  clock.mockRestore();
  await home.close();
});

it('no usable offer: the page for "no fitting ID" stays as it is', async () => {
  // No request ID (the order needs one), and an address with no HTTPS.
  const none = (await open(hexOf(await withOffer({requestID: undefined})))).tree;
  expect(problemIn(none).title).toBe('No ID for this request');
  const plain = (await openForm(hexOf(await withOffer({extra: {uri: RequestURI.fromUriString('http://kaffee.example/new-id')}})))).tree;
  expect(textOf(plain)).toContain('no HTTPS');
  expect(find(plain, 'new-id-request')).toBeUndefined();
});

it('an offer alone is no request', () => {
  expect(planOf({details: [offer()], hasDelegatorSystemID: () => false})).toEqual({kind: 'unsupported'});
  expect(planOf({details: [signInDetail(), offer()], hasDelegatorSystemID: () => false})).toMatchObject({kind: 'steps', steps: [{type: {id: 'signIn'}}]});
});

it('one record per ID and per request, whatever two sheets do at the same time', async () => {
  const {reserveNewId} = require('../newId/store');
  const base = {iAddress: DORA.iAddress, network: 'VRSCTEST', systemID: TESTNET, fqn: 'dora.club.VRSCTEST@', requester: 'k', ref: 'r1', hex: 'aa', link: null, only: false, at: Date.now()};
  const results = await Promise.allSettled([reserveNewId(scope(), mockStore.getState, base), reserveNewId(scope(), mockStore.getState, {...base, ref: 'r2'}), reserveNewId(scope(), mockStore.getState, {...base, iAddress: ALICE.iAddress})]);
  expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected', 'rejected']);
  expect(kept()).toHaveLength(1);
  // Another profile sees nothing of it.
  await expect(loadNewIds({...scope(), accountHash: 'B'}, mockStore.getState)).rejects.toMatchObject({code: 'SESSION_CHANGED'});
  await changeNewIds(scope(), mockStore.getState, () => []);
});

it('the free Valu ID of the profile is not touched', async () => {
  const look = require('../../state/profileLook');
  const write = jest.spyOn(look, 'writeValuId');
  const hex = hexOf(await withOffer());
  await askFor((await openForm(hex)).tree, 'dora');
  await until(() => kept()[0]?.status === 'pending');
  world.chain = [DORA];
  await checkNewIds({getState: mockStore.getState});
  expect(kept()[0].status).toBe('ready');
  expect(write).not.toHaveBeenCalled();
  expect((await look.readProfileLook('A'))?.valuId ?? null).toBeNull();
  write.mockRestore();
});

