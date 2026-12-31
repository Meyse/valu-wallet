// Claim a link that holds a key, with the real key details, key derivation, checks and signing. Only the
// network (a small chain, ../payKit.js) and the storage are faked.
import {act} from 'react-test-renderer';
import {entropyToMnemonic} from 'bip39';
import {GenericRequest, SaplingPaymentAddress, SpendableKeyDetails, SpendableKeyDetailsOrdinalVDXFObject} from 'verus-typescript-primitives';

jest.mock('axios', () => require('../testKit').mockAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/keychain/keychain', () => ({getSupportedBiometryType: async () => ({biometry: true})}));
jest.mock('../../../utils/keychain/biometrics', () => require('../payKit').mockBiometrics);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
// The seed itself: privateAddress/__tests__/keys.unit.test.js. Without words the profile can have no private address.
const mockOwn = jest.fn();
const mockAdd = jest.fn();
jest.mock('../../privateAddress/keys', () => ({...jest.requireActual('../../privateAddress/keys'), ownPrivateAddress: (...a) => mockOwn(...a), addPrivateSeed: (...a) => mockAdd(...a)}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null, ErrorText: ({children}) => children ?? null, useRevealOnFocus: () => () => {}}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
// What the open wallet writes down after a claim (service storage, the wallet's own refresh).
const mockLink = jest.fn();
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({linkVerusId: (...a) => mockLink(...a)}));
jest.mock('../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager', () => ({updateVerusIdWallet: jest.fn()}));
jest.mock('../../../actions/actions/intervals/dispatchers/lifecycleManager', () => ({clearChainLifecycle: jest.fn(), refreshActiveChainLifecycles: jest.fn()}));
const mockAlert = jest.fn();
jest.mock('../../../actions/actions/alert/dispatchers/alert', () => ({createAlert: (...a) => mockAlert(...a), resolveAlert: jest.fn()}));
const mockStored = jest.fn();
jest.mock('../../../utils/deeplink/pendingDeeplinkStorage', () => ({
  ...jest.requireActual('../../../utils/deeplink/pendingDeeplinkStorage'),
  savePendingDeeplinkRequest: (...a) => mockStored(...a),
}));
const mockInstalled = jest.fn(async () => false);
jest.mock('../../../utils/deeplink/isDeeplinkHandlerInstalled', () => ({isDeeplinkHandlerInstalled: () => mockInstalled()}));
const mockCamera = {};
jest.mock('../../components/safeCamera', () => ({
  CameraScope: ({scan, children}) => {
    mockCamera.scan = scan;
    return children({device: {}, hasPermission: true, requestPermission: () => {}, scanner: {}, fail: () => {}});
  },
  SafeCamera: () => null,
}));

import {BOB, closeSheets, find, hexOf, openSheet as open, patchAuth, press, problemIn, resetWorld, TESTNET, textOf, until as wait, USER_ADDRESS, world} from '../testKit';
import {chain, give, giveIdentity, paidIn, resetChain, sentCount, sentTx, SHOP, TOKEN} from '../payKit';
import {Z1} from '../changeId/testKit';
import * as requests from '../../credentials/credentialRequests';
import {LOOK_AGAIN_MS} from '../signedBatch';
import {buildSeedDetails} from '../../../utils/seedDetails/seedDetails';
import {deriveSpendableKeyAddresses} from '../../../utils/spendableKey/spendableKey';

const until = check => wait(check, 4000);
const ENTROPY = '5b'.repeat(32);
const WORDS = entropyToMnemonic(ENTROPY);
let KEY; // the address of the key in the link

const link = async (password, extra = {}) => {
  const data = await buildSeedDetails({SeedDetailsClass: SpendableKeyDetails, mnemonic: WORDS, password, kdfIters: 1});
  const request = new GenericRequest({details: [new SpendableKeyDetailsOrdinalVDXFObject({data})], ...extra});
  request.setIsTestnet();
  request.setFlags();
  return hexOf(request);
};

let logged;
let scope;
const bind = async () => {
  requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
};
const restart = async () => {
  await closeSheets();
  requests.clearRequests();
  await bind();
};
// The first load of the app code takes long on a busy machine: before the tests, with its own limit.
beforeAll(async () => {
  require('../RequestSheet');
  require('../claim/type');
  require('../pay/type');
  resetWorld();
  resetChain();
  KEY = (await deriveSpendableKeyAddresses({mnemonic: WORDS, requestIsTestnet: true, activeCoinsForUser: []})).systems[0].claimAddress;
}, 60000);
jest.setTimeout(20000);
beforeEach(async () => {
  requests.clearRequests();
  scope = resetWorld();
  resetChain();
  await bind();
  mockLink.mockReset().mockResolvedValue(undefined);
  mockOwn.mockReset().mockResolvedValue({address: null, loaded: false, fromWords: false, saved: false});
  logged = [];
  for (const level of ['log', 'info', 'warn', 'error']) jest.spyOn(console, level).mockImplementation((...a) => logged.push(a.map(String).join(' ')));
  const later = global.setTimeout;
  jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...rest) => later(fn, ms === LOOK_AGAIN_MS ? 0 : ms, ...rest));
});
// The key, its words and the link are nowhere: not in the file, the log, Home or the error on the screen.
const noTrace = (...more) => {
  const all = JSON.stringify([world.file, logged, requests.openRequests(), requests.sharedActivity(), world.actions, world.posts.length, ...more]);
  for (const secret of [ENTROPY, WORDS, WORDS.split(' ').slice(0, 4).join(' ')]) expect(all).not.toContain(secret);
};
afterEach(async () => {
  noTrace();
  await closeSheets();
  jest.restoreAllMocks();
});

