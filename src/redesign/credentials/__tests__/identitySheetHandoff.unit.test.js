// The tall "Get your HumanPass" sheet has its own useIdentityCheck instance. When it learns a newer
// state (an existing check on the server, or an SDK outcome) and closes at once, Home (another
// instance, which skips its read inside 30 s) shows that state, not the old "not started".
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockLaunch = jest.fn();
const mockStatus = jest.fn();
const mockState = {
  authentication: {signedIn: true, sessionEpoch: 1, activeAccount: {accountHash: 'h1', testnetOverrides: {VRSC: 'VRSCTEST'}}},
};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('../../components/useAfterDismiss', () => ({useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../../utils/services/ValuProvider', () => ({
  getSumsubSdkToken: jest.fn(),
  checkAttestationStatus: (...a) => mockStatus(...a),
}));
jest.mock('../../../utils/auth/authBox', () => ({requestAttestationData: async () => ({})}));
jest.mock('../../../utils/sumsub/sumsubSdk', () => ({
  SUMSUB_OUTCOME: {APPROVED: 'approved', PENDING: 'pending', REJECTED: 'rejected', INCOMPLETE: 'incomplete', ERROR: 'error'},
  isSumsubOffline: () => false,
  isPhoneOffline: async () => false,
  launchSumsubSdk: (...a) => mockLaunch(...a),
}));

import {IDENTITY} from '../proofOfPersonhoodStatus';
import {resetIdentityCheckMemory, useIdentityCheck} from '../useIdentityCheck';

const review = (reviewStatus, reviewAnswer = null) => ({reviewStatus, reviewAnswer, reviewRejectType: null, reasonCode: null});
const serverSays = data => mockStatus.mockResolvedValue({reply: {success: true, data}});

let home;
let sheet;
function Probe({out}) {
  out.current = useIdentityCheck({navigation: {isFocused: () => true}});
  return null;
}
const mount = async () => {
  const out = {current: null};
  let tree;
  await act(async () => {
    tree = create(<Probe out={out} />);
  });
  return {out, tree};
};
// Home's focus effect (HomeScreen.js): the kept outcome, then the read with the 30 s limit.
const homeFocus = async () => {
  await act(async () => {
    home.out.current.applyKept();
    await home.out.current.reload({minGap: 30000});
  });
};

beforeEach(async () => {
  jest.clearAllMocks();
  resetIdentityCheckMemory();
  await require('@react-native-async-storage/async-storage').clear();
  // Nothing on the server yet when Home reads.
  serverSays({status: 'VALU_POL_PAYMENT_RECEIVED', review: null});
  home = await mount();
  await homeFocus();
});

describe('sheet to Home hand-off', () => {
  it('the sheet finds a pending check and closes at once: Home shows in review', async () => {
    expect(home.out.current.state).toBe(IDENTITY.NOT_STARTED);
    sheet = await mount();
    serverSays({status: 'VALU_POL_PENDING', review: review('pending')});
    await act(async () => {
      await sheet.out.current.verify();
    });
    expect(sheet.out.current.state).toBe(IDENTITY.IN_REVIEW);
    act(() => sheet.tree.unmount());
    await homeFocus();
    expect(home.out.current.state).toBe(IDENTITY.IN_REVIEW);
  });

  it('a successful SDK result in the sheet, closed at once: Home shows the new state, not an older read over it', async () => {
    sheet = await mount();
    serverSays({status: 'VALU_POL_PAYMENT_RECEIVED', review: review('init')});
    mockLaunch.mockResolvedValue({outcome: 'pending'});
    await act(async () => {
      await sheet.out.current.verify();
    });
    expect(sheet.out.current.state).toBe(IDENTITY.IN_REVIEW);
    act(() => sheet.tree.unmount());
    await homeFocus();
    expect(home.out.current.state).toBe(IDENTITY.IN_REVIEW);
  });
});
