// Sign in on the request sheet, from the link to the signed and delivered answer. Real: the request and
// response classes, every check, the signing library, the delivery. Faked: the RPC server, the
// requester's server, the keys and the profile's file (testKit.js).
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {
  AUTHENTICATION_RESPONSE_VDXF_KEY,
  CompactIAddressObject,
  GENERIC_REQUEST_DEEPLINK_VDXF_KEY,
  GenericRequest,
  GenericResponse,
  RecipientConstraint,
  ResponseURI,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  const ValuButton = require('../../components/ValuButton').default;
  return ({visible, title, body, children, buttons = [], testID}) =>
    visible ? (
      <View testID={testID} title={title} body={body}>
        {children}
        {buttons.map(b => (
          <ValuButton key={b.testID} {...b} />
        ))}
      </View>
    ) : null;
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, APP, BOB, hexOf, mockStore, PARENT, patchAuth, readAnswer, resetWorld, signedRequest, signInDetail, SUB, TESTNET, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {routeForDeeplink} from '../registry';
import {ProblemState} from '../parts';
import RequestSheet from '../RequestSheet';

const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];
// The page with a problem ({title, text}), or undefined.
const problemIn = tree => tree.root.findAllByType(ProblemState)[0]?.props;
const textOf = tree => JSON.stringify(tree.toJSON());
const wait = () => act(async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 5)); });
const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await wait();
  if (!check()) throw new Error('It did not happen.');
};
const press = (tree, id) => act(async () => { find(tree, id).props.onPress(); });
const trees = [];

async function open(hex, params = {}) {
  const listeners = {};
  const navigation = {goBack: jest.fn(), setOptions: jest.fn(), addListener: (name, fn) => { listeners[name] = fn; return () => {}; }};
  let tree;
  await act(async () => {
    tree = create(
      <Provider store={mockStore}>
        <RequestSheet navigation={navigation} route={{params: {requestHex: hex, ...params}}} />
      </Provider>,
    );
  });
  trees.push(tree);
  await until(() => !find(tree, 'request-loading'));
  return {tree, navigation, leave: () => act(async () => listeners.beforeRemove?.({}))};
}
let unbind;
beforeEach(() => {
  requests.clearRequests();
  const scope = resetWorld();
  unbind = requests.bindKeptRequests(scope);
});
afterEach(async () => {
  await act(async () => trees.splice(0).forEach(t => t.unmount()));
  unbind();
});

it('goes from the link to a signed answer at the requester, with one tap', async () => {
  const link = (await signedRequest()).toWalletDeeplinkUri();
  // The link as the deeplink saga parses it.
  const hex = hexOf(GenericRequest.fromWalletDeeplinkUri(link));
  expect(routeForDeeplink({id: GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid, data: hex})).toMatchObject({route: 'RedesignRequest', hex});
  const {tree, navigation} = await open(hex);
  const page = textOf(tree);
  for (const words of ['Signature valid', 'Request: Sign in', 'asks you to sign in with your VerusID.', 'Your ID and a signature', 'Sent to kaffee.example', 'Expires']) expect(page).toContain(words);
  expect(find(tree, 'request-id').props.accessibilityLabel).toBe(`Sign in as ${ALICE.fqn}, profile A`);
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
  expect(world.posts).toHaveLength(0);
  // Open on Home until it is answered.
  expect(requests.openRequests()).toMatchObject([{hex, kind: 'signIn', body: 'Asks you to sign in', route: 'RedesignRequest'}]);

  await act(async () => {
    find(tree, 'request-confirm').props.onPress();
    find(tree, 'request-confirm').props.onPress(); // a double tap
  });
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(1);
  expect(world.posts[0].url).toBe('https://kaffee.example/answer');
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect(valid).toBe(true);
  expect(signer).toBe(ALICE.iAddress);
  expect(response.signature.systemID.toIAddress()).toBe(TESTNET);
  expect(response.isTestnet()).toBe(true);
  expect(response.details).toHaveLength(1);
  expect(response.details[0].getIAddressKey()).toBe(AUTHENTICATION_RESPONSE_VDXF_KEY.vdxfid);
  const request = GenericRequest.fromWalletDeeplinkUri(link);
  expect(response.details[0].data.requestID.toIAddress()).toBe(request.details[0].data.requestID.toIAddress());
  expect(Buffer.from(response.requestHash).equals(request.getRawDataSha256())).toBe(true);
  // The result, the Activity row, and no open request any more.
  expect(find(tree, 'request-done').props).toMatchObject({title: 'You are signed in', body: `You signed in as ${ALICE.fqn} to:`});
  expect(requests.openRequests()).toEqual([]);
  expect(requests.sharedActivity()).toMatchObject([{line: `You signed in as ${ALICE.fqn}`}]);
  await press(tree, 'request-done-button');
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  // The same request again: no second answer.
  const again = await open(hex);
  expect(problemIn(again.tree).title).toBe('Already answered');
});

