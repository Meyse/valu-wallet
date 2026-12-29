// Connect app after something went wrong on the way: a payment without a note of it, a disconnect at the last
// moment, a payment for storage before. Real and faked parts: as in connectApp.unit.test.js.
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

import {approveSaved, chain, connectRequest, disconnect, GIFTED, makeGift, mine, PENNY, quickConnect, readConnectAnswer, resetChain, serviceData, setServiceData, STORE} from '../chainKit';
import {closeSheets, find, hexOf, openSheet, press, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {authorizationChainState, captureAuthorizationContext} from '../../../utils/appAuthorization/jobs';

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

it('cannot pay twice when the app stopped between the hand-off and its note of it', async () => {
  chain.stopAfterSend = true;
  const request = await connectRequest();
  const {tree} = await openReady(request);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  await closeSheets();
  chain.stopAfterSend = false;
  chain.storageFails = false;
  // The job knows of no payment. The first transaction still waits: both spend the same definition of the ID, so
  // no second one can be made.
  expect(jobOf().receipts).toBeUndefined();
  const {patchAuth} = require('../testKit');
  await act(async () => patchAuth({sessionEpoch: 2}));
  const again = await openSheet(hexOf(request));
  await until(() => button(again.tree) && (!button(again.tree).disabled || find(again.tree, 'connect-fee-error')));
  if (!button(again.tree).disabled) {
    await press(again.tree, 'request-confirm');
    await until(() => find(again.tree, 'request-error'));
  }
  expect(chain.waiting).toHaveLength(1);
  await closeSheets();
  // In its block, the phone is connected: the same request is a sign-in without a fee.
  mine();
  const asked = jest.spyOn(require('../../../utils/appAuthorization/plan'), 'loadAuthorizationIdentitySelection');
  const after = await openReady(request);
  expect(button(after.tree).label).toBe('Sign in');
  // The saved ID is looked at once, after its connections are known: never first as an ID that is new.
  expect(asked).toHaveBeenCalledTimes(1);
  await press(after.tree, 'request-confirm');
  await until(() => done(after.tree));
  expect(chain.sent).toHaveLength(1);
}, 15000);

it('finds an approval that is on the chain while the sheet stayed open, writes it down, and does not pay again', async () => {
  const request = await connectRequest();
  const {tree} = await openReady(request);
  // The same approval went out and confirmed, and the wallet has no note of it (the app stopped in between).
  // The sheet hears nothing of it either.
  const {jobs} = serviceData().authorizationJobs;
  const hear = world.onDispatch;
  world.onDispatch = null;
  await approveSaved(jobOf().id, PENNY);
  world.onDispatch = hear;
  setServiceData({...serviceData(), authorizationJobs: {...serviceData().authorizationJobs, jobs}});
  expect(jobOf().receipts).toBeUndefined();
  expect(chain.sent).toHaveLength(1);
  await press(tree, 'request-confirm');
  await until(() => done(tree) || find(tree, 'request-error'));
  expect(chain.sent).toHaveLength(1);
  expect(done(tree)?.title).toBe('Connected');
  await press(tree, 'connect-notify');
  await until(() => done(tree).title === 'App connected');
  expect((await readConnectAnswer(world.posts[0].body, request, PENNY)).valid).toBe(true);
});

it('stops the answer also when the app is disconnected while the answer is being signed', async () => {
  const {tree} = await connect(await connectRequest());
  const signer = require('../../../utils/api/channels/vrpc/requests/signGenericResponse');
  const sign = signer.signGenericResponse;
  jest.spyOn(signer, 'signGenericResponse').mockImplementation(async (...args) => {
    const signed = await sign(...args);
    await disconnect(PENNY);
    return signed;
  });
  await press(tree, 'connect-notify');
  await until(() => done(tree).body.includes('This connection is gone'));
  expect(world.posts).toHaveLength(0);
});

it('stops a sign-in too when the app is disconnected while the answer is being signed', async () => {
  await quickConnect(await connectRequest());
  const {tree} = await openReady(await connectRequest());
  expect(button(tree).label).toBe('Sign in');
  const signer = require('../../../utils/api/channels/vrpc/requests/signGenericResponse');
  const sign = signer.signGenericResponse;
  jest.spyOn(signer, 'signGenericResponse').mockImplementation(async (...args) => {
    const signed = await sign(...args);
    await disconnect(PENNY);
    return signed;
  });
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('This connection is gone');
  expect(world.posts).toHaveLength(0);
});

const changeJob = change => {
  const data = serviceData();
  const [id, job] = Object.entries(data.authorizationJobs.jobs)[0];
  setServiceData({...data, authorizationJobs: {...data.authorizationJobs, jobs: {[id]: change(job)}}});
  return id;
};
// The state after a payment for storage on another network that is in its block: the choice is fixed, and only the
// connection is left. (The small chain has one network, so the payment itself is not made here.)
const afterStoragePayment = () => {
  const id = changeJob(job => ({...job, receipts: [{txid: 'ef'.repeat(32), systemId: 'iOtherNetwork', expiryHeight: 6000}]}));
  authorizationChainState(id, captureAuthorizationContext()).receipts['ef'.repeat(32)] = 'confirmed';
};

it('finds a paid connection without asking for a fee, also when no funds are left', async () => {
  const request = await connectRequest();
  await require('../../../utils/appAuthorization/jobs').createAuthorizationJob(request);
  await approveSaved(jobOf().id);
  afterStoragePayment(); // the note of the second payment is lost
  for (const [point, out] of chain.unspent) if (out.value) chain.unspent.delete(point);
  const {tree} = await openSheet(hexOf(request));
  await until(() => done(tree)?.title === 'Connected');
  expect(chain.sent).toHaveLength(1);
  await press(tree, 'connect-notify');
  await until(() => done(tree).title === 'App connected');
});

it('finishes the connection of an ID from the gift after a payment for storage', async () => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [], funds: 0}));
  const {gift} = await makeGift({identity: GIFTED});
  const request = await connectRequest({gift});
  await openReady(request); // the choice and the gift are saved
  await closeSheets();
  afterStoragePayment();
  const {tree} = await openReady(request);
  expect(props(tree, 'connect-gift').value).toBe('It pays for this connection.');
  await press(tree, 'request-confirm');
  await until(() => done(tree) || find(tree, 'request-error'));
  expect(done(tree)?.title).toBe('Connection sent');
  expect(chain.sent).toHaveLength(1);
});