const done = tree => find(tree, 'request-done')?.props.visible === true;
const button = tree => find(tree, 'request-confirm')?.props;
const factsOf = tree => Object.fromEntries(find(tree, 'claim-facts').props.rows.filter(Boolean).map(r => [r.label, r.value]));
const claim = async tree => {
  expect(problemIn(tree)).toBeUndefined();
  await press(tree, 'request-confirm');
};

it('claims what is on the link after the fee, with one tap, and keeps nothing of the key', async () => {
  give(KEY, {sats: 15000000000});
  const hex = await link();
  const {tree} = await open(hex);
  const page = textOf(tree);
  for (const words of ['Request: Claim funds', 'You receive', '149.9999', 'To your profile', USER_ADDRESS]) expect(page).toContain(words);
  expect(factsOf(tree)).toEqual({'Balance on the link': '150 VRSCTEST', 'Network fee': '0.0001 VRSCTEST'});
  expect(button(tree).label).toBe('Claim 149.9999 VRSCTEST');
  expect(requests.openRequests()).toEqual([]);
  noTrace();
  await act(async () => {
    find(tree, 'request-confirm').props.onPress();
    find(tree, 'request-confirm').props.onPress(); // a double tap
  });
  await until(() => done(tree));
  expect(sentCount()).toBe(1);
  expect(paidIn(sentTx())).toEqual({[USER_ADDRESS]: {[TESTNET]: 14999990000}});
  expect(find(tree, 'request-done').props).toMatchObject({title: 'Claim sent'});
  expect(find(tree, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
  expect(find(tree, 'request-done').props.body).toContain('You claimed 149.9999 VRSCTEST. The network confirms it in a few minutes.');
  expect(requests.sharedActivity()).toMatchObject([{line: 'You claimed 149.9999 VRSCTEST'}]);
  // The same link while the claim is not in a block yet, and after it.
  await closeSheets();
  const again = async words => {
    const {tree: later} = await open(hex);
    expect(problemIn(later)).toMatchObject({title: 'Already claimed', text: expect.stringContaining(words)});
    expect(find(later, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
    await closeSheets();
  };
  await again('the network has not confirmed it yet');
  chain.utxos = [];
  chain.deltas = [{satoshis: 1}, {satoshis: -1}];
  await again('nothing is left on it');
  // Also after a restart, and never a second row in Activity.
  await restart();
  await again('nothing is left on it');
  expect(requests.sharedActivity()).toHaveLength(1);
  // Filled again, it can be claimed again.
  const more = give(KEY, {sats: 100000000});
  expect(button((await open(hex)).tree).label).toBe('Claim 0.9999 VRSCTEST');
  // Somebody else claims that: it is not the claim of this profile, and no transaction of it shows.
  await closeSheets();
  chain.spent.add(`${more.txid}:0`);
  const {tree: other} = await open(hex);
  expect(problemIn(other).title).toBe('Claim not confirmed yet');
  expect(find(other, 'request-tx-id-copy')).toBeUndefined();
});

// iPhone, 2026-12-29: "Claim sent" again, with no transaction ID, and a second row in Activity.
it('a link opened again is claimed already, also when Home reads the file of the profile late', async () => {
  give(KEY, {sats: 5000000});
  const hex = await link();
  const {tree} = await open(hex);
  // Home reads the file after each write. This read began before the claim ended.
  let early = null;
  world.onFile = () => {
    const doc = JSON.parse(world.file.A?.[requests.KEPT_REQUESTS_TYPE] ?? '{}');
    if (doc.progress?.[0]?.data.steps['0:claimFunds'].done) early = JSON.parse(JSON.stringify(world.file));
  };
  await claim(tree);
  await until(() => done(tree));
  expect(early).not.toBeNull();
  const now = world.file;
  world.file = early;
  await requests.loadKeptRequests(scope);
  world.file = now;
  await closeSheets();
  chain.utxos = [];
  chain.deltas = [{satoshis: 1}, {satoshis: -1}];
  const second = await open(hex);
  expect(problemIn(second.tree)?.title).toBe('Already claimed');
  expect(done(second.tree)).toBe(false);
  expect(find(second.tree, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
  expect(requests.sharedActivity()).toHaveLength(1);
  expect(sentCount()).toBe(1);
  // Also when its Activity row is long gone.
  for (let i = 0; i < requests.KEEP_SHARED_MAX; i += 1) requests.rememberAnswered(`aa${String(i).padStart(4, '0')}`, {requester: 'x@', line: 'You signed in'});
  await restart();
  expect(requests.sharedActivity().some(e => e.line.startsWith('You claimed'))).toBe(false);
  const old = await open(hex);
  expect(problemIn(old.tree).text).toContain('You claimed this link before');
  expect(find(old.tree, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
});
it('a link that somebody else claimed says so, with no transaction', async () => {
  chain.deltas = [{satoshis: 1}, {satoshis: -1}];
  const {tree} = await open(await link());
  expect(problemIn(tree)).toMatchObject({title: 'Already claimed', text: 'Somebody claimed this link before. Nothing is left on it.'});
  expect(find(tree, 'request-tx')).toBeUndefined();
});

it('claims more than one currency at once', async () => {
  give(KEY, {sats: 100000000});
  give(KEY, {currency: TOKEN, amount: 500000000});
  const {tree} = await open(await link());
  expect(textOf(tree)).toContain('0.9998');
  expect(textOf(tree)).toContain('5 gold');
  expect(button(tree).label).toBe('Claim all');
  await claim(tree);
  await until(() => done(tree));
  expect(paidIn(sentTx())[USER_ADDRESS]).toEqual({[TESTNET]: 99980000, [TOKEN]: 500000000});
  expect(find(tree, 'request-done').props.body).toContain('You claimed 2 currencies.');
});

// iPhone, 2026-12-29: "All steps done. You finished 2 steps", and no card was written.
it('a backup and a claim on a phone without NFC: the result says what was claimed, and that there is no backup', async () => {
  const {CreateWalletBackupDetails, CreateWalletBackupDetailsOrdinalVDXFObject} = require('verus-typescript-primitives');
  const {parseGeneric} = require('../registry');
  give(KEY, {sats: 5000000});
  const backup = new CreateWalletBackupDetailsOrdinalVDXFObject({data: new CreateWalletBackupDetails()});
  const request = new GenericRequest({details: [backup, ...parseGeneric(await link()).details]});
  request.setIsTestnet();
  request.setFlags();
  const {tree} = await open(hexOf(request));
  await until(() => find(tree, 'request-steps'));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'backup-no-nfc'));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'claim-amount'));
  await claim(tree);
  await until(() => done(tree));
  expect(find(tree, 'request-done').props).toMatchObject({
    title: 'Done, without a backup',
    body: expect.stringMatching(/^No card was written, so there is no backup from this request\. You claimed 0\.0499 VRSCTEST\./),
  });
  expect(requests.sharedActivity()).toMatchObject([{line: 'You claimed 0.0499 VRSCTEST'}]);
});

describe('a link with a VerusID', () => {
  it('claims the ID and the funds, and says who else keeps a hand on it', async () => {
    give(KEY, {sats: 100000000});
    const gift = giveIdentity(KEY, {recovery: BOB.iAddress, z: Z1});
    const {tree} = await open(await link());
    expect(problemIn(tree)).toBeUndefined();
    const page = textOf(tree);
    for (const words of ['Request: Claim funds and a VerusID', 'gift.VRSCTEST@', 'This ID becomes yours', 'Recovery ID of gift.VRSCTEST@', 'Somebody else can still take back', 'The claim removes the private address']) expect(page).toContain(words);
    expect(button(tree).label).toBe('Claim all');
    await claim(tree);
    await until(() => done(tree) || find(tree, 'request-error') || problemIn(tree));
    expect(find(tree, 'request-error')?.props.children ?? problemIn(tree)).toBeUndefined();
    expect(sentCount()).toBeGreaterThan(0);
    // Somebody else can take this ID back: the funds go to the wallet, not to the ID.
    expect(find(tree, 'claim-amount').props).toMatchObject({value: '0.9999', note: null});
    expect(paidIn(sentTx())[USER_ADDRESS]).toEqual({[TESTNET]: 99990000});
    expect(mockLink.mock.calls[0].slice(0, 3)).toEqual([gift.identity.identityaddress, 'gift.VRSCTEST@', 'VRSCTEST']);
    expect(find(tree, 'request-done').props.body).toContain('Send nothing to gift.VRSCTEST@ before that.');
  });

  // Each of the three ways in which spendableKey.js builds the update of the ID.
  it.each([
    ['funds next to the ID', () => give(KEY, {sats: 100000000})],
    ['only the fee next to the ID', () => give(KEY, {sats: 10000})],
    ['the fee on the ID itself', id => give(id, {sats: 100000000})],
  ])('says that the private address goes away also when the server leaves it out of its answer: %s', async (name, fund) => {
    const gift = giveIdentity(KEY, {z: Z1});
    delete gift.identity.privateaddress;
    fund(gift.identity.identityaddress);
    const {tree} = await open(await link());
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('The claim removes the private address');
  });

  it('does not say that a private address goes away when the ID has none', async () => {
    give(KEY, {sats: 100000000});
    giveIdentity(KEY);
    const {tree} = await open(await link());
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('gift.VRSCTEST@');
    expect(textOf(tree)).not.toContain('The claim removes the private address');
    expect(find(tree, 'claim-private-removed')).toBeUndefined();
  });

  it.each(['mine', 'keep'])('gives the ID the private address of the profile, or lets it keep its own (%s)', async how => {
    give(KEY, {sats: 100000000});
    giveIdentity(KEY);
    const mine = new SaplingPaymentAddress({d: Buffer.alloc(11, 1), pkD: Buffer.alloc(32, 2)}).toAddressString();
    const account = require('../testKit').mockStore.getState().authentication.activeAccount;
    patchAuth({activeAccount: {...account, keys: {...account.keys, VRSCTEST: {...account.keys.VRSCTEST, dlight_private: {addresses: [mine]}}}}});
    const {tree} = await open(await link());
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).not.toContain('The claim removes the private address');
    if (how === 'keep') {
      await press(tree, 'claim-private');
      await press(tree, 'claim-private-keep');
      expect(find(tree, 'claim-private').props.value).toBe('Keep the one it has');
    }
    await claim(tree);
    await until(() => done(tree));
    const {extractIdOutputFromTx} = require('../../../utils/api/channels/verusid/requests/updateIdentity');
    const claimed = extractIdOutputFromTx(sentTx().toHex());
    expect(claimed.primaryAddresses.map(a => a.toAddress())).toEqual([USER_ADDRESS]);
    expect((claimed.privateAddresses ?? []).map(a => a.toAddressString())).toEqual(how === 'mine' ? [mine] : []);
  });

  it('lets a profile with 24 words add its private address first, so the ID gets it with the claim', async () => {
    give(KEY, {sats: 100000000});
    giveIdentity(KEY);
    const mine = new SaplingPaymentAddress({d: Buffer.alloc(11, 1), pkD: Buffer.alloc(32, 2)}).toAddressString();
    mockOwn.mockResolvedValue({address: mine, loaded: false, fromWords: true, saved: false});
    mockAdd.mockImplementation(async () => {
      const account = require('../testKit').mockStore.getState().authentication.activeAccount;
      patchAuth({activeAccount: {...account, keys: {...account.keys, VRSCTEST: {...account.keys.VRSCTEST, dlight_private: {addresses: [mine]}}}}});
    });
    const {tree} = await open(await link());
    await until(() => find(tree, 'claim-private-add'));
    expect(find(tree, 'claim-private-removed').props.text).toBe('This profile has no private address. Without one, the ID gets none.');
    await press(tree, 'claim-private-add');
    await until(() => find(tree, 'private-confirm'));
    await press(tree, 'private-confirm-add');
    await until(() => find(tree, 'claim-private'));
    expect(textOf(tree)).not.toContain('The claim removes the private address');
    await claim(tree);
    await until(() => done(tree));
    const {extractIdOutputFromTx} = require('../../../utils/api/channels/verusid/requests/updateIdentity');
    expect(extractIdOutputFromTx(sentTx().toHex()).privateAddresses.map(a => a.toAddressString())).toEqual([mine]);
  });

  it('says when the funds land on the claimed ID', async () => {
    give(KEY, {sats: 100000000});
    const gift = giveIdentity(KEY);
    const {tree} = await open(await link());
    expect(find(tree, 'claim-amount').props).toMatchObject({value: '0.9998', note: 'On gift.VRSCTEST@, which becomes yours'});
    // The network took a smaller fee than the plan had: the change goes to the wallet, and the page says it.
    expect(textOf(tree)).toContain('0.0001 VRSCTEST');
    await claim(tree);
    await until(() => done(tree));
    expect(find(tree, 'request-done').props.body).toContain('You claimed 0.9999 VRSCTEST and gift.VRSCTEST@.');
    expect(paidIn(sentTx())[gift.identity.identityaddress][TESTNET]).toBe(99980000);
  });

  it('claims nothing when a control token of somebody else rules the ID', async () => {
    const {IDENTITY_FLAG_TOKENIZED_CONTROL} = require('verus-typescript-primitives');
    give(KEY, {sats: 100000000});
    giveIdentity(KEY, {flags: IDENTITY_FLAG_TOKENIZED_CONTROL.toNumber()});
    const {tree} = await open(await link());
    expect(problemIn(tree)?.title).toBe('Cannot claim this link');
    expect(sentCount()).toBe(0);
  });

  it('shows the funds that stay on the claimed ID next to what goes to the wallet', async () => {
    give(KEY, {sats: 100000000});
    const gift = giveIdentity(KEY, {recovery: BOB.iAddress});
    give(gift.identity.identityaddress, {sats: 50000000});
    const {tree} = await open(await link());
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('0.9999');
    expect(textOf(tree)).toContain('0.50 VRSCTEST');
    expect(textOf(tree)).toContain('You receive this too, on gift.VRSCTEST@');
    expect(factsOf(tree)['Balance on the link']).toBe('1.50 VRSCTEST');
  });

  it('claims nothing when one ID needs more signatures', async () => {
    give(KEY, {sats: 100000000});
    giveIdentity(KEY, {minimum: 2});
    const {tree} = await open(await link());
    expect(problemIn(tree)).toMatchObject({title: 'Cannot claim this link'});
    expect(sentCount()).toBe(0);
  });

  it('says so when the ID could not be linked by itself: the claim is out', async () => {
    give(KEY, {sats: 100000000});
    giveIdentity(KEY);
    mockLink.mockRejectedValue(new Error('no'));
    const {tree} = await open(await link());
    await claim(tree);
    await until(() => done(tree));
    expect(find(tree, 'request-done').props.body).toContain('link the VerusID yourself');
  });
});

describe('a key with a password', () => {
  const type = (tree, text) => act(async () => find(tree, 'claim-password').props.onChangeText(text));
  it('asks for it on the page, says when it is wrong, and then shows the funds', async () => {
    give(KEY, {sats: 100000000});
    const hex = await link('open sesame');
    const {tree} = await open(hex);
    expect(textOf(tree)).toContain('A password protects this link.');
    expect(button(tree)).toMatchObject({label: 'Open the link', disabled: true});
    expect(world.rpc).not.toContain('getaddressutxos');
    await type(tree, 'wrong words');
    await press(tree, 'request-confirm');
    await until(() => textOf(tree).includes('This password does not open the key.'));
    await type(tree, 'open sesame');
    expect(textOf(tree)).not.toContain('does not open the key');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'claim-amount'));
    expect(button(tree).label).toBe('Claim 0.9999 VRSCTEST');
    noTrace();
    expect(JSON.stringify([world.file, logged])).not.toContain('sesame');
    await claim(tree);
    await until(() => done(tree));
    expect(sentCount()).toBe(1);
    // Opened again: the password is right, and the page names the claim of before.
    await closeSheets();
    const {tree: later} = await open(hex);
    await type(later, 'open sesame');
    await press(later, 'request-confirm');
    await until(() => find(later, 'claim-stopped'));
    expect(find(later, 'claim-stopped').props.text).toMatch(/^Already claimed\. You claimed what was on this link/);
    expect(find(later, 'claim-password').props.error).toBe(false);
    expect(find(later, 'request-tx-id-copy').props.value).toBe(Object.keys(chain.txs)[0]);
  });

  it('takes it from a QR code', async () => {
    give(KEY, {sats: 100000000});
    const {tree} = await open(await link('open sesame'));
    await press(tree, 'claim-scan');
    await act(async () => mockCamera.scan.onCodeScanned([{value: 'open sesame'}]));
    expect(find(tree, 'claim-password').props.value).toBe('open sesame');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'claim-amount'));
  });
});

