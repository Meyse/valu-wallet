// The older login link (LoginConsentRequest), from the link to the signed answer at the requester. Real: the
// request and response classes, every check, the signing library, the delivery, the credential checks.
// Faked: the RPC server, the requester's server, the keys and the profile's files (testKit.js).
import {
  Attestation,
  ATTESTATION_VIEW_REQUEST_MULTIPLEATTESTATIONS,
  Context,
  IDENTITY_AGREEMENT,
  IDENTITY_SIGNDATA_REQUEST,
  IDENTITY_VIEW,
  ID_ADDRESS_VDXF_KEY,
  ID_FULLYQUALIFIEDNAME_VDXF_KEY,
  ID_PARENT_VDXF_KEY,
  LOGIN_CONSENT_ID_PROVISIONING_WEBHOOK_VDXF_KEY,
  LOGIN_CONSENT_PERSONALINFO_WEBHOOK_VDXF_KEY,
  LOGIN_CONSENT_REDIRECT_VDXF_KEY,
  LOGIN_CONSENT_REQUEST_VDXF_KEY,
  LOGIN_CONSENT_RESPONSE_VDXF_KEY,
  LOGIN_CONSENT_WEBHOOK_VDXF_KEY,
  LoginConsentChallenge,
  LoginConsentRequest,
  LoginConsentResponse,
  PROFILE_DATA_VIEW_REQUEST,
  toIAddress,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, APP, BOB, closeSheets, find, HEIGHT, identityResult, KEYS, mockStore, openSheet, PARENT, patchAuth, press, problemIn, resetWorld, RPC_URL, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {decodeHostedPacket, hostedBytes} from '../../credentials/credentialOffer';
import {serializeStoredAttestation} from '../../../utils/attestations/serializedAttestation';
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';
import {handleRedirect} from '../../../utils/deeplink/handleRedirect';
import {ATTESTATION_READ_REQUEST, oldScreenParts} from '../olderLogin/read';
import {routeForDeeplink} from '../registry';

const LINK = LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid;
const ANSWER = 'https://kaffee.example/login';
const {VerusIdInterface} = require('verusid-ts-client');
const sdk = () => new VerusIdInterface(TESTNET, RPC_URL);
const webhook = uri => ({vdxfkey: LOGIN_CONSENT_WEBHOOK_VDXF_KEY.vdxfid, uri});
const redirect = uri => ({vdxfkey: LOGIN_CONSENT_REDIRECT_VDXF_KEY.vdxfid, uri});
const key = k => ({vdxfkey: k.vdxfid});
let count = 0;
async function login({access = [IDENTITY_VIEW], uris = [webhook(ANSWER)], signer = APP, system = TESTNET, ...challenge} = {}) {
  const request = new LoginConsentRequest({
    system_id: system,
    signing_id: signer.iAddress,
    challenge: new LoginConsentChallenge({
      challenge_id: toIAddress(`challenge-${++count}`, 'VRSCTEST'),
      created_at: Math.floor(Date.now() / 1000) - 30,
      requested_access: access.map(key),
      redirect_uris: uris,
      ...challenge,
    }),
  });
  return sdk().signLoginConsentRequest(request, signer.key.toWIF(), identityResult(signer), HEIGHT);
}
// The link as the deeplink saga parses it and hands it over.
const arrive = request => {
  const parsed = LoginConsentRequest.fromWalletDeeplinkUri(request.toWalletDeeplinkUri());
  return routeForDeeplink({id: LINK, data: JSON.parse(JSON.stringify(parsed.toJson()))});
};
const open = async request => {
  const target = arrive(request);
  expect(target).toMatchObject({route: 'RedesignRequest', link: LINK});
  return {...(await openSheet(target.hex, {link: LINK})), hex: target.hex};
};

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

it('goes from the link to a signed answer at the webhook, with one tap', async () => {
  const request = await login();
  const {tree, hex} = await open(request);
  const page = textOf(tree);
  for (const words of ['Signature valid', 'Request: Sign in', 'asks you to sign in with your VerusID.', 'Your ID and a signature', 'Sent to kaffee.example']) expect(page).toContain(words);
  expect(page).not.toContain('Expires');
  expect(requests.openRequests()).toMatchObject([{hex, kind: 'olderLogin', link: LINK, body: 'Asks you to sign in'}]);
  find(tree, 'request-confirm').props.onPress();
  await press(tree, 'request-confirm'); // a double tap
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(1);
  expect(world.posts[0].url).toBe(ANSWER);
  // What a requester reads from the JSON.
  const body = JSON.parse(JSON.stringify(world.posts[0].body));
  const response = new LoginConsentResponse(body);
  expect(response).toMatchObject({signing_id: ALICE.iAddress, system_id: TESTNET});
  expect(response.decision.decision_id).toBe(request.challenge.challenge_id);
  expect(response.decision.request.toBuffer().equals(request.toBuffer())).toBe(true);
  expect(await sdk().verifyLoginConsentResponse(response)).toBe(true);
  expect(find(tree, 'request-done').props).toMatchObject({title: 'You are signed in', body: `You signed in as ${ALICE.fqn} to:`});
  expect(requests.openRequests()).toEqual([]);
  expect(requests.sharedActivity()).toMatchObject([{line: `You signed in as ${ALICE.fqn}`}]);
  expect(problemIn((await open(request)).tree).title).toBe('Already answered');
});

it('sends the same JSON as the old complete screen', async () => {
  const {tree} = await open(await login());
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
  const mine = JSON.stringify(world.posts[0].body);
  // The old screen: the signed response with the field signedMessage, through handleRedirect.
  const old = new LoginConsentResponse(JSON.parse(mine));
  old.signedMessage = {};
  await handleRedirect(old, webhook(ANSWER));
  expect(Object.keys(JSON.parse(mine)).sort()).toEqual(Object.keys(JSON.parse(JSON.stringify(world.posts[1].body))).sort());
  expect(JSON.parse(mine)).toEqual(JSON.parse(JSON.stringify(world.posts[1].body)));
});

it('answers in the redirect address, which counts before a webhook; with no address nothing is sent', async () => {
  const {Linking} = require('react-native');
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const first = (await open(await login({uris: [webhook(ANSWER), redirect('https://kaffee.example/back?x=1')]}))).tree;
  expect(textOf(first)).toContain('Valu Wallet opens kaffee.example with it');
  await press(first, 'request-confirm');
  await until(() => find(first, 'request-done'));
  const url = new URL(openURL.mock.calls[0][0]);
  expect(url.searchParams.get('x')).toBe('1');
  const response = new LoginConsentResponse();
  response.fromBuffer(require('base64url').toBuffer(url.searchParams.get(LOGIN_CONSENT_RESPONSE_VDXF_KEY.vdxfid)));
  expect(await sdk().verifyLoginConsentResponse(response)).toBe(true);
  openURL.mockClear();
  const none = (await open(await login({uris: []}))).tree;
  expect(textOf(none)).toContain('Valu Wallet only signs. Nothing is sent.');
  await press(none, 'request-confirm');
  await until(() => find(none, 'request-done'));
  expect(find(none, 'request-done').props.title).toBe('Sign-in signed');
  expect(openURL).not.toHaveBeenCalled();
  expect(world.posts).toHaveLength(0);
  openURL.mockRestore();
});

it('refuses what the old screen refuses, in plain words', async () => {
  const bad = await login();
  const bytes = Buffer.from(bad.signature.signature, 'base64');
  bytes[40] = (bytes[40] + 1) % 256;
  bad.signature.signature = bytes.toString('base64');
  const tree = (await open(bad)).tree;
  expect(problemIn(tree).title).toBe('Do not trust this request');
  expect(textOf(tree)).toContain('Unknown requester');
  // With a context, also next to a part that only the old screens take.
  const context = new Context({[IDENTITY_VIEW.vdxfid]: 'aa'});
  expect(problemIn((await open(await login({context}))).tree).title).toBe('Request not supported');
  expect(problemIn((await open(await login({context, access: [IDENTITY_VIEW, IDENTITY_SIGNDATA_REQUEST]}))).tree).title).toBe('Request not supported');
  // A permission that nobody knows, and none at all.
  expect(problemIn((await open(await login({access: [IDENTITY_VIEW, {vdxfid: ALICE.iAddress}]}))).tree).title).toBe('Request not supported');
  expect(problemIn((await open(await login({access: []}))).tree).title).toBe('Request not supported');
  expect(problemIn((await open(await login({uris: [webhook('http://kaffee.example/login')]}))).tree).title).toBe('Address not safe');
  const account = mockStore.getState().authentication.activeAccount;
  patchAuth({activeAccount: {...account, testnetOverrides: {}}});
  expect(problemIn((await open(await login())).tree)).toMatchObject({title: 'Other network'});
  patchAuth({activeAccount: account});
  world.offline = true;
  expect(problemIn((await open(await login())).tree).title).toBe('No connection');
  expect(world.posts).toHaveLength(0);
});

it('a request with a part that only the old screens take goes there as a whole', async () => {
  const subject = (k, data = 'x') => [{vdxfkey: k.vdxfid, data}];
  const cases = {
    signData: {access: [IDENTITY_VIEW, IDENTITY_SIGNDATA_REQUEST], subject: subject(IDENTITY_SIGNDATA_REQUEST)},
    share: {access: [IDENTITY_VIEW, ATTESTATION_READ_REQUEST], subject: subject(ATTESTATION_READ_REQUEST)},
    personalData: {access: [IDENTITY_VIEW, PROFILE_DATA_VIEW_REQUEST, LOGIN_CONSENT_PERSONALINFO_WEBHOOK_VDXF_KEY], subject: subject(PROFILE_DATA_VIEW_REQUEST)},
    download: {uris: [{vdxfkey: require('verus-typescript-primitives').ATTESTATION_PROVISION_URL.vdxfid, uri: ANSWER}], provisioning_info: [{vdxfkey: ID_FULLYQUALIFIEDNAME_VDXF_KEY.vdxfid, data: 'Card'}]},
  };
  for (const [part, options] of Object.entries(cases)) {
    const request = await login(options);
    expect([part, oldScreenParts(request)]).toEqual([part, [part]]);
    expect(arrive(request)).toBeNull();
  }
  const other = await login();
  other.system_id = BOB.iAddress;
  expect(oldScreenParts(other)).toEqual(['otherChain']);
  // "Link this ID" from a service keeps the old screens, as before.
  expect(routeForDeeplink({id: LINK, data: (await login()).toJson(), passthrough: {fqnToAutoLink: 'a@'}})).toBeNull();
});

it('shows a text to agree to, and says what it does not send', async () => {
  const {tree} = await open(await login({access: [IDENTITY_VIEW, IDENTITY_AGREEMENT, ATTESTATION_VIEW_REQUEST_MULTIPLEATTESTATIONS], subject: [{vdxfkey: IDENTITY_AGREEMENT.vdxfid, data: 'The house rules, version 3.'}]}));
  expect(textOf(tree)).toContain('By signing in you agree to this: The house rules, version 3.');
  expect(textOf(tree)).toContain('also asks for credentials. Valu Wallet does not send them.');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
});

it('uses only IDs on the chain of the login, and says so when there is none', async () => {
  world.linked = [];
  expect(problemIn((await open(await login())).tree).text).toBe('This profile has no VerusID to answer with.');
});

it('shows an answer that was not delivered, and sends it again on Try again', async () => {
  world.onPost = n => { if (n === 1) throw Object.assign(new Error('500'), {response: {status: 500}}); };
  const {tree} = await open(await login());
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  expect(problemIn(tree).title).toBe('Answer not delivered');
  await press(tree, 'request-retry');
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(2);
  world.onPost = () => { throw Object.assign(new Error('409'), {response: {status: 409}}); };
  const second = (await open(await login())).tree;
  await press(second, 'request-confirm');
  await until(() => problemIn(second));
  expect(problemIn(second).title).toBe('Already answered');
});

it('sends nothing when the profile changed while the sheet was open', async () => {
  const {tree} = await open(await login());
  world.rpcHold = async body => { if (body.method === 'getinfo') patchAuth({sessionEpoch: 2}); };
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(textOf(tree)).toContain('The profile changed. Nothing was sent.');
  expect(world.posts).toHaveLength(0);
});

it('signs only with the key of the profile that opened the sheet', async () => {
  const box = require('../../../utils/auth/authBox');
  const asked = jest.spyOn(box, 'requestPrivKey');
  const {tree} = await open(await login());
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-done'));
  expect(asked.mock.calls.pop()[2]).toMatchObject({sessionScope: {accountHash: 'A', sessionEpoch: 1}});
  asked.mockRestore();
});

it('stays on Home over an app restart, as bytes that open again', async () => {
  const {hex, leave} = await open(await login());
  await leave();
  await closeSheets();
  requests.clearRequests();
  const scope = {accountHash: 'A', sessionEpoch: 1, getState: mockStore.getState};
  unbind();
  unbind = requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
  expect(requests.openRequests()).toMatchObject([{hex, link: LINK, route: 'RedesignRequest'}]);
  expect(find((await openSheet(hex, {link: LINK})).tree, 'request-confirm').props.label).toBe('Sign in');
});

describe('a credential in the request', () => {
  const {mmrDescriptor, signatureData: issued} = decodeHostedPacket(hostedBytes(require('../../credentials/__tests__/fixtures/uk-passport-none.json').dataHex));
  const {describeCredential} = require('../../credentials/credentialFormat');
  const recipient = describeCredential(mmrDescriptor).recipient;
  const HOLDER = {name: 'holder', fqn: 'holder.VRSCTEST@', iAddress: recipient, key: KEYS.user, parent: TESTNET};
  const {SignatureData} = require('verus-typescript-primitives');
  // The passport of the fixture, signed on the fake chain.
  async function credential({signer = APP, signedBy = signer} = {}) {
    const signatureData = new SignatureData();
    signatureData.fromBuffer(issued.toBuffer(), 0);
    signatureData.identityID = signer.iAddress;
    signatureData.systemID = TESTNET;
    const signature = await sdk().signHash(signer.iAddress, signatureData.getIdentityHash({version: 2, hash_type: 5, height: HEIGHT}), signedBy.key.toWIF(), {...identityResult(signer), identity: {...identityResult(signer).identity, primaryaddresses: [signedBy.key.getAddress()]}}, HEIGHT, TESTNET);
    signatureData.signatureAsVch = Buffer.from(signature, 'base64');
    return serializeStoredAttestation(mmrDescriptor, signatureData).toString('base64');
  }
  const bring = async (data, options) => login({attestations: [new Attestation(data, IDENTITY_VIEW.vdxfid)], ...options});
  const saved = () => (world.file.A?.[ATTESTATIONS_PROVISIONED] ? Object.values(JSON.parse(world.file.A[ATTESTATIONS_PROVISIONED])) : []);
  beforeEach(() => {
    world.chain = [HOLDER];
    world.linked = [HOLDER];
  });
  // The fixture has an expiry date; the test must not end with it.
  const clockFor = () => {
    const {expiryDate} = describeCredential(mmrDescriptor);
    return expiryDate && expiryDate.getTime() < Date.now();
  };

  it('is checked, shown, saved and then the login is answered', async () => {
    if (clockFor()) throw new Error('The fixture has expired: use another one.');
    const {tree} = await open(await bring(await credential()));
    expect(textOf(tree)).toContain('Saved in this profile. It also goes back with your answer.');
    expect(textOf(tree)).toMatch(/Issued by .*kaffee/);
    expect(saved()).toEqual([]);
    await press(tree, 'login-credential-row');
    expect(find(tree, 'login-credential-fields')).toBeTruthy();
    // Delivery fails once: the credential is not saved twice, the answer goes out on Try again.
    world.onPost = n => { if (n === 1) throw Object.assign(new Error('500'), {response: {status: 500}}); };
    const again = (await open(await bring(await credential()))).tree;
    await press(again, 'request-confirm');
    await until(() => problemIn(again));
    expect(saved()).toHaveLength(1);
    await press(again, 'request-retry');
    await until(() => find(again, 'request-done'));
    expect(find(again, 'request-done').props.body).toContain('The credential is saved.');
    expect(saved()).toHaveLength(1);
    expect(saved()[0]).toMatchObject({signerID: APP.iAddress, recipientId: recipient, validated: true});
  });

  it('one that is in the wallet already: the page says so, and with no sign-in there is nothing to do', async () => {
    const first = (await open(await bring(await credential(), {uris: []}))).tree;
    await press(first, 'request-confirm');
    await until(() => find(first, 'request-done'));
    expect(problemIn((await open(await bring(await credential(), {uris: []}))).tree).title).toBe('Already in this profile');
    const {tree} = await open(await bring(await credential()));
    expect(textOf(tree)).toContain('Already in this profile. It also goes back with your answer.');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'request-done'));
    expect(find(tree, 'request-done').props.body).not.toContain('saved');
    expect(saved()).toHaveLength(1);
  });

  it('next to more questions: not saved, and the page says that it goes back', async () => {
    const {tree} = await open(await bring(await credential(), {access: [IDENTITY_VIEW, IDENTITY_AGREEMENT], subject: [{vdxfkey: IDENTITY_AGREEMENT.vdxfid, data: 'Rules'}]}));
    expect(textOf(tree)).toContain('it goes back with your answer');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'request-done'));
    expect(saved()).toEqual([]);
    const none = (await open(await bring(await credential(), {uris: [], access: [IDENTITY_VIEW, IDENTITY_AGREEMENT], subject: [{vdxfkey: IDENTITY_AGREEMENT.vdxfid, data: 'Rules'}]}))).tree;
    expect(textOf(none)).toContain('does not save it.');
    expect(textOf(none)).not.toContain('goes back');
  });

  it('with no address: it is only saved', async () => {
    const {tree} = await open(await bring(await credential(), {uris: []}));
    expect(textOf(tree)).toContain('Request: New credential');
    expect(textOf(tree)).not.toContain('goes back with your answer');
    expect(find(tree, 'request-id')).toBeUndefined();
    expect(find(tree, 'request-confirm').props.label).toBe('Save credential');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'request-done'));
    expect(find(tree, 'request-done').props.title).toBe('Credential saved');
    expect(saved()).toHaveLength(1);
    expect(world.posts).toHaveLength(0);
  });

  it('is refused with a wrong signature, changed data, or for an ID of somebody else', async () => {
    const titleOf = async data => problemIn((await open(await bring(data))).tree);
    expect(await titleOf(await credential({signer: ALICE, signedBy: APP}))).toMatchObject({title: 'Credential not accepted', text: expect.stringContaining('issuer signature')});
    const changed = Buffer.from(await credential(), 'base64');
    const at = changed.indexOf(Buffer.from(mmrDescriptor.dataDescriptors[0].objectdata)) + 30;
    changed[at] = (changed[at] + 1) % 256;
    expect(await titleOf(changed.toString('base64'))).toMatchObject({title: 'Credential not accepted'});
    world.linked = [ALICE];
    expect(await titleOf(await credential())).toMatchObject({text: expect.stringContaining('not in this profile')});
    expect(saved()).toEqual([]);
    expect(world.posts).toHaveLength(0);
  });

  it('says that nothing was sent when it cannot be saved', async () => {
    const {tree} = await open(await bring(await credential()));
    world.fileFails = true;
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'request-error'));
    expect(textOf(tree)).toContain('could not save the credential, so it sent nothing');
    expect(world.posts).toHaveLength(0);
  });
});

