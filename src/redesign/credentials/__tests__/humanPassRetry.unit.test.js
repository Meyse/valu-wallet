// Home tries the HumanPass offer again by itself (iOS run on dfa830ce, 2026-12-17): the first
// POST /get-attestation came right after the Valu ID was registered and was refused ("Your linked
// identity is not controlled by this wallet", {error, success: false}, no record). Home stayed in
// front for 8 minutes without the row; only a tab switch fetched again. Now a fetch that brought no
// offer is tried again after 5 s, 10 s, 20 s, 40 s, then the usual gaps, while Home stays in front.
// Max, 2026-12-18: the fetched pass is then stored by itself (no request row): these tests expected
// the request row (offerOpen) for the fetched offer before; now they count the store writes.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {IDENTITY} from '../proofOfPersonhoodStatus';
import {useHumanPassOffer} from '../useHumanPassOffer';

let mockState;
let mockStored;
let mockDeps;
const mockStore = {getState: () => mockState};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => mockStore}));
jest.mock('../useStoredCredentials', () => ({useStoredCredentials: () => mockStored}));
jest.mock('../credentialRequests', () => ({...jest.requireActual('../credentialRequests'), useKeptRequestsRead: () => true}));
// The store (credentialStore.saveCredentialOnce: the locked update of the attestation dispatcher).
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => ({
  updateAttestationTypeForUser: async (hash, type, build) => {
    const next = build({...mockStoreData});
    await mockSave(next);
    mockStoreData = next;
    return next;
  },
}));
let mockStoreData;
const mockSave = jest.fn();
jest.mock('../humanPassOffer', () => {
  const actual = jest.requireActual('../humanPassOffer');
  return {...actual, offerHumanPass: args => actual.offerHumanPass(args, mockDeps)};
});

const {clearRequests, closeRequest, openRequests} = require('../credentialRequests');
const {RETRY_MIN_MS, VALU_HUMANPASS_ISSUER, keepHumanPassOffer, offerHexOf, resetHumanPassMemory} = require('../humanPassOffer');
const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
const {describeCredential} = require('../credentialFormat');
const labPass = require('./fixtures/humanpass-none.json');

const NOT_READY = {error: 'Your linked identity is not controlled by this wallet', success: false};
const card = {name: 'HumanPass', type: 'pass/humanpass', kind: 'pass', issuer: {name: 'ValuAttestation@'}};
// The lab pass as the check gives it, signed by the Valu identity of testnet (the profiles here).
const checkedPass = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(labPass.dataHex));
  signatureData.identityID = VALU_HUMANPASS_ISSUER.VRSCTEST;
  return {phase: 'ready', result: {card: {...describeCredential(mmrDescriptor), name: 'HumanPass', issuer: {iAddress: signatureData.identityID}}, mmrDescriptor, signatureData}};
};
const account = hash => ({accountHash: hash, testnetOverrides: {VRSC: 'VRSCTEST'}});

let last;
function Probe(props) {
  last = useHumanPassOffer(props);
  return null;
}

