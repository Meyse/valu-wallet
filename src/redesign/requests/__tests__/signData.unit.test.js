// Sign data on the request sheet: what each page shows is what is signed. Real: the request and response
// classes, the checks, the signing library, the delivery. Faked: the network, the keys, the file.
import {act} from 'react-test-renderer';
import createHash from 'create-hash';
import {
  CompactIAddressObject,
  DATA_RESPONSE_VDXF_KEY,
  DataDescriptor,
  DataPacketRequestDetails,
  DataPacketRequestOrdinalVDXFObject,
  RecipientConstraint,
  SignatureDataKey,
  VdxfUniValue,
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

import {ALICE, BOB, closeSheets, find, hexOf, openSheet as open, patchAuth, press, problemIn, readAnswer, resetWorld, signedRequest, signInDetail, TESTNET, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {planOf} from '../registry';

const {FLAG_FOR_USERS_SIGNATURE, FLAG_FOR_TRANSMITTAL_TO_USER, FLAG_HAS_URL_FOR_DOWNLOAD} = DataPacketRequestDetails;
const packet = (data = {}) =>
  new DataPacketRequestOrdinalVDXFObject({
    data: new DataPacketRequestDetails({
      flags: FLAG_FOR_USERS_SIGNATURE,
      signableObjects: ['Hello from Kaffee'],
      requestID: CompactIAddressObject.fromFQN('packet@', 'VRSCTEST'),
      ...data,
    }),
  });
const descriptor = (bytes, more = {}) => new DataDescriptor({objectdata: Buffer.from(bytes), ...more});
const BINARY = descriptor([0xde, 0xad, 0xbe, 0xef, 0x00, 0xff]);

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

const openPacket = async (data, extra = {}) => open(hexOf(await signedRequest({details: [packet(data)], ...extra})));
// The fake sheet is always in the tree; shown or not is its `visible`.
const isDone = tree => find(tree, 'request-done')?.props.visible === true;
const button = tree => find(tree, 'request-confirm').props;
const spoken = (tree, id) => tree.root.findAll(n => n.props.testID === id && n.props.accessibilityLabel)[0]?.props.accessibilityLabel;

// The signatures of an answer: each one's hash, checked against the ID's key.
async function signaturesOf(body) {
  const {VerusIdInterface} = require('verusid-ts-client');
  const {VerifiableSignatureData, CompactAddressObject} = require('verus-typescript-primitives');
  const {response, valid, signer} = await readAnswer(body);
  const detail = response.details.find(d => d.getIAddressKey() === DATA_RESPONSE_VDXF_KEY.vdxfid);
  const values = new VdxfUniValue();
  values.fromBuffer(Buffer.from(detail.data.data.objectdata));
  const sdk = new VerusIdInterface(TESTNET, 'https://api.verustest.net');
  const signatures = await Promise.all(
    values.values.map(async v => {
      const s = v[SignatureDataKey.vdxfid];
      const own = new VerifiableSignatureData({
        version: VerifiableSignatureData.TYPE_VERUSID_DEFAULT,
        systemID: CompactAddressObject.fromIAddress(s.systemID),
        identityID: CompactAddressObject.fromIAddress(s.identityID),
      });
      const signature = s.signatureAsVch.toString('base64');
      const {height} = await sdk.getSignatureInfo(s.identityID, signature, s.systemID);
      return {hash: s.signatureHash.toString('hex'), by: s.identityID, good: await sdk.verifyHash(s.identityID, signature, own.getIdentityHash(height, s.signatureHash))};
    }),
  );
  return {valid, signer, signatures, requestID: detail.data.requestID?.toIAddress()};
}
const sha = v => createHash('sha256').update(v).digest('hex');

it('shows each item, opens the unreadable one first, and signs exactly the shown bytes', async () => {
  const statement = 'I agree to the terms of the Kaffee shop.';
  const json = '{"order":7,"items":["coffee","cake"]}';
  const {tree} = await openPacket({statements: [statement], signableObjects: ['Hello from Kaffee', descriptor(json, {mimeType: 'application/json'}), BINARY]});
  const page = textOf(tree);
  for (const words of ['Request: Sign ', 'Read each item before you sign.', statement, 'Hello from Kaffee', 'JSON data', '7 lines', 'Unreadable data', 'Valu Wallet cannot show it', 'kaffee.example']) expect(page).toContain(words);
  expect(spoken(tree, 'sign-data-2')).toBe('Unreadable data, Valu Wallet cannot show it, check first');
  expect(button(tree).label).toBe('Check unreadable data');
  // The page of a readable item: the whole text.
  await press(tree, 'sign-data-1');
  expect(textOf(tree)).toContain('\\"coffee\\"');
  expect(textOf(tree)).toContain('application/json');
  await press(tree, 'request-sheet-back');
  await press(tree, 'request-confirm');
  expect(world.posts).toHaveLength(0);
  // The exact bytes that the signature covers, whole.
  expect(textOf(tree)).toContain(BINARY.toBuffer().toString('hex'));
  expect(textOf(tree)).toContain(sha(BINARY.toBuffer()));
  await press(tree, 'sign-approve');
  expect(spoken(tree, 'sign-data-2')).toContain('checked');
  // The row of the JSON does not say all of it: that page comes too.
  expect(button(tree).label).toBe('Read JSON data');
  await press(tree, 'request-confirm');
  await press(tree, 'sign-approve');
  expect(button(tree).label).toBe('Sign 4 items');
  await act(async () => {
    button(tree).onPress();
    button(tree).onPress(); // a double tap
  });
  await until(() => isDone(tree));
  expect(world.posts).toHaveLength(1);
  const answer = await signaturesOf(world.posts[0].body);
  expect(answer).toMatchObject({valid: true, signer: ALICE.iAddress, requestID: CompactIAddressObject.fromFQN('packet@', 'VRSCTEST').toIAddress()});
  expect(answer.signatures.map(s => [s.by, s.good])).toEqual(Array(4).fill([ALICE.iAddress, true]));
  // The order of the old screen: the data, then the statements.
  expect(answer.signatures.map(s => s.hash)).toEqual([sha('Hello from Kaffee'), sha(descriptor(json, {mimeType: 'application/json'}).toBuffer()), sha(BINARY.toBuffer()), sha(statement)]);
  expect(find(tree, 'request-done').props.title).toBe('You signed 4 items');
  expect(requests.sharedActivity()[0].line).toBe(`You signed 4 items as ${ALICE.fqn}`);
});

it('a text with hidden characters shows them, and needs its own approval', async () => {
  const {tree} = await openPacket({signableObjects: ['Hello'], statements: ['I pay \u202e001\u202c VRSC', `Fine${'\n'.repeat(60)}and I give my house`]});
  expect(textOf(tree)).toContain('I pay [U+202E]001[U+202C] VRSC');
  expect(textOf(tree)).not.toContain('\u202e');
  expect(button(tree).label).toBe('Check statement 1');
  await press(tree, 'request-confirm');
  expect(textOf(tree)).toContain('hidden characters');
  expect(textOf(tree)).not.toContain('\u202e');
  await press(tree, 'sign-approve');
  // Each marked item by itself.
  expect(button(tree).label).toBe('Check statement 2');
  await press(tree, 'request-confirm');
  expect(textOf(tree)).toContain('and I give my house');
  await press(tree, 'sign-approve');
  expect(button(tree).label).toBe('Sign 3 items');
});

it('shows the other parts of a descriptor that are signed too', async () => {
  const item = descriptor('plain text', {label: 'Rent\u202eterces', mimeType: 'text/plain', salt: Buffer.alloc(32, 5)});
  const {tree} = await openPacket({signableObjects: [item]});
  expect(textOf(tree)).toContain('plain text');
  expect(button(tree).label).toBe('Check text');
  await press(tree, 'request-confirm');
  const page = textOf(tree);
  for (const words of ['Rent[U+202E]terces', 'text/plain', '05'.repeat(32), item.toBuffer().toString('hex')]) expect(page).toContain(words);
});

it('names a file, and never shows encrypted data as text', async () => {
  const {itemsOf} = require('../signItems');
  const [file, locked, empty] = itemsOf(packet({signableObjects: [descriptor([1, 0, 2], {mimeType: 'application/pdf', label: 'bill.pdf'}), descriptor('looks like text', {flags: DataDescriptor.FLAG_ENCRYPTED_DATA}), '']}).data);
  expect(file).toMatchObject({title: 'File', checkFirst: true, text: null});
  expect(file.extras).toMatchObject([{label: 'Version and flags', value: '1, 96'}, {value: 'bill.pdf'}, {value: 'application/pdf'}]);
  expect(locked).toMatchObject({title: 'Unreadable data', checkFirst: true, text: null});
  expect(empty).toMatchObject({title: 'Message', summary: 'Empty text', checkFirst: true});
});

it('does not sign when the request no longer holds the shown bytes, or an item is not approved', async () => {
  const signData = require('../types/signData').default;
  const detail = packet({signableObjects: ['one', BINARY]});
  const request = await signedRequest({details: [detail]});
  const view = signData.read({request, detail, index: 0});
  const args = {request, detail, index: 0, view, identity: {iAddress: ALICE.iAddress, chainId: 'VRSCTEST', systemID: TESTNET}, sessionScope: null, assertActive: () => {}};
  await expect(signData.answer({...args, choice: {}})).rejects.toThrow('Open each item');
  detail.data.signableObjects[0] = 'two';
  await expect(signData.answer({...args, choice: {'ok:data-1': `VRSCTEST:${ALICE.iAddress}`}})).rejects.toMatchObject({problem: {title: 'Request not valid'}});
});

it('signs with the ID that a sign-in detail asks for, and stops at its expiry', async () => {
  world.linked = [ALICE, BOB];
  const soon = Math.floor(Date.now() / 1000) + 600;
  const signIn = signInDetail({expires: soon, constraints: [[RecipientConstraint.REQUIRED_ID, BOB.iAddress]]});
  const hex = hexOf(await signedRequest({details: [signIn, packet()]}));
  const {tree} = await open(hex);
  expect(textOf(tree)).not.toContain('Expires');
  expect(find(tree, 'request-id').props.accessibilityLabel).toContain(`Sign as ${BOB.fqn}`);
  const clock = jest.spyOn(Date, 'now').mockReturnValue((soon + 1) * 1000);
  await press(tree, 'request-confirm');
  clock.mockRestore();
  expect(problemIn(tree).title).toBe('Request expired');
  await closeSheets();
  const second = await open(hex);
  await press(second.tree, 'request-confirm');
  await until(() => isDone(second.tree));
  expect((await signaturesOf(world.posts[0].body)).signatures).toMatchObject([{by: BOB.iAddress, good: true}]);
});

it('signs a request for an app of the user, and refuses one of an app that is not', async () => {
  const appOf = id => ({appOrDelegatorID: CompactIAddressObject.fromIAddress(id.iAddress)});
  const other = await openPacket({}, appOf(ALICE));
  // Another phone asks for the app: only a connected app's phone may do that, and only to sign in.
  expect(problemIn(other.tree).title).toBe('Request not supported');
  const own = await openPacket({}, {signer: ALICE, ...appOf(BOB)});
  await press(own.tree, 'request-confirm');
  await until(() => isDone(own.tree));
  const {valid, signatures} = await signaturesOf(world.posts[0].body);
  expect([valid, signatures[0].good]).toEqual([true, true]);
});

it('sends nothing when the profile locks during the signing', async () => {
  const {tree} = await openPacket();
  world.rpcHold = async body => { if (body.method === 'getinfo') patchAuth({sessionEpoch: 2}); };
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'request-error'));
  expect(world.posts).toHaveLength(0);
});

