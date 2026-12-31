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

// The first test loads the libraries: on a busy machine that takes longer than the default 5 s.
jest.setTimeout(60000);
jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({display_name: 'Face ID', biometry: true})}));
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

import {ALICE, BOB, closeSheets, find, hexOf, mockStore, openSheet as open, patchAuth, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, textOf, until, world} from '../testKit';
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

it('the button of a step that does not pay shows no face, also with the phone lock', async () => {
  const account = {...mockStore.getState().authentication.activeAccount, deviceLock: true};
  patchAuth({activeAccount: account, accounts: [account]});
  const {tree} = await open(hexOf(await oneChange()));
  await until(() => find(tree, 'change-page'));
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-send').props.icon).toBeNull();
});

it('shows the steps, does them in order, and sends one reply with both answers', async () => {
  const hex = hexOf(await twoSteps());
  const {tree} = await open(hex);
  const list = textOf(tree);
  for (const words of ['Request: 2 steps', '1. Sign in', 'Your ID and a signature. Sent to kaffee.example', '2. Change your ID']) expect(list).toContain(words);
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
  expect(find(tree, 'request-done').props).toMatchObject({
    title: 'All steps done',
    body: 'You signed in as alice.VRSCTEST@. You changed your ID. The request was from:',
  });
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
  // The file had it: the kept result is used, and only the reply goes out.
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Answer not delivered');
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('two sheets of one request, both open before the first broadcast: one transaction', async () => {
  world.onPost = n => n === 1 && fails(500)();
  const hex = hexOf(await oneChange());
  const [a, b] = [await open(hex), await open(hex)];
  await press(a.tree, 'request-confirm');
  await press(b.tree, 'request-confirm');
  await act(async () => {
    find(a.tree, 'request-confirm-send').props.onPress();
    find(b.tree, 'request-confirm-send').props.onPress();
  });
  await until(() => (problemIn(a.tree) || find(a.tree, 'request-done')) && (problemIn(b.tree) || find(b.tree, 'request-done')));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('a second review with another ID does not answer for the transaction of the first', async () => {
  world.linked = [ALICE, BOB];
  world.onPost = n => n === 1 && fails(500)();
  const hex = hexOf(await oneChange());
  const [a, b] = [await open(hex), await open(hex)];
  await press(b.tree, 'request-id');
  await press(b.tree, `request-id-VRSCTEST-${BOB.iAddress}`);
  await confirmChange(a.tree);
  await until(() => problemIn(a.tree));
  await confirmChange(b.tree);
  await until(() => problemIn(b.tree));
  expect(problemIn(b.tree).text).toContain('went on in another place');
  expect(world.posts).toHaveLength(1);
  // The reply is still open: leaving would keep the row on Home.
  expect(problemIn(b.tree).title).toBe('Answer not delivered');
  expect(require('../problems').PROBLEM.stale.final).toBe(false);
  expect(requests.openRequests()).toHaveLength(1);
  // Try again starts from what is kept: the ID of the transaction.
  await press(b.tree, 'request-retry');
  await until(() => problemIn(b.tree)?.text.includes('did not go out yet'));
  await press(b.tree, 'request-retry');
  await until(() => find(b.tree, 'request-done'));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
  expect((await readAnswer(world.posts[1].body)).signer).toBe(ALICE.iAddress);
});

it.each([[500, 'Answer not delivered', 'What you approved before went through.'], [200, 'Already answered', 'does not answer a request twice']])('an expired request that sent a transaction never says that nothing was sent (HTTP %i)', async (status, title, text) => {
  if (status !== 200) world.onPost = fails(status);
  const expires = Math.floor(Date.now() / 1000) + 600;
  const hex = hexOf(await signedRequest({details: [signInDetail({expires}), changeDetail()]}));
  const first = await open(hex);
  await press(first.tree, 'request-confirm');
  await until(() => find(first.tree, 'change-page'));
  await confirmChange(first.tree);
  await until(() => problemIn(first.tree) || find(first.tree, 'request-done'));
  await closeSheets();
  const clock = jest.spyOn(Date, 'now').mockReturnValue((expires + 1) * 1000);
  try {
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe(title);
    expect(problemIn(tree).text).toContain(text);
    // An expired request is no open request, also for the HumanPass offer.
    expect(requests.openRequests()).toEqual([]);
  } finally {
    clock.mockRestore();
  }
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('broadcasts nothing when the request expires during the wait for the file', async () => {
  const expires = Math.floor(Date.now() / 1000) + 600;
  const hex = hexOf(await signedRequest({details: [signInDetail({expires}), changeDetail()]}));
  const {tree} = await open(hex);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'change-page'));
  let clock;
  world.onFile = () => { clock = clock ?? jest.spyOn(Date, 'now').mockReturnValue((expires + 1) * 1000); };
  await confirmChange(tree);
  await until(() => problemIn(tree));
  clock.mockRestore();
  expect(problemIn(tree).title).toBe('Request expired');
  expect(mockBroadcast).not.toHaveBeenCalled();
  expect(requests.progressOf(hex)).toBeNull();
});

it('broadcasts nothing for a request the file says is answered, when this session could not read it', async () => {
  const hex = hexOf(await oneChange());
  const first = await open(hex);
  await confirmChange(first.tree);
  await until(() => find(first.tree, 'request-done'));
  await new Promise(done => setImmediate(done));
  await closeSheets();
  requests.clearRequests();
  unbind = requests.bindKeptRequests(scope);
  const {tree} = await open(hex);
  await confirmChange(tree);
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Already answered');
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('keeps the marks of a sent transaction without an age or a count limit', () => {
  const now = Date.now();
  const refOf = n => n.toString(16).padStart(32, '0');
  const old = now - 400 * 24 * 60 * 60 * 1000;
  const doc = {
    answered: [{ref: refOf(9999), at: old, tx: true}, {ref: refOf(9998), at: old}, ...Array.from({length: 250}, (x, i) => ({ref: refOf(i), at: now - i}))],
    progress: [{ref: refOf(9997), at: old, data: {identityKey: null, steps: {'0:pay': {state: 'started'}}}}],
  };
  const kept = requests.prunedKept(doc);
  expect(kept.answered).toHaveLength(201);
  expect(kept.answered.at(-1)).toEqual({ref: refOf(9999), at: old, tx: true});
  expect(kept.progress).toHaveLength(1);
});

it('a step that could not be reserved is not marked as sent or unknown', async () => {
  const {createRun} = require('../runRequest');
  const hex = 'ab'.repeat(20);
  const type = id => ({id, answer: async ({broadcast}) => ({value: await broadcast(() => mockBroadcast(id))})});
  const steps = [{type: type('pay'), index: 1}, {type: type('pay'), index: 2}];
  const run = createRun({hex, owner: null, steps});
  const how = choice => ({args: {choice}, identityKey: null, assertActive: () => {}});
  await run.answer(0, how({with: 'VRSC'}));
  // The second step is not frozen by the first.
  expect([run.choiceAt(0), run.choiceAt(1)]).toEqual([{with: 'VRSC'}, null]);
  world.fileFails = true;
  await expect(run.answer(1, how({}))).rejects.toMatchObject({code: 'NOT_SENT'});
  world.fileFails = false;
  expect(createRun({hex, owner: null, steps, saved: requests.progressOf(hex)}).isUnknown()).toBe(false);
  // The same request without its first step (a backup left out before): the keys still fit.
  const later = createRun({hex, owner: null, steps: [{type: type('backup'), index: 0}, ...steps], saved: requests.progressOf(hex)});
  expect([0, 1, 2].map(later.wasDone)).toEqual([false, true, false]);
  await later.answer(1, how({}));
  expect(mockBroadcast).toHaveBeenCalledTimes(1);
});

it('offers only the ID that a step takes', async () => {
  world.linked = [BOB, ALICE];
  const type = require('../types/changeId').default;
  type.allowsId = ({identity}) => identity.iAddress === ALICE.iAddress;
  try {
    const {tree} = await open(hexOf(await twoSteps()));
    expect(find(tree, 'request-id').props.accessibilityLabel).toContain(ALICE.fqn);
  } finally {
    delete type.allowsId;
  }
});

it('shows what a step refuses in its own words', async () => {
  const {problemError} = require('../problems');
  mockLoad.mockRejectedValue(problemError({title: 'Not your ID', text: 'This profile does not control that ID.'}));
  const {tree} = await open(hexOf(await oneChange()));
  await until(() => problemIn(tree));
  expect(problemIn(tree)).toMatchObject({title: 'Not your ID', text: 'This profile does not control that ID.'});
});

it('reads the real detail', () => expect(changeDetail().getIAddressKey()).toBe(IDENTITY_UPDATE_REQUEST_VDXF_KEY.vdxfid));
