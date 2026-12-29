// Which screen a request opens, and when: the new sheet, a built sheet, the old screens (a stub) or
// "Request not supported"; at once on Home, after the unlock or the setup otherwise.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Provider} from 'react-redux';
import {
  AppEncryptionRequestDetails,
  AppEncryptionRequestOrdinalVDXFObject,
  CreateWalletBackupDetailsOrdinalVDXFObject,
  DataDescriptorOrdinalVDXFObject,
  GENERIC_REQUEST_DEEPLINK_VDXF_KEY,
  GenericRequest,
  IdentityUpdateRequestOrdinalVDXFObject,
  LOGIN_CONSENT_REQUEST_VDXF_KEY,
  ProvisionIdentityDetailsOrdinalVDXFObject,
  SpendableKeyDetailsOrdinalVDXFObject,
  UserDataRequestOrdinalVDXFObject,
  VERUSPAY_INVOICE_VDXF_KEY,
  VerusPayInvoiceDetailsOrdinalVDXFObject,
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

import {closeSheets, find, hexOf, mockStore, openSheet, patchAuth, patchDeeplink, problemIn, resetWorld, signedRequest, signInDetail, world} from '../testKit';
import * as requests from '../../credentials/credentialRequests';
import {requestRowFor} from '../../credentials/HomeRequests';
import {useDeeplinkForward} from '../../state/useDeeplinkForward';
import {hasLinks} from '../oneSheet';
import {planOf, routeForDeeplink, TYPES} from '../registry';

const GENERIC = GENERIC_REQUEST_DEEPLINK_VDXF_KEY.vdxfid;
let unbind;
beforeEach(() => {
  requests.clearRequests();
  unbind = requests.bindKeptRequests(resetWorld());
});
afterEach(async () => {
  await closeSheets();
  unbind();
});

const plan = (...details) => planOf({details, isTestnet: () => true, hasDelegatorSystemID: () => false});
const signIn = signInDetail();

describe('what the app does with a request', () => {
  it('a finished type has the new sheet', () => {
    expect(plan(signIn)).toMatchObject({kind: 'steps', steps: [{index: 0, type: {id: 'signIn'}}]});
  });
  it.each([
    ['pay', new VerusPayInvoiceDetailsOrdinalVDXFObject()],
    ['claimFunds', new SpendableKeyDetailsOrdinalVDXFObject()],
    ['changeId', new IdentityUpdateRequestOrdinalVDXFObject()],
    ['encryptionAddress', new AppEncryptionRequestOrdinalVDXFObject()],
    ['backup', new CreateWalletBackupDetailsOrdinalVDXFObject()],
    ['newId', new ProvisionIdentityDetailsOrdinalVDXFObject()],
  ])('a stub (%s) goes to the old screens, next to a sign-in only when these do all of it', (id, detail) => {
    // When a type gets its sheet, its own tests take over from this row.
    if (TYPES.find(t => t.id === id).status !== 'stub') return;
    expect(plan(detail)).toEqual({kind: 'old'});
    // The old invoice screen sends no sign-in reply, and the old screens refuse a claim next to a sign-in.
    expect(plan(signIn, detail)).toEqual({kind: ['pay', 'claimFunds'].includes(id) ? 'unsupported' : 'old'});
  });
  it('a built sheet keeps its own route; next to others a share is a step', () => {
    const share = new UserDataRequestOrdinalVDXFObject();
    expect(plan(signIn, share)).toEqual({kind: 'own', route: 'RedesignShareRequest'});
    expect(plan(signIn, share, new IdentityUpdateRequestOrdinalVDXFObject())).toMatchObject({kind: 'steps', steps: [{type: {id: 'shareCredential'}}, {type: {id: 'changeId'}}]});
  });
  it('what the app cannot do at all is not supported', () => {
    expect(plan(new DataDescriptorOrdinalVDXFObject())).toEqual({kind: 'unsupported'});
    expect(plan()).toEqual({kind: 'unsupported'});
    expect(planOf({details: [signIn], hasDelegatorSystemID: () => true})).toEqual({kind: 'unsupported'});
  });
  it('older links and "link this ID" keep the old screens while they are stubs', () => {
    for (const id of [LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid, VERUSPAY_INVOICE_VDXF_KEY.vdxfid]) {
      if (TYPES.some(t => t.link?.id === id && t.status === 'ready')) continue;
      expect(routeForDeeplink({id, data: {}})).toBeNull();
    }
    const data = hexOf(new GenericRequest({details: [signInDetail()]}));
    expect(routeForDeeplink({id: GENERIC, data})?.route).toBe('RedesignRequest');
    expect(routeForDeeplink({id: GENERIC, data, passthrough: {fqnToAutoLink: 'alice@'}})).toBeNull();
  });
  it('a link with a key that spends never goes to an old screen, whatever is next to it', () => {
    const {DataPacketRequestDetails: Packet, DataPacketRequestOrdinalVDXFObject: PacketObject} = require('verus-typescript-primitives');
    const offer = new PacketObject({data: new Packet({flags: Packet.FLAG_FOR_TRANSMITTAL_TO_USER.or(Packet.FLAG_HAS_URL_FOR_DOWNLOAD), signableObjects: []})});
    const others = [
      signIn, offer, new VerusPayInvoiceDetailsOrdinalVDXFObject(), new AppEncryptionRequestOrdinalVDXFObject(), new CreateWalletBackupDetailsOrdinalVDXFObject(),
      new ProvisionIdentityDetailsOrdinalVDXFObject(), new UserDataRequestOrdinalVDXFObject(), new DataDescriptorOrdinalVDXFObject(), new PacketObject(),
    ];
    const key = new SpendableKeyDetailsOrdinalVDXFObject();
    expect(plan(offer, signIn, others[3])).toEqual({kind: 'old'});
    for (const a of others) {
      for (const b of others) for (const details of [[key, a], [a, key], [a, key, b], [key, a, b]]) expect(['steps', 'unsupported']).toContain(plan(...details).kind);
    }
  });
  it('says that bytes hold a secret when nobody can tell', () => {
    const {holdsSecret} = require('../registry');
    const hex = hexOf(new GenericRequest({details: [signInDetail()]}));
    expect([holdsSecret({hex}), holdsSecret({hex: 'aa'}), holdsSecret({hex, link: 'iUnknown'}), holdsSecret({hex, link: VERUSPAY_INVOICE_VDXF_KEY.vdxfid})]).toEqual([false, true, true, false]);
  });
  it('the registry loads without the Redux store (credentialRequests.js reads it before the store is there)', () => {
    jest.isolateModules(() => {
      let loaded = false;
      jest.doMock('../../../store', () => {
        loaded = true;
        return {};
      });
      require('../registry');
      expect(loaded).toBe(false);
    });
    jest.doMock('../../../store', () => ({__esModule: true, default: require('../testKit').mockStore}));
  });
  it('every type has its own file name as id, and a finished one has the whole contract', () => {
    const {readdirSync} = require('fs');
    const files = readdirSync(require('path').join(__dirname, '../types')).map(f => f.replace(/\.js$/, ''));
    expect(TYPES.map(t => t.id).sort()).toEqual(files.sort());
    for (const t of TYPES.filter(x => x.status === 'ready' && x.id !== 'newId')) {
      // A type with a flow owns its approval and its reply, and is always the one step of its request.
      const own = t.flow ? ['flow', 'secret'] : ['read', 'step', 'answer', 'homeLine'];
      expect([t.id, ['title', 'verb', 'topic', 'summary', 'Page', 'button', ...own].filter(k => t[k] == null)]).toEqual([t.id, []]);
      if (t.flow) expect(Object.keys(t.flow).sort()).toEqual(['hexOf', 'open', 'use']);
    }
  });
});

it('shows "Request not supported" in the sheet', async () => {
  const request = new GenericRequest({details: [new DataDescriptorOrdinalVDXFObject({data: new (require('verus-typescript-primitives').DataDescriptor)({objectdata: Buffer.from('aa', 'hex')})})]});
  request.setIsTestnet();
  const {tree} = await openSheet(hexOf(request));
  expect(problemIn(tree).title).toBe('Request not supported');
  expect(find(tree, 'request-confirm')).toBeFalsy();
  expect(world.rpc).toEqual([]);
});

describe('the hand-off of a link', () => {
  const navigation = {navigate: jest.fn()};
  let waits;
  function Screen(options) {
    waits = useDeeplinkForward(navigation, options);
    return null;
  }
  let tree;
  const show = async options => {
    await act(async () => { tree = create(<Provider store={mockStore}><Screen {...options} /></Provider>); });
  };
  const HOME = {redesignRequests: true};
  const LOCKED = {waiting: true};
  const arrive = data => act(async () => patchDeeplink({id: GENERIC, data, url: 'verus://1/x', requestId: 2, parsingUrl: false}));
  beforeEach(() => {
    navigation.navigate.mockClear();
    // The reducer clears the URL of a request that was handed over.
    world.onDispatch = a => a.type === 'SET_DEEPLINK_URL' && patchDeeplink({url: a.payload.url});
  });
  afterEach(() => act(async () => tree.unmount()));

  it('opens the new sheet on Home at once', async () => {
    const hex = hexOf(await signedRequest());
    await show(HOME);
    await arrive(hex);
    expect(navigation.navigate.mock.calls).toEqual([['SignedInStack', {screen: 'RedesignRequest', params: {requestHex: hex}}]]);
  });

  it('waits while the wallet is locked or in its first setup, and opens in the new sheet after it', async () => {
    const hex = hexOf(await signedRequest());
    patchAuth({signedIn: false, activeAccount: null});
    await show(LOCKED);
    await arrive(hex);
    expect(waits).toBe(true);
    expect(navigation.navigate).not.toHaveBeenCalled();
    // It waits in the list, not in the store: a second link cannot take its place.
    expect(hasLinks()).toBe(true);
    expect(mockStore.getState().deeplink.url).toBeNull();
    // The unlock: the lock screen goes, Home comes.
    await act(async () => tree.unmount());
    resetAuth();
    await show(HOME);
    expect(navigation.navigate.mock.calls).toEqual([['SignedInStack', {screen: 'RedesignRequest', params: {requestHex: hex}}]]);
    const sheet = (await openSheet(hex)).tree;
    expect(find(sheet, 'request-confirm').props.label).toBe('Sign in');
  });

  it('parses a link again on Home when the unlock came before the end of its parsing', async () => {
    patchAuth({signedIn: false, activeAccount: null});
    await show(LOCKED);
    // The link and the unlock in one batch: the lock screen never shows the link.
    await act(async () => {
      patchDeeplink({url: 'verus://1/y', parsingUrl: true});
      tree.unmount();
    });
    resetAuth();
    world.onDispatch = null;
    await show(HOME);
    expect(world.actions.filter(a => a.type === 'SET_DEEPLINK_URL').map(a => a.payload.url)).toEqual(['verus://1/y']);
    // Only once, and never for a link that Home got itself.
    await act(async () => tree.unmount());
    await show(HOME);
    expect(world.actions.filter(a => a.type === 'SET_DEEPLINK_URL')).toHaveLength(1);
  });
  const resetAuth = () => patchAuth({signedIn: true, activeAccount: {id: 'A', accountHash: 'A', testnetOverrides: {VRSC: 'VRSCTEST'}, keys: {}}});

  it('a stub goes to the old screens, locked or not', async () => {
    if (TYPES.find(t => t.id === 'encryptionAddress').status !== 'stub') return;
    const hex = hexOf(new GenericRequest({details: [new AppEncryptionRequestOrdinalVDXFObject({data: new AppEncryptionRequestDetails()})]}));
    for (const options of [HOME, LOCKED]) {
      navigation.navigate.mockClear();
      await show(options);
      await arrive(hex);
      expect(navigation.navigate.mock.calls).toEqual([['DeepLink', {screen: 'VerifyDeepLink', pop: true}, {pop: true}]]);
      if (options === HOME) await act(async () => tree.unmount());
    }
  });
});

describe('open requests of the new types on Home', () => {
  it('a request that holds a key that spends is never remembered, on screen or in the file', async () => {
    const {SpendableKeyDetails} = require('verus-typescript-primitives');
    const secret = Buffer.alloc(32, 7);
    const hex = hexOf(new GenericRequest({details: [new SpendableKeyDetailsOrdinalVDXFObject({data: new SpendableKeyDetails({data: secret})})]}));
    requests.rememberRequest(hex, {kind: 'claimFunds', title: 'A link', body: 'Holds funds'});
    await new Promise(r => setImmediate(r));
    expect(requests.openRequests()).toEqual([]);
    expect(JSON.stringify(world.file)).not.toContain(secret.toString('hex'));
    expect(requests.prunedKept({open: [{hex, kind: 'claimFunds', title: 'A link', receivedAt: Date.now()}]}).open).toEqual([]);
  });
  it('a row leaves Home when its request expires, and a new review sets skipBackup again', async () => {
    const {useOpenRequests, rememberRequest} = requests;
    let rows;
    const Rows = () => {
      rows = useOpenRequests();
      return null;
    };
    const hex = hexOf(new GenericRequest({details: [signInDetail({expires: Math.floor(Date.now() / 1000) + 2})]}));
    rememberRequest(hex, {kind: 'signIn', title: 'kaffee@', skipBackup: true});
    rememberRequest(hex, {kind: 'signIn', title: 'kaffee@', skipBackup: false});
    await new Promise(done => setImmediate(done));
    expect(JSON.stringify(world.file)).not.toContain('skipBackup');
    let tree;
    await act(async () => { tree = create(<Rows />); });
    expect(rows).toHaveLength(1);
    await act(async () => { await new Promise(done => setTimeout(done, 2100)); });
    expect(rows).toHaveLength(0);
    await act(async () => tree.unmount());
  });
  it('a sign-in is kept with the same rules as a share, and its row reads like one', async () => {
    const hex = hexOf(await signedRequest());
    const row = {hex, kind: 'signIn', title: 'kaffee@', body: 'Asks you to sign in', receivedAt: Date.now()};
    expect(requests.prunedKept({open: [row, {...row, hex: hexOf(await signedRequest()), kind: 'nothing'}]}).open).toEqual([{...row, humanPass: false}]);
    const old = hexOf(await signedRequest({details: [signInDetail({expires: 1000})]}));
    expect(requests.prunedKept({open: [{...row, hex: old}]}).open).toEqual([]);
    expect(requestRowFor(row)).toMatchObject({title: 'kaffee@', tag: 'Request', line: 'Asks you to sign in · Just now'});
  });
});
