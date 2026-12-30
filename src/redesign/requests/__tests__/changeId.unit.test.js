// Change an ID on the request sheet: what the page and the confirm sheet say for each change of control,
// and that the transaction on the chain holds exactly that. Real: the request classes, the checks, the
// library that builds, funds and signs. Faked: the RPC server, the keys and the storage.
import {act} from 'react-test-renderer';
import {IDENTITY_UPDATE_RESPONSE_VDXF_KEY, Identity} from 'verus-typescript-primitives';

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

import {ALICE, BOB, closeSheets, find, hexOf, openSheet as open, press, problemIn, readAnswer, signedRequest, SUB, textOf, until, world} from '../testKit';
import {approve, chain, changeDetail, changeRequest, confirmIn, doneIn, GUARD, identityNow, mine, MINE, OTHER, OTHER2, pageOf, putIdentity, resetChain, rowsIn, sentId, sentIdentity, settled, Z1, Z2} from '../changeId/testKit';
import * as requests from '../../credentials/credentialRequests';
import {identityChanges} from '../changeId/changes';

let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetChain());
});
afterEach(async () => {
  await closeSheets();
  unbind();
});
const openChange = async json => (await open(hexOf(await changeRequest(json)))).tree;
const short = a => `${a.slice(0, 10)}…${a.slice(-8)}`;

it('changes the recovery ID: the page, the confirm sheet, one transaction and one signed answer', async () => {
  const hex = hexOf(await changeRequest({recoveryauthority: GUARD.iAddress}));
  const {tree} = await open(hex);
  expect(problemIn(tree)).toBeUndefined();
  const page = textOf(tree);
  for (const words of ['Request: Change your ID', 'kaffee.VRSCTEST@ asks for 1 change to this ID.', '0.0001 VRSCTEST from Main wallet', 'Not changed', 'Sent to kaffee.example']) expect(page).toContain(words);
  expect(rowsIn(tree)).toEqual({'Recovery ID': `Now: ${ALICE.fqn}\nNew: ${GUARD.fqn} [High risk]`});
  expect(await pageOf(tree, 'recovery')).toEqual({
    values: [['Recovery ID now', ALICE.fqn, ALICE.iAddress], ['New recovery ID', GUARD.fqn, GUARD.iAddress]],
    notes: [`${GUARD.fqn} can then take control of ${ALICE.fqn}. Continue only if you know and trust this ID.`],
  });
  expect(requests.openRequests()).toMatchObject([{kind: 'changeId', body: 'Asks you to change your ID'}]);

  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toEqual({
    title: 'Change who can recover your ID?',
    body: `${GUARD.fqn} can then take control of ${ALICE.fqn}. Continue only if you know and trust this ID.`,
    facts: [{label: 'Recovery ID now', value: ALICE.fqn}, {label: 'New', value: GUARD.fqn}, {label: 'Network fee', value: '0.0001 VRSCTEST'}],
  });
  expect(chain.sends).toBe(0);
  await act(async () => {
    find(tree, 'request-confirm-send').props.onPress();
    find(tree, 'request-confirm-send').props.onPress(); // a double tap
  });
  await settled(tree);
  expect(doneIn(tree)).toMatchObject({title: 'Change sent', body: expect.stringContaining('The network confirms it in a few minutes. The answer went to:')});
  expect(chain.sends).toBe(1);
  // Only this field differs on the chain.
  const [before, after] = [identityNow(ALICE).toJson(), sentIdentity().toJson()];
  expect(after).toEqual({...before, recoveryauthority: GUARD.iAddress});
  expect(world.posts).toHaveLength(1);
  const {response, valid, signer} = await readAnswer(world.posts[0].body);
  expect([valid, signer]).toEqual([true, ALICE.iAddress]);
  expect(response.details.map(d => d.getIAddressKey())).toEqual([IDENTITY_UPDATE_RESPONSE_VDXF_KEY.vdxfid]);
  expect(response.details[0].data.getTxidString()).toBe(sentId());
  expect(requests.sharedActivity()).toMatchObject([{line: `You changed ${ALICE.fqn}`}]);
  expect(problemIn((await open(hex)).tree).title).toBe('Already answered');
});

