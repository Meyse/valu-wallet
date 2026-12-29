// A request with more than one step: the steps first, then each in order, one reply sent once. And the
// broadcast rule: a transaction goes out once, whatever happens to the reply, the sheet or the app.
// Sign in is the real type; "change your ID" is a small ready type on the real IdentityUpdate detail.
import {act} from 'react-test-renderer';
import {
  AUTHENTICATION_RESPONSE_VDXF_KEY,
  IDENTITY_UPDATE_REQUEST_VDXF_KEY,
  IDENTITY_UPDATE_RESPONSE_VDXF_KEY,
  IdentityUpdateRequestDetails,
  IdentityUpdateRequestOrdinalVDXFObject,
  IdentityUpdateResponseDetails,
  IdentityUpdateResponseOrdinalVDXFObject,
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
const mockBroadcast = jest.fn();
const mockLoad = jest.fn();
jest.mock('../types/changeId', () => {
  const {View} = require('react-native');
  const p = require('verus-typescript-primitives');
  const type = {
    id: 'changeId',
    status: 'ready',
    detailKeys: [p.IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid],
    title: 'Change ID',
    verb: 'change your ID',
    needsId: true,
    read: ({detail}) => ({name: detail.data.identity.name}),
    load: a => mockLoad(a),
    topic: () => 'Change your ID',
    summary: ({requester}) => `${requester.name} asks for 1 change to this ID.`,
    step: () => ({icon: 'rowDocument', label: 'Change your ID', value: 'You confirm it on the next screen'}),
    Page: ({loaded}) => <View testID="change-page" fee={loaded.fee} />,
    button: () => 'Continue',
    confirm: ({loaded}) => ({title: 'Change your ID?', body: 'You cannot undo this.', facts: [{label: 'Network fee', value: loaded.fee}], button: 'Change ID'}),
    answer: async ({broadcast, loaded, resumed}) => {
      const txid = await broadcast(() => mockBroadcast({fee: loaded.fee, resumed}));
      return {value: txid, details: [new p.IdentityUpdateResponseOrdinalVDXFObject({data: new p.IdentityUpdateResponseDetails({txid: Buffer.from(txid, 'hex')})})]};
    },
    result: () => ({title: 'Your ID is changed', body: 'Done for:'}),
    homeLine: () => 'Asks you to change your ID',
    activityLine: () => 'You changed your ID',
  };
  return {__esModule: true, default: type};
});

import {ALICE, closeSheets, find, hexOf, openSheet as open, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

const TXID = 'ab'.repeat(32);
const changeDetail = () =>
  new IdentityUpdateRequestOrdinalVDXFObject({
    data: IdentityUpdateRequestDetails.fromCLIJson({name: 'alice', parent: ALICE.parent, contentmultimap: {}}),
  });
const twoSteps = () => signedRequest({details: [signInDetail(), changeDetail()]});
const oneChange = () => signedRequest({details: [changeDetail()]});

let scope;
let unbind;
// Home binds the profile's kept copy; a restart loses the memory and reads the file again.
const bind = async () => {
  unbind?.();
  unbind = requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
};
const restart = async () => {
  await closeSheets();
  requests.clearRequests();
  await bind();
};
beforeEach(async () => {
  requests.clearRequests();
  scope = resetWorld();
  await bind();
  mockBroadcast.mockReset().mockResolvedValue(TXID);
  mockLoad.mockReset().mockResolvedValue({fee: '0.0001 VRSCTEST'});
});
afterEach(closeSheets);

const confirmChange = async tree => {
  await press(tree, 'request-confirm');
  await press(tree, 'request-confirm-send');
};
const fails = status => () => { throw Object.assign(new Error(`Request failed with status code ${status}`), {response: {status}}); };

it('shows the steps, does them in order, and sends one reply with both answers', async () => {
  const hex = hexOf(await twoSteps());
  const {tree} = await open(hex);
  const list = textOf(tree);
  for (const words of ['Request: 2 steps', 'asks you to sign in and then change your ID.', '1. Sign in', '2. Change your ID']) expect(list).toContain(words);
  expect(find(tree, 'request-confirm').props.label).toBe('Sign in and continue');
  expect(requests.openRequests()).toMatchObject([{kind: 'steps', body: 'Asks you to sign in and then change your ID'}]);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'change-page'));
  // Nothing goes out before the last step.
  expect(world.posts).toHaveLength(0);
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-sheet').props.title).toBe('Change your ID?');
  expect(mockBroadcast).not.toHaveBeenCalled();
  await act(async () => {
    find(tree, 'request-confirm-send').props.onPress();
    find(tree, 'request-confirm-send').props.onPress(); // a double tap
  });
  await until(() => find(tree, 'request-done'));
  expect(mockBroadcast.mock.calls).toEqual([[{fee: '0.0001 VRSCTEST', resumed: false}]]);
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, ALICE.iAddress]);
  expect(response.details.map(d => d.getIAddressKey())).toEqual([AUTHENTICATION_RESPONSE_VDXF_KEY.vdxfid, IDENTITY_UPDATE_RESPONSE_VDXF_KEY.vdxfid]);
  expect(find(tree, 'request-done').props.title).toBe('All steps done');
  expect(requests.sharedActivity()).toMatchObject([{line: 'You finished 2 steps'}]);
  // Nothing of the transaction stays behind.
  expect(requests.progressOf(hex)).toBeNull();
  expect(JSON.stringify(world.file)).not.toContain(TXID);
});