it('refuses a request with a signature that does not hold, in plain words', async () => {
  const request = await signedRequest();
  request.signature.signatureAsVch[40] ^= 1;
  const hex = hexOf(request);
  const {tree, leave} = await open(hex);
  expect(problemIn(tree).title).toBe('Do not trust this request');
  expect(textOf(tree)).toContain('Unknown requester');
  expect(textOf(tree)).toContain('Signature not valid');
  expect(find(tree, 'request-confirm')).toBeUndefined();
  await leave();
  expect(requests.openRequests()).toEqual([]);
  expect(world.posts).toHaveLength(0);
});

it('refuses a request with no signature, for another network, and over plain HTTP', async () => {
  const unsigned = new GenericRequest({details: [signInDetail()]});
  unsigned.setIsTestnet();
  expect(problemIn((await open(hexOf(unsigned))).tree).title).toBe('Do not trust this request');
  const hex = hexOf(await signedRequest());
  const account = mockStore.getState().authentication.activeAccount;
  patchAuth({activeAccount: {...account, testnetOverrides: {}}});
  const other = (await open(hex)).tree;
  expect(problemIn(other)).toMatchObject({title: 'Other network'});
  expect(problemIn(other).text).toContain('This request is for testnet. Open a testnet profile');
  patchAuth({activeAccount: account});
  const plain = hexOf(await signedRequest({uri: 'http://kaffee.example/answer'}));
  expect(problemIn((await open(plain)).tree).title).toBe('Address not safe');
});

it('says when a request has expired, also one that expires while the sheet is open', async () => {
  const past = hexOf(await signedRequest({details: [signInDetail({expires: Math.floor(Date.now() / 1000) - 5})]}));
  expect(problemIn((await open(past)).tree).title).toBe('Request expired');
  const soon = Math.floor(Date.now() / 1000) + 600;
  const {tree} = await open(hexOf(await signedRequest({details: [signInDetail({expires: soon})]})));
  const clock = jest.spyOn(Date, 'now').mockReturnValue((soon + 1) * 1000);
  await press(tree, 'request-confirm');
  clock.mockRestore();
  expect(problemIn(tree).title).toBe('Request expired');
  expect(world.posts).toHaveLength(0);
});

it('offers Try again when the network is not there, and goes on after it', async () => {
  const hex = hexOf(await signedRequest());
  world.offline = true;
  const {tree} = await open(hex);
  expect(problemIn(tree).title).toBe('No connection');
  world.offline = false;
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-confirm'));
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in');
});

it('lets the user choose when more than one ID fits, and signs with the chosen one', async () => {
  world.linked = [ALICE, BOB];
  const {tree} = await open(hexOf(await signedRequest()));
  await press(tree, 'request-id');
  expect(find(tree, 'request-ids')).toBeTruthy();
  await press(tree, `request-id-VRSCTEST-${BOB.iAddress}`);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
  const {valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, BOB.iAddress]);
});

it.each([
  ['a required ID', [[RecipientConstraint.REQUIRED_ID, BOB.iAddress]], BOB],
  ['a required parent', [[RecipientConstraint.REQUIRED_PARENT, PARENT.iAddress]], SUB],
  ['a required system', [[RecipientConstraint.REQUIRED_SYSTEM, TESTNET]], ALICE],
])('respects %s', async (name, constraints, expected) => {
  world.linked = [ALICE, BOB, SUB];
  const {tree} = await open(hexOf(await signedRequest({details: [signInDetail({constraints})]})));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
  expect((await readAnswer(world.posts[0].body)).signer).toBe(expected.iAddress);
});

it('has a page for a profile with no ID that fits, and keeps the request on Home', async () => {
  const hex = hexOf(await signedRequest({details: [signInDetail({constraints: [[RecipientConstraint.REQUIRED_PARENT, PARENT.iAddress]]})]}));
  const {tree, leave} = await open(hex);
  expect(problemIn(tree)).toMatchObject({title: 'No ID for this request', text: 'No ID in this profile may answer this request.'});
  expect(find(tree, 'request-needed-ids')).toBeTruthy();
  await until(() => textOf(tree).includes(PARENT.fqn.replace('.VRSCTEST', '')) || textOf(tree).includes(PARENT.fqn));
  await leave();
  expect(requests.openRequests()).toHaveLength(1);
  world.linked = [];
  expect(problemIn((await open(hexOf(await signedRequest()))).tree).text).toBe('This profile has no VerusID to answer with.');
});