describe('nothing to claim', () => {
  it('an empty link, one that is not confirmed yet, one with less than the fee, and no connection', async () => {
    const hex = await link();
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Nothing on this link');
    give(KEY, {sats: 10000}).isspendable = 0;
    await press(tree, 'request-retry');
    await until(() => problemIn(tree)?.title === 'Not ready yet');
    chain.utxos[0].isspendable = 1;
    expect(problemIn((await open(hex)).tree).title).toBe('Too little to claim');
    world.offline = true;
    expect(problemIn((await open(hex)).tree).title).toBe('No connection');
    world.offline = false;
    chain.utxos = [];
    give(KEY, {currency: TOKEN, amount: 500000000});
    expect(problemIn((await open(hex)).tree).text).toContain('own currency for the network fee');
  });

  it('a link for another network, and a profile without the network of the funds', async () => {
    give(KEY, {sats: 100000000});
    const hex = await link();
    patchAuth({activeAccount: {id: 'A', accountHash: 'A', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {}}});
    expect(problemIn((await open(hex)).tree).text).toContain('no address on the network');
    patchAuth({activeAccount: {id: 'A', accountHash: 'A', testnetOverrides: {}, keys: {}}});
    expect(problemIn((await open(hex)).tree).title).toBe('Other network');
  });
});