describe('an offer to make an ID in an older login', () => {
  const info = (...extra) => [
    {vdxfkey: LOGIN_CONSENT_ID_PROVISIONING_WEBHOOK_VDXF_KEY.vdxfid, data: 'https://kaffee.example/new-id'},
    {vdxfkey: ID_PARENT_VDXF_KEY.vdxfid, data: PARENT.iAddress},
    ...extra,
  ];
  const settled = async tree => until(() => find(tree, 'new-id-name') || find(tree, 'new-id-fixed'));
  it('shows the form when the profile has no ID', async () => {
    world.linked = [];
    const {tree} = await open(await login({provisioning_info: info()}));
    await settled(tree);
    expect(textOf(tree)).toContain('Request: Sign in');
    expect(textOf(tree)).toContain('.club.VRSCTEST@');
  });
  it('a link that is only there for an ID opens the form at once, with the fixed name', async () => {
    const dora = toIAddress('dora.club.VRSCTEST', 'VRSCTEST');
    const fixed = info({vdxfkey: ID_ADDRESS_VDXF_KEY.vdxfid, data: dora}, {vdxfkey: ID_FULLYQUALIFIEDNAME_VDXF_KEY.vdxfid, data: 'dora.club.VRSCTEST@'});
    const request = await login({uris: [], provisioning_info: fixed});
    const {tree} = await open(request);
    await settled(tree);
    expect(textOf(tree)).toContain('Request: New ID');
    expect(textOf(tree)).toContain('dora.club.VRSCTEST@');
    expect(textOf(tree)).toContain('Home shows when it is ready');
    expect(requests.openRequests()).toMatchObject([{body: 'Can make an ID for you'}]);
    await until(() => !find(tree, 'new-id-request').props.disabled);
    await press(tree, 'new-id-request');
    await until(() => find(tree, 'request-done'));
    expect(world.posts[0].body).toMatchObject({signing_address: KEYS.user.getAddress(), challenge: {challenge_id: request.challenge.challenge_id, name: 'dora', parent: PARENT.iAddress}});
  });
});