it('sends only the reply again when it was not delivered', async () => {
  world.onPost = n => n === 1 && fails(503)();
  const {tree} = await open(hexOf(await oneChange()));
  await confirmChange(tree);
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Answer not delivered');
  expect(problemIn(tree).text).toContain('What you approved before went through.');
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect(world.posts).toHaveLength(2);
});

it.each([['closed and opened again', closeSheets], ['restarted', restart]])('does not broadcast again when the sheet or the app was %s before the reply', async (name, again) => {
  world.onPost = n => n === 1 && fails(500)();
  const hex = hexOf(await oneChange());
  const first = await open(hex);
  await confirmChange(first.tree);
  await until(() => problemIn(first.tree));
  await first.leave();
  await again();
  expect(requests.openRequests()).toHaveLength(1);
  mockLoad.mockRejectedValue(new Error('The balance is too low now'));
  const {tree} = await open(hex);
  expect(problemIn(tree).title).toBe('Answer not delivered');
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect(world.posts).toHaveLength(2);
  expect((await readAnswer(world.posts[1].body)).response.details[0].data.getTxidString()).toBeTruthy();
});

it('goes on after a restart with the steps in order, the sent one marked done', async () => {
  world.onPost = n => n === 1 && fails(500)();
  const hex = hexOf(await twoSteps());
  const first = await open(hex);
  await press(first.tree, 'request-confirm');
  await until(() => find(first.tree, 'change-page'));
  await confirmChange(first.tree);
  await until(() => problemIn(first.tree));
  await restart();
  const {tree} = await open(hex);
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect((await readAnswer(world.posts[1].body)).response.details).toHaveLength(2);
});

it('never repeats a broadcast whose result is not known, also after a restart', async () => {
  mockBroadcast.mockRejectedValue(Object.assign(new Error('timeout of 30000ms exceeded'), {code: 'ECONNABORTED'}));
  const hex = hexOf(await oneChange());
  const {tree} = await open(hex);
  await confirmChange(tree);
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Result not known');
  expect(find(tree, 'request-retry')).toBeFalsy();
  await restart();
  const again = await open(hex);
  expect(problemIn(again.tree).title).toBe('Result not known');
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect(world.posts).toHaveLength(0);
});

it('lets the user try again when nothing left the phone', async () => {
  mockBroadcast.mockRejectedValueOnce(Object.assign(new Error('Not enough VRSCTEST for the fee.'), {code: 'NOT_SENT'}));
  const {tree} = await open(hexOf(await oneChange()));
  await confirmChange(tree);
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('Not enough VRSCTEST for the fee.');
  await confirmChange(tree);
  await until(() => find(tree, 'request-done'));
  expect(mockBroadcast).toHaveBeenCalledTimes(2);
});

it('broadcasts nothing when the step cannot be written down first', async () => {
  const {tree} = await open(hexOf(await oneChange()));
  world.fileFails = true;
  await confirmChange(tree);
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('could not save this step');
  expect(mockBroadcast).not.toHaveBeenCalled();
});

it('broadcasts nothing over a kept step that this session could not read', async () => {
  const hex = hexOf(await oneChange());
  const first = await open(hex);
  world.onPost = fails(500);
  await confirmChange(first.tree);
  await until(() => problemIn(first.tree));
  await closeSheets();
  // The next session: its read of the file failed, so it does not know of the transaction.
  requests.clearRequests();
  unbind = requests.bindKeptRequests(scope);
  const {tree} = await open(hex);
  await confirmChange(tree);
  await until(() => find(tree, 'request-error'));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('shows what a step refuses in its own words', async () => {
  const {problemError} = require('../problems');
  mockLoad.mockRejectedValue(problemError({title: 'Not your ID', text: 'This profile does not control that ID.'}));
  const {tree} = await open(hexOf(await oneChange()));
  await until(() => problemIn(tree));
  expect(problemIn(tree)).toMatchObject({title: 'Not your ID', text: 'This profile does not control that ID.'});
});

it('reads the real detail', () => expect(changeDetail().getIAddressKey()).toBe(IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid));