// iPhone, 2026-12-30: "This change is not ready" for each ID under a namespace. The server names it without the chain there.
it('changes an ID under a namespace', async () => {
  world.linked = [SUB];
  putIdentity(SUB);
  const {tree} = await open(hexOf(await changeRequest({name: SUB.name, parent: SUB.parent, recoveryauthority: GUARD.iAddress})));
  expect(problemIn(tree)).toBeUndefined();
  expect(rowsIn(tree)).toEqual({'Recovery ID': `Now: ${SUB.fqn}\nNew: ${GUARD.fqn} [High risk]`});
  await approve(tree);
  await until(() => doneIn(tree));
  expect(chain.sent).toHaveLength(1);
  expect(sentIdentity().getIdentityAddress()).toBe(SUB.iAddress);
  expect(sentIdentity().recoveryAuthority.toAddress()).toBe(GUARD.iAddress);
});

it('changes the revocation ID', async () => {
  const tree = await openChange({revocationauthority: GUARD.iAddress});
  expect(rowsIn(tree)).toEqual({'Revocation ID': `Now: ${ALICE.fqn}\nNew: ${GUARD.fqn} [High risk]`});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toMatchObject({title: 'Change who can stop your ID?', body: expect.stringContaining(`${GUARD.fqn} can then stop ${ALICE.fqn} from working.`)});
  await approve(tree);
  expect(sentIdentity().revocationAuthority.toAddress()).toBe(GUARD.iAddress);
});

it('says what an ID that recovers itself means', async () => {
  putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
  const tree = await openChange({recoveryauthority: ALICE.iAddress});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).body).toBe(`Only the keys of ${ALICE.fqn} can then recover it. If you lose them, nobody can help.`);
});

it('two high-risk changes: each has its own words in the confirm sheet', async () => {
  const tree = await openChange({primaryaddresses: [MINE, OTHER], minimumsignatures: 2});
  expect(rowsIn(tree)).toEqual({
    'Primary addresses': 'Now: 1 address\nNew: 2 addresses (1 added) [High risk]',
    'Signatures needed': 'Now: 1 of 1\nNew: 2 of 2 [High risk]',
  });
  expect(textOf(tree)).not.toContain('"Keys"');
  expect((await pageOf(tree, 'primary')).values).toEqual([
    ['New address 1', MINE, 'As now. In this profile.'],
    ['New address 2', OTHER, 'Added. Not in this profile.'],
    ['Address 1 now', MINE, 'Stays. In this profile.'],
  ]);
  await press(tree, 'request-confirm');
  const alone = `This profile can then no longer use ${ALICE.fqn} alone. It also needs signatures from other addresses.`;
  expect(confirmIn(tree)).toEqual({
    title: 'Make 2 high-risk changes?',
    body: `Read what each one does to ${ALICE.fqn}. Continue only if you trust kaffee.VRSCTEST@.`,
    facts: [
      {label: 'Primary addresses', value: '2 addresses (1 added)', sub: 'Now: 1 address', note: alone},
      {label: 'Signatures needed', value: '2 of 2', sub: 'Now: 1 of 1', note: `2 of 2 addresses must then sign for ${ALICE.fqn}. ${alone}`},
      {label: 'Network fee', value: '0.0001 VRSCTEST'},
    ],
  });
  // The words are on the screen, not only in the data.
  expect(textOf(tree)).toContain('Now: 1 of 1');
  expect(textOf(tree)).toContain(`must then sign for ${ALICE.fqn}.`);
  await approve(tree);
  expect(sentIdentity().toJson()).toMatchObject({primaryaddresses: [MINE, OTHER], minimumsignatures: 2});
});

it.each([
  ['all of them go to somebody else', [OTHER], `This profile can then no longer use ${ALICE.fqn}. Other addresses can then use it and spend from it without you.`, '1 address (1 added, 1 removed)'],
  ['somebody else gets one too', [MINE, OTHER], `Other addresses can then use ${ALICE.fqn} and spend from it without you.`, '2 addresses (1 added)'],
])('primary addresses: %s', async (name, primaryaddresses, risk, next) => {
  const tree = await openChange({primaryaddresses});
  expect(rowsIn(tree)).toEqual({'Primary addresses': `Now: 1 address\nNew: ${next} [High risk]`});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toMatchObject({title: 'Change who controls your ID?', body: risk});
});

it('says both when this wallet cannot sign alone and others can without it', async () => {
  const tree = await openChange({primaryaddresses: [MINE, OTHER, OTHER2], minimumsignatures: 2});
  await press(tree, 'request-confirm');
  const [addresses, signatures] = confirmIn(tree).facts;
  for (const {note} of [addresses, signatures]) {
    expect(note).toContain(`This profile can then no longer use ${ALICE.fqn} alone.`);
    expect(note).toContain('Other addresses can then use it and spend from it without you.');
  }
});

