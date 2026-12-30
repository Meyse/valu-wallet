// An address for encrypted data on the request sheet. Real: the request and response classes, the checks,
// the authorization, the signing library, the delivery. Faked: the network, the keys, the file, and the two
// native calls (derive a channel, encrypt), which no computer without a phone build has.
import {act} from 'react-test-renderer';
import {BN} from 'bn.js';
import {
  AppEncryptionRequestDetails,
  AppEncryptionRequestOrdinalVDXFObject,
  AppEncryptionResponseDetails,
  CompactIAddressObject,
  DATA_RESPONSE_VDXF_KEY,
  DataDescriptor,
  DataDescriptorKey,
  RecipientConstraint,
  SaplingPaymentAddress,
  VdxfUniValue,
} from 'verus-typescript-primitives';
import {SaplingExtendedSpendingKey} from 'verus-typescript-primitives/dist/pbaas/SaplingExtendedSpendingKey';
import {SaplingExtendedViewingKey} from 'verus-typescript-primitives/dist/pbaas/SaplingExtendedViewingKey';

const mockDerive = jest.fn();
const mockEncrypt = jest.fn();
const mockOwn = jest.fn();
const mockAdd = jest.fn();
const mockWalletKey = '03'.repeat(169);
jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => {
  const {mockAuthBox} = require('../testKit');
  return {...mockAuthBox, requestPrivKey: async (coin, channel) => (channel === 'dlight_private' ? mockWalletKey : mockAuthBox.requestPrivKey())};
});
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../../utils/crypto/spendingKeyHex', () => ({spendingKeyHex: key => key}));
jest.mock('../../../utils/api/channels/dlight/requests/zGetEncryptionAddress', () => ({zGetEncryptionAddress: (...a) => mockDerive(...a)}));
jest.mock('../../../utils/api/channels/dlight/requests/encrypt', () => ({encryptData: (...a) => mockEncrypt(...a)}));
// The seed itself: privateAddress/__tests__/keys.unit.test.js.
jest.mock('../../privateAddress/keys', () => ({...jest.requireActual('../../privateAddress/keys'), ownPrivateAddress: (...a) => mockOwn(...a), addPrivateSeed: (...a) => mockAdd(...a)}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, APP, BOB, closeSheets, find, hexOf, mockStore, openSheet as open, patchAuth, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

const keySet = byte => ({
  ivk: Buffer.alloc(32, byte).toString('hex'),
  extfvk: new SaplingExtendedViewingKey({ak: Buffer.alloc(32, byte)}).toKeyString(),
  address: new SaplingPaymentAddress({d: Buffer.alloc(11, byte), pkD: Buffer.alloc(32, byte)}).toAddressString(),
  spendingKey: new SaplingExtendedSpendingKey({ask: Buffer.alloc(32, byte)}).toKeyString(),
});
const KEYS = keySet(2);
const RECIPIENT = SaplingPaymentAddress.fromAddressString(keySet(4).address);
const detail = (data = {}) =>
  new AppEncryptionRequestOrdinalVDXFObject({
    data: new AppEncryptionRequestDetails({flags: new BN(0), derivationNumber: new BN(7), encryptResponseToAddress: RECIPIENT, requestID: CompactIAddressObject.fromFQN('channel@', 'VRSCTEST'), ...data}),
  });
const SPENDING = {flags: AppEncryptionRequestDetails.FLAG_RETURN_ESK};

const withSeed = (has = true) => {
  const {activeAccount} = mockStore.getState().authentication;
  const {dlight_private: seed, ...rest} = activeAccount.keys.VRSCTEST;
  patchAuth({activeAccount: {...activeAccount, keys: {VRSCTEST: has ? {...rest, dlight_private: {encryptedPrivKey: 'z'}} : rest}}});
};

let unbind;
beforeEach(() => {
  jest.clearAllMocks();
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
  withSeed();
  mockDerive.mockResolvedValue(KEYS);
  // The shape of the native call; "encrypted" here is only the same length.
  mockEncrypt.mockImplementation(async (to, hex) => ({encryptedData: 'ab'.repeat(hex.length / 2 + 16), ephemeralPublicKey: 'cd'.repeat(32)}));
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

// The library takes this request only next to a sign-in detail.
const openRequest = async (data, extra = {}) => open(hexOf(await signedRequest({details: [signInDetail(), detail(data)], ...extra})));
// The fake sheet is always in the tree; shown or not is its `visible`.
const isDone = tree => find(tree, 'request-done')?.props.visible === true;
const button = tree => find(tree, 'request-confirm').props;
const finish = async tree => {
  await act(async () => {
    button(tree).onPress();
    button(tree).onPress(); // a double tap
  });
  await until(() => isDone(tree) || problemIn(tree) || find(tree, 'request-error'));
};
// What went into the encryption for the requester: the keys that it gets.
const sharedKeys = () => {
  const [to, hex] = mockEncrypt.mock.calls[0];
  const outer = new VdxfUniValue();
  outer.fromBuffer(Buffer.from(hex, 'hex'));
  const out = new AppEncryptionResponseDetails();
  out.fromBuffer(outer.values[0][DataDescriptorKey.vdxfid].objectdata);
  return {to, address: out.address.toAddressString(), spends: out.containsExtendedSpendingKey()};
};

it('says what the app gets, and shares the address and the viewing key, encrypted', async () => {
  const {tree} = await openRequest();
  const page = textOf(tree);
  for (const words of ['Request: Private address', 'asks for a private address for encrypted data.', 'Address for this app only', 'Viewing key', 'can read what arrives there', 'The content is encrypted, your ID is not', 'kaffee.example']) expect(page).toContain(words);
  expect(page).not.toContain('Spending key');
  expect(button(tree).label).toBe('Share address');
  expect(mockDerive).not.toHaveBeenCalled();
  await finish(tree);
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, ALICE.iAddress]);
  expect(response.details.map(d => d.getIAddressKey())).toEqual([DATA_RESPONSE_VDXF_KEY.vdxfid]);
  const sent = response.details[0].data;
  expect(sent.requestID.toIAddress()).toBe(CompactIAddressObject.fromFQN('channel@', 'VRSCTEST').toIAddress());
  expect(sent.data.flags.and(DataDescriptor.FLAG_ENCRYPTED_DATA).gtn(0)).toBe(true);
  expect(sharedKeys()).toEqual({to: RECIPIENT.toAddressString(), address: KEYS.address, spends: false});
  expect(mockDerive.mock.calls[0][1]).toMatchObject({encryptionIndex: 7, returnSecret: false});
  // No key on the screen, in the file or in the answer in the clear.
  const everywhere = textOf(tree) + JSON.stringify(world.file) + Buffer.from(world.posts[0].body).toString('hex');
  for (const secret of [KEYS.ivk, KEYS.extfvk, KEYS.spendingKey, mockWalletKey]) expect(everywhere).not.toContain(secret);
  expect(find(tree, 'request-done').props.title).toBe('Address shared');
});

it('a spending key is high risk: its page comes first, then the button names it', async () => {
  const {tree} = await openRequest(SPENDING);
  expect(textOf(tree)).toContain('can spend what arrives there');
  expect(textOf(tree)).toContain('High risk');
  expect(button(tree).label).toBe('Check the spending key');
  await press(tree, 'request-confirm');
  expect(textOf(tree)).toContain('can spend all funds that arrive at this address, without asking you');
  expect(mockDerive).not.toHaveBeenCalled();
  await press(tree, 'encrypt-spending-allow');
  expect(button(tree).label).toBe('Share address and spending key');
  await finish(tree);
  expect(sharedKeys().spends).toBe(true);
  expect(find(tree, 'request-done').props.title).toBe('Address and spending key shared');
});

it('does not share a spending key that was not approved, or a request that changed', async () => {
  const type = require('../types/encryptionAddress').default;
  const d = detail(SPENDING);
  const request = await signedRequest({details: [d]});
  const view = type.read({request, detail: d, index: 0});
  const args = {request, detail: d, index: 0, view, identity: {iAddress: ALICE.iAddress}, assertActive: () => {}};
  await expect(type.answer({...args, choice: {}})).rejects.toThrow('Check the spending key');
  const plain = detail();
  await expect(type.answer({...args, view: type.read({request, detail: plain, index: 0}), choice: {}})).rejects.toMatchObject({problem: {title: 'Request not valid'}});
  expect(mockDerive).not.toHaveBeenCalled();
});

describe('a profile with no private seed', () => {
  const OWN = {address: KEYS.address, loaded: false, fromWords: true, saved: false};
  it('adds it here, with no fee and no wait, and then shares', async () => {
    withSeed(false);
    mockOwn.mockResolvedValue(OWN);
    mockAdd.mockImplementation(async () => {
      withSeed();
      mockOwn.mockResolvedValue({...OWN, loaded: true, saved: true});
    });
    const {tree} = await openRequest();
    await until(() => find(tree, 'private-add') && !find(tree, 'private-add').props.disabled);
    expect(problemIn(tree)).toMatchObject({title: 'No private address'});
    await press(tree, 'private-add');
    await until(() => find(tree, 'private-confirm'));
    expect(find(tree, 'private-confirm').props.body).toBe('Valu Wallet adds it to your profile.');
    expect(find(tree, 'private-confirm-facts').props.rows.filter(Boolean)).toEqual([{label: 'Made from', value: 'Your recovery phrase'}]);
    await press(tree, 'private-confirm-add');
    await until(() => find(tree, 'encrypt-rows'));
    expect(textOf(tree)).toContain('Private address added.');
    await finish(tree);
    expect(isDone(tree)).toBe(true);
    expect(world.rpc).not.toContain('sendrawtransaction');
  });

  it('says that it needs 24 words when the profile has none, offers nothing, and keeps the request', async () => {
    withSeed(false);
    mockOwn.mockResolvedValue({address: null, loaded: false, fromWords: false, saved: false});
    const {tree, leave} = await openRequest();
    await until(() => problemIn(tree)?.title === 'Needs a profile with 24 words');
    expect(find(tree, 'private-add')).toBeUndefined();
    expect(find(tree, 'request-confirm')).toBeUndefined();
    await leave();
    expect(requests.openRequests()).toMatchObject([{kind: 'encryptionAddress', body: 'Asks for a private address'}]);
  });
});

it('shows the facts of a nested address one level down', async () => {
  mockDerive.mockResolvedValueOnce(keySet(1)).mockResolvedValueOnce(KEYS);
  const {tree} = await openRequest({secondaryDerivationID: CompactIAddressObject.fromIAddress(BOB.iAddress), secondaryDerivationNumber: new BN(9)});
  await press(tree, 'encrypt-details');
  const page = textOf(tree);
  for (const words of [APP.iAddress, '"7"', 'bob', BOB.iAddress, '"9"', RECIPIENT.toAddressString()]) expect(page).toContain(words);
  await press(tree, 'request-sheet-back');
  await finish(tree);
  expect(mockDerive.mock.calls.map(c => c[1].encryptionIndex)).toEqual([7, 9]);
  expect(sharedKeys()).toMatchObject({address: KEYS.address, spends: false});
});

it('names the app when the address is for another one than the requester', async () => {
  const {tree} = await openRequest({}, {signer: ALICE, appOrDelegatorID: CompactIAddressObject.fromIAddress(BOB.iAddress)});
  expect(textOf(tree)).toContain('Address for one app only');
  expect(textOf(tree)).toContain('For the app: bob');
});

it('shares with the ID that a sign-in detail asks for', async () => {
  world.linked = [ALICE, BOB];
  const constraints = [[RecipientConstraint.REQUIRED_ID, BOB.iAddress]];
  const {tree} = await open(hexOf(await signedRequest({details: [signInDetail({constraints}), detail()]})));
  await finish(tree);
  expect((await readAnswer(world.posts[0].body)).signer).toBe(BOB.iAddress);
});

it('shares nothing when the keys cannot be made, or the profile locks', async () => {
  mockDerive.mockRejectedValueOnce(new Error(`native ${KEYS.spendingKey}`));
  const {tree} = await openRequest();
  await finish(tree);
  expect(textOf(tree)).toContain('Nothing was sent');
  expect(textOf(tree)).not.toContain(KEYS.spendingKey);
  mockDerive.mockImplementationOnce(async () => {
    patchAuth({sessionEpoch: 2});
    return KEYS;
  });
  await finish(tree);
  expect(world.posts).toHaveLength(0);
  expect(mockEncrypt).not.toHaveBeenCalled();
});

it('a retry of the reply sends the same keys and makes no new ones', async () => {
  world.onPost = n => { if (n === 1) throw Object.assign(new Error('500'), {response: {status: 500}}); };
  const {tree} = await openRequest();
  await finish(tree);
  expect(problemIn(tree).title).toBe('Answer not delivered');
  await press(tree, 'request-retry');
  await until(() => isDone(tree));
  expect(world.posts).toHaveLength(2);
  expect(mockDerive).toHaveBeenCalledTimes(1);
});

it('the approval of a spending key is for one ID', async () => {
  world.linked = [ALICE, BOB];
  const {tree} = await openRequest(SPENDING);
  await press(tree, 'request-confirm');
  await press(tree, 'encrypt-spending-allow');
  expect(button(tree).label).toBe('Share address and spending key');
  await press(tree, 'request-id');
  await press(tree, `request-id-VRSCTEST-${BOB.iAddress}`);
  await until(() => find(tree, 'request-confirm'));
  expect(button(tree).label).toBe('Check the spending key');
});

it('a private seed whose key is not loaded gets other words than no seed', async () => {
  withSeed(false);
  patchAuth({activeAccount: {...mockStore.getState().authentication.activeAccount, seeds: {dlight_private: 'locked'}}});
  const {tree} = await openRequest();
  expect(problemIn(tree)).toMatchObject({title: 'Private key not ready'});
  expect(find(tree, 'request-retry')).toBeTruthy();
});

it('names both addresses that the answer is encrypted for', async () => {
  const outer = SaplingPaymentAddress.fromAddressString(keySet(6).address);
  const {tree} = await openRequest({}, {encryptResponseToAddress: outer});
  await press(tree, 'encrypt-details');
  for (const a of [outer, RECIPIENT]) expect(textOf(tree)).toContain(a.toAddressString());
});