it('shows a reply that was not delivered, and sends it again on Try again', async () => {
  world.onPost = n => { if (n === 1) throw Object.assign(new Error('Request failed with status code 500'), {response: {status: 500}}); };
  const hex = hexOf(await signedRequest());
  const {tree} = await open(hex);
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Answer not delivered');
  expect(requests.openRequests()).toHaveLength(1);
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(2);
  expect((await readAnswer(world.posts[1].body)).valid).toBe(true);
});

it('ends when the requester has an answer already (409)', async () => {
  world.onPost = () => { throw Object.assign(new Error('409'), {response: {status: 409}}); };
  const hex = hexOf(await signedRequest());
  const {tree} = await open(hex);
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Already answered');
  expect(requests.requestAnswered(hex)).toBe(true);
});

it('sends nothing when the profile changed or locked while the sheet was open', async () => {
  const {tree} = await open(hexOf(await signedRequest()));
  world.rpcHold = async body => { if (body.method === 'getinfo') patchAuth({sessionEpoch: 2}); };
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('The profile changed. Nothing was sent.');
  expect(world.posts).toHaveLength(0);
});

it('answers by redirect, and signs only when the request gives no address', async () => {
  const {Linking} = require('react-native');
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const first = await open(hexOf(await signedRequest({uri: 'https://kaffee.example/back?x=1', uriType: ResponseURI.TYPE_REDIRECT})));
  expect(textOf(first.tree)).toContain('Valu Wallet opens kaffee.example with it');
  await press(first.tree, 'request-confirm');
  await until(() => find(first.tree, 'request-done'));
  expect(openURL.mock.calls[0][0]).toMatch(/^https:\/\/kaffee\.example\/back\?x=1&/);
  expect(world.posts).toHaveLength(0);
  openURL.mockClear();
  const none = await open(hexOf(await signedRequest({uri: null})));
  expect(textOf(none.tree)).toContain('Valu Wallet only signs. Nothing is sent.');
  await press(none.tree, 'request-confirm');
  await until(() => find(none.tree, 'request-done'));
  expect(find(none.tree, 'request-done').props.title).toBe('Sign-in signed');
  expect(openURL).not.toHaveBeenCalled();
  openURL.mockRestore();
});

it('shows who asks one level down', async () => {
  const {tree} = await open(hexOf(await signedRequest()));
  await press(tree, 'request-requester');
  const page = textOf(tree);
  expect(page).toContain(APP.iAddress);
  expect(page).toContain('The answer goes to');
});

it('a sign-in code with no end and no number can be used again', async () => {
  const hex = hexOf(await signedRequest({details: [signInDetail({expires: null, requestID: null})]}));
  for (let i = 1; i <= 2; i++) {
    const {tree} = await open(hex);
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'request-done'));
    expect(world.posts).toHaveLength(i);
  }
});

// main has the flag only in the library: the old screen signs in and leaves the list out. So does this one,
// and it says so.
it('returnStorageIdentities: the answer has no storage list, and the page says so', () => {
  const signIn = require('../types/signIn').default;
  const detail = signInDetail({returnStorage: true});
  const request = new GenericRequest({details: [detail]});
  const view = signIn.read({request, detail, index: 0});
  expect(view.asksStorage).toBe(true);
  let tree;
  act(() => { tree = create(<signIn.Page view={view} requester={{name: 'Kaffee@'}} destination={{kind: 'post', host: 'kaffee.example'}} />); });
  trees.push(tree);
  expect(textOf(tree)).toContain('Valu Wallet does not send that list.');
  return signIn.answer({view}).then(({details}) => {
    expect(details[0].data.hasStorageIdentities()).toBe(false);
    const response = new GenericResponse({details});
    expect(() => response.toBuffer()).not.toThrow();
  });
});

it('takes the request ID of the envelope before the one of the detail, as the old screen', () => {
  const signIn = require('../types/signIn').default;
  const detail = signInDetail();
  const requestID = CompactIAddressObject.fromFQN('envelope@', 'VRSCTEST');
  expect(signIn.read({request: new GenericRequest({details: [detail], requestID}), detail}).requestID.toIAddress()).toBe(requestID.toIAddress());
});
