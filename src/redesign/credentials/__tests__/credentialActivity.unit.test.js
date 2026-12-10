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