it.each([['after a payment for storage', true], ['with no other payment', false]])('finds the paid connection of an ID from the gift, %s', async (name, storagePaid) => {
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [], funds: 0}));
  const {gift} = await makeGift({identity: GIFTED});
  const request = await connectRequest({gift});
  const first = await openReady(request);
  await press(first.tree, 'request-confirm');
  await until(() => done(first.tree));
  await closeSheets();
  mine();
  // The note of the payment is lost.
  changeJob(({receipts, ...job}) => job);
  if (storagePaid) afterStoragePayment();
  const {tree} = await openSheet(hexOf(request));
  await until(() => done(tree)?.title === 'Connected');
  expect(chain.sent).toHaveLength(1);
  await press(tree, 'connect-notify');
  await until(() => done(tree).title === 'App connected');
  expect((await readConnectAnswer(world.posts[0].body, request, GIFTED)).valid).toBe(true);
});

it('does not take over an approval with another storage choice: it pays nothing and shows the connection there is', async () => {
  const {AppAuthorizationOfferRole} = require('verus-typescript-primitives');
  unbind();
  unbind = requests.bindKeptRequests(resetChain({linked: [PENNY, STORE]}));
  const request = await connectRequest({offeredIdentities: [{role: AppAuthorizationOfferRole.STORAGE, identity: STORE.iAddress}]});
  const {tree} = await openReady(request);
  await press(tree, 'connect-add-storage');
  await press(tree, 'connect-storage-on');
  await act(async () => tree.root.findAll(n => typeof n.props.onBack === 'function')[0].props.onBack());
  await until(() => props(tree, 'connect-storage')?.sub === STORE.fqn);
  await ready(tree);
  // An earlier approval without storage confirms now, and the wallet has no note of it.
  const before = jobOf();
  const hear = world.onDispatch;
  world.onDispatch = null;
  await approveSaved(before.id, PENNY);
  world.onDispatch = hear;
  changeJob(() => before);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('another storage choice');
  expect(chain.sent).toHaveLength(1);
  expect(jobOf().receipts).toBeUndefined();
  await ready(tree);
  expect(button(tree).label).toBe('Sign in');
}, 15000);
