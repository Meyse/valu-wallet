// Identity check (Sumsub, plan C.4): the state from the server reply (new `review` and `identity`
// fields, the VALU_POL_* fallback), the SDK outcome until the server moves on, and the Identity
// check screen on useIdentityCheck (fixed texts, the error sheet, the session guard). The check is
// free: no purchase and no old-UI hand-off anywhere.
import React from 'react';
import {act, create} from 'react-test-renderer';

let mockStep;
let mockSheet;
const mockLaunch = jest.fn();
const mockStatus = jest.fn();
let mockProof = {};
const mockState = {
  authentication: {signedIn: true, sessionEpoch: 1, activeAccount: {accountHash: 'a1', testnetOverrides: {VRSC: 'VRSCTEST'}}},
};

jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => ({getState: () => mockState})}));
jest.mock('@react-navigation/native', () => {
  const {useEffect} = require('react');
  return {useFocusEffect: fn => useEffect(fn, [fn])};
});
jest.mock('../../components/StepScreen', () => props => {
  mockStep = props;
  return null;
});
jest.mock('../../components/Sheet', () => props => {
  mockSheet = props;
  return null;
});
jest.mock('../../components/StepIcons', () => () => null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/ValuButton', () => () => null);
jest.mock('../../components/useAfterDismiss', () => ({useAfterDismiss: () => ({after: (k, fn) => fn(), dismissed: () => {}})}));
jest.mock('../../../utils/services/ValuProvider', () => ({
  getSumsubSdkToken: jest.fn(),
  checkAttestationStatus: (...a) => mockStatus(...a),
}));
jest.mock('../../../utils/auth/authBox', () => ({requestAttestationData: async () => mockProof}));
// The NetInfo check of sumsubSdk.js (isPhoneOffline).
let mockPhoneOffline = false;
beforeEach(() => {
  mockPhoneOffline = false;
});
jest.mock('../../../utils/sumsub/sumsubSdk', () => ({
  SUMSUB_OUTCOME: {APPROVED: 'approved', PENDING: 'pending', REJECTED: 'rejected', INCOMPLETE: 'incomplete', ERROR: 'error'},
  isSumsubOffline: e => e?.offline === true,
  isPhoneOffline: async () => mockPhoneOffline,
  launchSumsubSdk: (...a) => mockLaunch(...a),
}));

import IdentityCheck from '../IdentityCheck';
import {IDENTITY, identityStateOf, loadIdentityStatus, stateAfterOutcome} from '../proofOfPersonhoodStatus';
import {resetIdentityCheckMemory} from '../useIdentityCheck';
import {clearIdentityRecord, markIdentityStarted, readIdentityStarted, resetIdentityHidden} from '../../state/identityState';

const reply = data => mockStatus.mockResolvedValue({reply: {success: true, data}});
const review = (reviewStatus, reviewAnswer = null, reviewRejectType = null, reasonCode = null) => ({
  reviewStatus,
  reviewAnswer,
  reviewRejectType,
  reasonCode,
});

const A1_ID = {fqn: 'ann_1234.valuid@', label: 'ann_1234', identityAddress: 'iAnn', network: 'VRSCTEST', status: 'registered', linked: true, seen: true};
let mockFocused = true;
let tree;
async function open() {
  const navigation = {goBack: jest.fn(), isFocused: () => mockFocused};
  await act(async () => {
    tree = create(<IdentityCheck navigation={navigation} />);
  });
  return navigation;
}

const press = async () => {
  await act(async () => {
    await mockStep.actions.props.onPress();
  });
};

beforeEach(async () => {
  jest.clearAllMocks();
  resetIdentityCheckMemory();
  mockStep = null;
  mockSheet = null;
  mockProof = {};
  mockState.authentication.activeAccount.accountHash = 'a1';
  mockFocused = true;
  // The screen tests are about a profile that started a check: the app reads Valu only for such a
  // profile (sign-in only when needed, state/identityState.js). The last test covers the other.
  await require('@react-native-async-storage/async-storage').clear();
  await markIdentityStarted('a1');
  // And has a Valu ID: one identity check per app, none without a Valu ID (state/oneIdPerApp.js).
  // The last tests cover a profile without one.
  require('../../state/profileLook').resetProfileLookCache();
  await require('../../state/profileLook').writeValuId('a1', A1_ID);
});

describe('identity check state (C.4)', () => {
  it('reads the Sumsub review when the server sends it: pending, on hold, retry and final are told apart', () => {
    expect(identityStateOf({status: 'VALU_POL_PAYMENT_RECEIVED', review: null})).toBe(IDENTITY.NOT_STARTED);
    expect(identityStateOf({review: review('init')})).toBe(IDENTITY.STARTED);
    ['pending', 'queued', 'prechecked'].forEach(s => expect(identityStateOf({review: review(s)})).toBe(IDENTITY.IN_REVIEW));
    expect(identityStateOf({review: review('onHold')})).toBe(IDENTITY.ON_HOLD);
    // RETRY and REJECTED: the stored status is still an old one; the review decides.
    expect(identityStateOf({status: 'VALU_POL_PENDING', review: review('completed', 'RED', 'RETRY', 'selfie')})).toBe(IDENTITY.RETRY);
    expect(identityStateOf({status: 'VALU_POL_PENDING', review: review('completed', 'RED', 'FINAL', 'duplicate')})).toBe(IDENTITY.REJECTED);
  });

  it('approved without a linked VerusID is not proof ready; a VerusID never blocks the check', () => {
    const green = review('completed', 'GREEN');
    expect(identityStateOf({status: 'VALU_POL_READY', review: green, identity: {linked: false, provisioning: 'committed'}})).toBe(IDENTITY.APPROVED);
    expect(identityStateOf({status: 'VALU_POL_READY', review: green, identity: {linked: true, provisioning: 'registered'}})).toBe(IDENTITY.PROOF_READY);
    // linked null: the server could not read it: approved, not proof ready.
    expect(identityStateOf({status: 'VALU_POL_PENDING', review: green, identity: {linked: null, provisioning: null}})).toBe(IDENTITY.APPROVED);
    // VerusID states of the old flow: the check can start.
    ['VALU_POL_IDENTITY_PROVISIONED_PENDING', 'VALU_POL_IDENTITY_PROVISIONED', 'VALU_POL_IDENTITY_CONFIRMED'].forEach(status =>
      expect(identityStateOf({status, review: null})).toBe(IDENTITY.NOT_STARTED),
    );
  });

  it('falls back to VALU_POL_* from a server without the new fields (and when review is null)', () => {
    expect(identityStateOf({status: 'VALU_POL_PAYMENT_STARTED', paymentRequired: true})).toBe(IDENTITY.NOT_STARTED);
    expect(identityStateOf({status: 'VALU_POL_PENDING'})).toBe(IDENTITY.IN_REVIEW);
    expect(identityStateOf({status: 'VALU_POL_PENDING', review: null})).toBe(IDENTITY.IN_REVIEW);
    expect(identityStateOf({status: 'VALU_POL_READY'})).toBe(IDENTITY.PROOF_READY);
    expect(identityStateOf({status: 'VALU_POL_READY', identity: {linked: false}})).toBe(IDENTITY.APPROVED);
    expect(identityStateOf({})).toBe(IDENTITY.NOT_STARTED);
    expect(identityStateOf(undefined)).toBe(IDENTITY.NOT_STARTED);
  });

  it('keeps the SDK outcome while the server is behind, but never over a decision', () => {
    expect(stateAfterOutcome(IDENTITY.NOT_STARTED, {outcome: 'pending'})).toBe(IDENTITY.IN_REVIEW);
    expect(stateAfterOutcome(IDENTITY.RETRY, {outcome: 'pending'})).toBe(IDENTITY.IN_REVIEW);
    expect(stateAfterOutcome(IDENTITY.NOT_STARTED, {outcome: 'incomplete'})).toBe(IDENTITY.STARTED);
    expect(stateAfterOutcome(IDENTITY.RETRY, {outcome: 'incomplete'})).toBe(IDENTITY.RETRY);
    expect(stateAfterOutcome(IDENTITY.STARTED, {outcome: 'rejected', status: 'TemporarilyDeclined'})).toBe(IDENTITY.RETRY);
    expect(stateAfterOutcome(IDENTITY.STARTED, {outcome: 'rejected', status: 'FinallyRejected'})).toBe(IDENTITY.REJECTED);
    expect(stateAfterOutcome(IDENTITY.REJECTED, {outcome: 'approved'})).toBe(IDENTITY.REJECTED);
    expect(stateAfterOutcome(IDENTITY.STARTED, {outcome: 'approved'})).toBe(IDENTITY.APPROVED);
  });

  it('loads: the proof in the wallet wins; a reason code only for a red answer; a failed read throws', async () => {
    mockProof = {x: {name: 'Valu Proof of Personhood'}};
    await expect(loadIdentityStatus()).resolves.toEqual({state: IDENTITY.DONE, reasonCode: null});
    expect(mockStatus).not.toHaveBeenCalled();
    mockProof = {};
    reply({status: 'VALU_POL_PENDING', review: review('completed', 'RED', 'RETRY', 'document_quality')});
    await expect(loadIdentityStatus()).resolves.toEqual({state: IDENTITY.RETRY, reasonCode: 'document_quality'});
    mockStatus.mockResolvedValue({reply: {success: false, error: 'server text'}});
    await expect(loadIdentityStatus()).rejects.toThrow('status');
  });
});

describe('Identity check screen', () => {
  it('shows the server error with Try again, never the server text', async () => {
    mockStatus.mockResolvedValueOnce({reply: {success: false, error: 'server text'}});
    await open();
    expect(mockStep.body).toMatch(/could not reach Valu/);
    expect(`${mockStep.title} ${mockStep.body}`).not.toMatch(/server text/);
    reply({status: 'VALU_POL_PAYMENT_STARTED', paymentRequired: true});
    await press();
    expect(mockStep.title).toBe('Verify your identity');
    expect(mockStep.actions.props.label).toBe('Verify now');
  });

  it('offers no purchase: a payment status still opens the check', async () => {
    reply({status: 'VALU_POL_PAYMENT_STARTED', paymentRequired: true});
    await open();
    mockLaunch.mockResolvedValue({outcome: 'incomplete', status: 'Incomplete'});
    await press();
    expect(mockLaunch).toHaveBeenCalledWith(expect.any(Function), {}, {shouldLaunch: expect.any(Function)});
    expect(JSON.stringify([mockStep.title, mockStep.body])).not.toMatch(/\$|Purchase|old wallet/i);
    // Closed before sending: not finished.
    expect(mockStep.title).toBe('Finish your identity check');
  });

  it('shows in review after the SDK says pending, also on a new read while the server is behind', async () => {
    reply({review: null, status: 'VALU_POL_PAYMENT_RECEIVED'});
    await open();
    mockLaunch.mockResolvedValue({outcome: 'pending', status: 'Pending'});
    await press();
    expect(mockStep.title).toBe('Identity check in review');
    expect(mockStep.actions.props.label).toBe('Done');
    // A second screen (Home, or this one again) reads the same lagging server state.
    await act(async () => tree.unmount());
    await open();
    expect(mockStep.title).toBe('Identity check in review');
    // The server moves on: its state shows.
    reply({review: review('completed', 'RED', 'RETRY', 'selfie')});
    await act(async () => tree.unmount());
    await open();
    expect(mockStep.title).toBe('Check your ID again');
    expect(mockStep.body).toBe('Your face did not match your document.');
    expect(mockStep.actions.props.label).toBe('Try again');
  });

  // Review 2026-12-19 (Rule 1 of state/oneIdPerApp.js): the Profile tab opens this screen for the
  // status of a check a profile without a Valu ID has; the server then asks for a new try. The
  // status stays, nothing starts or resumes the check.
  it('no Valu ID: in review that turns to try again (or not finished) shows the status with Done, no "Try again"', async () => {
    await require('../../state/profileLook').writeValuId('a1', null);
    require('../../state/profileLook').resetProfileLookCache();
    reply({review: review('pending')});
    await open();
    expect(mockStep.title).toBe('Identity check in review');
    reply({review: review('completed', 'RED', 'RETRY', 'selfie')});
    await act(async () => tree.unmount());
    await open();
    expect(mockStep.title).toBe('Check your ID again');
    expect(mockStep.actions.props.label).toBe('Done');
    expect(mockStep.actions.props.testID).toBe('identity-done');
    await press();
    expect(mockLaunch).not.toHaveBeenCalled();
    reply({review: review('init')});
    await act(async () => tree.unmount());
    await open();
    expect(mockStep.actions.props.label).toBe('Done');
    // With its Valu ID: "Try again" as before.
    await require('../../state/profileLook').writeValuId('a1', A1_ID);
    reply({review: review('completed', 'RED', 'RETRY', 'selfie')});
    await act(async () => tree.unmount());
    await open();
    expect(mockStep.actions.props.label).toBe('Try again');
  });

  it('a final rejection has no way to try again', async () => {
    reply({review: review('completed', 'RED', 'FINAL', 'not_eligible')});
    await open();
    expect(mockStep.title).toBe('We could not verify your identity');
    expect(mockStep.actions.props.label).toBe('Done');
    await press();
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  it('opens the error sheet with fixed texts when the token fails ("Payment not received" too), and Try again starts again', async () => {
    reply({review: null});
    await open();
    mockLaunch.mockRejectedValueOnce(new Error('Payment not received token abc.def https://example.test'));
    await press();
    expect(mockSheet.visible).toBe(true);
    expect(mockSheet.title).toBe('The identity check could not start');
    expect(JSON.stringify([mockSheet.title, mockSheet.body])).not.toMatch(/abc\.def|https|Payment/);
    // One blue Try again (a lone sheet button, Max 2026-12-15); the handle, a drag and Back close the sheet.
    expect(mockSheet.buttons.map(b => [b.label, b.variant])).toEqual([['Try again', 'accent']]);
    mockLaunch.mockResolvedValueOnce({outcome: 'incomplete'});
    await act(async () => mockSheet.buttons[0].onPress());
    expect(mockLaunch).toHaveBeenCalledTimes(2);
  });

  it('says to check the connection when the phone is offline', async () => {
    reply({review: null});
    await open();
    mockLaunch.mockRejectedValueOnce(Object.assign(new Error('No internet connection'), {offline: true}));
    await press();
    expect(mockSheet.visible).toBe(true);
    expect(mockSheet.title).toBe('No internet connection');
    expect(mockSheet.body).toBe('Check your connection and try again.');
  });

  it('does not open the SDK screens when the user left while the token loaded', async () => {
    reply({review: null});
    await open();
    let shouldLaunch;
    mockLaunch.mockImplementation(async (get, payload, options) => {
      shouldLaunch = options.shouldLaunch;
      return {outcome: 'incomplete'};
    });
    await press();
    expect(shouldLaunch()).toBe(true);
    mockFocused = false;
    expect(shouldLaunch()).toBe(false);
    mockFocused = true;
    mockState.authentication.activeAccount.accountHash = 'a2';
    expect(shouldLaunch()).toBe(false);
    mockState.authentication.activeAccount.accountHash = 'a1';
    await act(async () => tree.unmount());
    expect(shouldLaunch()).toBe(false);
  });

  it('keeps the SDK outcome even when the screen closes during the read after the SDK', async () => {
    reply({review: null});
    await open();
    let answer;
    mockLaunch.mockResolvedValue({outcome: 'pending', status: 'Pending'});
    // The read before the SDK (S0: no check on the server), then the read after it, which waits.
    mockStatus.mockResolvedValueOnce({reply: {success: true, data: {review: null}}});
    mockStatus.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    act(() => {
      mockStep.actions.props.onPress();
    });
    await act(async () => {});
    await act(async () => tree.unmount());
    await act(async () => answer({reply: {success: true, data: {review: null}}}));
    await open();
    expect(mockStep.title).toBe('Identity check in review');
  });

  it('uses the reason of the read after the SDK, not an older one', async () => {
    reply({review: review('completed', 'RED', 'RETRY', 'selfie')});
    await open();
    expect(mockStep.body).toBe('Your face did not match your document.');
    mockLaunch.mockResolvedValue({outcome: 'rejected', status: 'TemporarilyDeclined'});
    reply({review: review('completed', 'RED', 'RETRY', 'document_quality')});
    await press();
    expect(mockStep.body).toBe('The photo of your document was not clear.');
  });

  it('a token for the SDK (also a later refresh) only for the account and session that started it', async () => {
    const ValuProvider = require('../../../utils/services/ValuProvider');
    ValuProvider.getSumsubSdkToken.mockResolvedValue({success: true, data: {token: 't'}});
    reply({review: null});
    await open();
    let getToken;
    mockLaunch.mockImplementation(async get => {
      getToken = get;
      return {outcome: 'incomplete'};
    });
    await press();
    await expect(getToken({})).resolves.toEqual({success: true, data: {token: 't'}});
    mockState.authentication.sessionEpoch = 2;
    await expect(getToken({})).rejects.toThrow();
    mockState.authentication.sessionEpoch = 1;
    ValuProvider.getSumsubSdkToken.mockImplementation(async () => {
      mockState.authentication.activeAccount.accountHash = 'a2';
      return {success: true, data: {token: 'other'}};
    });
    await expect(getToken({})).rejects.toThrow();
  });
});

describe('sign-in only when needed', () => {
  it('a profile that never pressed Verify now: no Valu request, the check is not started (S0)', async () => {
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    reply({review: null});
    await open();
    expect(mockStatus).not.toHaveBeenCalled();
    expect(mockStep.title).toBe('Verify your identity');
    // Verify now reads Valu first (no check there), opens the check and reads Valu after it.
    mockLaunch.mockResolvedValueOnce({outcome: 'pending', status: 'Pending'});
    await press();
    expect(mockLaunch).toHaveBeenCalledTimes(1);
    expect(mockStatus).toHaveBeenCalledTimes(2);
    expect(mockStep.title).toBe('Identity check in review');
    // The check started: stored (after a restart too).
    resetIdentityHidden();
    expect(await readIdentityStarted('a1')).toBe(true);
  });

  // A check started in the old UI, or before this build, has no Verify now flag: S0 is local.
  it('Verify now on S0 when Valu already has a check: shows its state, the SDK does not open', async () => {
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    reply({review: review('pending')});
    await open();
    expect(mockStep.title).toBe('Verify your identity');
    await press();
    expect(mockStatus).toHaveBeenCalledTimes(1);
    expect(mockLaunch).not.toHaveBeenCalled();
    expect(mockStep.title).toBe('Identity check in review');
    expect(mockSheet.visible).toBe(false);
    // Valu has a check: stored.
    resetIdentityHidden();
    expect(await readIdentityStarted('a1')).toBe(true);
  });

  // iOS round a3r5 (2026-12-15): the check was started on another phone, or before the profile was
  // recovered here: S0 on this phone, started on Valu. Verify now opens the check at once, as
  // Continue would; the user does not press a second time.
  it('Verify now on S0 when Valu has an unfinished check: the SDK opens at once', async () => {
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    reply({review: review('init')});
    await open();
    expect(mockStep.title).toBe('Verify your identity');
    mockLaunch.mockResolvedValueOnce({outcome: 'incomplete', status: 'Incomplete'});
    await press();
    expect(mockLaunch).toHaveBeenCalledTimes(1);
    expect(mockStep.title).toBe('Finish your identity check');
  });

  // Device round 2026-12-15: offline at S0 one phone showed "No internet connection" (the SDK
  // launch) and the other "The identity check could not start" (the read before it). One sheet now.
  it('offline at S0: the read before the check shows the same offline sheet as the SDK launch, at once', async () => {
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    await open();
    mockPhoneOffline = true;
    await press();
    expect(mockStatus).not.toHaveBeenCalled();
    expect(mockLaunch).not.toHaveBeenCalled();
    expect([mockSheet.visible, mockSheet.title, mockSheet.body]).toEqual([true, 'No internet connection', 'Check your connection and try again.']);
    expect(mockSheet.buttons.map(b => b.label)).toEqual(['Try again']);
    // No check started: nothing stored that counts as one after a restart (state/oneIdPerApp.js
    // Rule 2 reads the stored flag of the other profiles).
    resetIdentityHidden();
    expect(await readIdentityStarted('a1')).toBe(false);
  });

  it('the connection goes during the read before the check: the offline sheet too; another failed read: could not start', async () => {
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    await open();
    mockStatus.mockImplementationOnce(async () => {
      mockPhoneOffline = true;
      throw new Error('Network Error');
    });
    await press();
    expect(mockLaunch).not.toHaveBeenCalled();
    expect(mockSheet.title).toBe('No internet connection');
    await act(async () => tree.unmount());

    mockPhoneOffline = false;
    await clearIdentityRecord('a1');
    resetIdentityCheckMemory();
    await open();
    mockStatus.mockRejectedValueOnce(new Error('500'));
    await press();
    expect(mockSheet.title).toBe('The identity check could not start');
  });
});

describe('a refresh while the error sheet is open', () => {
  const {useIdentityCheck} = require('../useIdentityCheck');
  let check;
  function Harness() {
    check = useIdentityCheck({navigation: {isFocused: () => true}});
    return null;
  }

  // A profile that started a check (Valu said not started yet): the S0 read of Verify now fails,
  // connectivity returns, a foreground refresh records in review (S2). (A failed read stores no
  // "started": a profile that never started one makes no refresh read.)
  async function failThenReview() {
    resetIdentityCheckMemory();
    reply({review: null});
    await act(async () => {
      tree = create(<Harness />);
    });
    await act(async () => check.reload());
    expect(check.state).toBe(IDENTITY.NOT_STARTED);
    mockStatus.mockRejectedValueOnce(Object.assign(new Error('Network Error'), {offline: true}));
    await act(async () => check.verify());
    expect(check.sheetProps.visible).toBe(true);
    const staleTryAgain = check.sheetProps.buttons[0].onPress;
    reply({review: review('pending')});
    await act(async () => check.reload());
    expect(check.state).toBe(IDENTITY.IN_REVIEW);
    return staleTryAgain;
  }

  it('closes the stale error sheet', async () => {
    await failThenReview();
    expect(check.sheetProps.visible).toBe(false);
    expect(mockLaunch).not.toHaveBeenCalled();
  });

  it('Try again does not open the SDK for a check already in review', async () => {
    const staleTryAgain = await failThenReview();
    await act(async () => staleTryAgain());
    expect(mockLaunch).not.toHaveBeenCalled();
    expect(check.state).toBe(IDENTITY.IN_REVIEW);
    expect(check.busy).toBe(false);
  });
});
