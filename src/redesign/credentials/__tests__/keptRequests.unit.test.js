// Open requests and shared Activity kept per profile (Max 2026-12-17: "that should indeed survive").
// The encrypted attestation file is a plain object here, keyed by account hash and data type; its
// write refuses a profile that is not the open one, as writeAttestationType does. An app restart is
// a fresh copy of the module (its memory gone, the file kept).
import {GenericRequest} from 'verus-typescript-primitives';

const mockFile = {};
const mockAuth = {signedIn: true, activeAccount: {accountHash: 'A'}, sessionEpoch: 1};
const mockExpired = new Set();
let mockReadFails = false;
// The file holds each type as text (encrypted in the app; decryptkey is the identity here).
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => ({
  loadAttestationData: async () => {
    if (mockReadFails) throw new Error('unreadable');
    return mockFile;
  },
}));
jest.mock('../../../utils/auth/authBox', () => ({
  requestPassword: async scope => {
    if (!mockAuth.signedIn || scope?.accountHash !== mockAuth.activeAccount.accountHash) throw new Error('not this session');
    return 'pw';
  },
}));
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => ({
  updateAttestationTypeForUser: async (accountHash, type, build) => {
    if (!mockAuth.signedIn || mockAuth.activeAccount.accountHash !== accountHash) throw new Error('The account is not open');
    const entry = (mockFile[accountHash] = mockFile[accountHash] ?? {});
    entry[type] = JSON.stringify(build(entry[type] ? JSON.parse(entry[type]) : {}));
    return entry[type];
  },
}));
// The request's own expiry check: a test marks a request as expired.
jest.mock('../../../utils/deeplink/validator/authenticationRequestValidator', () => ({
  assertAuthenticationRequestsNotExpired: request => {
    if (mockExpired.has(request.toBuffer().toString('hex'))) throw new Error('Authentication request has expired.');
  },
}));

const hexOf = name => GenericRequest.fromWalletDeeplinkUri(require(`./fixtures/${name}.json`).deeplink).toBuffer().toString('hex');
const SHARE = hexOf('prove-18-none');
const OFFER = hexOf('gym-membership-none');
const ASKED = hexOf('first-last-name-attestation-partial');
const TYPE = 'valu_redesign_requests';
const flush = () => new Promise(r => setImmediate(r));

// A new app start: a fresh module, bound to the open profile session as Home binds it.
function start() {
  jest.resetModules();
  const mod = require('../credentialRequests');
  const scope = {accountHash: mockAuth.activeAccount.accountHash, sessionEpoch: mockAuth.sessionEpoch, getState: () => ({authentication: mockAuth})};
  mod.bindKeptRequests(scope);
  return {mod, scope};
}
const open = (as, sessionEpoch = 1, signedIn = true) => Object.assign(mockAuth, {signedIn, activeAccount: {accountHash: as}, sessionEpoch});

beforeEach(() => {
  for (const k of Object.keys(mockFile)) delete mockFile[k];
  mockExpired.clear();
  mockReadFails = false;
  open('A');
});

it('brings back the open rows and the shared Activity after a restart, for that profile only', async () => {
  const first = start().mod;
  first.rememberRequest(SHARE, {route: 'RedesignShareRequest'}); // not checked yet: not kept
  await flush();
  expect((mockFile.A?.[TYPE] ? JSON.parse(mockFile.A[TYPE]).open : [])).toEqual([]);
  first.rememberRequest(SHARE, {kind: 'share', title: 'CredentialLab@', body: 'Asks for Over 18'});
  first.rememberRequest(OFFER, {kind: 'credential', title: 'Gym@', body: 'Gym membership'});
  first.rememberShare(ASKED, 'Site@', false, 'HumanPass');
  await flush();

  const again = start();
  expect(await again.mod.loadKeptRequests(again.scope)).toBe(true);
  expect(again.mod.openRequests().map(r => [r.hex, r.title, r.route])).toEqual([
    [OFFER, 'Gym@', 'RedesignReceiveCredential'],
    [SHARE, 'CredentialLab@', 'RedesignShareRequest'],
  ]);
  expect(again.mod.sharedActivity()).toEqual([expect.objectContaining({title: 'Site@', itemName: 'HumanPass', signedOnly: false})]);
  expect(again.mod.requestAnswered(ASKED)).toBe(true);

  // Another profile, and a locked app: nothing.
  open('B');
  const other = start();
  expect(await other.mod.loadKeptRequests(other.scope)).toBe(true);
  expect(other.mod.openRequests()).toEqual([]);
  expect(other.mod.sharedActivity()).toEqual([]);
  expect(other.mod.requestAnswered(ASKED)).toBe(false);
  open('A', 2, false);
  const locked = start();
  expect(await locked.mod.loadKeptRequests(locked.scope)).toBe(false);
  expect(locked.mod.openRequests()).toEqual([]);
});

