// The content that an ID update adds, replaces and removes: what the page says and what goes on the
// chain. Native encryption is faked with real ChaCha20-Poly1305 (as localIdentityUploadCrypto.unit.test.js).
import {
  ContentMultiMapRemoveKey,
  Credential,
  CredentialKey,
  DataByteVectorKey,
  DataStringKey,
  FqnVdxfUniValue,
  IDENTITY_CREDENTIAL,
  ProfileMediaKey,
} from 'verus-typescript-primitives';

const mockTools = {};
jest.mock('react-native-verus', () => ({Tools: mockTools}));
jest.mock('../../../utils/crypto/randomBytes', () => ({randomBytes: async n => require('crypto').randomBytes(n)}));
jest.mock('../../../utils/keyGenerator/keyGenerator', () => ({getKey: async () => 'fresh words'}));
jest.mock('../../../utils/crypto/getKeyMaterial', () => ({getKeyMaterial: jest.fn(async () => ({extsk: 'key'}))}));
// The first test loads the libraries: on a busy machine that takes longer than the default 5 s.
jest.setTimeout(60000);
jest.mock('axios', () => require('../changeId/testKit').mockChainAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../changeId/testKit').mockChainStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
// The seed itself: privateAddress/__tests__/keys.unit.test.js.
const mockOwn = jest.fn();
jest.mock('../../privateAddress/keys', () => ({...jest.requireActual('../../privateAddress/keys'), ownPrivateAddress: (...a) => mockOwn(...a)}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'crypto';
import {SaplingPaymentAddress} from 'verus-typescript-primitives';
import {act} from 'react-test-renderer';
import {ALICE, BOB, closeSheets, find, hexOf, openSheet as open, press, problemIn, textOf, until, world} from '../testKit';
import {approve, chain, changeRequest, confirmIn, doneIn, fund, identityNow, mine, MINE, pageOf, putIdentity, resetChain, rowsIn, sentIdentity, Z1, Z2} from '../changeId/testKit';
import * as requests from '../../credentials/credentialRequests';

const TEXT = DataStringKey.vdxfid;
const REMOVE = ContentMultiMapRemoveKey.vdxfid;
const PUBLIC = 'Everybody can read this on the network, also after it is removed.';
const text = words => ({[TEXT]: words});
const removal = (action, more = {}) => ({[REMOVE]: {version: 1, action, ...more}});

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetChain());
  mockOwn.mockResolvedValue({address: Z1, loaded: true, fromWords: true, saved: true});
  const keys = new Map();
  const views = new Map();
  let count = 0;
  Object.assign(mockTools, {
    deriveShieldedAddress: async () => Z1,
    getVerusEncryptionAddress: async () => {
      const address = SaplingPaymentAddress.fromAddressString(Z2);
      count += 1;
      address.d = Buffer.alloc(11, count);
      const ivk = createHash('sha256').update(`ivk-${count}`).digest('hex');
      views.set(address.toAddressString(), ivk);
      return {address: address.toAddressString(), ivk};
    },
    encryptVerusData: async (address, plain, returnSsk) => {
      const [epk, key] = [randomBytes(32), randomBytes(32)];
      const cipher = createCipheriv('chacha20-poly1305', key, Buffer.alloc(12), {authTagLength: 16});
      const data = Buffer.concat([cipher.update(Buffer.from(plain, 'hex')), cipher.final(), cipher.getAuthTag()]);
      keys.set(epk.toString('hex'), {key, ivk: views.get(address)});
      return {ephemeralPublicKey: epk.toString('hex'), encryptedData: data.toString('hex'), ...(returnSsk ? {symmetricKey: key.toString('hex')} : {})};
    },
    decryptVerusData: async (ivk, epk, data, ssk) => {
      const record = keys.get(epk);
      if (!ssk && record?.ivk !== ivk) throw new Error('Authentication failed');
      const bytes = Buffer.from(data, 'hex');
      const decipher = createDecipheriv('chacha20-poly1305', ssk ? Buffer.from(ssk, 'hex') : record.key, Buffer.alloc(12), {authTagLength: 16});
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString('hex');
    },
  });
});
afterEach(async () => {
  await closeSheets();
  unbind();
});
const openChange = async json => {
  const {tree} = await open(hexOf(await changeRequest(json)));
  expect(problemIn(tree)).toBeUndefined();
  return tree;
};
const credential = () => ({
  contentmultimap: {
    [IDENTITY_CREDENTIAL.vdxfid]: [{
      [CredentialKey.vdxfid]: new Credential({version: Credential.VERSION_CURRENT, credentialKey: TEXT, credential: 'secret-login', scopes: ALICE.iAddress, label: 'Shop login'}).toJson(),
    }],
  },
});
const sentContent = () => sentIdentity().toJson().contentmultimap;