describe('a claim that ended half way', () => {
  it('a result that is not known goes on as the same transaction, also after a restart', async () => {
    give(KEY, {sats: 100000000});
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const hex = await link();
    const first = await open(hex);
    await claim(first.tree);
    await until(() => problemIn(first.tree));
    expect(problemIn(first.tree).title).toBe('Claim not finished');
    const sent = Object.keys(chain.txs);
    noTrace();
    await first.leave();
    await restart();
    expect(requests.openRequests()).toEqual([]);
    chain.lookupFails = false;
    const {tree} = await open(hex);
    expect(problemIn(tree).title).toBe('Claim not finished');
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect(Object.keys(chain.txs)).toEqual(sent);
    expect(requests.progressOf(hex)).toBeNull();
  });

  it('two transactions, one out: Try again sends only the other one', async () => {
    // Two IDs: each needs a transaction of its own.
    give(KEY, {sats: 10000});
    give(KEY, {sats: 100000000});
    giveIdentity(KEY, {name: 'gift'});
    giveIdentity(KEY, {name: 'gifttwo'});
    const {tree} = await open(await link());
    chain.onSend = n => (n > 1 ? 'before' : null);
    await claim(tree);
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('Claim not finished');
    expect(sentCount()).toBe(1);
    const [firstTx] = Object.keys(chain.txs);
    // The part that is out is in the wallet already.
    expect(mockLink).toHaveBeenCalledTimes(1);
    chain.onSend = null;
    await press(tree, 'request-retry');
    await until(() => done(tree));
    expect(sentCount()).toBe(2);
    expect(chain.offered.filter(id => id === firstTx)).toHaveLength(1);
  });

  it('two transactions, the second one refused: the first stays on the page, and the rest is reviewed again', async () => {
    give(KEY, {sats: 10000});
    give(KEY, {sats: 100000000});
    giveIdentity(KEY, {name: 'gift'});
    giveIdentity(KEY, {name: 'gifttwo'});
    const {tree} = await open(await link());
    chain.onSend = n => { if (n > 1) throw Object.assign(new Error('bad-txns'), {code: -26}); };
    await claim(tree);
    await until(() => (problemIn(tree) || find(tree, 'request-error')) && !find(tree, 'request-loading'));
    expect(sentCount()).toBe(1);
    const copies = tree.root.findAll(n => /^request-(partly|tx)-id-copy$/.test(n.props.testID ?? '') && n.props.value).map(n => n.props.value);
    expect(new Set(copies)).toEqual(new Set(Object.keys(chain.txs)));
  });

  it('a claim that the network refuses did not go out: the page looks again', async () => {
    const utxo = give(KEY, {sats: 100000000});
    const {tree} = await open(await link());
    // Somebody else with the same link was faster, after the look at the tap.
    chain.onSend = () => { chain.spent.add(`${utxo.txid}:0`); };
    await claim(tree);
    await until(() => problemIn(tree) || (find(tree, 'request-error') && !find(tree, 'request-loading')));
    expect(sentCount()).toBe(0);
    expect(problemIn(tree)?.title).toBe('Claim not confirmed yet');
  });

  it('what changed on the link after the page showed it is shown first', async () => {
    give(KEY, {sats: 100000000});
    const {tree} = await open(await link());
    give(KEY, {sats: 200000000});
    await claim(tree);
    await until(() => find(tree, 'request-error') && find(tree, 'claim-amount'));
    expect(textOf(tree)).toContain('What is on this link changed. Look at it again.');
    expect(sentCount()).toBe(0);
    expect(button(tree).label).toBe('Claim 2.9999 VRSCTEST');
  });
});

