// getidentitycontent names an ID under a namespace without the chain ("paq1230pa.Champions@"). The names and addresses are
// answers of api.verustest.net and api.verus.services, 2026-12-30.
const mockContent = jest.fn();
jest.mock('../../vrpc/vrpcInterface', () => ({__esModule: true, default: {getEndpoint: () => ({getIdentityContent: mockContent})}}));

import {nameAndParentAddrToIAddr, NULL_I_ADDR} from 'verus-typescript-primitives';
import {getIdentityContent} from '../../api/channels/verusid/requests/getIdentityContent';

const VRSCTEST = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const VRSC = 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV';
const CHAMPIONS = 'iGxJZS81n4AEuQkyiotSMr7cPCPYyddC3y';
const PAQ = 'iGxeXyGz5JaAqu4WGQnF3bzKcaAzzoT5VZ';
const DEEP = nameAndParentAddrToIAddr('deep', PAQ);
const answer = (fullyqualifiedname, name, parent, identityaddress) => ({result: {fullyqualifiedname, status: 'active', identity: {name, parent, identityaddress}}});
const ask = (system, lookup, ...given) => {
  mockContent.mockResolvedValueOnce(answer(...given));
  return getIdentityContent(system, lookup);
};

it.each([
  ['an ID under a namespace', VRSCTEST, PAQ, 'paq1230pa.Champions@', 'paq1230pa', CHAMPIONS],
  ['a top-level ID', VRSCTEST, CHAMPIONS, 'Champions.VRSCTEST@', 'Champions', VRSCTEST],
  ['an ID under two namespaces', VRSCTEST, DEEP, 'deep.paq1230pa.Champions@', 'deep', PAQ],
  ['a name with other capitals', VRSCTEST, PAQ, 'PAQ1230pa.CHAMPIONS@', 'PAQ1230pa', CHAMPIONS],
  ['a name with spaces', VRSC, 'i5v3h9FWVdRFbNHU7DfcpGykQjRaHtMqu7', 'Verus Coin Foundation.VRSC@', 'Verus Coin Foundation', VRSC],
  ['an ID under a namespace on mainnet', VRSC, 'i3f7tSctFkiPpiedY8QR5Tep9p4qDVebDx', 'Bridge.vETH@', 'Bridge', 'i9nwxtKuVYX4MSbeULLiK2ttVi6rUEhh4X'],
  ['the chain itself', VRSC, VRSC, 'VRSC@', 'VRSC', NULL_I_ADDR],
])('takes %s', async (_, system, address, fqn, name, parent) => {
  const found = await ask(system, address, fqn, name, parent, address);
  expect(found.error).toBeUndefined();
  expect(found.result.identity.identityaddress).toBe(address);
});

it('takes an ID that was asked for by its name', async () => {
  expect((await ask(VRSCTEST, 'paq1230pa.Champions@', 'paq1230pa.Champions@', 'paq1230pa', CHAMPIONS, PAQ)).error).toBeUndefined();
});

it.each([
  ['another ID, in itself correct', PAQ, 'Champions.VRSCTEST@', 'Champions', VRSCTEST, CHAMPIONS],
  ['the name of another ID with the asked address', PAQ, 'Champions.VRSCTEST@', 'Champions', VRSCTEST, PAQ],
  ['another parent', PAQ, 'paq1230pa.VRSCTEST@', 'paq1230pa', VRSCTEST, PAQ],
  ['another address with the asked name', PAQ, 'paq1230pa.Champions@', 'paq1230pa', CHAMPIONS, CHAMPIONS],
  ['no parent', PAQ, 'paq1230pa.Champions@', 'paq1230pa', undefined, PAQ],
  ['another ID for a name', 'paq1230pa.Champions@', 'Champions.VRSCTEST@', 'Champions', VRSCTEST, CHAMPIONS],
])('refuses %s', async (_, lookup, fqn, name, parent, address) => {
  const found = await ask(VRSCTEST, lookup, fqn, name, parent, address);
  expect(found.result).toBeUndefined();
  expect(found.error.code).toBe(-1);
});

it('refuses an answer without an identity', async () => {
  mockContent.mockResolvedValueOnce({result: {}});
  expect((await getIdentityContent(VRSCTEST, PAQ)).error.code).toBe(-1);
});
