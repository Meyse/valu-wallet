// Home's activity rows from the stored credentials: an empty list while the store text decrypts is
// not "nothing stored" (Home shows sample rows only after the read has finished and found nothing).
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {attestation: {}, authentication: {signedIn: true}};
let mockFinish;
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState)}));
jest.mock('../../../utils/auth/authBox', () => ({
  requestAttestationData: () => new Promise(resolve => (mockFinish = resolve)),
}));
jest.mock('../../components/ValuButton', () => () => null);
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';
import {useCredentialActivity} from '../HomeRequests';

let seen;
function Probe() {
  seen = useCredentialActivity();
  return null;
}

it('does not count the empty list as loaded while the stored credentials decrypt', async () => {
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  // No store text yet: nothing stored, loaded.
  expect(seen.loaded).toBe(true);
  expect(seen.rows).toEqual([]);
  // The store text arrives after unlock: not loaded until it is decrypted.
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted'};
  await act(async () => {
    tree.update(<Probe />);
  });
  expect(seen.loaded).toBe(false);
  await act(async () => mockFinish({}));
  expect(seen.loaded).toBe(true);
});

it('counts a stored item that has no time, so Home does not show sample rows beside it', async () => {
  const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
  const {buildStoreEntry} = require('../credentialStore');
  const {describeCredential} = require('../credentialFormat');
  const f = require('./fixtures/humanpass-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient});
  for (const entry of Object.values(store)) delete entry.timestamp;
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-no-time'};
  await act(async () => {
    create(<Probe />);
  });
  await act(async () => mockFinish(store));
  expect(seen.loaded).toBe(true);
  expect(seen.rows).toEqual([]);
  expect(seen.count).toBe(1);
});

it('reads the store again on retry after a read that failed', async () => {
  const {useStoredCredentials} = require('../useStoredCredentials');
  let stored;
  function StoreProbe() {
    stored = useStoredCredentials();
    return null;
  }
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-unreadable'};
  let fail;
  const authBox = require('../../../utils/auth/authBox');
  const spy = jest.spyOn(authBox, 'requestAttestationData').mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  await act(async () => {
    create(<StoreProbe />);
  });
  await act(async () => fail(new Error('decrypt failed')));
  expect(stored.error).toBe(true);
  expect(stored.loaded).toBe(true);
  await act(async () => stored.retry());
  // The read runs again: not loaded until it ends, then read without an error.
  expect(stored.loaded).toBe(false);
  await act(async () => mockFinish({}));
  expect(stored.loaded).toBe(true);
  expect(stored.error).toBe(false);
  spy.mockRestore();
});

it('names a share Signed when the request gave no response address, Shared when it did', async () => {
  const {rememberShare, clearRequests} = require('../credentialRequests');
  mockState.attestation = {};
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => mockFinish && mockFinish({}));
  await act(async () => {
    rememberShare('aa'.repeat(20), 'Gym', true);
    rememberShare('bb'.repeat(20), 'Bar', false);
  });
  expect(seen.rows.map(r => [r.title, r.body]).sort()).toEqual([['Bar', 'Shared'], ['Gym', 'Signed']]);
  await act(async () => clearRequests());
  await act(async () => tree.unmount());
});