describe('a claim and then an invoice in one request (the only place for an invoice is the last)', () => {
  const both = async expires => {
    const {BigNumber: BN, DEST_PKH, fromBase58Check, TransferDestination, VerusPayInvoiceDetails, VerusPayInvoiceDetailsOrdinalVDXFObject} = require('verus-typescript-primitives');
    const {parseGeneric} = require('../registry');
    const data = new VerusPayInvoiceDetails({amount: new BN(300000000), requestedcurrencyid: TESTNET, expiryheight: new BN(expires), destination: new TransferDestination({type: DEST_PKH, destinationBytes: fromBase58Check(SHOP).hash})});
    data.setFlags({isTestnet: true, expires: true});
    const request = parseGeneric(await link());
    request.details.push(new VerusPayInvoiceDetailsOrdinalVDXFObject({data}));
    request.setFlags();
    return hexOf(request);
  };
  // The claim went out and its reply was lost; then the app was closed.
  const lostClaim = async hex => {
    give(KEY, {sats: 100000000});
    give(USER_ADDRESS, {sats: 1000000000});
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const first = await open(hex);
    expect(problemIn(first.tree)).toBeUndefined();
    await press(first.tree, 'request-confirm');
    await until(() => find(first.tree, 'claim-amount'));
    await press(first.tree, 'request-confirm');
    await until(() => problemIn(first.tree));
    expect(problemIn(first.tree).title).toBe('Claim not finished');
    await restart();
    chain.lookupFails = false;
    chain.onSend = null;
  };

  it('finishes the claim first, also when nothing can pay the invoice yet, and then pays with a review of its own', async () => {
    const hex = await both(6000);
    await lostClaim(hex);
    const all = chain.utxos;
    chain.utxos = all.filter(u => u.address !== USER_ADDRESS);
    const {tree} = await open(hex);
    expect(problemIn(tree)?.title).toBe('Claim not finished');
    chain.utxos = all;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'request-steps'));
    expect(sentCount()).toBe(1);
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'pay-with') && !button(tree).disabled);
    await press(tree, 'request-confirm');
    expect(find(tree, 'request-confirm-sheet').props.title).toBe('Pay 3 VRSCTEST?');
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(sentCount()).toBe(2);
    expect(find(tree, 'request-done').props.title).toBe('All steps done');
  });

  describe('data to sign, a claim, and an invoice that the user did not approve yet', () => {
    const signData = require('../types/signData').default;
    const {answer} = signData;
    afterEach(() => { signData.answer = answer; });
    const three = async () => {
      const {DataPacketRequestDetails: Packet, DataPacketRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
      const {parseGeneric} = require('../registry');
      const {ALICE, signedRequest} = require('../testKit');
      world.linked = [ALICE];
      const details = parseGeneric(await both(6000)).details;
      return hexOf(await signedRequest({details: [new DataPacketRequestOrdinalVDXFObject({data: new Packet({flags: Packet.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})}), ...details]}));
    };
    const toInvoice = async hex => {
      give(KEY, {sats: 100000000});
      give(USER_ADDRESS, {sats: 1000000000});
      const {tree} = await open(hex);
      await press(tree, 'request-confirm');
      await until(() => button(tree)?.label === 'Sign 1 item');
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'claim-amount'));
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'pay-with') && !button(tree).disabled);
      expect(sentCount()).toBe(1);
      return tree;
    };

    it('Try again after a step that failed never pays: it opens the invoice', async () => {
      const hex = await three();
      await toInvoice(hex);
      await restart();
      signData.answer = async () => { throw Object.assign(new Error('Busy. Nothing was sent.'), {plain: true}); };
      const {tree} = await open(hex);
      await press(tree, 'request-confirm');
      await until(() => problemIn(tree));
      expect(problemIn(tree)).toMatchObject({title: 'Answer not delivered', text: expect.stringContaining('went through')});
      signData.answer = answer;
      await press(tree, 'request-retry');
      await until(() => find(tree, 'pay-with') && !button(tree).disabled);
      expect([sentCount(), world.posts.length]).toEqual([1, 0]);
      expect(find(tree, 'request-confirm-sheet')).toBeFalsy();
      await press(tree, 'request-confirm');
      await press(tree, 'request-confirm-send');
      await until(() => done(tree));
      expect([sentCount(), world.posts.length]).toEqual([2, 1]);
    });

    it('a first retry that fails half way does not leave the next page without its lookups', async () => {
      const hex = await three();
      give(KEY, {sats: 100000000});
      give(USER_ADDRESS, {sats: 1000000000});
      const first = (await open(hex)).tree;
      await press(first, 'request-confirm');
      await until(() => button(first)?.label === 'Sign 1 item');
      await press(first, 'request-confirm');
      await until(() => find(first, 'claim-amount'));
      chain.onSend = () => 'after';
      chain.lookupFails = true;
      await press(first, 'request-confirm');
      await until(() => problemIn(first));
      await restart();
      chain.onSend = null;
      chain.lookupFails = false;
      signData.answer = async () => { throw Object.assign(new Error('Busy. Nothing was sent.'), {plain: true}); };
      const {tree} = await open(hex);
      expect(problemIn(tree).title).toBe('Claim not finished');
      await press(tree, 'request-retry');
      await until(() => problemIn(tree)?.title === 'Answer not delivered');
      signData.answer = answer;
      await press(tree, 'request-retry');
      await until(() => find(tree, 'request-steps') && button(tree));
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'pay-with') && !button(tree).disabled);
      expect([sentCount(), world.posts.length]).toEqual([1, 0]);
    });

    it('the app closed after a claim was reserved and before it was signed: nothing counts as done', async () => {
      const hex = await three();
      give(KEY, {sats: 100000000});
      await requests.changeProgress(hex, () => ({identityKey: 'x', steps: {'0:signData': {done: true, choice: {}}, '1:claimFunds': {choice: {}, state: 'started', by: 'an earlier run', id: 'an earlier run/1'}}}));
      await restart();
      const {tree} = await open(hex);
      expect(problemIn(tree)).toBeUndefined();
      expect(find(tree, 'request-step-0').props.word).toBeUndefined();
      await press(tree, 'request-confirm');
      await until(() => button(tree)?.label === 'Sign 1 item');
      expect(sentCount()).toBe(0);
    });

    it('a payment that was signed and never handed over is reviewed again after a restart', async () => {
      const hex = await three();
      const first = await toInvoice(hex);
      let writes = 0;
      world.onFile = () => { writes += 1; if (writes > 2) throw new Error('the app is gone'); };
      await press(first, 'request-confirm');
      await press(first, 'request-confirm-send');
      await until(() => problemIn(first) || find(first, 'request-error'));
      world.onFile = null;
      await restart();
      const {tree} = await open(hex);
      expect(problemIn(tree)?.title).toBe('Payment not confirmed');
      await press(tree, 'request-retry');
      await until(() => find(tree, 'request-steps'));
      expect(textOf(tree)).toContain('This payment did not go out. Nothing was paid.');
      expect(sentCount()).toBe(1);
      await press(tree, 'request-confirm');
      await until(() => find(tree, 'pay-with') && !button(tree).disabled);
      await press(tree, 'request-confirm');
      await press(tree, 'request-confirm-send');
      await until(() => done(tree));
      expect([sentCount(), world.posts.length]).toEqual([2, 1]);
    });
  });

  it('claims first when only the gift can pay the invoice, and the end says what is left to do', async () => {
    give(KEY, {sats: 1000000000});
    giveIdentity(KEY, {recovery: BOB.iAddress});
    mockLink.mockRejectedValue(new Error('no'));
    const {tree} = await open(await both(6000));
    expect(problemIn(tree)).toBeUndefined();
    expect(textOf(tree)).toContain('3 VRSCTEST');
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'claim-amount'));
    await press(tree, 'request-confirm');
    await until(() => problemIn(tree));
    expect(problemIn(tree).title).toBe('No funds for this invoice');
    // Also when the user stops here.
    expect(textOf(tree)).toContain('link the VerusID yourself');
    expect(sentCount()).toBe(1);
    // The next block: the gift is in the wallet.
    chain.utxos = [];
    give(USER_ADDRESS, {sats: 999990000});
    await press(tree, 'request-retry');
    await until(() => find(tree, 'pay-with') && !button(tree).disabled);
    await press(tree, 'request-confirm');
    await press(tree, 'request-confirm-send');
    await until(() => done(tree));
    expect(find(tree, 'request-done').props).toMatchObject({title: 'All steps done'});
    expect(find(tree, 'request-done').props.body).toContain('link the VerusID yourself');
    expect(sentCount()).toBe(2);
  });

  const sentClaim = (hex, gift) => {
    const receipt = {type: 'identity', systemId: TESTNET, coinObj: {id: 'VRSCTEST', system_id: TESTNET}, txid: 'ab'.repeat(32), identity: {identityAddress: gift.identity.identityaddress, fullyQualifiedName: gift.fullyqualifiedname}, outputs: []};
    return requests.changeProgress(hex, () => ({identityKey: null, steps: {'0:claimFunds': {choice: {}, state: 'sent', value: {words: {what: 'gift.VRSCTEST@', ids: ['gift.VRSCTEST@']}, receipts: [receipt]}}}}));
  };
  it('the same when the invoice ended meanwhile: the claim is shown in the wallet, and no payment is offered', async () => {
    const gift = giveIdentity(KEY);
    mockLink.mockRejectedValue(new Error('no'));
    const hex = await both(5005);
    await sentClaim(hex, gift);
    await restart();
    chain.height = 5010;
    const {tree} = await open(hex);
    await until(() => problemIn(tree));
    expect(mockLink).toHaveBeenCalledTimes(1);
    expect(problemIn(tree).text).toContain('What you approved before went through.');
    expect(textOf(tree)).toContain('link the VerusID yourself');
    expect(find(tree, 'request-confirm')).toBeFalsy();
    expect(chain.offered).toEqual([]);
  });

  it('the same with a second gift that somebody else claimed: it does not hold back the first', async () => {
    const {parseGeneric} = require('../registry');
    const gift = giveIdentity(KEY);
    mockLink.mockRejectedValue(new Error('no'));
    const request = parseGeneric(await both(5005));
    const data = await buildSeedDetails({SeedDetailsClass: SpendableKeyDetails, mnemonic: entropyToMnemonic('6c'.repeat(32))});
    request.details.splice(1, 0, new SpendableKeyDetailsOrdinalVDXFObject({data}));
    request.setFlags();
    const hex = hexOf(request);
    await sentClaim(hex, gift);
    await restart();
    chain.height = 5010;
    const {tree} = await open(hex);
    await until(() => problemIn(tree));
    expect(mockLink).toHaveBeenCalledTimes(1);
    expect(problemIn(tree).text).toContain('What you approved before went through.');
    expect(textOf(tree)).toContain('link the VerusID yourself');
  });

  it('the list of steps shows the warning of a claim that was finished before it', async () => {
    give(KEY, {sats: 100000000});
    give(USER_ADDRESS, {sats: 1000000000});
    giveIdentity(KEY);
    mockLink.mockRejectedValue(new Error('no'));
    chain.onSend = () => 'after';
    chain.lookupFails = true;
    const {tree} = await open(await both(6000));
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'claim-amount'));
    await press(tree, 'request-confirm');
    await until(() => problemIn(tree));
    chain.lookupFails = false;
    chain.onSend = null;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'request-steps'));
    expect(textOf(tree)).toContain('link the VerusID yourself');
  });

  it('the app closed before the wallet showed what was claimed: that comes first, then the invoice', async () => {
    give(KEY, {sats: 100000000});
    const gift = giveIdentity(KEY);
    const hex = await both(6000);
    const receipt = {type: 'identity', systemId: TESTNET, coinObj: {id: 'VRSCTEST', system_id: TESTNET}, txid: 'ab'.repeat(32), identity: {identityAddress: gift.identity.identityaddress, fullyQualifiedName: gift.fullyqualifiedname}, outputs: []};
    await requests.changeProgress(hex, () => ({identityKey: null, steps: {'0:claimFunds': {choice: {}, state: 'sent', value: {words: {what: 'gift.VRSCTEST@', ids: ['gift.VRSCTEST@']}, receipts: [receipt]}}}}));
    await restart();
    const {tree} = await open(hex);
    expect(problemIn(tree)).toBeUndefined();
    expect(mockLink).not.toHaveBeenCalled();
    await press(tree, 'request-confirm');
    await until(() => problemIn(tree));
    expect(mockLink).toHaveBeenCalledTimes(1);
    expect(problemIn(tree).title).toBe('No funds for this invoice');
    expect(chain.offered).toEqual([]);
  });

  it('finishes the claim after the invoice ended, and offers no payment', async () => {
    const hex = await both(5005);
    await lostClaim(hex);
    chain.height = 5010;
    const {tree} = await open(hex);
    expect(problemIn(tree)?.title).toBe('Claim not finished');
    await press(tree, 'request-retry');
    await until(() => problemIn(tree) && problemIn(tree).title !== 'Claim not finished');
    expect(problemIn(tree).text).toContain('What you approved before went through.');
    expect(sentCount()).toBe(1);
  });
});

