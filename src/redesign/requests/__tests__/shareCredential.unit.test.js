// Share a credential: as a step next to others, and alone in the built sheet, both to a reply that the client
// library verifies. Real: the request and response classes, the checks, the match, the fields, the signing and
// the delivery. Faked: the network, the storage, the native encryption, and the look-up of the issuer's key.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {
  AppEncryptionRequestDetails,
  AppEncryptionRequestOrdinalVDXFObject,
  CompactIAddressObject,
  DATA_RESPONSE_VDXF_KEY,
  GenericRequest,
  IdentityUpdateRequestOrdinalVDXFObject,
  MMRDescriptorKey,
  SignatureDataKey,
  SpendableKeyDetailsOrdinalVDXFObject,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
let mockStored = {};
jest.mock('../../../utils/auth/authBox', () => ({
  ...require('../testKit').mockAuthBox,
  requestPrivKey: async (coin, channel) => (channel === 'dlight_private' ? '03'.repeat(169) : require('../testKit').mockAuthBox.requestPrivKey()),
  requestAttestationData: async () => {
    if (mockStored instanceof Error) throw mockStored;
    return mockStored;
  },
}));
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../../utils/crypto/spendingKeyHex', () => ({spendingKeyHex: key => key}));
jest.mock('react-native-verus', () => require('../chainKit').mockSapling);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
const mockIssuer = jest.fn();
jest.mock('../../credentials/issuerSignature', () => ({...jest.requireActual('../../credentials/issuerSignature'), verifyIssuerSignature: (...a) => mockIssuer(...a)}));

import {openAnswer, REPLY_TO} from '../chainKit';
import {ALICE, closeSheets, find, hexOf, idOf, KEYS, mockStore, openSheet, patchAuth, patchState, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {decodeHostedPacket, hostedBytes} from '../../credentials/credentialOffer';
import {buildStoreEntry} from '../../credentials/credentialStore';
import {describeCredential} from '../../credentials/credentialFormat';
import ShareRequest from '../../credentials/ShareRequest';
import {planOf} from '../registry';
import {answer, release} from '../share/share';

const pass = require('../../credentials/__tests__/fixtures/humanpass-none.json');
const passport = require('../../credentials/__tests__/fixtures/uk-passport-none.json');
// The lab's ID of the passport, and the one of the pass (its name on this chain is not known here).
const OWNER = idOf('gamemaxnormal', KEYS.user);
const HOLDER = {...idOf('holder', KEYS.user), iAddress: pass.recipient};
const detailOf = fixture => GenericRequest.fromWalletDeeplinkUri(fixture.deeplink).details[0];
// The whole pass, and two fields of the passport.
const shareDetail = () => detailOf(require('../../credentials/__tests__/fixtures/prove-18-none.json'));
const namesDetail = () => detailOf(require('../../credentials/__tests__/fixtures/first-last-name-attestation-partial.json'));
const addressDetail = () => new AppEncryptionRequestOrdinalVDXFObject({data: new AppEncryptionRequestDetails({requestID: CompactIAddressObject.fromFQN('channel@', 'VRSCTEST'), encryptResponseToAddress: REPLY_TO})});
const entryOf = item => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(item.dataHex));
  return buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: item.recipient, now: 1});
};
const store = () => ({...entryOf(pass), ...entryOf(passport)});
const asked = (details, options = {}) => signedRequest({details, encryptResponseToAddress: REPLY_TO, ...options});
const threeInOne = (detail = shareDetail()) => asked([signInDetail(), addressDetail(), detail]);

let unbind;
beforeEach(() => {
  // Before the pass of the fixture expires. The clock runs on: the app waits for it between its reads.
  jest.useFakeTimers({advanceTimers: true, now: new Date('2026-12-10T12:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback']});
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld({linked: [ALICE, HOLDER, OWNER]}));
  world.chain = [HOLDER, OWNER];
  const {activeAccount} = mockStore.getState().authentication;
  patchAuth({activeAccount: {...activeAccount, keys: {VRSCTEST: {...activeAccount.keys.VRSCTEST, dlight_private: {encryptedPrivKey: 'z'}}}}});
  mockStored = store();
  patchState({attestation: {attestations_provisioned: 'x', [require('../../../utils/constants/attestations').ATTESTATIONS_PROVISIONED]: 'x'}});
  mockIssuer.mockReset().mockResolvedValue({signed: true});
});
afterEach(async () => {
  await closeSheets();
  unbind();
  jest.useRealTimers();
});

const credentialIn = detail => {
  const held = new VdxfUniValue();
  held.fromBuffer(Buffer.from(detail.data.data.objectdata));
  return held.values.map(v => Object.keys(v)[0]);
};

