// The words and the lines of the shared parts, and when an open sheet holds its place (oneSheet.js).
import React from 'react';
import {Provider} from 'react-redux';
import {act, create} from 'react-test-renderer';
import {DataPacketRequestDetails, DataPacketRequestOrdinalVDXFObject} from 'verus-typescript-primitives';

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

import {Text} from '../../components/Text';
import {closeSheets, find, hexOf, mockStore, openSheet, patchAuth, problemIn, press, resetWorld, signedRequest, signInDetail, textOf, until, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {HomeRequests} from '../../credentials/HomeRequests';
import {askLine} from '../../credentials/shareFields';
import {sheetIsHeld} from '../oneSheet';
import {FactRow, IdRow, InfoRow, RequesterPill} from '../parts';
import {answerRows, hasSignIn} from '../requestFacts';
import shareCredential from '../types/shareCredential';

const NAME = 'TestBob.antafri.VRSCTEST@';
const HASH = 'ab'.repeat(32);
const ZWSP = '\u200B';
let unbind;
let tree;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
});
afterEach(async () => {
  await closeSheets();
  if (tree) await act(async () => tree.unmount());
  tree = null;
  unbind();
});
// The element that a screen reader and a tap get.
const rowIn = (root, id) => root.root.findAll(n => n.props.testID === id && n.props.accessibilityLabel)[0].props;
const draw = async element => {
  await act(async () => { tree = create(element); });
  return tree;
};
// The drawn text that says this (the break points left out): its props and its text as it is.
const lineOf = words => {
  const node = tree.root.findAllByType(Text).find(n => [].concat(n.props.children).join('').replaceAll(ZWSP, '') === words);
  return {limit: node.props.numberOfLines, mode: node.props.ellipsizeMode, text: [].concat(node.props.children).join('')};
};

describe('long names and values', () => {
  it('a sentence with a long name wraps, and is no button that opens it', async () => {
    const words = `${NAME} can read what arrives there`;
    await draw(<InfoRow label="Viewing key" value={words} sub={`For the app: ${NAME}`} testID="row" />);
    expect(lineOf(words).limit).toBeUndefined();
    expect(lineOf(`For the app: ${NAME}`).limit).toBeUndefined();
    expect(rowIn(tree, 'row')).toMatchObject({accessibilityRole: 'text', accessibilityLabel: `Viewing key, ${words}, For the app: ${NAME}`});
  });
  it('an address or a hash is still one line that a tap opens', async () => {
    await draw(<InfoRow label="Hash" value={HASH} testID="row" />);
    expect(lineOf(HASH)).toEqual({limit: 1, mode: 'middle', text: HASH});
    await act(async () => rowIn(tree, 'row').onPress());
    expect(lineOf(HASH).limit).toBeUndefined();
  });
  it('a fact: the hash is shortened, the sentence next to it is not', async () => {
    await draw(<FactRow label="Item" value={`${NAME} signs this`} sub={HASH} />);
    expect([lineOf(`${NAME} signs this`).limit, lineOf(HASH).limit]).toEqual([undefined, 1]);
  });
  it('who asks: the whole name, with a break only after a dot, and the plain name for a screen reader', async () => {
    await draw(<RequesterPill name={NAME} />);
    expect(lineOf(NAME)).toEqual({limit: undefined, mode: undefined, text: `TestBob.${ZWSP}antafri.${ZWSP}VRSCTEST@`});
    expect(rowIn(tree, 'request-requester').accessibilityLabel).toBe(`${NAME}, signature valid`);
  });
  it('a Home row: the name is one line, cut at its end', async () => {
    requests.rememberRequest(hexOf(await signedRequest()), {kind: 'signIn', title: NAME, body: 'Asks you to sign in'});
    await draw(<Provider store={mockStore}><HomeRequests navigation={{navigate: () => {}}} /></Provider>);
    expect(lineOf(NAME)).toMatchObject({limit: 1, mode: 'tail'});
    expect(rowIn(tree, 'home-request-open').accessibilityLabel).toContain(`${NAME}, request`);
  });
  it('a new ID in the row of the ID: a correct sentence', async () => {
    await draw(<IdRow identity={{name: 'A new ID', spoken: 'a new ID'}} verb="Sign in with" />);
    expect(rowIn(tree, 'request-id').accessibilityLabel).toBe('Sign in with a new ID');
  });
});