it('the parser of links does not store a key next to a request of the old screens either', async () => {
  const {CreateWalletBackupDetails, CreateWalletBackupDetailsOrdinalVDXFObject} = require('verus-typescript-primitives');
  const {parseGeneric} = require('../registry');
  const {isSecretLink} = require('../../../sagas/deeplink');
  const alone = await link();
  const request = parseGeneric(alone);
  request.details.push(new CreateWalletBackupDetailsOrdinalVDXFObject({data: new CreateWalletBackupDetails()}));
  request.setFlags();
  const plain = hexOf(await require('../testKit').signedRequest());
  // What cannot be read is not stored either.
  expect([alone, hexOf(request), 'aa', plain].map(isSecretLink)).toEqual([true, true, true, false]);
});

it('a hand-off to the other app that fails says so without the link', async () => {
  const {runSaga, stdChannel} = jest.requireActual('redux-saga');
  const {Alert, Linking} = require('react-native');
  const {mockStore, patchDeeplink} = require('../testKit');
  const {parseGeneric} = require('../registry');
  const {VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID} = require('verus-typescript-primitives');
  const request = parseGeneric(await link());
  request.preferredHandler = VALU_MOBILE_GENERIC_REQUEST_HANDLER_ID;
  request.setFlags();
  const url = request.toWalletDeeplinkUri();
  mockInstalled.mockResolvedValueOnce(true);
  jest.spyOn(Alert, 'alert').mockImplementation((title, text, buttons) => buttons[1].onPress());
  jest.spyOn(Linking, 'openURL').mockImplementation(async to => { throw new Error(`Unable to open URL: ${to}`); });
  patchDeeplink({url, requestId: 8, parsingUrl: true});
  const channel = stdChannel();
  const task = runSaga({channel, getState: mockStore.getState, dispatch: () => {}}, require('../../../sagas/deeplink').default);
  channel.put({type: 'SET_DEEPLINK_URL', payload: {url}});
  await until(() => mockAlert.mock.calls.length > 0);
  await new Promise(r => setImmediate(r));
  task.cancel();
  expect(Linking.openURL).toHaveBeenCalled();
  const secret = url.split('/').pop().slice(10, 60);
  expect(JSON.stringify([logged, world.actions, mockAlert.mock.calls])).not.toContain(secret);
  expect(mockAlert.mock.calls[0][1]).toBe('The request could not be opened in Valu Mobile. Try again, or open it here.');
});

it('the parser of links does not store a link that holds a key, and hands it to the claim sheet', async () => {
  const {runSaga, stdChannel} = jest.requireActual('redux-saga');
  const {mockStore, patchDeeplink} = require('../testKit');
  const {routeForDeeplink, parseGeneric} = require('../registry');
  const hex = await link();
  const url = parseGeneric(hex).toWalletDeeplinkUri();
  patchDeeplink({url, requestId: 7, parsingUrl: true});
  const channel = stdChannel();
  const put = [];
  const task = runSaga({channel, getState: mockStore.getState, dispatch: a => put.push(a)}, require('../../../sagas/deeplink').default);
  channel.put({type: 'SET_DEEPLINK_URL', payload: {url}});
  await until(() => put.length > 0);
  task.cancel();
  expect(put[0].payload.data).toBe(hex);
  expect(mockStored).not.toHaveBeenCalled();
  expect(routeForDeeplink({id: put[0].payload.id, data: hex, passthrough: put[0].payload.passthrough})).toMatchObject({route: 'RedesignRequest', hex});
});