it('adds content: not high risk, a short confirm sheet with the fee', async () => {
  const tree = await openChange({contentmultimap: {[TEXT]: [text('Hello from Alice')]}});
  expect(rowsIn(tree)).toEqual({Text: 'Now: empty\nNew: 1 entry'});
  const page = await pageOf(tree, `add:${TEXT}`);
  expect(page.values[0]).toEqual(['Content key', TEXT]);
  expect(JSON.stringify(page.values)).toContain('Hello from Alice');
  expect(page.notes).toEqual([PUBLIC]);
  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toEqual({title: 'Change your ID?', body: `1 change to ${ALICE.fqn}.`, facts: [{label: 'Changes', value: 'Text'}, {label: 'Network fee', value: '0.0001 VRSCTEST', sub: 'Paid from Main wallet'}]});
  await approve(tree);
  expect(doneIn(tree)).toBeTruthy();
  expect(JSON.stringify(sentContent())).toContain(Buffer.from('Hello from Alice').toString('hex'));
});

it('adds to content that is there, and shows every value and hidden characters', async () => {
  putIdentity(ALICE, {}, {[TEXT]: [text('old')]});
  const tree = await openChange({contentmultimap: {[TEXT]: [text('one'), text('two \u202Etxt')], [ProfileMediaKey.vdxfid]: ['ff00ff']}});
  expect(rowsIn(tree)).toEqual({Text: 'Now: 1 entry\nNew: 2 entries added', 'Profile media': 'Now: empty\nNew: 1 entry'});
  const {values, notes} = await pageOf(tree, `add:${TEXT}`);
  expect(JSON.stringify(values)).toContain('one');
  expect(values.flat().join()).toContain('\\u202e');
  expect(notes.join()).toContain('invisible control characters');
  // Bytes nobody can read show as they are.
  expect(JSON.stringify((await pageOf(tree, `add:${ProfileMediaKey.vdxfid}`)).values)).toContain('ff00ff');
});

it('replaces content', async () => {
  putIdentity(ALICE, {}, {[TEXT]: [text('old'), text('older')]});
  const tree = await openChange({contentmultimap: {[REMOVE]: [removal(3, {entrykey: TEXT})], [TEXT]: [text('new')]}});
  expect(rowsIn(tree)).toEqual({Text: 'Now: 2 entries\nNew: remove all, add 1 entry'});
  const {values, notes} = await pageOf(tree, `add:${TEXT}`);
  expect(values.map(v => v[0]).join()).toContain('Removes: ');
  expect(notes).toContain('The removal can also take away what this request adds.');
  await approve(tree);
  expect(Object.keys(sentContent()).sort()).toEqual([REMOVE, TEXT].sort());
});

it.each([
  ['all under a key', removal(3, {entrykey: TEXT}), 'Remove: Text', 'Now: 2 entries\nNew: remove all'],
  ['every match', removal(2, {entrykey: TEXT, valuehash: 'ab'.repeat(32)}), 'Remove: Text', 'Now: 2 entries\nNew: remove entries that match'],
  ['one match', removal(1, {entrykey: TEXT, valuehash: 'ab'.repeat(32)}), 'Remove: Text', 'Now: 2 entries\nNew: remove one entry that matches'],
  ['everything', removal(4), 'All content of this ID', 'Now: 2 entries\nNew: remove all [High risk]'],
])('removes content: %s', async (name, update, label, words) => {
  putIdentity(ALICE, {}, {[TEXT]: [text('old'), text('older')]});
  const tree = await openChange({contentmultimap: {[REMOVE]: [update]}});
  expect(rowsIn(tree)).toEqual({[label]: words});
  const {values, notes} = await pageOf(tree, 'remove:0');
  expect(notes).toContain('Older versions stay public on the network.');
  if (update[REMOVE].valuehash) expect(values).toContainEqual(['Only values with this hash', 'ab'.repeat(32)]);
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).title).toBe(name === 'everything' ? 'Remove all content of your ID?' : 'Change your ID?');
  await approve(tree);
  expect(doneIn(tree)).toBeTruthy();
  expect(Object.keys(sentContent())).toEqual([REMOVE]);
});

