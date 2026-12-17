// Home waits for the HumanPass card by itself: while Home is open and in front and the check is
// APPROVED, the status is read every 10 s (stops at PROOF_READY, on blur or background, after 10 min).
import React from 'react';
import {act, create} from 'react-test-renderer';
import {IDENTITY} from '../proofOfPersonhoodStatus';
import {OFFER_POLL_MAX_MS, OFFER_POLL_MS, useHumanPassOffer} from '../useHumanPassOffer';

jest.mock('react-redux', () => ({useSelector: () => 'acc1', useStore: () => ({getState: () => ({})})}));
jest.mock('../useStoredCredentials', () => ({useStoredCredentials: () => ({loaded: true, current: true, error: null, items: []})}));
jest.mock('../credentialRequests', () => ({useOpenRequests: () => [], useKeptRequestsRead: () => true}));
jest.mock('../humanPassOffer', () => ({isHumanPassCard: () => false, offerHumanPass: jest.fn(async () => 'shown')}));

function Probe(props) {
  useHumanPassOffer(props);
  return null;
}

describe('the HumanPass offer waits for the Valu ID', () => {
  const reload = jest.fn(async () => null);
  const render = props => {
    let tree;
    act(() => {
      tree = create(<Probe state={IDENTITY.APPROVED} focused active reload={reload} {...props} />);
    });
    return tree;
  };
  beforeEach(() => {
    jest.useFakeTimers();
    reload.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('APPROVED on a shown Home: reads the status every 10 s, and stops after 10 minutes', () => {
    const tree = render();
    act(() => jest.advanceTimersByTime(OFFER_POLL_MS * 3));
    expect(reload).toHaveBeenCalledTimes(3);
    act(() => jest.advanceTimersByTime(OFFER_POLL_MAX_MS + OFFER_POLL_MS));
    const count = reload.mock.calls.length;
    act(() => jest.advanceTimersByTime(OFFER_POLL_MS * 5));
    expect(reload).toHaveBeenCalledTimes(count);
    act(() => tree.unmount());
  });

  it.each([
    ['Home not in front', {focused: false}],
    ['app in the background', {active: false}],
    ['PROOF_READY (the offer is fetched instead)', {state: IDENTITY.PROOF_READY}],
    ['a final state', {state: IDENTITY.REJECTED}],
  ])('no read: %s', (name, props) => {
    const tree = render(props);
    act(() => jest.advanceTimersByTime(OFFER_POLL_MS * 3));
    expect(reload).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('stops when the state moves on', () => {
    const tree = render();
    act(() => tree.update(<Probe state={IDENTITY.PROOF_READY} focused active reload={reload} />));
    act(() => jest.advanceTimersByTime(OFFER_POLL_MS * 3));
    expect(reload).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});
