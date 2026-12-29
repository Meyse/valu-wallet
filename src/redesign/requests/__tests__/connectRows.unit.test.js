// The Home rows of connect requests, from what the engine publishes. Real and faked parts: as in
// connectApp.unit.test.js.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../chainKit').mockAuthBox);
jest.mock('../../../utils/asyncStore/serviceStoredDataStorage', () => require('../chainKit').mockServiceStorage);
jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text, encryptkey: async (pw, text) => text}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {chain, connectRequest, disconnect, makeGift, mine, PENNY, PHONE, quickConnect, resetChain, serviceData} from '../chainKit';
import {clearRequests, rememberRequest} from '../../credentials/credentialRequests';
import {find, hexOf, mockStore, patchState, press, signedRequest, signInDetail, until, world} from '../testKit';
import {HomeRequests} from '../../credentials/HomeRequests';
import {createAuthorizationJob} from '../../../utils/appAuthorization/jobs';
import * as workflow from '../../../utils/appAuthorization/workflow';

const navigation = {navigate: jest.fn()};
let tree;
const show = async () => {
  await act(async () => { tree = create(<Provider store={mockStore}><HomeRequests navigation={navigation} showEmpty /></Provider>); });
};
const row = () => tree.root.findAll(n => n.props.accessibilityHint === 'Opens details' && typeof n.type !== 'string')[0]?.props;
const jobs = () => Object.values(serviceData().authorizationJobs.jobs);

beforeEach(() => {
  navigation.navigate.mockClear();
  resetChain();
});
afterEach(async () => {
  clearRequests();
  await act(async () => tree.unmount());
});

it('shows an open request, opens its sheet by the job alone, and says that its close mark cancels it', async () => {
  const {gift} = await makeGift();
  const request = await connectRequest({gift});
  const job = await createAuthorizationJob(request);
  await show();
  await until(() => row()?.accessibilityLabel.includes('cara'));
  expect(row().accessibilityLabel).toContain('Asks to connect to your ID');
  await act(async () => row().onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('SignedInStack', {screen: 'RedesignRequest', params: {jobId: job.id}});
  // The request holds a gift: it is in no route and not in what the engine publishes.
  expect(JSON.stringify([navigation.navigate.mock.calls, mockStore.getState().channelStore_verusid])).not.toContain(hexOf(request).slice(200, 400));
  expect(find(tree, 'home-request-dismiss').props.accessibilityLabel).toMatch(/^Cancel request, cara/);
  await press(tree, 'home-request-dismiss');
  expect(find(tree, 'home-connect-close').props).toMatchObject({title: 'Cancel this connection request?', body: expect.stringMatching(/^This request will not connect cara.*A connection that you have already stays\.$/)});
  await press(tree, 'home-connect-close-cancel');
  expect(jobs()[0].cancelled).toBeUndefined();
  await press(tree, 'home-request-dismiss');
  expect(find(tree, 'home-connect-close-confirm').props.label).toBe('Cancel request');
  await press(tree, 'home-connect-close-confirm');
  await until(() => find(tree, 'home-requests-empty') || !row());
  expect(jobs()[0].cancelled).toBe(true);
});

it('stands among the other requests by its time, the newest first', async () => {
  const soon = () => new Promise(resolve => setTimeout(resolve, 5));
  const signIn = async title => rememberRequest(hexOf(await signedRequest({details: [signInDetail({requestID: title})]})), {route: 'RedesignRequest', kind: 'signIn', title, body: 'Asks you to sign in'});
  await signIn('older@');
  await soon();
  await createAuthorizationJob(await connectRequest());
  await soon();
  await signIn('newer@');
  await show();
  // Each row once: a component has its label on more than one level.
  const names = () => [...new Set(tree.root.findAll(n => n.props.accessibilityHint === 'Opens details').map(n => n.props.accessibilityLabel.split(',')[0]))];
  await until(() => names().some(n => n.startsWith('cara')));
  expect(names()).toEqual(['newer@', PHONE.fqn, 'older@']);
});

it('has no close mark while the approval waits for its block, and asks before an answer is dropped', async () => {
  const job = await createAuthorizationJob(await connectRequest());
  const review = await workflow.loadAuthorizationReview(job.id);
  await workflow.approveAuthorization(job.id, {selectedIdentity: {identityID: PENNY.iAddress, systemID: PENNY.parent}, delegateRevision: review.delegateRevision, storageBindings: []}, {confirmFees: () => true});
  await show();
  await until(() => row());
  expect(row().accessibilityLabel).toContain('Connects after one block');
  expect(find(tree, 'home-request-dismiss')).toBeUndefined();
  mine();
  await act(async () => { await workflow.reconcileAuthorizationJob(job.id); });
  expect(row().accessibilityLabel).toContain('Connected. Send the answer to the app');
  await press(tree, 'home-request-dismiss');
  expect(find(tree, 'home-connect-close').props.body).toContain('stays connected until you disconnect it');
  await press(tree, 'home-connect-close-cancel');
  expect(jobs()[0].cancelled).toBeUndefined();
  await press(tree, 'home-request-dismiss');
  await press(tree, 'home-connect-close-confirm');
  await until(() => !row());
  expect(jobs()[0].cancelled).toBe(true);
  // The connection stays, and nothing went to the app.
  expect((await workflow.loadAuthorizationConnections((await createAuthorizationJob(await connectRequest())).id))[0].instance).toBe(true);
  expect(world.posts).toHaveLength(0);
});

it('lets a request go by itself when it expires before a payment', async () => {
  await createAuthorizationJob(await connectRequest({expires: Math.floor(Date.now() / 1000) + 1}));
  await show();
  await until(() => row());
  await until(() => !row(), 3000);
});

it('shows no row of another profile, and none for a request that is done', async () => {
  const job = await quickConnect(await connectRequest());
  await workflow.deliverAuthorizationResponse(job.id);
  await show();
  expect(row()).toBeUndefined();
  const published = mockStore.getState().channelStore_verusid.authorizationJobs;
  await act(async () => patchState({channelStore_verusid: {authorizationJobs: {[job.id]: {...published[job.id], status: 'review', accountHash: 'B'}}}}));
  expect(row()).toBeUndefined();
  expect((await disconnect(PENNY, PHONE)).txid).toBe(chain.sent[1]);
});