it('a retry of the reply does not ask again and signs the same items', async () => {
  world.onPost = n => { if (n === 1) throw Object.assign(new Error('500'), {response: {status: 500}}); };
  const {tree} = await openPacket();
  await press(tree, 'request-confirm');
  await until(() => problemIn(tree));
  await press(tree, 'request-retry');
  await until(() => isDone(tree));
  const [a, b] = await Promise.all(world.posts.map(p => signaturesOf(p.body)));
  expect(a.signatures).toEqual(b.signatures);
});

it('leaves a credential offer to its own sheet, and a packet that asks for no signature to its own page', () => {
  const plan = (...details) => planOf({details, isTestnet: () => true, hasDelegatorSystemID: () => false});
  expect(plan(packet({flags: FLAG_FOR_TRANSMITTAL_TO_USER.or(FLAG_HAS_URL_FOR_DOWNLOAD)}))).toEqual({kind: 'own', route: 'RedesignReceiveCredential'});
  expect(plan(packet({flags: FLAG_FOR_TRANSMITTAL_TO_USER}))).toMatchObject({kind: 'steps', steps: [{type: {id: 'readData'}}]});
  expect(plan(packet())).toMatchObject({kind: 'steps', steps: [{type: {id: 'signData'}}]});
  expect(plan(signInDetail(), packet()).steps).toHaveLength(1);
});

