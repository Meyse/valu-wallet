// Change an ID on the request sheet: each state that stops it, what pays for it, and that it never goes
// out twice. The same fakes as changeId.unit.test.js.
import {networks, Transaction} from '@bitgo/utxo-lib';
import {act} from 'react-test-renderer';
import {DataStringKey} from 'verus-typescript-primitives';

// The first test loads the libraries: on a busy machine that takes longer than the default 5 s.
jest.setTimeout(60000);
jest.mock('axios', () => require('../changeId/testKit').mockChainAxios);
jest.mock('../../../store', () => ({__esModule: true, default: require('../changeId/testKit').mockChainStore}));
jest.mock('../../../utils/auth/authBox', () => require('../testKit').mockAuthBox);
jest.mock('../../../utils/nativeStore/attestationDataStorage', () => require('../testKit').mockFileStore);
jest.mock('../../../utils/seedCrypt', () => ({decryptkey: (pw, text) => text}));
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => require('../testKit').mockAttestations);
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => require('../testKit').mockSheet);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));

import {ALICE, BOB, closeSheets, find, hexOf, mockAuthBox, openSheet as open, patchAuth, press, problemIn, readAnswer, signedRequest, signInDetail, textOf, until, world} from '../testKit';
import {approve, card, chain, changeDetail, changeRequest, confirmIn, doneIn, fund, GUARD, mine, MINE, moreBlocks, OTHER, putIdentity, resetChain, rowsIn, sentId, sentIdentity, settled, wallet} from '../changeId/testKit';
import * as requests from '../../credentials/credentialRequests';
import {sendUpdate} from '../changeId/update';

let scope;
let unbind;
const bind = async () => {
  unbind?.();
  unbind = requests.bindKeptRequests(scope);
  await requests.startKeptLoad(scope);
};
// The app restarts: the memory is gone, the file stays.
const restart = async () => {
  await closeSheets();
  requests.clearRequests();
  await bind();
};
beforeEach(async () => {
  requests.clearRequests();
  scope = resetChain();
  await bind();
});
afterEach(closeSheets);
const NEW_RECOVERY = {recoveryauthority: GUARD.iAddress};
const hexFor = async (json = NEW_RECOVERY, options) => hexOf(await changeRequest(json, options));
const openChange = async (json, options) => (await open(await hexFor(json, options))).tree;
const titleIn = tree => problemIn(tree)?.title;
const fails = status => () => { throw Object.assign(new Error(`Request failed with status code ${status}`), {response: {status}}); };
const lost = () => { throw Object.assign(new Error('timeout of 30000ms exceeded'), {isAxiosError: true, code: 'ECONNABORTED'}); };