it('data under the removal key that is no removal is another change', async () => {
  const tree = await openChange({contentmultimap: {[REMOVE]: [text('strange')]}});
  expect(rowsIn(tree)).toEqual({'Other change': 'Now: not known\nNew: 1 entry [High risk]'});
  expect(JSON.stringify((await pageOf(tree, 'other:removal')).values)).toContain('strange');
});

// The network removes nothing here, and still records the data.
it('an upload under the removal key shows as another change', async () => {
  const tree = await openChange({contentmultimap: {[REMOVE]: {data: {createmmr: true, message: 'hidden upload'}}}});
  expect(rowsIn(tree)).toEqual({'Other change': 'Now: not known\nNew: 1 upload, public [High risk]'});
  expect(JSON.stringify((await pageOf(tree, 'other:removal-upload')).values)).toContain('hidden upload');
});

const removalBytes = json => require('verus-typescript-primitives').VdxfUniValue.fromJson(json).toBuffer().toString('hex');
it.each([
  ['encoded', removalBytes(removal(4))],
  ['encoded, with more bytes after it', `${removalBytes(removal(4))}ff`],
])('a "remove everything" in bytes is named as one: %s', async (name, bytes) => {
  putIdentity(ALICE, {}, {[TEXT]: [text('old')]});
  const tree = await openChange({contentmultimap: {[REMOVE]: [bytes]}});
  expect(rowsIn(tree)).toEqual({'All content of this ID': 'Now: 1 entry\nNew: remove all [High risk]'});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).title).toBe('Remove all content of your ID?');
});

it.each(['address', 'name'])('a public upload with a readable credential is refused: key by %s', async how => {
  const [typed] = Object.values(credential().contentmultimap)[0];
  const value = how === 'name' ? {[CredentialKey.qualifiedname.name]: Object.values(typed)[0]} : typed;
  const hex = hexOf(await changeRequest({contentmultimap: {[TEXT]: {data: {createmmr: true, vdxfdata: value}}}}));
  const {tree, leave} = await open(hex);
  expect(problemIn(tree).title).toBe('This would make a credential public');
  await leave();
  expect(requests.openRequests()).toEqual([]);
  expect(JSON.stringify(world.file)).not.toContain(hex.slice(0, 200));
});

it.each([
  ['an upload of bytes', hex => ({[TEXT]: {data: {createmmr: true, messagehex: hex}}})],
  ['bytes inside bytes', hex => ({[TEXT]: [{[DataByteVectorKey.vdxfid]: hex}]})],
  ['plain bytes', hex => ({[TEXT]: [hex]})],
])('a readable credential in its compact form is refused: %s', async (kind, make) => {
  const [typed] = Object.values(credential().contentmultimap)[0];
  for (const keyName of [CredentialKey.qualifiedname.name, CredentialKey.qualifiedname.name.toUpperCase()]) {
    const compact = FqnVdxfUniValue.fromJson({[keyName]: Object.values(typed)[0]}).toBuffer().toString('hex');
    const hex = hexOf(await changeRequest({contentmultimap: make(compact)}));
    const {tree, leave} = await open(hex);
    expect(problemIn(tree).title).toBe('This would make a credential public');
    await leave();
    expect(requests.openRequests()).toEqual([]);
    expect(JSON.stringify(world.file)).not.toContain(hex.slice(0, 200));
  }
});

it.each([
  ['bytes', value => removalBytes(value)],
  ['a credential with other data', value => ({...value, [TEXT]: 'more'})],
  ['no credential', () => text('just text')],
])('credentials that would not be encrypted as shown are refused: %s', async (name, make) => {
  putIdentity(ALICE, {privateaddress: Z1});
  const [value] = Object.values(credential().contentmultimap)[0];
  const {tree} = await open(hexOf(await changeRequest({contentmultimap: {[IDENTITY_CREDENTIAL.vdxfid]: [make(value)]}})));
  expect(problemIn(tree).title).toBe('Request not valid');
  expect(chain.sends).toBe(0);
});