it('a readable item that the row does not say in full is opened before the signature', () => {
  const {itemsOf} = require('../signItems');
  const whole = items => itemsOf(packet({signableObjects: items}).data).map(i => i.whole);
  expect(whole(['Short text', 'x'.repeat(200), 'two\nlines', '{"pay":100}', descriptor('text'), descriptor('text', {label: 'Rent'}), BINARY])).toEqual([true, false, false, false, false, false, false]);
  expect(itemsOf(packet({signableObjects: [`[${' '.repeat(1600)}1]`]}).data)[0].checkFirst).toBe(true);
});

it('an approval is for one ID: with another ID the user checks again', async () => {
  world.linked = [ALICE, BOB];
  const {tree} = await openPacket({signableObjects: [BINARY]});
  await press(tree, 'request-confirm');
  await press(tree, 'sign-approve');
  expect(button(tree).label).toBe('Sign 1 item');
  await press(tree, 'request-id');
  await press(tree, `request-id-VRSCTEST-${BOB.iAddress}`);
  expect(button(tree).label).toBe('Check unreadable data');
});

it('keeps the ID while the signing runs, and ends a signing that hangs', async () => {
  world.linked = [ALICE, BOB];
  const {tree} = await openPacket();
  await press(tree, 'request-id');
  const pick = find(tree, `request-id-VRSCTEST-${BOB.iAddress}`).props.onPress;
  await press(tree, 'request-sheet-back');
  let release;
  world.rpcHold = body => (body.method === 'getinfo' ? new Promise(r => { release = r; }) : undefined);
  jest.useFakeTimers({doNotFake: ['performance', 'setImmediate', 'nextTick', 'queueMicrotask']});
  try {
    await act(async () => button(tree).onPress());
    await act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); });
    expect(release).toBeTruthy();
    expect(find(tree, 'request-id').props.onPress).toBeUndefined();
    await act(async () => pick());
    expect(find(tree, 'request-id').props.accessibilityLabel).toContain(ALICE.fqn);
    await act(async () => jest.advanceTimersByTime(46000));
    expect(textOf(tree)).toContain('This took too long. Nothing was sent. Try again.');
    expect(button(tree).loading).toBe(false);
    // The late result goes nowhere.
    release();
    await act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); });
  } finally {
    jest.useRealTimers();
  }
  expect(world.posts).toHaveLength(0);
});

it('names the address that the whole answer is encrypted for', async () => {
  const {SaplingPaymentAddress} = require('verus-typescript-primitives');
  const to = new SaplingPaymentAddress({d: Buffer.alloc(11, 4), pkD: Buffer.alloc(32, 4)});
  const {tree} = await openPacket({}, {encryptResponseToAddress: to});
  expect(textOf(tree)).toContain('The content is encrypted. Your ID is not.');
  expect(textOf(tree)).toContain(to.toAddressString());
});

it('a result after the time limit goes nowhere, also when the timer is late', async () => {
  const {inSendTime} = require('../requestFacts');
  const clock = jest.spyOn(Date, 'now');
  const start = Date.now();
  await expect(inSendTime(() => {}, async () => { clock.mockReturnValue(start + 46000); return 'late'; })).rejects.toMatchObject({code: 'SEND_TIMEOUT', plain: true});
  clock.mockRestore();
});