describe('before anything is sent', () => {
  afterEach(() => expect(chain.sends).toBe(0));

  it.each([['nothing', []], ['less than the fee', [500]]])('balance too low: %s', async (name, coins) => {
    chain.coins = [];
    coins.forEach(v => fund(MINE, v));
    const tree = await openChange();
    expect(problemIn(tree)).toMatchObject({title: 'Balance too low', text: expect.stringContaining('paid in VRSCTEST')});
    // Money came in: Try again goes on.
    fund(MINE, 5000000);
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    expect(problemIn(tree)).toBeUndefined();
  });

  it('not controlled by this wallet', async () => {
    putIdentity(ALICE, {primaryaddresses: [OTHER]});
    chain.coins = []; // This comes before the balance.
    expect(problemIn(await openChange())).toMatchObject({title: 'Not controlled by this profile', text: expect.stringContaining(ALICE.fqn)});
  });

  it('a multisig this wallet cannot complete', async () => {
    putIdentity(ALICE, {primaryaddresses: [MINE, OTHER], minimumsignatures: 2});
    expect(problemIn(await openChange())).toMatchObject({title: 'More signatures needed', text: expect.stringContaining('needs 2 signatures, and this profile has 1')});
  });

  it('another ID must approve', async () => {
    putIdentity(ALICE, {recoveryauthority: GUARD.iAddress});
    expect(problemIn(await openChange({recoveryauthority: BOB.iAddress}))).toMatchObject({title: 'Another ID must approve', text: expect.stringContaining(GUARD.fqn)});
  });

  it('the ID that must approve is locked', async () => {
    putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
    putIdentity(BOB, {flags: 2, timelock: 100});
    expect(problemIn(await openChange())).toMatchObject({title: 'ID locked', text: expect.stringContaining(BOB.fqn)});
  });

  it('the ID that must approve is revoked', async () => {
    putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
    putIdentity(BOB, {flags: 0x8000});
    expect(titleIn(await openChange())).toBe('ID revoked');
  });

  it('a currency or a token controls the ID', async () => {
    putIdentity(ALICE, {flags: 4});
    expect(titleIn(await openChange({flags: 0}))).toBe('Not possible here');
  });

  it('an earlier change waits for its block', async () => {
    const at = chain.ids.get(ALICE.iAddress);
    chain.spent.add(`${at.txid}:${at.vout}`);
    const tree = await openChange();
    expect(titleIn(tree)).toBe('A change is on its way');
    chain.spent.clear();
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
  });

  it('expired by its block height', async () => {
    expect(titleIn(await openChange(NEW_RECOVERY, {details: {expiryheight: 5001}}))).toBe('Request expired');
  });
  it('does not show the expiry while the request is open', async () => {
    const page = textOf(await openChange(NEW_RECOVERY, {details: {expiryheight: 5120}}));
    expect(page).not.toContain('Expires');
    expect(page).not.toContain('In about 2 hours');
  });

  it('the ID is not in this profile: the page names it', async () => {
    world.linked = [BOB];
    const tree = await openChange();
    expect(titleIn(tree)).toBe('No ID for this request');
    await until(() => textOf(tree).includes(ALICE.fqn));
    expect(textOf(tree)).toContain('The ID to change');
  });

  it('offers only the ID it changes', async () => {
    world.linked = [BOB, ALICE];
    expect(find(await openChange(), 'request-id').props.accessibilityLabel).toContain(`Change ${ALICE.fqn}`);
  });

  it('no connection, then Try again', async () => {
    const hex = await hexFor();
    world.offline = true;
    const {tree} = await open(hex);
    expect(titleIn(tree)).toBe('No connection');
    world.offline = false;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
  });

  // The check of the signature reads the height too: until it is done, the request has no name and no Home row.
  const goesOn = async tree => {
    expect(problemIn(tree)).toMatchObject({title: 'Could not check this request'});
    chain.broken = null;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    expect(requests.openRequests()).toHaveLength(1);
  };
  it.each(['getinfo', 'getidentitycontent', 'getaddressutxos', 'gettxout'])('a server that answers %s with an error does not end the request', async method => {
    chain.broken = method;
    chain.brokenWords = 'Cannot read block index: unsupported, must retry';
    const hex = await hexFor(NEW_RECOVERY);
    const {tree, leave} = await open(hex);
    if (method === 'getinfo') return goesOn(tree);
    if (problemIn(tree)) {
      expect(find(tree, 'request-retry')).toBeTruthy();
      await leave();
      expect(requests.openRequests()).toHaveLength(1);
    } else expect(method).toBe('getidentitycontent'); // Only names of content: not needed here.
  });

  it.each([
    ['gettxout', 'Loading block index', 'The network did not answer'],
    ['gettxout', 'Request failed with status code 502', 'No connection'],
    ['getrawtransaction', 'No such mempool or blockchain transaction', 'The network did not answer'],
    ['getrawtransaction', `Cannot read identity ${ALICE.fqn.split('.')[0]}`, 'This change is not ready'],
  ])('a failure of the server has its own words, and the log has no ID in it: %s, %s', async (method, words, title) => {
    const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
    chain.broken = method;
    chain.brokenWords = words;
    const tree = await openChange();
    expect(titleIn(tree)).toBe(title);
    const logged = log.mock.calls.flat().join('\n');
    expect(logged).toContain('Change ID stopped:');
    log.mockRestore();
    [ALICE.fqn, ALICE.fqn.split('.')[0], ALICE.iAddress, chain.ids.get(ALICE.iAddress).txid].forEach(secret => expect(logged).not.toContain(secret));
    chain.broken = null;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    expect(chain.sent).toEqual([]);
  });

  it('the server does not know the transaction of the money yet', async () => {
    const {txid} = chain.coins[0];
    const tx = chain.txs.get(txid);
    world.rpcHold = async ({method, params}) => method === 'getrawtransaction' && params[0] === txid && chain.txs.delete(txid);
    const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const tree = await openChange();
    expect(titleIn(tree)).toBe('This money is not ready');
    expect(log.mock.calls.flat().join()).not.toContain(txid);
    log.mockRestore();
    world.rpcHold = null;
    chain.txs.set(txid, tx);
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
  });

  it.each([
    ['getidentitycontent', 'Invalid identity or height'],
    ['getinfo', 'Invalid identity or height'],
    ['getidentitycontent', 'TLS certificate is expired'],
    ['getidentitycontent', 'The request has expired'],
    ['getidentitycontent', 'Different network'],
    ['getaddressutxos', 'Request has expired'],
    ['getidentitycontent', 'Authentication request has expired for the RPC session.'],
    ['getidentitycontent', 'Network request failed'],
  ])('server words that look like a refusal do not end the request: %s, %s', async (method, words) => {
    chain.broken = method;
    chain.brokenWords = words;
    const {tree, leave} = await open(await hexFor({contentmultimap: {[DataStringKey.vdxfid]: ['abcd']}}));
    if (method === 'getinfo') return goesOn(tree);
    expect(find(tree, 'request-retry')).toBeTruthy();
    await leave();
    expect(requests.openRequests()).toHaveLength(1);
  });

  it('the coin is off in this profile', async () => {
    wallet.coins = [];
    expect(titleIn(await openChange())).toBe('VRSCTEST is not on');
  });

  it('the profile changed while the key was read', async () => {
    const tree = await openChange();
    const read = jest.spyOn(mockAuthBox, 'requestPrivKey').mockImplementation(async () => {
      patchAuth({sessionEpoch: 2});
      return 'not used';
    });
    await approve(tree);
    read.mockRestore();
    expect(world.posts).toHaveLength(0);
    expect(doneIn(tree)).toBeNull();
  });
});