it('a revoke of a locked ID never says that its money can be spent', async () => {
  putIdentity(ALICE, {flags: 2, timelock: 1440, recoveryauthority: BOB.iAddress});
  const tree = await openChange({flags: 0x8000, timelock: 0});
  await press(tree, 'request-confirm');
  const words = JSON.stringify(confirmIn(tree));
  expect(words).toContain('It cannot sign or spend.');
  expect(words).not.toContain('can then be spent');
  expect(words).not.toContain('You can spend');
  expect(words).toContain('the ID stays revoked');
});

it.each([
  ['revoked', {flags: 0x8000}, 'They count only after a recovery.'],
  ['locked', {flags: 2, timelock: 100}, 'Other addresses can then use it without you, and spend from it when it is not locked.'],
])('new addresses on an ID that gets %s: the words do not contradict each other', async (name, state, words) => {
  putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
  const tree = await openChange({primaryaddresses: [OTHER], ...state});
  await press(tree, 'request-confirm');
  const {facts} = confirmIn(tree);
  expect(facts.find(f => f.label === 'Primary addresses').note).toContain(words);
  expect(JSON.stringify(facts)).not.toContain('spend from it without you');
});

it.each([
  ['a first one', undefined, Z1, 'none', short(Z1), 'then go to the new address'],
  ['another one', Z1, Z2, short(Z1), short(Z2), 'then go to the new address'],
])('private address: %s', async (name, before, privateaddress, now, next, risk) => {
  if (before) putIdentity(ALICE, {privateaddress: before});
  const tree = await openChange({privateaddress});
  expect(rowsIn(tree)).toEqual({'Private address': `Now: ${now}\nNew: ${next} [High risk]`});
  expect((await pageOf(tree, 'private')).values).toEqual([['Private address now', before ?? 'None'], ['New private address', privateaddress]]);
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).body).toContain(risk);
  await approve(tree);
  expect(sentIdentity().toJson().privateaddress).toBe(privateaddress);
});

it('private address: removed by an empty list', async () => {
  putIdentity(ALICE, {privateaddress: Z1});
  const detail = changeDetail({privateaddress: Z2});
  detail.data.identity.privateAddresses = [];
  const {tree} = await open(hexOf(await signedRequest({details: [detail]})));
  expect(rowsIn(tree)).toEqual({'Private address': `Now: ${short(Z1)}\nNew: none [High risk]`});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toMatchObject({title: 'Remove the private address of your ID?', body: `${ALICE.fqn} can then not receive private payments.`});
  await approve(tree);
  expect(sentIdentity().toJson().privateaddress).toBeUndefined();
});

describe('the time lock', () => {
  it('locks', async () => {
    const tree = await openChange({flags: 2, timelock: 1440});
    expect(rowsIn(tree)).toEqual({'Time lock': 'Now: not locked\nNew: locked, an unlock takes about 24 hours [High risk]'});
    expect(JSON.stringify(await pageOf(tree, 'timelock'))).toContain('1440 blocks unlock delay');
    await press(tree, 'request-confirm');
    expect(confirmIn(tree)).toMatchObject({title: 'Lock the money on your ID?', body: `Nobody can spend from ${ALICE.fqn} until it is unlocked and about 24 hours have passed.`});
    await approve(tree);
    expect(sentIdentity().toJson()).toMatchObject({flags: 2, timelock: 1440});
  });
  it('unlocks, with the height in the transaction and not the one in the request', async () => {
    putIdentity(ALICE, {flags: 2, timelock: 1440});
    const tree = await openChange({flags: 0, timelock: 0});
    await press(tree, 'request-confirm');
    const words = confirmIn(tree).body;
    await approve(tree);
    const {flags, timelock} = sentIdentity().toJson();
    expect(flags).toBe(0);
    expect(timelock).toBeGreaterThan(chain.height + 1440);
    expect(words).toBe(`The money on ${ALICE.fqn} can be spent after block ${timelock}, about 24 hours from now. Whoever has its keys can spend it then.`);
  });
});