describe('a sign-in next to something else: the page says that the ID goes along', () => {
  const packet = () => new DataPacketRequestOrdinalVDXFObject({data: new DataPacketRequestDetails({flags: DataPacketRequestDetails.FLAG_FOR_USERS_SIGNATURE, signableObjects: ['Hello']})});
  it('sign data', async () => {
    const both = await openSheet(hexOf(await signedRequest({details: [signInDetail(), packet()]})));
    expect(rowIn(both.tree, 'sign-sent').accessibilityLabel).toBe('Sent to, kaffee.example, Your ID goes with it');
    const alone = await openSheet(hexOf(await signedRequest({details: [packet()]})));
    expect(textOf(alone.tree)).not.toContain('Your ID goes with it');
  });
  it('an address: with what is encrypted; nothing is said when nothing is sent', () => {
    const [sent] = answerRows({destination: {kind: 'post', host: 'a.b'}, encrypted: true, withId: true});
    expect(sent.sub).toBe('Your ID goes with it. The content is encrypted, your ID is not');
    expect(answerRows({destination: {kind: 'none'}, withId: true, what: 'Signatures'})[0].sub).toBeNull();
  });
  it('a shared credential, alone and as a step', () => {
    const request = {details: [signInDetail()]};
    expect([hasSignIn(request), hasSignIn({details: []})]).toEqual([true, false]);
    expect(shareCredential.summary({requester: {name: 'kaffee@'}, request})).toBe('kaffee@ asks for the details below and your ID to continue.');
    expect(askLine('kaffee@')).toBe('kaffee@ asks for the details below to continue.');
  });
});

describe('when an open sheet holds its place', () => {
  it('not while the user only reads; while it sends and shows its result, yes; closed, no', async () => {
    const {tree: sheet, leave} = await openSheet(hexOf(await signedRequest()));
    expect(sheetIsHeld()).toBe(false);
    let answer;
    world.onPost = () => new Promise(done => { answer = done; });
    // From the tap on, before the next render.
    await act(async () => {
      find(sheet, 'request-confirm').props.onPress();
      expect(sheetIsHeld()).toBe(true);
    });
    await until(() => answer);
    expect(sheetIsHeld()).toBe(true);
    await act(async () => answer({}));
    await until(() => find(sheet, 'request-done'));
    expect(sheetIsHeld()).toBe(true);
    await leave();
    await closeSheets();
    expect(sheetIsHeld()).toBe(false);
  });
  it('while it is still being checked: it has no row on Home yet', async () => {
    const hex = hexOf(await signedRequest());
    let go;
    const gate = new Promise(done => { go = done; });
    world.rpcHold = () => gate;
    const opening = openSheet(hex);
    await new Promise(done => setTimeout(done, 100));
    expect([sheetIsHeld(), requests.openRequests().filter(r => r.title)]).toEqual([true, []]);
    go();
    await opening;
    expect([sheetIsHeld(), requests.openRequests().filter(r => r.title).length]).toEqual([false, 1]);
  });
  it('the sheet is taken away while it sends (a drag on Android) and opens again: one answer goes out', async () => {
    const hex = hexOf(await signedRequest());
    const {tree: sheet} = await openSheet(hex);
    let answer;
    world.onPost = () => new Promise(done => { answer = done; });
    await press(sheet, 'request-confirm');
    await until(() => answer);
    await closeSheets();
    expect(sheetIsHeld()).toBe(false);
    // Also when the wallet was locked and opened again meanwhile.
    const {sessionEpoch} = mockStore.getState().authentication;
    patchAuth({sessionEpoch: sessionEpoch + 1});
    const {tree: again} = await openSheet(hex);
    await press(again, 'request-confirm');
    await until(() => problemIn(again));
    expect(problemIn(again).title).toBe('Still sending');
    expect(world.posts).toHaveLength(1);
    patchAuth({sessionEpoch});
    await act(async () => answer({}));
    await until(() => requests.requestAnswered(hex));
    await press(again, 'request-retry');
    await until(() => problemIn(again)?.title === 'Already answered');
    expect(world.posts).toHaveLength(1);
  });
  it('with no connection it has no row yet, so it holds its place', async () => {
    const hex = hexOf(await signedRequest());
    world.offline = true;
    const {tree: sheet} = await openSheet(hex);
    expect(find(sheet, 'request-retry')).toBeTruthy();
    expect(sheetIsHeld()).toBe(true);
  });
  it('after an answer that did not go out', async () => {
    const {tree: sheet} = await openSheet(hexOf(await signedRequest()));
    world.onPost = () => { throw new Error('down'); };
    await press(sheet, 'request-confirm');
    await until(() => find(sheet, 'request-retry'));
    expect(sheetIsHeld()).toBe(true);
  });
});
