// Sign in on the request sheet, from the link to the signed and delivered answer. Real: the request and
// response classes, every check, the signing library, the delivery. Faked: the RPC server, the
// requester's server, the keys and the profile's file (testKit.js).
import React from 'react';
import {act, create} from 'react-test-renderer';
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
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, APP, BOB, closeSheets, find, hexOf, mockStore, openSheet as open, PARENT, patchAuth, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, SUB, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {routeForDeeplink} from '../registry';

let unbind;
beforeEach(() => {
  requests.clearRequests();
  const scope = resetWorld();
  unbind = requests.bindKeptRequests(scope);
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

// Seen on Android, 2026-12-31: a request signed with a block that the server of the network got 9 seconds later.
describe('a request signed with a block that the server does not have yet', () => {
  const late = times => {
    let left = times;
    world.node = {getblock: () => {
      if (left-- > 0) throw Object.assign(new Error('Block height out of range'), {code: -8});
      return {time: Math.floor(Date.now() / 1000) - 60, height: 1000, hash: '0b'.repeat(32), confirmations: 1};
    }};
  };
  const quick = global.setTimeout;
  beforeEach(() => jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...args) => quick(fn, ms === 2000 ? 0 : ms, ...args)));
  afterEach(() => global.setTimeout.mockRestore());

  it('waits for the block and shows the request', async () => {
    late(3);
    const {tree} = await open(hexOf(await signedRequest()));
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('Request: Sign in');
  });

  it('stops the wait when the wallet locks', async () => {
    late(7);
    const request = await signedRequest();
    const check = requests.validateIncomingRequest(request);
    await until(() => world.rpc.includes('getblock'));
    patchAuth({sessionEpoch: 99});
    await expect(check).rejects.toMatchObject({code: 'SESSION_CHANGED'});
    expect(world.rpc.filter(m => m === 'getblock').length).toBeLessThan(4);
  });

  it('the block does not come: the request is kept, and Try again reads it', async () => {
    late(7);
    const hex = hexOf(await signedRequest());
    const {tree} = await open(hex);
    expect(problemIn(tree)).toMatchObject({title: 'Could not check this request'});
    await press(tree, 'request-retry');
    await until(() => find(tree, 'request-confirm') && !problemIn(tree));
    expect(textOf(tree)).toContain('Request: Sign in');
  });
});

it('goes from the link to a signed answer at the requester, with one tap', async () => {
  const link = (await signedRequest()).toWalletDeeplinkUri();
  // The link as the deeplink saga parses it.
  const hex = hexOf(GenericRequest.fromWalletDeeplinkUri(link));
  expect(routeForDeeplink({id: GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid, data: hex})).toMatchObject({route: 'RedesignRequest', hex});
  const {tree, navigation} = await open(hex);
  const page = textOf(tree);
  for (const words of ['Request: Sign in', 'Your ID and a signature', 'Sent to kaffee.example']) expect(page).toContain(words);
  expect(page).not.toContain('Expires');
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

it('does not say that the profile has no ID when its IDs cannot be read, and Try again reads them', async () => {
  const read = jest.spyOn(require('../../../utils/auth/authBox'), 'requestServiceStoredData').mockRejectedValueOnce(new Error('unreadable'));
  const {tree} = await open(hexOf(await signedRequest()));
  await until(() => problemIn(tree));
  expect(problemIn(tree).text).toBe('Valu Wallet could not read the IDs of this profile. Try again.');
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-confirm'));
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(ALICE.fqn);
  read.mockRestore();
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

it('a review does not go on in a later session of the same profile', async () => {
  const {tree} = await open(hexOf(await signedRequest()));
  await act(async () => patchAuth({sessionEpoch: 2}));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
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
  expect(textOf(tree)).toContain('Valu Wallet does not send that list.');
  act(() => tree.unmount());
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