describe('what pays the fee', () => {
  const feeIn = tree => find(tree, 'change-fee').props;
  const payerOf = () => {
    const spent = Transaction.fromHex(chain.sent[0], networks.verus).ins.map(i => Buffer.from(i.hash).reverse().toString('hex'));
    return chain.coins.filter(c => spent.includes(c.txid)).map(c => c.address);
  };

  it('no choice with one address that has money', async () => {
    wallet.cards = [card(MINE), card(OTHER, 'Savings')];
    const tree = await openChange();
    // No row on the page: the confirm sheet says the fee and what pays it.
    expect(find(tree, 'change-fee')).toBeFalsy();
    await press(tree, 'request-confirm');
    expect(confirmIn(tree).facts).toContainEqual({label: 'Network fee', value: '0.0001 VRSCTEST', sub: 'Paid from Main wallet'});
  });

  it('a choice inside the sheet: the picked address pays', async () => {
    wallet.cards = [card(MINE), card(BOB.iAddress, BOB.fqn)];
    fund(BOB.iAddress, 200000000);
    const tree = await openChange();
    expect(feeIn(tree).value).toBe('Main wallet. Network fee 0.0001 VRSCTEST');
    await press(tree, 'change-fee');
    expect(find(tree, `change-source-${MINE}`).props).toMatchObject({selected: true, detail: '1 VRSCTEST'});
    await press(tree, `change-source-${BOB.iAddress}`);
    await until(() => find(tree, 'change-rows'));
    expect(feeIn(tree).value).toBe(`${BOB.fqn}. Network fee 0.0001 VRSCTEST`);
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(payerOf()).toEqual([BOB.iAddress]);
  });

  it('an address whose key is not in this wallet: nothing goes out', async () => {
    wallet.cards = [card(OTHER, 'Savings')];
    fund(OTHER, 200000000);
    expect(titleIn(await openChange())).toBe('This address cannot pay');
    expect(chain.sends).toBe(0);
  });

  it('a pick that the user left never pays, also when it was the pick before', async () => {
    wallet.cards = [card(MINE), card(BOB.iAddress, BOB.fqn)];
    fund(BOB.iAddress, 200000000);
    const tree = await openChange();
    await press(tree, 'change-fee');
    await press(tree, `change-source-${BOB.iAddress}`);
    await until(() => find(tree, 'change-rows'));
    // The ID changes, so the page loads again; this time the picked address cannot pay.
    putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
    const bobs = chain.coins.pop();
    fund(BOB.iAddress, 500);
    await approve(tree);
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    expect(feeIn(tree).value).toBe('Main wallet. Network fee 0.0001 VRSCTEST');
    // It can again. The user picks it and goes back before it is ready.
    chain.coins.push(bobs);
    let go;
    world.rpcHold = body => body.method === 'fundrawtransaction' && new Promise(r => { go = r; });
    await press(tree, 'change-fee');
    await press(tree, `change-source-${BOB.iAddress}`);
    await until(() => go);
    await act(async () => tree.root.findByType(require('../../credentials/SheetScreen').default).props.onBack());
    world.rpcHold = null;
    await press(tree, 'request-confirm');
    await act(async () => { go(); await new Promise(r => setTimeout(r, 400)); });
    expect(feeIn(tree).value).toBe('Main wallet. Network fee 0.0001 VRSCTEST');
    await press(tree, 'request-confirm-send');
    await settled(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(payerOf()).toEqual([MINE]);
  });

  it('takes the next one when the first cannot pay', async () => {
    wallet.cards = [card(BOB.iAddress, 'Almost empty'), card(MINE)];
    fund(BOB.iAddress, 500);
    const tree = await openChange();
    expect(find(tree, 'change-fee').props.value).toBe('Main wallet. Network fee 0.0001 VRSCTEST');
    // A pick that cannot pay keeps the page as it was.
    await press(tree, 'change-fee');
    await press(tree, `change-source-${BOB.iAddress}`);
    await until(() => find(tree, 'change-source-error'));
    expect(textOf(tree)).toContain('too little of it');
    expect(find(tree, `change-source-${MINE}`).props.selected).toBe(true);
  });
});

// As tx 8bf8d451... on VRSCTEST: one output with the native coin and 16 other currencies. The node may pick it.
describe('the coin that pays holds another currency too', () => {
  beforeEach(() => {
    chain.coins = [];
    fund(MINE, 1850000, {mixed: true});
  });

  it('only the network fee leaves; the other currency goes back to the same address', async () => {
    const tree = await openChange();
    expect(problemIn(tree)).toBeUndefined();
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    const spent = chain.txs.get(chain.coins[0].txid).outs[0];
    const {outs} = Transaction.fromHex(chain.sent[0], networks.verus);
    // The ID, and the change: the same script holds the same amount of the other currency for the same address.
    expect(outs).toHaveLength(2);
    expect(outs.filter(o => o.script.equals(spent.script)).map(o => o.value)).toEqual([1850000 - 10000]);
  });

  it.each([
    ['keeps the other currency', () => { chain.keeps = true; }],
    ['sends it to another address', () => { chain.changeTo = OTHER; }],
  ])('a server that %s: nothing goes out, and another address can pay', async (name, prepare) => {
    prepare();
    expect(problemIn(await openChange())).toMatchObject({title: 'The fee could not be paid', text: expect.stringContaining('tap Try again')});
    wallet.cards = [card(MINE), card(BOB.iAddress, BOB.fqn)];
    fund(BOB.iAddress, 200000000);
    expect(find(await openChange(), 'change-fee').props.value).toBe(`${BOB.fqn}. Network fee 0.0001 VRSCTEST`);
    expect(chain.sends).toBe(0);
  });
});

describe('one address cannot pay', () => {
  beforeEach(() => {
    wallet.cards = [card(MINE), card(BOB.iAddress, BOB.fqn)];
    fund(BOB.iAddress, 200000000);
  });

  it('its money is spent already: the other address pays', async () => {
    chain.spent.add(`${chain.coins[0].txid}:0`);
    expect(find(await openChange(), 'change-fee').props.value).toBe(`${BOB.fqn}. Network fee 0.0001 VRSCTEST`);
  });

  it.each([
    ['a revoked ID', {flags: 0x8000}],
    ['an ID that needs more signatures', {primaryaddresses: [MINE, OTHER], minimumsignatures: 2}],
    ['an ID of somebody else', {primaryaddresses: [OTHER]}],
    ['a locked ID', {flags: 2, timelock: 100}],
  ])('it is %s: the other address pays', async (name, json) => {
    wallet.cards = [card(BOB.iAddress, BOB.fqn), card(MINE)];
    putIdentity(BOB, json);
    expect(find(await openChange(), 'change-fee').props.value).toBe('Main wallet. Network fee 0.0001 VRSCTEST');
  });

  it('one is almost empty and the server fails on the other: not "balance too low"', async () => {
    chain.coins = [];
    fund(MINE, 500);
    fund(BOB.iAddress, 200000000);
    chain.broken = 'fundrawtransaction';
    expect(titleIn(await openChange())).toBe('The fee could not be paid');
  });

  it('its balance cannot be read: it stays in the list, and the other address pays', async () => {
    chain.noUtxos = MINE;
    const tree = await openChange();
    expect(find(tree, 'change-fee').props.value).toBe(`${BOB.fqn}. Network fee 0.0001 VRSCTEST`);
    await press(tree, 'change-fee');
    expect(find(tree, `change-source-${MINE}`).props.detail).toBe('Balance not known');
  });
});

it.each([
  ['a server error', () => { chain.broken = 'fundrawtransaction'; }, 'The fee could not be paid'],
  ['too many payments', () => {
    chain.noFund = true;
    for (let i = 0; i < 501; i++) chain.coins.push({...chain.coins[0], outputIndex: i + 1});
  }, 'Too many small payments'],
])('no funding: %s, in true words', async (name, prepare, title) => {
  prepare();
  const tree = await openChange();
  expect(titleIn(tree)).toBe(title);
  expect(chain.sends).toBe(0);
});

describe('the words after the change went out, and with no answer address', () => {
  it('a request without an address: the page does not say that nothing is sent', async () => {
    const {tree} = await open(hexOf(await signedRequest({details: [changeDetail(NEW_RECOVERY)], uri: null})));
    expect(textOf(tree)).not.toContain('Nothing is sent');
    expect(textOf(tree)).toContain('No answer goes to the requester');
    await approve(tree);
    expect(doneIn(tree).title).toBe('Change sent');
  });

  it('the answer took too long: never "nothing was sent"', async () => {
    const tree = await openChange();
    const {signGenericResponse} = require('../../../utils/api/channels/vrpc/callCreators');
    expect(signGenericResponse).toBeTruthy();
    world.onPost = () => { throw Object.assign(new Error('x'), {response: {status: 500}}); };
    // The deadline of the answer passed while the change went out.
    chain.onSend = () => { jest.spyOn(require('../delivery'), 'sendDeadlineFromNow').mockReturnValue(Date.now() - 1); };
    await approve(tree);
    require('../delivery').sendDeadlineFromNow.mockRestore();
    expect(titleIn(tree)).toBe('Answer not delivered');
    expect(problemIn(tree).text).not.toMatch(/Nothing was sent|This change was not sent/);
    expect(problemIn(tree).text).toContain('What you approved before went through.');
  });
});

it.each([['the key is read', 'requestPrivKey'], ['the last check runs', 'gettxout']])('a sign-in that expires while %s stops the change', async (name, when) => {
  const {tree} = await open(hexOf(await signedRequest({details: [signInDetail(), changeDetail(NEW_RECOVERY)]})));
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'change-rows'));
  await press(tree, 'request-confirm');
  const now = Date.now();
  const late = () => jest.spyOn(Date, 'now').mockReturnValue(now + 3600000);
  const key = mockAuthBox.requestPrivKey;
  if (when === 'requestPrivKey') mockAuthBox.requestPrivKey = async (...a) => { late(); return key(...a); };
  else {
    let read = false;
    mockAuthBox.requestPrivKey = async (...a) => { read = true; return key(...a); };
    world.rpcHold = body => { if (read && body.method === when) late(); };
  }
  await press(tree, 'request-confirm-send');
  await settled(tree);
  Date.now.mockRestore();
  mockAuthBox.requestPrivKey = key;
  expect(titleIn(tree)).toBe('Request expired');
  expect(chain.sends).toBe(0);
});