it('sign in, a private address and a credential: two pages, one confirm sheet, one encrypted reply with both', async () => {
  const {tree} = await openSheet(hexOf(await threeInOne(namesDetail())));
  for (const words of ['Request: 2 steps', '1. Share a private address', '2. Share UK', 'First name, Last name']) expect(textOf(tree)).toContain(words);
  // Only the ID that the passport was issued to.
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(OWNER.fqn);
  expect(find(tree, 'request-id').props.onPress).toBeUndefined();
  expect(requests.openRequests()).toMatchObject([{kind: 'steps', body: 'Asks you to share a private address and then share a credential'}]);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'encrypt-rows'));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'share-sent-fields'));
  expect(tree.root.findAllByType(require('../parts').InfoRow).map(r => [r.props.label, r.props.value, r.props.word])).toEqual([['First name', 'Alex', 'Required'], ['Last name', 'Sample', 'Required']]);
  expect(world.posts).toHaveLength(0);
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-sheet').props).toMatchObject({title: 'Send selected attributes?', body: 'Are you sure you want to send your selected data and your ID to:'});
  expect(textOf(tree)).toContain('Valu Wallet sends it to kaffee.example.');
  await press(tree, 'request-confirm-send');
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer, response.signature.version.toNumber()]).toEqual([true, OWNER.iAddress, 1]);
  const {details} = openAnswer(response);
  expect(details.map(d => d.getIAddressKey())).toEqual([DATA_RESPONSE_VDXF_KEY.vdxfid, DATA_RESPONSE_VDXF_KEY.vdxfid]);
  expect(credentialIn(details[1])).toEqual([MMRDescriptorKey.vdxfid, SignatureDataKey.vdxfid]);
});

it('a whole credential as the first step: every field one level down, and the words say that it goes out later', async () => {
  const {tree} = await openSheet(hexOf(await asked([signInDetail(), shareDetail(), addressDetail()])));
  expect([problemIn(tree)?.title, textOf(tree)]).toEqual([undefined, expect.stringContaining('All 15 fields')]);
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'share-first-fields'));
  expect(textOf(tree)).toContain('Request: HumanPass (test)');
  await press(tree, 'share-all-fields');
  expect(find(tree, 'share-sent-fields')).toBeTruthy();
  expect(find(tree, 'share-salt-note')).toBeTruthy();
  await act(async () => tree.root.findByType(require('../../credentials/SheetScreen').default).props.onBack());
  await press(tree, 'request-confirm');
  expect(find(tree, 'request-confirm-sheet').props.body).toBe('Are you sure you want to send all 15 fields of your HumanPass (test) and your ID to:');
  expect(find(tree, 'request-confirm-send').props.label).toBe('Continue');
  expect(textOf(tree)).toContain('It goes out after the last step of this request.');
  await press(tree, 'request-confirm-send');
  await until(() => find(tree, 'encrypt-rows'));
  expect(world.posts).toHaveLength(0);
});

it('a credential alone keeps its own sheet, and its reply verifies too', async () => {
  const hex = hexOf(await asked([shareDetail()]));
  let tree;
  await act(async () => {
    tree = create(<Provider store={mockStore}><ShareRequest navigation={{goBack: () => {}}} route={{params: {requestHex: hex}}} /></Provider>);
  });
  await until(() => find(tree, 'share-first-fields'));
  await act(async () => tree.root.findAll(n => n.props.confirm?.testID === 'share-continue')[0].props.confirm.onPress());
  await press(tree, 'share-send');
  await until(() => find(tree, 'share-done'));
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, HOLDER.iAddress]);
  expect(credentialIn(openAnswer(response).details[0])).toEqual([MMRDescriptorKey.vdxfid, SignatureDataKey.vdxfid]);
  await act(async () => tree.unmount());
});

it('says why nothing can be shared, and asks for nothing', async () => {
  mockStored = {};
  const hex = hexOf(await threeInOne());
  const none = await openSheet(hex);
  expect(problemIn(none.tree)).toMatchObject({title: 'No credential for this request'});
  expect(find(none.tree, 'request-confirm')).toBeFalsy();
  await closeSheets();
  // The pass is there, and the ID it was issued to is not.
  mockStored = store();
  world.linked = [ALICE];
  expect(problemIn((await openSheet(hex)).tree)).toMatchObject({title: 'No ID for this request'});
  await closeSheets();
  world.linked = [ALICE, HOLDER, OWNER];
  mockStored = new Error('unreadable');
  const unread = await openSheet(hex);
  expect(problemIn(unread.tree)).toMatchObject({title: 'Could not read your credentials'});
  mockStored = store();
  await press(unread.tree, 'request-retry');
  await until(() => find(unread.tree, 'request-steps'));
  expect(world.posts).toHaveLength(0);
});