describe('the HumanPass offer is tried again while Home stays in front', () => {
  let valu;
  let check;
  let tree;
  const props = {state: IDENTITY.PROOF_READY, focused: true, active: true, reload: jest.fn(async () => null)};
  const flush = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  const render = async (extra = {}) => {
    await act(async () => {
      tree = create(<Probe {...props} {...extra} />);
      await flush();
    });
  };
  const update = async extra => {
    await act(async () => {
      tree.update(<Probe {...props} {...extra} />);
      await flush();
    });
  };
  // Time passes on Home: timers run and each started run finishes.
  const wait = async ms => {
    for (let left = ms; left > 0; left -= 1000) {
      await act(async () => {
        jest.advanceTimersByTime(Math.min(1000, left));
        await flush();
      });
    }
  };
  const fetches = () => valu.getValuAttestationStatus.mock.calls.length;
  const stored = () => mockSave.mock.calls.length;

  beforeEach(() => {
    jest.useFakeTimers();
    resetHumanPassMemory();
    clearRequests();
    mockState = {authentication: {signedIn: true, sessionEpoch: 1, activeAccount: account('acc1')}};
    mockStored = {loaded: true, current: true, error: null, items: []};
    valu = {getValuAttestationStatus: jest.fn(async () => ({data: labPass.deeplink}))};
    check = jest.fn(async () => checkedPass());
    mockStoreData = {};
    mockSave.mockReset();
    mockSave.mockImplementation(async () => {});
    mockDeps = {valu, check, linkedIds: async () => ['iHolder'], hasProof: async () => false, dev: false};
  });
  afterEach(() => {
    act(() => tree?.unmount());
    tree = null;
    jest.useRealTimers();
  });

  it('a first fetch refused as "identity not ready": tried again after 5 s, and the pass is stored', async () => {
    valu.getValuAttestationStatus.mockResolvedValueOnce(NOT_READY);
    await render();
    expect(fetches()).toBe(1);
    expect(stored()).toBe(0);
    await wait(5000);
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
    expect(last.offerOpen).toBe(false);
    // One successful fetch only: nothing more after it.
    await wait(30 * 60 * 1000);
    expect(fetches()).toBe(2);
  });

  it('refused again and again: tries at 5, 10, 20, 40 s gaps, then the usual gap (1 min, doubling)', async () => {
    valu.getValuAttestationStatus.mockResolvedValue(NOT_READY);
    await render();
    const seen = [];
    for (const gap of [5000, 10000, 20000, 40000, RETRY_MIN_MS, 2 * RETRY_MIN_MS]) {
      await wait(gap - 1000);
      seen.push(fetches());
      await wait(1000);
    }
    seen.push(fetches());
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(stored()).toBe(0);
  });

  it.each([
    ['Home loses focus', {focused: false}],
    ['the app goes to the background', {active: false}],
    ['the state moves on', {state: IDENTITY.DONE}],
  ])('stops when %s, and tries again on return', async (name, extra) => {
    valu.getValuAttestationStatus.mockResolvedValueOnce(NOT_READY);
    await render();
    await update(extra);
    await wait(10 * 60 * 1000);
    expect(fetches()).toBe(1);
    await update({});
    await wait(1000);
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });

  it('stops when a HumanPass is stored', async () => {
    valu.getValuAttestationStatus.mockResolvedValueOnce(NOT_READY);
    await render();
    mockStored = {...mockStored, items: [{card}]};
    await update({});
    await wait(10 * 60 * 1000);
    expect(fetches()).toBe(1);
  });

  it('stops on lock and on another profile', async () => {
    valu.getValuAttestationStatus.mockResolvedValue(NOT_READY);
    await render();
    mockState = {authentication: {signedIn: true, sessionEpoch: 2, activeAccount: account('acc2')}};
    await update({});
    await wait(10 * 60 * 1000);
    expect(fetches()).toBe(1);
    // Back to acc1, then locked: the due try finds no session and fetches nothing.
    mockState = {authentication: {signedIn: true, sessionEpoch: 3, activeAccount: account('acc1')}};
    await update({});
    mockState = {authentication: {signedIn: false, sessionEpoch: 3, activeAccount: account('acc1')}};
    await wait(10 * 60 * 1000);
    expect(fetches()).toBe(1);
  });

  it('a refused offer (its fetch made a record): no new fetch until a later Home focus', async () => {
    check.mockResolvedValueOnce({phase: 'refused', problem: 'bad-signature', card});
    await render();
    await wait(30 * 60 * 1000);
    expect(fetches()).toBe(1);
    expect(stored()).toBe(0);
    await update({focused: false});
    await update({});
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });

  it('a check that could not finish: the kept offer is checked again by itself, no new fetch', async () => {
    check.mockResolvedValueOnce({phase: 'refused', problem: 'network'});
    await render();
    await wait(RETRY_MIN_MS);
    expect(check).toHaveBeenCalledTimes(2);
    expect(fetches()).toBe(1);
    expect(stored()).toBe(1);
  });

  it('a failed store write: the same offer is stored by itself at the next gap, no new fetch', async () => {
    mockSave.mockRejectedValueOnce(new Error('disk full'));
    await render();
    expect(stored()).toBe(1);
    expect(Object.keys(mockStoreData)).toEqual([]);
    await wait(RETRY_MIN_MS);
    expect(stored()).toBe(2);
    expect(Object.keys(mockStoreData)).toHaveLength(1);
    expect(fetches()).toBe(1);
  });

  it('a request row kept from an earlier version stays a row (no store); dismissed, it stays away while Home stays in front, and comes back at a later focus', async () => {
    keepHumanPassOffer('acc1', offerHexOf(labPass.deeplink));
    await render();
    expect(last.offerOpen).toBe(true);
    await act(async () => {
      closeRequest(openRequests()[0].hex);
      await flush();
    });
    await wait(30 * 60 * 1000);
    expect(last.offerOpen).toBe(false);
    await update({active: false});
    await update({});
    await wait(5000);
    expect(last.offerOpen).toBe(false);
    await update({focused: false});
    await update({});
    expect(last.offerOpen).toBe(true);
    expect(fetches()).toBe(0);
    expect(stored()).toBe(0);
  });
});