describe('the send', () => {
  it('the ID changed after the review: nothing goes out, and Try again shows it as it is now', async () => {
    const tree = await openChange();
    putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
    await approve(tree);
    expect(titleIn(tree)).toBe('Your ID changed');
    expect(chain.sends).toBe(0);
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    expect(rowsIn(tree)).toEqual({'Recovery ID': `Now: ${BOB.fqn}\nNew: ${GUARD.fqn} [High risk]`});
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(chain.sends).toBe(1);
  });

  it('the review is too old', async () => {
    const tree = await openChange();
    moreBlocks(40);
    await approve(tree);
    expect(titleIn(tree)).toBe('Look at this again');
    expect(chain.sends).toBe(0);
  });

  it('sent, but the network gave no answer: it never goes out again, also after a restart, and its ID shows', async () => {
    let handed;
    chain.onSend = hex => { handed = Transaction.fromHex(hex, networks.verus).getId(); return lost(hex); };
    const hex = await hexFor();
    const {tree} = await open(hex);
    await approve(tree);
    expect(titleIn(tree)).toBe('Result not known');
    expect(find(tree, 'request-retry')).toBeFalsy();
    expect(find(tree, 'request-tx-id-copy').props.value).toBe(handed);
    await restart();
    chain.onSend = null;
    const later = await open(hex);
    expect(titleIn(later.tree)).toBe('Result not known');
    expect(find(later.tree, 'request-tx-id-copy').props.value).toBe(handed);
    expect(chain.sends).toBe(1);
    expect(world.posts).toHaveLength(0);
  });

  it('nothing goes out when its ID cannot be written down first', async () => {
    const tree = await openChange();
    // The step is reserved with the first write; the second one, right before the handover, fails.
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 2) throw new Error('disk full'); };
    await approve(tree);
    expect(chain.sends).toBe(0);
    expect(titleIn(tree)).toBe('Not sent');
    world.onFile = null;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(chain.sends).toBe(1);
  });

  it('the network is checked again after its ID is written down: blocks that passed meanwhile stop it', async () => {
    const {tree} = await open(await hexFor(undefined, {details: {expiryheight: 5030}}));
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 2) moreBlocks(100); };
    await approve(tree);
    expect(writes).toBeGreaterThan(1);
    expect(chain.sends).toBe(0);
    expect(problemIn(tree)).toBeTruthy();
  });

  it('a step that never went out stays free when the file cannot be told', async () => {
    const {tree} = await open(await hexFor());
    // The reservation and the ID are written, the ID is no more what the page showed, and every later write fails.
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 2) moreBlocks(1000); if (writes > 2) throw new Error('disk full'); };
    await approve(tree);
    expect(chain.sends).toBe(0);
    expect(titleIn(tree)).not.toBe('Result not known');
    expect(find(tree, 'request-tx')).toBeFalsy();
    world.onFile = null;
    if (find(tree, 'request-retry')) {
      await press(tree, 'request-retry');
      await until(() => find(tree, 'change-rows') || problemIn(tree));
      await approve(tree);
      expect(chain.sends).toBe(1);
    }
  });

  it('next to a sign-in: a step that never went out leaves nothing of this request behind', async () => {
    const hex = hexOf(await signedRequest({details: [signInDetail(), changeDetail(NEW_RECOVERY)]}));
    const first = await open(hex);
    await press(first.tree, 'request-confirm');
    await until(() => find(first.tree, 'change-rows'));
    let writes = 0;
    world.onFile = () => { writes += 1; if (writes === 2) moreBlocks(1000); if (writes > 2) throw new Error('disk full'); };
    await approve(first.tree);
    world.onFile = null;
    expect(chain.sends).toBe(0);
    await closeSheets();
    const {tree} = await open(hex);
    // The sign-in is a step to do again, not one that is done.
    expect(find(tree, 'request-step-0').props.word).toBeUndefined();
    await press(tree, 'request-confirm');
    await until(() => find(tree, 'change-rows'));
    await approve(tree);
    expect([chain.sends, world.posts.length]).toEqual([1, 1]);
  });

  it('the network refuses it: that is known, so a new try is possible', async () => {
    chain.onSend = () => { throw Object.assign(new Error('bad-txns-inputs'), {rpc: -26}); };
    const tree = await openChange();
    await approve(tree);
    expect(titleIn(tree)).toBe('Change not accepted');
    chain.onSend = null;
    await press(tree, 'request-retry');
    await until(() => find(tree, 'change-rows'));
    await approve(tree);
    expect(doneIn(tree)).toBeTruthy();
    expect(chain.sent).toHaveLength(1);
  });

  it.each([['Try again', null], ['a restart', restart]])('the answer did not arrive: %s sends only the answer', async (name, again) => {
    world.onPost = n => n === 1 && fails(503)();
    const hex = await hexFor(NEW_RECOVERY, {details: {requestid: undefined}});
    let {tree} = await open(hex);
    await approve(tree);
    expect(problemIn(tree)).toMatchObject({title: 'Answer not delivered', text: expect.stringContaining('What you approved before went through.')});
    if (again) {
      await again();
      mine();
      ({tree} = await open(hex));
      expect(titleIn(tree)).toBe('Answer not delivered');
    }
    await press(tree, 'request-retry');
    await until(() => doneIn(tree));
    expect(doneIn(tree)).toBeTruthy();
    expect(find(tree, 'request-tx-id-copy').props.value).toBe(sentId());
    expect(chain.sends).toBe(1);
    expect((await readAnswer(world.posts[1].body)).response.details[0].data.getTxidString()).toBe(sentId());
  });

  it('two sheets of one request: one transaction', async () => {
    const hex = await hexFor();
    const [a, b] = [await open(hex), await open(hex)];
    await press(a.tree, 'request-confirm');
    await press(b.tree, 'request-confirm');
    await act(async () => {
      find(a.tree, 'request-confirm-send').props.onPress();
      find(b.tree, 'request-confirm-send').props.onPress();
    });
    await settled(a.tree);
    await settled(b.tree);
    expect(chain.sends).toBe(1);
  });

  // The time limit of the send, fired by hand.
  const LIMIT = 987654;
  const withLimit = async (update, when) => {
    const real = global.setTimeout;
    let fire;
    const spy = jest.spyOn(global, 'setTimeout').mockImplementation((fn, ms, ...rest) => (ms === LIMIT ? ((fire = fn), 0) : real(fn, ms, ...rest)));
    const sent = sendUpdate({update, assertActive: () => {}, limit: LIMIT}).catch(e => e);
    await until(when);
    fire();
    const out = await sent;
    spy.mockRestore();
    return out;
  };
  const updateIn = tree => Object.values(tree.root.findAll(n => n.props.loaded?.built)[0].props.loaded.built)[0];

  it('a network that hangs: stopped before the send, never after it', async () => {
    const update = updateIn(await openChange());
    let answer;
    world.rpcHold = body => body.method === 'gettxout' && new Promise(r => { answer = r; });
    const late = await withLimit(update, () => answer);
    expect(late).toMatchObject({code: 'NOT_SENT', problem: {title: 'This takes too long', retry: true}});
    world.rpcHold = null;
    answer();
    await new Promise(r => setTimeout(r, 300));
    expect(chain.sends).toBe(0);
  });

  it('a network that hangs after the send: the result is not known', async () => {
    const update = updateIn(await openChange());
    chain.onSend = () => new Promise(() => {});
    const late = await withLimit(update, () => chain.sends === 1);
    expect(late.code).not.toBe('NOT_SENT');
  });
});

it('in one request with a sign-in: one row, its own page, one answer with both', async () => {
  const {tree} = await open(hexOf(await signedRequest({details: [signInDetail(), changeDetail(NEW_RECOVERY)]})));
  expect(textOf(tree)).toContain('1 change. You see it before you confirm.');
  await press(tree, 'request-confirm');
  await until(() => find(tree, 'change-rows'));
  expect(chain.sends).toBe(0);
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).title).toBe('Change who can recover your ID?');
  await press(tree, 'request-confirm-send');
  await settled(tree);
  expect(chain.sends).toBe(1);
  expect(sentIdentity().recoveryAuthority.toAddress()).toBe(GUARD.iAddress);
  expect((await readAnswer(world.posts[0].body)).response.details).toHaveLength(2);
});