describe('the credential that goes out', () => {
  const args = async more => {
    const request = await threeInOne();
    const detail = request.details[2];
    const view = {ask: require('../../credentials/shareResponse').describeAsk(detail.data), ...(await require('../share/share').check({detail}))};
    return {request, detail, view, choice: {}, identity: {...HOLDER, name: HOLDER.fqn}, assertActive: () => {}, resumed: false, ...more};
  };
  it('is the one of the page: not one that changed, was removed, expired, or whose issuer signature does not hold', async () => {
    const a = await args();
    const out = await answer(a);
    expect(out.details).toHaveLength(1);
    // A later look answers with that same credential only.
    expect((await answer({...a, choice: out.choice, resumed: true, view: {ask: a.view.ask}})).details[0].toBuffer().equals(out.details[0].toBuffer())).toBe(true);
    await expect(answer({...a, choice: {}, resumed: true})).rejects.toThrow('changed or was removed');
    mockIssuer.mockResolvedValueOnce({signed: false});
    await expect(answer(a)).rejects.toThrow('does not verify. Nothing was sent.');
    jest.setSystemTime(new Date('2060-01-01T00:00:00Z'));
    await expect(answer(a)).rejects.toThrow('has expired');
    jest.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    mockStored = {};
    await expect(answer(a)).rejects.toThrow('changed or was removed');
  });
  it('is looked at again right before the reply, also when it waited for other steps', async () => {
    const a = await args();
    const {choice} = await answer(a);
    const again = more => release({view: {}, choice, identity: a.identity, assertActive: () => {}, ...more});
    const stillGood = await again();
    expect(stillGood).not.toThrow();
    // Up to the moment of the send: it can expire while the reply is signed.
    jest.setSystemTime(new Date('2060-01-01T00:00:00Z'));
    expect(stillGood).toThrow('has expired. Nothing was sent.');
    jest.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    // The same credential, stored for another ID since.
    const [id] = Object.keys(entryOf(pass));
    mockStored = {...store(), [id]: {...entryOf(pass)[id], recipientId: ALICE.iAddress}};
    await expect(again()).rejects.toThrow('changed or was removed');
    mockStored = store();
    await expect(again({identity: ALICE})).rejects.toThrow('is not for');
    jest.setSystemTime(new Date('2060-01-01T00:00:00Z'));
    await expect(again()).rejects.toThrow('has expired');
    jest.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    mockStored = {};
    await expect(again()).rejects.toThrow('changed or was removed');
  });
  it('that expires while the user is at the next step stops the reply', async () => {
    const {tree} = await openSheet(hexOf(await asked([signInDetail(), namesDetail(), addressDetail()])));
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'share-sent-fields'));
    await press(tree, 'request-confirm');
    await press(tree, 'request-confirm-send');
    await until(() => find(tree, 'encrypt-rows'));
    mockStored = {};
    await press(tree, 'request-confirm');
    await until(() => problemIn(tree));
    expect(problemIn(tree)).toMatchObject({title: 'Answer not delivered', text: 'This credential changed or was removed. Nothing was sent.'});
    expect(world.posts).toHaveLength(0);
  });
  it('does not go out after the profile changed', async () => {
    const assertActive = () => { throw Object.assign(new Error('gone'), {code: 'SESSION_CHANGED'}); };
    await expect(answer(await args({assertActive}))).rejects.toThrow('gone');
  });
});

it('a credential to receive passes every check of the request, and a changed one does not', async () => {
  const [, offer] = GenericRequest.fromWalletDeeplinkUri(pass.deeplink).details;
  const request = await signedRequest({details: [signInDetail(), offer]});
  expect(planOf(request)).toEqual({kind: 'own', route: 'RedesignReceiveCredential'});
  // The first step of credentials/ReceiveCredential.js, with the real signature check.
  await expect(requests.validateIncomingRequest(requests.parseRequestHex(hexOf(request)))).resolves.toEqual({delegated: false});
  request.signature.signatureAsVch[30] ^= 1; // eslint-disable-line no-bitwise
  await expect(requests.validateIncomingRequest(request)).rejects.toThrow(/verify/i);
});

it('a credential to receive next to other steps goes to the old screens, never with a secret next to it', () => {
  const [signIn, offer] = GenericRequest.fromWalletDeeplinkUri(pass.deeplink).details;
  const plan = (...details) => planOf({details, isTestnet: () => true, hasDelegatorSystemID: () => false});
  expect(plan(signIn, offer)).toEqual({kind: 'own', route: 'RedesignReceiveCredential'});
  expect(plan(signIn, addressDetail(), offer)).toEqual({kind: 'old'});
  expect(plan(offer, new SpendableKeyDetailsOrdinalVDXFObject())).toEqual({kind: 'unsupported'});
  expect(plan(new UserDataRequestOrdinalVDXFObject(), new IdentityUpdateRequestOrdinalVDXFObject())).toMatchObject({kind: 'steps', steps: [{type: {id: 'shareCredential'}}, {type: {id: 'changeId'}}]});
});
