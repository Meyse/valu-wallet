// Data that the user only reads: shown in full, and nothing is signed, sent or saved.
import {
  CompactAddressObject,
  CompactIAddressObject,
  DataDescriptor,
  DataPacketRequestDetails,
  DataPacketRequestOrdinalVDXFObject,
  ProvisionIdentityDetails,
  ProvisionIdentityDetailsOrdinalVDXFObject,
  RecipientConstraint,
  ResponseURI,
  VerifiableSignatureData,
} from 'verus-typescript-primitives';
import createHash from 'create-hash';
import {act} from 'react-test-renderer';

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


import {APP, BOB, closeSheets, find, HEIGHT, hexOf, identityResult, openSheet, press, problemIn, resetWorld, RPC_URL, signedRequest, signInDetail, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';

const {FLAG_FOR_TRANSMITTAL_TO_USER, FLAG_HAS_SIGNATURE} = DataPacketRequestDetails;
const BINARY = new DataDescriptor({objectdata: Buffer.from([0xde, 0xad, 0x00, 0xff])});
const details = (data = {}) =>
  new DataPacketRequestDetails({flags: FLAG_FOR_TRANSMITTAL_TO_USER, signableObjects: ['Your table is number 7'], requestID: CompactIAddressObject.fromFQN('packet@', 'VRSCTEST'), ...data});
const packet = data => new DataPacketRequestOrdinalVDXFObject({data: details(data)});

// A packet that the app also signed by itself.
async function signedPacket({changed = false} = {}) {
  const {VerusIdInterface} = require('verusid-ts-client');
  const flags = FLAG_FOR_TRANSMITTAL_TO_USER.or(FLAG_HAS_SIGNATURE);
  const hash = createHash('sha256').update(details({flags}).toBuffer()).digest();
  const signature = new VerifiableSignatureData({systemID: CompactAddressObject.fromIAddress(TESTNET), identityID: CompactAddressObject.fromIAddress(APP.iAddress)});
  const sdk = new VerusIdInterface(TESTNET, RPC_URL);
  const made = await sdk.signHash(APP.iAddress, signature.getIdentityHash(HEIGHT, hash), APP.key.toWIF(), identityResult(APP), HEIGHT, TESTNET);
  signature.signatureAsVch = Buffer.from(made, 'base64');
  return packet({flags, signature, ...(changed ? {signableObjects: ['Your table is number 8']} : null)});
}

const offer = () => new ProvisionIdentityDetailsOrdinalVDXFObject({data: new ProvisionIdentityDetails({uri: ResponseURI.fromUriString('https://kaffee.example/new', ResponseURI.TYPE_POST)})});
const toSign = () => new DataPacketRequestOrdinalVDXFObject({data: new DataPacketRequestDetails({flags: DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})});

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

it('shows every item in full, and "Done" closes it with nothing signed, sent or kept', async () => {
  const hex = hexOf(await signedRequest({details: [packet({signableObjects: ['Your table is number 7', BINARY, 'a\u202eb']})]}));
  const {tree, navigation} = await openSheet(hex);
  const page = textOf(tree);
  for (const words of ['Request: Read 3 items', 'shares this data with you.', 'Your table is number 7', 'Valu Wallet cannot show it', 'a[U+202E]b', 'This data asks for no signature and no answer']) expect(page).toContain(words);
  // Nothing goes back, so the page of the requester names no address.
  await press(tree, 'request-requester');
  expect(textOf(tree)).not.toContain('The answer goes to');
  await act(async () => tree.root.findAll(n => typeof n.props.onBack === 'function')[0].props.onBack());
  // No ID is asked for, and nothing on the page speaks of a signature of the user.
  expect(find(tree, 'request-id')).toBeFalsy();
  await press(tree, 'read-data-1');
  expect(textOf(tree)).toContain('Valu Wallet cannot show what this data means.');
  expect(textOf(tree)).toContain(BINARY.toBuffer().toString('hex'));
  expect(textOf(tree)).not.toMatch(/you sign/i);
  await press(tree, 'request-sheet-back');
  expect(requests.openRequests()).toMatchObject([{kind: 'readData', body: 'Shares data with you'}]);
  expect(find(tree, 'request-confirm').props.label).toBe('Done');
  await press(tree, 'request-confirm');
  await until(() => navigation.goBack.mock.calls.length);
  expect(find(tree, 'request-done')).toBeFalsy();
  expect(world.posts).toHaveLength(0);
  expect(requests.openRequests()).toEqual([]);
  expect(requests.sharedActivity()).toEqual([]);
  expect(JSON.stringify(world.file)).not.toContain(hex);
  // It can be read again.
  await closeSheets();
  expect(find((await openSheet(hex)).tree, 'read-items')).toBeTruthy();
});

it('names who signed the data itself, and refuses data whose own signature does not hold', async () => {
  const good = await openSheet(hexOf(await signedRequest({details: [await signedPacket()]})));
  expect(find(good.tree, 'read-signer').props.value).toBe(APP.fqn);
  await closeSheets();
  const bad = await openSheet(hexOf(await signedRequest({details: [await signedPacket({changed: true})]})));
  expect(problemIn(bad.tree).title).toBe('Do not trust this request');
  expect(textOf(bad.tree)).not.toContain('Your table');
  // Nothing of it is kept: only the good one is a row.
  expect(requests.openRequests()).toHaveLength(1);
});

it('data for one ID opens only in a profile with that ID', async () => {
  const forBob = () => signedRequest({details: [signInDetail({constraints: [[RecipientConstraint.REQUIRED_ID, BOB.iAddress]]}), packet()]});
  expect(problemIn((await openSheet(hexOf(await forBob()))).tree).title).toBe('No ID for this request');
  await closeSheets();
  world.linked = [BOB];
  const {tree} = await openSheet(hexOf(await forBob()));
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(`For ${BOB.fqn}`);
  expect(textOf(tree)).toContain('Your table is number 7');
});

it('data whose own signature does not hold is refused before a new ID is offered for it', async () => {
  world.linked = [];
  const {tree} = await openSheet(hexOf(await signedRequest({details: [signInDetail({constraints: [[RecipientConstraint.REQUIRED_ID, BOB.iAddress]]}), offer(), await signedPacket({changed: true})]})));
  expect(problemIn(tree).title).toBe('Do not trust this request');
  expect(find(tree, 'new-id-request')).toBeFalsy();
});

it('as the last step it says that the button sends the answer to the others', async () => {
  const {tree} = await openSheet(hexOf(await signedRequest({details: [toSign(), packet()]})));
  await press(tree, 'request-confirm');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'read-items'));
  expect(world.posts).toHaveLength(0);
  expect(find(tree, 'read-answer').props).toMatchObject({value: 'Sent to kaffee.example', sub: 'The button below finishes it'});
  expect(find(tree, 'request-confirm').props.label).toBe('Send answer');
  await act(async () => find(tree, 'request-confirm').props.onPress());
  await until(() => find(tree, 'request-done'));
  expect(world.posts).toHaveLength(1);
  await closeSheets();
  // First: the answer goes out after the other step.
  const first = await openSheet(hexOf(await signedRequest({details: [packet(), toSign()]})));
  await press(first.tree, 'request-confirm');
  expect(find(first.tree, 'read-answer').props.sub).toBe('After the last step');
  expect(find(first.tree, 'request-confirm').props.label).toBe('Continue');
});

it('details that are no step of their own do not change the button', async () => {
  // The offer to make an ID comes after the data, and is no step.
  const {tree} = await openSheet(hexOf(await signedRequest({details: [signInDetail(), toSign(), packet(), offer()]})));
  await press(tree, 'request-confirm');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'read-items'));
  expect(find(tree, 'request-confirm').props.label).toBe('Send answer');
  await closeSheets();
  const alone = await openSheet(hexOf(await signedRequest({details: [signInDetail(), offer(), packet()]})));
  expect(find(alone.tree, 'request-confirm').props.label).toBe('Done');
});