it('content that is shown and missing in the transaction stops the change', async () => {
  const {identityChanges} = require('../changeId/changes');
  const {changeDetail, identityNow} = require('../changeId/testKit');
  const current = identityNow(ALICE);
  const compare = contentmultimap => () => identityChanges({current, updated: identityNow(ALICE), details: changeDetail({contentmultimap}).data, content: {}, names: {}, keyNames: {}, encryptedKey: null, wallet: [], height: 5000, blockSeconds: 60, name: 'alice'});
  expect(compare({[TEXT]: [text('one')]})).toThrow('not in the transaction');
  expect(compare(credential().contentmultimap)).toThrow('not in the transaction');
  expect(compare({[TEXT]: {data: {createmmr: true, message: 'x'}}})).toThrow('not in the transaction');
  expect(compare({})()).toEqual([]);
});

it.each([
  ['at the end', `Supported type: ${CredentialKey.qualifiedname.name}`],
  ['in the middle', `The type ${CredentialKey.qualifiedname.name} is supported here`],
  ['alone', CredentialKey.qualifiedname.name],
])('text that only mentions the credential type is ordinary content: %s', async (name, words) => {
  const tree = await openChange({contentmultimap: {[TEXT]: [text(words)]}});
  expect(rowsIn(tree)).toEqual({Text: 'Now: empty\nNew: 1 entry'});
});

it('a removal may name the credential key', async () => {
  const tree = await openChange({contentmultimap: {[REMOVE]: [removal(3, {entrykey: CredentialKey.vdxfid})]}});
  expect(Object.keys(rowsIn(tree))).toEqual(['Remove: Credential data']);
});

it('bytes under the removal key that cannot be read: they can remove content', async () => {
  const tree = await openChange({contentmultimap: {[REMOVE]: [removalBytes(removal(4)).slice(0, 42)]}});
  expect(Object.keys(rowsIn(tree))).toEqual(['Other change']);
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).body).toContain('can remove content');
});

it('a removal of the public credentials does not claim to replace the encrypted ones', async () => {
  putIdentity(ALICE, {privateaddress: Z1});
  const {contentmultimap} = credential();
  const tree = await openChange({contentmultimap: {...contentmultimap, [REMOVE]: [removal(3, {entrykey: IDENTITY_CREDENTIAL.vdxfid})]}});
  expect(rowsIn(tree)).toEqual({
    'Remove: Identity credential': 'Now: empty\nNew: remove all',
    Credentials: 'Now: the ones you have\nNew: 1 credential added, encrypted',
  });
});

it.each([
  ['a value', value => ({[TEXT]: [value]})],
  ['bytes', value => ({[TEXT]: [removalBytes(value)]})],
  ['a value whose key is a name', value => ({[TEXT]: [{[CredentialKey.qualifiedname.name]: Object.values(value)[0]}]})],
  ['data under the removal key', value => ({[REMOVE]: [value]})],
])('a readable credential in public content is refused: %s', async (name, make) => {
  const value = Object.values(credential().contentmultimap)[0][0];
  const hex = hexOf(await changeRequest({contentmultimap: make(value)}));
  world.rpc.length = 0;
  const {tree, leave} = await open(hex);
  expect(problemIn(tree).title).toBe('This would make a credential public');
  await leave();
  expect(JSON.stringify(world.file)).not.toContain(Buffer.from('secret-login').toString('hex'));
  expect(requests.openRequests()).toEqual([]);
  expect(world.rpc).not.toContain('fundrawtransaction');
});

it('a removal of the removal key itself has its row', async () => {
  const tree = await openChange({contentmultimap: {[REMOVE]: [removal(3, {entrykey: REMOVE})]}});
  expect(Object.keys(rowsIn(tree))).toEqual(['Remove: Content multi map remove']);
  expect(JSON.stringify((await pageOf(tree, 'remove:0')).values)).toContain(REMOVE);
});