it('keeps only the words of a shared row: no shared value, no response, no request', async () => {
  const {mod} = start();
  mod.rememberShare(ASKED, 'Site@', false, 'HumanPass');
  mod.rememberShare(SHARE, 'Other@', true, 'HumanPass');
  await flush();
  const [signed, entry] = JSON.parse(mockFile.A[TYPE]).shared;
  expect(Object.keys(entry).sort()).toEqual(['at', 'itemName', 'key', 'signedOnly', 'title']);
  expect(entry).toMatchObject({title: 'Site@', itemName: 'HumanPass', signedOnly: false});
  // The signed-only row says "Signed": the item's name is not kept.
  expect(signed).toMatchObject({title: 'Other@', itemName: null, signedOnly: true});
  expect(mockFile.A[TYPE]).not.toContain(ASKED.slice(0, 64));
});

it('removes the kept request at Dismiss, Accept or a refusal (closeRequest) and at Send', async () => {
  const {mod} = start();
  mod.rememberRequest(SHARE, {kind: 'share', title: 'CredentialLab@', body: 'Asks for Over 18'});
  mod.rememberRequest(OFFER, {kind: 'credential', title: 'Gym@', body: 'Gym membership'});
  await flush();
  expect(JSON.parse(mockFile.A[TYPE]).open).toHaveLength(2);
  mod.closeRequest(OFFER);
  mod.rememberShare(SHARE, 'CredentialLab@');
  await flush();
  expect(JSON.parse(mockFile.A[TYPE]).open).toEqual([]);
  const again = start();
  await again.mod.loadKeptRequests(again.scope);
  expect(again.mod.openRequests()).toEqual([]);
  expect(again.mod.requestAnswered(SHARE)).toBe(true);
});

it('drops a kept request that has expired or was answered, from the rows and from the file', async () => {
  const {mod} = start();
  mod.rememberRequest(SHARE, {kind: 'share', title: 'CredentialLab@', body: 'Asks for Over 18'});
  mod.rememberRequest(OFFER, {kind: 'credential', title: 'Gym@', body: 'Gym membership'});
  await flush();
  // Answered, but the close did not reach the file (the app stopped): the answer mark wins.
  mockFile.A[TYPE] = JSON.stringify({...JSON.parse(mockFile.A[TYPE]), answered: [{ref: mod.requestRef(SHARE), at: Date.now()}]});
  mockExpired.add(OFFER);
  const again = start();
  await again.mod.loadKeptRequests(again.scope);
  await flush();
  expect(again.mod.openRequests()).toEqual([]);
  expect(JSON.parse(mockFile.A[TYPE]).open).toEqual([]);
});

it('a failed read keeps the rows of the session', async () => {
  const {mod, scope} = start();
  mod.rememberRequest(OFFER, {kind: 'credential', title: 'Gym@', body: 'Gym membership'});
  mockReadFails = true;
  expect(await mod.loadKeptRequests(scope)).toBe(false);
  expect(mod.openRequests().map(r => r.hex)).toEqual([OFFER]);
});

it('a kept HumanPass offer is the profile offer after a restart: shown again after its check, no new record', async () => {
  const PASS = hexOf('humanpass-none');
  start().mod.rememberRequest(PASS, {kind: 'pass', title: 'ValuAttestation@', body: 'HumanPass', humanPassOf: 'A'});
  await flush();
  jest.resetModules();
  const mod = require('../credentialRequests');
  const offer = require('../humanPassOffer');
  const scope = {accountHash: 'A', sessionEpoch: 1, getState: () => ({authentication: mockAuth})};
  mod.bindKeptRequests(scope);
  await mod.loadKeptRequests(scope);
  expect(mod.openRequests()).toEqual([expect.objectContaining({hex: PASS, humanPassOf: 'A'})]);
  const valu = {getValuAttestationStatus: jest.fn()};
  const check = jest.fn(async () => ({phase: 'ready', result: {card: {kind: 'pass', name: 'HumanPass', issuer: {name: 'ValuAttestation@'}}}}));
  const deps = {valu, check, linkedIds: async () => [], hasProof: async () => false, dev: false};
  expect(await offer.offerHumanPass({getState: scope.getState}, deps)).toBe('open');
  mod.closeRequest(PASS); // Dismiss
  expect(await offer.offerHumanPass({getState: scope.getState}, deps)).toBe('shown');
  expect(valu.getValuAttestationStatus).not.toHaveBeenCalled();
  expect(check).toHaveBeenCalledWith(expect.objectContaining({hex: PASS}));
});

it('a result that ends after the profile changed is kept for nobody', async () => {
  const {mod} = start();
  open('B');
  mod.bindKeptRequests({accountHash: 'B', sessionEpoch: 1, getState: () => ({authentication: mockAuth})});
  // A's sheet finishes its check, or its Send, after the switch to B.
  mod.rememberRequest(SHARE, {kind: 'share', title: 'CredentialLab@', body: 'Asks for Over 18'}, 'A');
  mod.rememberShare(ASKED, 'Site@', false, 'HumanPass', 'A');
  await flush();
  expect(mod.openRequests()).toEqual([]);
  expect(mod.sharedActivity()).toEqual([]);
  expect(mockFile.A).toBeUndefined();
  expect(mockFile.B).toBeUndefined();
});
