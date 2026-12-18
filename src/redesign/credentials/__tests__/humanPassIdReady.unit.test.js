// The HumanPass comes seconds after the Valu ID is ready (Android testnet run, 2026-12-18: the pass
// reached Home 10.5 minutes after the approval, about 8 minutes after it could exist; the fetch
// backed off while the new Valu ID was being made). Max, 2026-12-18: while the ID is being made a
// "no offer" answer is tried again after 15 s, with no growth; the moment the ID is ready Home reads
// the status and fetches at once (Home in front; else when it comes to the front). Real failures
// keep the long gaps. The clock is mocked (fake timers).
import React from 'react';
import {act, create} from 'react-test-renderer';
import {IDENTITY} from '../proofOfPersonhoodStatus';
import {useHumanPassOffer} from '../useHumanPassOffer';

let mockState;
let mockDeps;
const mockStore = {getState: () => mockState};
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => mockStore}));
jest.mock('../useStoredCredentials', () => ({useStoredCredentials: () => ({loaded: true, current: true, error: null, items: []})}));
jest.mock('../credentialRequests', () => ({...jest.requireActual('../credentialRequests'), useKeptRequestsRead: () => true}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => ({
  updateAttestationTypeForUser: async (hash, type, build) => {
    const next = build({...mockStoreData});
    mockSave(next);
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

const {clearRequests} = require('../credentialRequests');
const {ID_WAIT_MS, ID_WAIT_TRIES, RETRY_MIN_MS, VALU_HUMANPASS_ISSUER, offerHexOf, resetHumanPassMemory} = require('../humanPassOffer');
const {decodeHostedPacket, hostedBytes, readOffer} = require('../credentialOffer');
const {parseRequestHex} = require('../credentialRequests');
const {describeCredential} = require('../credentialFormat');
const labPass = require('./fixtures/humanpass-none.json');

// The server's answers while the Valu ID is not on the chain (HTTP 201): never shown.
const NOT_FOUND = {error: 'User identity not found', success: false};
const offline = () => Object.assign(new Error('Network Error'), {code: 'NETWORK'});
const card = {name: 'HumanPass', type: 'pass/humanpass', kind: 'pass', issuer: {name: 'ValuAttestation@'}};
const checkedPass = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(labPass.dataHex));
  signatureData.identityID = VALU_HUMANPASS_ISSUER.VRSCTEST;
  return {phase: 'ready', result: {card: {...describeCredential(mmrDescriptor), name: 'HumanPass', issuer: {iAddress: signatureData.identityID}}, mmrDescriptor, signatureData}};
};
// The new Valu ID: the recipient of the lab pass.
const ID = readOffer(parseRequestHex(offerHexOf(labPass.deeplink))).requiredRecipient;
const MAKING = {status: 'registering', linked: false, identityAddress: ID};
const READY = {status: 'registered', linked: true, identityAddress: ID};

function Probe(props) {
  useHumanPassOffer(props);
  return null;
}

describe('the HumanPass right after the Valu ID is ready', () => {
  let valu;
  let check;
  let tree;
  const reload = jest.fn(async () => null);
  const props = {state: IDENTITY.PROOF_READY, focused: true, active: true, reload, valuId: MAKING};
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
  // The fetch times (s after the first), Home in front for `ms`.
  const fetchTimes = async ms => {
    const times = [];
    let seen = fetches();
    for (let t = 1; t <= ms / 1000; t++) {
      await wait(1000);
      if (fetches() !== seen) {
        seen = fetches();
        times.push(t);
      }
    }
    return times;
  };
  const gaps = times => times.map((t, i) => t - (i ? times[i - 1] : 0));

  beforeEach(() => {
    jest.useFakeTimers();
    resetHumanPassMemory();
    clearRequests();
    reload.mockClear();
    mockState = {authentication: {signedIn: true, sessionEpoch: 1, activeAccount: {accountHash: 'acc1', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
    valu = {getValuAttestationStatus: jest.fn(async () => NOT_FOUND)};
    check = jest.fn(async () => checkedPass());
    mockStoreData = {};
    mockSave.mockReset();
    mockDeps = {valu, check, linkedIds: async () => ['iHolder'], hasProof: async () => false, dev: false};
  });
  afterEach(() => {
    act(() => tree?.unmount());
    tree = null;
    jest.useRealTimers();
  });

  it('while the Valu ID is being made: a try every 15 s, never longer, for 10 minutes', async () => {
    await render();
    expect(fetches()).toBe(1);
    const times = await fetchTimes(ID_WAIT_TRIES * ID_WAIT_MS);
    expect(times).toHaveLength(ID_WAIT_TRIES);
    expect(Math.max(...gaps(times))).toBe(ID_WAIT_MS / 1000);
    expect(stored()).toBe(0);
  });

  it('the moment the Valu ID is ready: a fetch at once, after a long wait too, and the pass is stored', async () => {
    // Offline meanwhile: the usual gaps grew to a minute.
    valu.getValuAttestationStatus.mockRejectedValue(offline());
    await render();
    await wait(5000 + 10000 + 20000 + 40000);
    expect(fetches()).toBe(5);
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    await wait(1000);
    expect(fetches()).toBe(5);
    await update({valuId: READY});
    expect(fetches()).toBe(6);
    expect(stored()).toBe(1);
  });

  it('APPROVED at the ready moment: the status is read at once (no wait for the 10 s timer)', async () => {
    await render({state: IDENTITY.APPROVED});
    expect(reload).not.toHaveBeenCalled();
    await update({state: IDENTITY.APPROVED, valuId: READY});
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetches()).toBe(0);
    // The read says linked: the fetch follows at once.
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    await update({valuId: READY});
    expect(fetches()).toBe(1);
    expect(stored()).toBe(1);
  });

  it('real failures keep the usual gaps while the ID is being made: offline (5, 10, 20, 40 s, then 1 min, 2 min)', async () => {
    valu.getValuAttestationStatus.mockRejectedValue(offline());
    await render();
    const times = await fetchTimes(5000 + 10000 + 20000 + 40000 + RETRY_MIN_MS + 2 * RETRY_MIN_MS);
    expect(gaps(times)).toEqual([5, 10, 20, 40, 60, 120]);
  });

  it('a refused offer (wrong signer) while the ID is being made: no new fetch until a later Home focus, also at the ready moment', async () => {
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    check.mockResolvedValueOnce({phase: 'refused', problem: 'bad-signature', card});
    await render();
    await wait(30 * 60 * 1000);
    await update({valuId: READY});
    await wait(60 * 1000);
    expect(fetches()).toBe(1);
    await update({valuId: READY, focused: false});
    await update({valuId: READY});
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });

  it('an offer for the new ID before the app linked it: kept (no new record), and stored at the ready moment', async () => {
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    check.mockResolvedValueOnce({phase: 'refused', problem: 'not-mine', card});
    await render({valuId: {...READY, linked: false}});
    expect(stored()).toBe(0);
    await update({valuId: READY});
    expect(check).toHaveBeenCalledTimes(2);
    expect(fetches()).toBe(1);
    expect(stored()).toBe(1);
  });

  it('the same after the 10 minutes of short tries: the kept offer is checked at once at the ready moment', async () => {
    await render();
    await wait(ID_WAIT_TRIES * ID_WAIT_MS);
    expect(fetches()).toBe(ID_WAIT_TRIES + 1);
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    check.mockResolvedValueOnce({phase: 'refused', problem: 'not-mine', card});
    await wait(5000);
    expect(fetches()).toBe(ID_WAIT_TRIES + 2);
    expect(stored()).toBe(0);
    await update({valuId: READY});
    expect(fetches()).toBe(ID_WAIT_TRIES + 2);
    expect(stored()).toBe(1);
  });

  it('an offer for another ID while the ID is being made is refused as before (not kept)', async () => {
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    check.mockResolvedValueOnce({phase: 'refused', problem: 'not-mine', card});
    await render({valuId: {...MAKING, identityAddress: 'iOtherId'}});
    await update({valuId: {...READY, identityAddress: 'iOtherId'}});
    await wait(30 * 60 * 1000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(fetches()).toBe(1);
  });

  it('PROOF_READY read while the app is in the background: no fetch there; one at once when it comes to the front', async () => {
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    await render({state: IDENTITY.APPROVED});
    await update({state: IDENTITY.APPROVED, active: false});
    await update({active: false});
    await wait(60 * 1000);
    expect(fetches()).toBe(0);
    await update({});
    expect(fetches()).toBe(1);
    expect(stored()).toBe(1);
  });

  it('the ready moment while the app is in the background: no fetch; one at once when Home comes to the front', async () => {
    await render();
    await update({active: false});
    await update({active: false, valuId: READY});
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    await wait(5 * 60 * 1000);
    expect(fetches()).toBe(1);
    await update({valuId: READY});
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });

  it('the ready moment while Home is under another screen: the fetch runs at once at the next Home focus', async () => {
    await render();
    await update({focused: false});
    await wait(5 * 60 * 1000);
    await update({focused: false, valuId: READY});
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    expect(fetches()).toBe(1);
    await update({valuId: READY});
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });

  it('the ready moment while a fetch is in flight: no second fetch', async () => {
    let answer;
    valu.getValuAttestationStatus.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)));
    await render();
    expect(fetches()).toBe(1);
    await update({valuId: READY});
    await wait(3000);
    expect(fetches()).toBe(1);
    valu.getValuAttestationStatus.mockResolvedValue({data: labPass.deeplink});
    await act(async () => {
      answer(NOT_FOUND);
      await flush();
    });
    expect(fetches()).toBe(1);
    // The next try within the short gap.
    await wait(ID_WAIT_MS);
    expect(fetches()).toBe(2);
    expect(stored()).toBe(1);
  });
});