it('content in the transaction with no row of its own shows, whatever the request says', async () => {
  const {identityChanges} = require('../changeId/changes');
  const {changeDetail, identityNow} = require('../changeId/testKit');
  const {Identity} = require('verus-typescript-primitives');
  const current = identityNow(ALICE);
  const updated = Identity.fromJson({...current.toJson(), contentmultimap: {[TEXT]: ['abcd'], [REMOVE]: ['abcd']}});
  const changes = identityChanges({current, updated, details: changeDetail().data, content: {}, names: {}, keyNames: {}, encryptedKey: null, wallet: [], height: 5000, blockSeconds: 60, name: 'alice'});
  expect(changes.map(c => [c.other, c.high])).toEqual([[true, true], [true, true]]);
});

it.each([['public', {}, PUBLIC], ['encrypted', {encrypttoaddress: Z2}, 'Only the owner of the encryption address can read this.']])('uploads %s content', async (kind, more, note) => {
  const tree = await openChange({contentmultimap: {[TEXT]: {data: {createmmr: true, message: 'my upload', ...more}}}});
  expect(rowsIn(tree)).toEqual({Text: `Now: empty\nNew: 1 upload, ${kind}`});
  const {values, notes} = await pageOf(tree, `upload:${TEXT}`);
  expect(JSON.stringify(values)).toContain('my upload');
  if (more.encrypttoaddress) expect(JSON.stringify(values)).toContain(Z2);
  expect(notes).toContain(note);
  await approve(tree);
  expect(doneIn(tree)).toBeTruthy();
  expect(Object.keys(sentContent())).toEqual([TEXT]);
  expect(chain.sent[0]).not.toContain(Buffer.from('my upload').toString('hex'));
});