it('revokes, and says who can bring the ID back', async () => {
  putIdentity(ALICE, {recoveryauthority: BOB.iAddress});
  const tree = await openChange({flags: 0x8000});
  expect(rowsIn(tree)).toEqual({'Revoke this ID': 'Now: works\nNew: revoked [High risk]'});
  await press(tree, 'request-confirm');
  expect(confirmIn(tree)).toMatchObject({title: 'Revoke your ID?', body: `${ALICE.fqn} then stops working. It cannot sign or spend. Only its recovery ID, ${BOB.fqn}, can bring it back.`});
  await approve(tree);
  expect(doneIn(tree)).toBeTruthy();
  expect(sentIdentity().isRevoked()).toBe(true);
});

it('recovers a revoked ID with new addresses, by the ID that may', async () => {
  putIdentity(ALICE, {flags: 0x8000, recoveryauthority: BOB.iAddress, primaryaddresses: [OTHER2]});
  const tree = await openChange({flags: 0, primaryaddresses: [MINE]});
  expect(rowsIn(tree)).toEqual({
    'Recover this ID': 'Now: revoked\nNew: works again [High risk]',
    'Primary addresses': 'Now: 1 address\nNew: 1 address (1 added, 1 removed) [High risk]',
  });
  await approve(tree);
  expect(chain.sends).toBe(1);
  expect(sentIdentity().toJson()).toMatchObject({flags: 0, primaryaddresses: [MINE]});
  // The ID signs the answer when the network has the change; the change never goes out again.
  if (!doneIn(tree)) {
    expect(problemIn(tree).title).toBe('Answer not delivered');
    mine();
    await press(tree, 'request-retry');
    await until(() => doneIn(tree));
  }
  expect(doneIn(tree)).toBeTruthy();
  expect(chain.sends).toBe(1);
});

it('a server that hides the change does not hide it here', async () => {
  // It says that the recovery ID is the new one already, and has more signatures.
  chain.lies[ALICE.iAddress] = {recoveryauthority: GUARD.iAddress, minimumsignatures: 1};
  const tree = await openChange({recoveryauthority: GUARD.iAddress});
  expect(rowsIn(tree)).toEqual({'Recovery ID': `Now: ${ALICE.fqn}\nNew: ${GUARD.fqn} [High risk]`});
});

it('a request that changes nothing says so', async () => {
  const tree = await openChange({recoveryauthority: ALICE.iAddress});
  expect(textOf(tree)).toContain('This request changes nothing on this ID. It still costs the fee.');
  await press(tree, 'request-confirm');
  expect(confirmIn(tree).title).toBe('Change your ID?');
});

describe('a change the app does not know', () => {
  it('the old content map shows as "Other change" with its raw value', async () => {
    const value = 'ab'.repeat(32);
    const tree = await openChange({contentmap: {['12'.repeat(20)]: value}});
    expect(Object.keys(rowsIn(tree))).toEqual(['Other change']);
    expect(rowsIn(tree)['Other change']).toContain('[High risk]');
    const {values} = await pageOf(tree, 'other:contentmap');
    expect(values[0]).toEqual(['What changes', 'contentmap']);
    expect(values[2][1]).toContain(value);
    await press(tree, 'request-confirm');
    expect(confirmIn(tree).title).toBe('Make a change Valu Wallet does not know?');
  });

  const compare = change => {
    const current = identityNow(ALICE);
    const updated = new Identity();
    updated.fromBuffer(current.toBuffer());
    change(updated);
    const {details} = {details: changeDetail().data};
    return identityChanges({current, updated, details, content: {}, names: {}, keyNames: {}, encryptedKey: null, wallet: [MINE], height: 5000, blockSeconds: 60, name: ALICE.fqn});
  };
  it.each([
    ['nothing', () => {}, 0],
    ['flag bits', id => { id.flags = id.flags.addn(64); }, 1],
    ['the name', id => { id.name = 'Alice'; }, 1],
    ['the parent', id => { id.parent = identityNow(GUARD).parent; id.name = 'x'; }, 1],
    ['the version', id => { id.version = id.version.subn(1); }, 1],
    ['content that the request does not name', id => { id.contentMultiMap = Identity.fromJson({...id.toJson(), contentmultimap: {[GUARD.iAddress]: ['abcd']}}).contentMultiMap; }, 1],
  ])('%s in the bytes', (name, change, count) => {
    const changes = compare(change);
    expect(changes.filter(c => c.other).length).toBeGreaterThanOrEqual(count);
    expect(changes.every(c => c.high && c.rows.length > 1)).toBe(true);
    if (!count) expect(changes).toEqual([]);
  });
});