describe('credentials', () => {
  it('shows them, and only encrypted bytes leave the phone', async () => {
    putIdentity(ALICE, {privateaddress: Z1});
    const tree = await openChange(credential());
    expect(rowsIn(tree)).toEqual({Credentials: 'Now: the ones you have\nNew: 1 credential added, encrypted'});
    const {values, notes} = await pageOf(tree, `add:${IDENTITY_CREDENTIAL.vdxfid}`);
    expect(JSON.stringify(values)).toContain('Shop login');
    expect(notes[0]).toContain('Valu Wallet encrypts this');
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(chain.sent[0]).not.toContain(Buffer.from('secret-login').toString('hex'));
    expect(Object.keys(sentContent())).not.toContain(IDENTITY_CREDENTIAL.vdxfid);
  });

  it.each([
    ['a credential', () => credential(), 'secret-login'],
    ['an upload that gets encrypted', () => ({contentmultimap: {[TEXT]: {data: {createmmr: true, message: 'my secret', encrypttoaddress: Z2}}}}), 'my secret'],
  ])('%s is never kept: no Home row, no request in the file', async (name, json, secret) => {
    putIdentity(ALICE, {privateaddress: Z1});
    const hex = hexOf(await changeRequest(json()));
    expect(hex).toContain(Buffer.from(secret).toString('hex'));
    const {tree, leave} = await open(hex);
    const nothingKept = async () => {
      await new Promise(r => setTimeout(r, 30));
      const file = JSON.stringify(world.file);
      for (const words of [secret, Buffer.from(secret).toString('hex'), hex.slice(0, 200)]) expect(file).not.toContain(words);
      expect(requests.openRequests()).toEqual([]);
    };
    await nothingKept();
    await leave();
    await nothingKept();
    await closeSheets();
    const again = await open(hex);
    await approve(again.tree);
    expect(doneIn(again.tree)).toBeTruthy();
    expect(tree).toBeTruthy();
    await nothingKept();
  });
  it('an ordinary change is kept as an open request', async () => {
    await openChange({contentmultimap: {[TEXT]: [text('public')]}});
    expect(requests.openRequests()).toHaveLength(1);
  });

  it('a private address of another wallet: it is not replaced', async () => {
    putIdentity(ALICE, {privateaddress: Z2});
    const {tree} = await open(hexOf(await changeRequest(credential())));
    expect(problemIn(tree).title).toBe('Other private address');
    expect(find(tree, 'private-add')).toBeUndefined();
  });

  it('no private address on the ID: added with one update, then the same request goes on', async () => {
    // Everything else that this ID has must stay.
    putIdentity(ALICE, {contentmap: {['cd'.repeat(20)]: 'ab'.repeat(32)}, recoveryauthority: BOB.iAddress, timelock: 0});
    const before = identityNow(ALICE);
    const look = jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(() => ({remove: () => {}}));
    const {tree} = await open(hexOf(await changeRequest(credential())));
    await until(() => find(tree, 'private-add') && !find(tree, 'private-add').props.disabled && !find(tree, 'private-add').props.loading);
    expect(problemIn(tree).title).toBe('No private address');
    await press(tree, 'private-add');
    await until(() => find(tree, 'private-confirm'));
    expect(find(tree, 'private-confirm').props.body).toBe(`Valu Wallet adds the private address of this profile to ${ALICE.fqn}.`);
    await press(tree, 'private-confirm-add');
    await until(() => find(tree, 'private-waiting'));
    // This request holds a credential, so it has no row on Home.
    expect(find(tree, 'private-waiting').props.text).toBe('This takes about 1 minute. Keep this open. If you close it, open the request again later.');
    expect(chain.sent).toHaveLength(1);
    // Byte for byte: the old ID with the one address in it.
    const sent = sentIdentity();
    expect(sent.privateAddresses.map(a => a.toAddressString())).toEqual([Z1]);
    sent.privateAddresses = before.privateAddresses;
    expect(sent.toBuffer().equals(before.toBuffer())).toBe(true);
    mine();
    // The change of the fee, which this small chain does not make.
    chain.coins = [];
    fund(MINE, 99990000);
    await act(async () => look.mock.calls.filter(([n]) => n === 'change').forEach(([, fn]) => fn('active')));
    await until(() => find(tree, 'change-rows'));
    expect(rowsIn(tree)).toEqual({Credentials: 'Now: the ones you have\nNew: 1 credential added, encrypted'});
    look.mockRestore();
  });

  it('the money is gone after the private address: the page still says that it was added', async () => {
    const look = jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(() => ({remove: () => {}}));
    const {tree} = await open(hexOf(await changeRequest(credential())));
    await until(() => find(tree, 'private-add') && !find(tree, 'private-add').props.disabled && !find(tree, 'private-add').props.loading);
    await press(tree, 'private-add');
    await until(() => find(tree, 'private-confirm'));
    await press(tree, 'private-confirm-add');
    await until(() => find(tree, 'private-waiting'));
    mine();
    chain.coins = [];
    await act(async () => look.mock.calls.filter(([n]) => n === 'change').forEach(([, fn]) => fn('active')));
    await until(() => problemIn(tree) && find(tree, 'private-added'));
    expect(problemIn(tree).title).toBe('Balance too low');
    expect(tree.root.findAll(n => n.props?.testID === 'private-added' && n.props.text).length).toBe(1);
    look.mockRestore();
  });

  it('an update that confirms between the two reads: the request is read again and goes on', async () => {
    // The request found no address; the step then finds it on the chain.
    mockOwn.mockImplementation(async () => {
      putIdentity(ALICE, {privateaddress: Z1});
      return {address: Z1, loaded: true, fromWords: true, saved: true};
    });
    const {tree} = await open(hexOf(await changeRequest(credential())));
    await until(() => find(tree, 'change-rows'));
    expect(problemIn(tree)).toBeUndefined();
    expect(chain.sent).toHaveLength(0);
  });

  it('no Z seed in the profile', async () => {
    require('../../../utils/crypto/getKeyMaterial').getKeyMaterial.mockRejectedValueOnce(new Error('No Z (shielded address) seed has been set up.'));
    putIdentity(ALICE, {privateaddress: Z1});
    mockOwn.mockResolvedValue({address: Z1, loaded: false, fromWords: true, saved: false});
    const {tree} = await open(hexOf(await changeRequest(credential())));
    await until(() => find(tree, 'private-add') && !find(tree, 'private-add').props.loading);
    expect(problemIn(tree)).toMatchObject({title: 'No private address', text: expect.stringContaining('this profile needs a private address')});
    expect(textOf(tree)).not.toContain('secret-login');
  });
});
