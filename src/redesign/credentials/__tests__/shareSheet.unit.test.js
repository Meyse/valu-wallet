// The Share Request sheet with the credential-lab prove-18 request and a stored HumanPass. Mocked:
// the request checks that need the network, the linked IDs, the stored items, the store session
// and the delivery (sign and send).
import React from 'react';
import {act, create} from 'react-test-renderer';
import {GenericRequest, UserDataRequestOrdinalVDXFObject} from 'verus-typescript-primitives';

const passFixture = require('./fixtures/humanpass-none.json');
const askFixture = require('./fixtures/prove-18-none.json');
const mockDeliver = jest.fn(() => Promise.resolve('post'));
const mockClose = jest.fn();

// SheetConfirmButton: the iOS confirm button in the top row of the sheet; here a plain stand-in.
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  const ValuButton = require('../../components/ValuButton').default;
  return ({visible, title, body, children, buttons = [], testID, swipe, holdsAction}) =>
    visible ? (
      <View testID={testID} title={title} body={body} swipe={swipe} holdsAction={holdsAction}>
        {children}
        {buttons.map(b => (
          <ValuButton key={b.testID} {...b} />
        ))}
      </View>
    ) : null;
});
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../../../store', () => ({__esModule: true, default: {getState: () => ({})}}));
let mockScopeCurrent = true;
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({captureSessionScope: () => 'scope', sessionScopeIsCurrent: () => mockScopeCurrent}));
// The boundary of the real delivery (one test runs it): signing and verify (network and keys), the
// encryption (native module) and the POST.
const mockSign = jest.fn();
const mockVerify = jest.fn(() => Promise.resolve(true));
const mockPost = jest.fn(() => Promise.resolve({status: 200}));
jest.mock('../../../utils/api/channels/vrpc/callCreators', () => ({signGenericResponse: (...a) => mockSign(...a)}));
jest.mock('../../../utils/api/channels/vrpc/requests/verifyGenericResponse', () => ({verifyGenericResponse: (...a) => mockVerify(...a)}));
jest.mock('axios', () => ({__esModule: true, default: {post: (...a) => mockPost(...a)}}));
jest.mock('react-native-verus', () => ({
  Tools: {encryptVerusData: (address, hex) => Promise.resolve({encryptedData: 'ab'.repeat(hex.length / 2 + 16), ephemeralPublicKey: 'cd'.repeat(32)})},
}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({
  CoinDirectory: {
    // Each chain its own system: VRSC (the second chain of one test), else VRSCTEST.
    findCoinObj: chainId => ({system_id: chainId === 'VRSC' ? 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV' : 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq'}),
    getBasicCoinObj: name => ({system_id: name === 'VRSC' ? 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV' : 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', vrpc_endpoints: ['test']}),
  },
}));
jest.mock('../../../utils/CoinData/CoinData', () => ({
  getSystemNameFromSystemId: id => ({iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq: 'VRSCTEST', i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV: 'VRSC'})[id] ?? null,
}));
jest.mock('../../../utils/vrpc/vrpcInterface', () => ({__esModule: true, default: {initEndpoint: () => {}}}));
const mockGetIdentity = jest.fn(() => Promise.reject(new Error('offline')));
jest.mock('../../../utils/api/channels/verusid/callCreators', () => ({getIdentity: (...a) => mockGetIdentity(...a)}));
jest.mock('../../../utils/deeplink/handlers/requestDisplayUtils', () => ({
  getSignedRequestDisplayProps: () => Promise.resolve({signerFqn: 'CredentialLab@'}),
}));
const ALICE_ID = {iAddress: 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg', name: 'TestAlice@', chainId: 'VRSCTEST'};
const GYM_ID = {iAddress: 'i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC', name: 'TestGym@', chainId: 'VRSCTEST'};
const mockLinked = {loaded: true, ids: [ALICE_ID, GYM_ID]};
jest.mock('../useLinkedIdentities', () => ({useLinkedIdentities: () => mockLinked}));
jest.mock('../useStoredCredentials', () => {
  const {decodeHostedPacket, hostedBytes} = jest.requireActual('../credentialOffer');
  const {buildStoreEntry, listCredentials} = jest.requireActual('../credentialStore');
  const {describeCredential} = jest.requireActual('../credentialFormat');
  const f = require('./fixtures/humanpass-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient, now: 1});
  const state = {loaded: true, current: true, error: false, retry: jest.fn(), items: listCredentials(store, new Date('2026-12-10T12:00:00Z'))};
  return {useStoredCredentials: () => state, __state: state};
});
jest.mock('../credentialRequests', () => ({
  ...jest.requireActual('../credentialRequests'),
  validateIncomingRequest: jest.fn(() => Promise.resolve()),
  closeRequest: (...a) => mockClose(...a),
}));
let mockDestination = null;
// The issuer signature check at Send (a network check): it verifies in these tests, at once unless a
// test holds it.
const mockVerifyIssuer = jest.fn(() => Promise.resolve({signed: true}));
jest.mock('../issuerSignature', () => ({
  ...jest.requireActual('../issuerSignature'),
  verifyIssuerSignature: (...a) => mockVerifyIssuer(...a),
}));
jest.mock('../shareResponse', () => ({
  ...jest.requireActual('../shareResponse'),
  describeDestination: request => mockDestination ?? jest.requireActual('../shareResponse').describeDestination(request),
  deliverShareResponse: (...a) => mockDeliver(...a),
}));
import ShareRequest from '../ShareRequest';

const hexOf = request => request.toBuffer().toString('hex');
const askRequest = () => GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];
const textOf = tree => JSON.stringify(tree.toJSON());
// The screen reader label of the element with this test ID.
const labelOf = (tree, id) => tree.root.findAll(n => n.props.testID === id && n.props.accessibilityLabel)[0]?.props.accessibilityLabel;
const press = async (tree, id) => {
  await act(async () => {
    find(tree, id).props.onPress();
  });
};
const ONLY_DATE = {doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback']};

async function open(hex) {
  const navigation = {goBack: jest.fn()};
  let tree;
  await act(async () => {
    tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
  });
  return {tree, navigation};
}

describe('Share Request sheet', () => {
  beforeEach(() => {
    // A new run: no request answered yet (a sent request is refused when opened again).
    jest.requireActual('../credentialRequests').clearRequests();
    mockDeliver.mockReset();
    mockDeliver.mockImplementation(() => Promise.resolve('post'));
    mockClose.mockClear();
    mockDestination = null;
    mockScopeCurrent = true;
    mockLinked.ids = [ALICE_ID, GYM_ID];
    mockVerifyIssuer.mockReset();
    mockVerifyIssuer.mockImplementation(() => Promise.resolve({signed: true}));
  });

  it('does not say that the profile has no ID when its IDs cannot be read, and offers Try again', async () => {
    Object.assign(mockLinked, {ids: [], failed: true, again: jest.fn()});
    const {tree} = await open(hexOf(askRequest()));
    expect(textOf(tree)).toContain('could not read the IDs of this profile');
    expect(textOf(tree)).not.toContain('has no VerusID');
    await press(tree, 'share-retry');
    expect(mockLinked.again).toHaveBeenCalledTimes(1);
    // The request can be answered later: it stays on Home.
    await act(async () => tree.unmount());
    expect(mockClose).not.toHaveBeenCalled();
    Object.assign(mockLinked, {failed: false});
  });

  it('lists every field that leaves the wallet, and the destination before Send', async () => {
    const {tree} = await open(hexOf(askRequest()));
    // The first page names the pass that answers and the count; every field is one level down (All fields).
    expect(find(tree, 'share-headline').props.children).toBe('Request: HumanPass (test)');
    expect(textOf(tree)).toContain('All 15 fields');
    await press(tree, 'share-all-fields');
    expect(find(tree, 'share-sent-fields')).toBeTruthy();
    const text = textOf(tree);
    // Every leaf of the pass has its own salt: the salt row shows under Technical data.
    expect(find(tree, 'share-salt-note')).toBeTruthy();
    expect(text).toContain('Each field also carries a random salt');
    // No field carries key data: no key data row.
    expect(find(tree, 'share-key-note')).toBeUndefined();
    for (const label of ['Real human', 'Age', '18+', '21+', 'Issued to', 'Expiry date', 'Credential name']) {
      expect(text).toContain(label);
    }
    await press(tree, 'share-request-back');
    await press(tree, 'share-continue');
    expect(find(tree, 'share-destination')).toBeTruthy();
    // This request has no response address: the wallet only signs.
    const confirm = tree.root.findAll(n => n.props.testID === 'share-confirm')[0].props;
    expect(confirm.title).toBe('Sign response?');
    expect(confirm.body).toBe('Are you sure you want to sign your selected data for:');
  });

  it('confirm (Figma "Send selected attributes?"): the requester pill and where the answer goes', async () => {
    mockDestination = {kind: 'post', host: 'example.test'};
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    const confirm = tree.root.findAll(n => n.props.testID === 'share-confirm')[0].props;
    expect(confirm.title).toBe('Send selected attributes?');
    // A whole credential: the body says that every field goes.
    expect(confirm.body).toBe('Are you sure you want to send all 15 fields of your HumanPass (test) to:');
    expect(labelOf(tree, 'share-destination')).toBe('CredentialLab@, signature valid');
    expect(find(tree, 'share-next-step').props.children).toBe('Valu Wallet sends it to example.test.');
    expect(confirm.buttons.map(b => [b.label, b.variant])).toEqual([
      ['Send', 'accent'],
      ['Cancel', undefined],
    ]);
  });

  it('says the browser was opened, and where to finish, after a redirect', async () => {
    mockDestination = {kind: 'redirect', host: 'bank.example'};
    mockDeliver.mockImplementation(() => Promise.resolve('redirect'));
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    const done = tree.root.findAll(n => n.props.testID === 'share-done')[0].props;
    expect(done.title).toBe('HumanPass (test) opened in the browser');
    expect(done.body).toBe('Finish on bank.example.');
    // The POST result keeps its words (a new run: the same request answered above is refused now).
    jest.requireActual('../credentialRequests').clearRequests();
    mockDestination = {kind: 'post', host: 'bank.example'};
    mockDeliver.mockImplementation(() => Promise.resolve('post'));
    const posted = await open(hexOf(askRequest()));
    await press(posted.tree, 'share-continue');
    await press(posted.tree, 'share-send');
    const postDone = posted.tree.root.findAll(n => n.props.testID === 'share-done')[0].props;
    expect(postDone.title).toBe('Attributes shared');
    expect(postDone.body).toBe('15 attributes have been shared with:');
  });

  it('opens All fields and the requester inside the sheet; Back and the back button return to the first page', async () => {
    // Android Back goes to the BackHandler handlers; the last one added gets it first.
    const {BackHandler} = require('react-native');
    const handlers = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, fn) => {
      handlers.push(fn);
      return {remove: () => handlers.splice(handlers.indexOf(fn), 1)};
    });
    try {
      const {tree, navigation} = await open(hexOf(askRequest()));
      expect(handlers).toHaveLength(0);
      await press(tree, 'share-all-fields');
      expect(find(tree, 'share-sent-fields')).toBeTruthy();
      expect(find(tree, 'share-first-fields')).toBeUndefined();
      // One level down: no Continue and no Decline.
      expect(find(tree, 'share-continue')).toBeUndefined();
      expect(find(tree, 'share-decline')).toBeUndefined();
      let handled;
      await act(async () => {
        handled = handlers[handlers.length - 1]();
      });
      expect(handled).toBe(true);
      expect(find(tree, 'share-first-fields')).toBeTruthy();
      expect(find(tree, 'share-continue')).toBeTruthy();
      expect(handlers).toHaveLength(0);
      expect(navigation.goBack).not.toHaveBeenCalled();
      // The requester: only what the wallet knows (here the signer's ID address from the request).
      await press(tree, 'share-requester');
      const rows = JSON.stringify(find(tree, 'share-requester-rows').findAll(n => n.type === 'Text').map(n => n.props.children));
      expect(rows).toContain(askRequest().signature.identityID.toIAddress());
      expect(rows).not.toContain('Signed');
      expect(rows).not.toContain('The answer goes to');
      await press(tree, 'share-request-back');
      expect(find(tree, 'share-first-fields')).toBeTruthy();
      expect(mockClose).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('says Sign when the request gives no response address, and Send when it does', async () => {
    const confirmProps = tree => tree.root.findAll(n => n.props.testID === 'share-confirm')[0].props;
    // The prove-18 request has no response address: the wallet only signs.
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    expect(confirmProps(tree).title).toBe('Sign response?');
    expect(find(tree, 'share-send').props.label).toBe('Sign');
    expect(textOf(tree)).toContain('Nothing is sent');
    // With an address the wallet sends.
    mockDestination = {kind: 'post', host: 'example.test'};
    const withAddress = await open(hexOf(askRequest()));
    await press(withAddress.tree, 'share-continue');
    expect(confirmProps(withAddress.tree).title).toBe('Send selected attributes?');
    expect(textOf(withAddress.tree)).toContain('Valu Wallet sends it to example.test.');
    expect(find(withAddress.tree, 'share-send').props.label).toBe('Send');
  });

  it('keeps the request it opened with when another request arrives', async () => {
    const first = askRequest();
    const {tree, navigation} = await open(hexOf(first));
    const other = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
    await act(async () => {
      tree.update(<ShareRequest navigation={navigation} route={{params: {requestHex: hexOf(other)}}} />);
    });
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    expect(hexOf(mockDeliver.mock.calls[0][0].request)).toBe(hexOf(first));
    // The sent request leaves Home and is answered (one change with its Activity row).
    const kept = jest.requireActual('../credentialRequests');
    expect(kept.openRequests().some(r => r.hex === hexOf(first))).toBe(false);
    expect(kept.requestAnswered(hexOf(first))).toBe(true);
  });

  it('does not send a pass that expired while the sheet was open', async () => {
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    jest.useFakeTimers({...ONLY_DATE, now: new Date('2028-01-01T00:00:00Z')});
    try {
      await press(tree, 'share-send');
    } finally {
      jest.useRealTimers();
    }
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(mockClose).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('Nothing was sent.');
  });

  it('does not send when the request expired while the sheet was open, and refuses as a new review', async () => {
    const BN = require('bn.js');
    const {AuthenticationRequestDetails, AuthenticationRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
    const request = askRequest();
    request.details.unshift(
      new AuthenticationRequestOrdinalVDXFObject({
        data: new AuthenticationRequestDetails({expiryTime: new BN(Math.floor(new Date('2027-06-01T00:00:00Z').getTime() / 1000))}),
      }),
    );
    request.setFlags();
    let tree;
    jest.useFakeTimers({...ONLY_DATE, now: new Date('2026-12-10T12:00:00Z')});
    try {
      ({tree} = await open(hexOf(request)));
      await press(tree, 'share-continue');
      jest.setSystemTime(new Date('2027-06-02T00:00:00Z'));
      await press(tree, 'share-send');
    } finally {
      jest.useRealTimers();
    }
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(find(tree, 'share-blocked')).toBeTruthy();
    expect(find(tree, 'share-continue')).toBeUndefined();
    expect(textOf(tree)).toContain('Authentication request has expired.');
  });

  it('offers Try again when the check could not reach the network, and only Close when the request was refused', async () => {
    const {validateIncomingRequest} = require('../credentialRequests');
    validateIncomingRequest.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error('Request failed with status code 503'), {isAxiosError: true, response: {status: 503}})),
    );
    const {tree} = await open(hexOf(askRequest()));
    expect(find(tree, 'share-blocked')).toBeTruthy();
    expect(find(tree, 'share-retry')).toBeTruthy();
    expect(find(tree, 'share-continue')).toBeUndefined();
    // Try again runs the whole check; it passes now.
    await press(tree, 'share-retry');
    expect(find(tree, 'share-blocked')).toBeUndefined();
    expect(find(tree, 'share-continue')).toBeTruthy();

    validateIncomingRequest.mockImplementationOnce(() => Promise.reject(new Error('Failed to verify request signature')));
    const refused = (await open(hexOf(askRequest()))).tree;
    expect(find(refused, 'share-blocked')).toBeTruthy();
    expect(find(refused, 'share-retry')).toBeUndefined();
    expect(find(refused, 'share-continue')).toBeUndefined();
  });

  it('says under Technical data, after the salt row, how many fields carry key data and which kinds, as one element', async () => {
    const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
    const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
    const {__state} = require('../useStoredCredentials');
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
    const KEY = Buffer.alloc(32, 7);
    mmrDescriptor.dataDescriptors[0].ssk = KEY;
    mmrDescriptor.dataDescriptors[1].epk = KEY;
    mmrDescriptor.dataDescriptors.forEach(d => d.setFlags());
    const data = serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
    const saved = __state.items;
    __state.items = [{...saved[0], entry: {...saved[0].entry, data}}];
    try {
      const {tree} = await open(hexOf(askRequest()));
      await press(tree, 'share-all-fields');
      const row = find(tree, 'share-key-note');
      expect(row).toBeTruthy();
      expect(row.props.accessible).toBe(true);
      expect(row.props.accessibilityLabel).toBe('2 fields also carry key data from the issuer. Public key, Secret key');
      const text = JSON.stringify(row.findAll(n => n.type === 'Text').map(n => n.props.children));
      expect(text).toContain('2 fields also carry key data from the issuer');
      expect(text).toContain('Public key, Secret key');
      // The key values are not shown.
      expect(textOf(tree)).not.toContain(KEY.toString('hex'));
      // Right after the salt row.
      const ids = find(tree, 'share-sent-fields').findAll(n => typeof n.type !== 'string' && ['share-salt-note', 'share-key-note'].includes(n.props.testID)).map(n => n.props.testID);
      expect([...new Set(ids)]).toEqual(['share-salt-note', 'share-key-note']);
    } finally {
      __state.items = saved;
    }
  });

  // The HumanPass ask of the demo (credential-lab prove-21: over 21 and real human, partial data): the
  // Figma request form with plain facts, the age first, and the count in the result.
  it('a HumanPass over-21 ask: "Request: Proof of age", the rows Age 21+ and Real human Yes, each Required', async () => {
    const {UserDataRequestDetails} = require('verus-typescript-primitives');
    const IDENTITY_KEYS = require('verus-typescript-primitives/dist/vdxf/identitydatakeys');
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    const keys = ['iEZpGqf2LPJhsJ9F8gktPb1iNR7ttAHUdJ', IDENTITY_KEYS.IDENTITY_OVER21.vdxfid];
    const partial = new UserDataRequestDetails({...detail, flags: undefined, dataType: UserDataRequestDetails.PARTIAL_DATA, requestedKeys: keys});
    partial.setFlags?.();
    request.details = [new UserDataRequestOrdinalVDXFObject({data: partial})];
    mockDestination = {kind: 'post', host: 'age.example'};
    const {tree} = await open(hexOf(request));
    expect(find(tree, 'share-headline').props.children).toBe('Request: Proof of age');
    expect(find(tree, 'share-summary').props.children).toBe('CredentialLab@ asks for the details below to continue.');
    const asked = [...new Set(tree.root.findAll(n => n.props.testID === 'share-asked-row' && n.props.accessibilityLabel).map(n => n.props.accessibilityLabel))];
    expect(asked).toEqual(['Age, 21+, required', 'Real human, Yes, required']);
    const text = textOf(tree);
    expect(text).not.toMatch(/"(true|false)"/);
    expect(text).not.toMatch(/AgePass|age pass/i);
    // Partial: no "All fields" row; one button.
    expect(find(tree, 'share-all-fields')).toBeUndefined();
    expect(find(tree, 'share-decline')).toBeUndefined();
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    const done = tree.root.findAll(n => n.props.testID === 'share-done')[0].props;
    expect(done.title).toBe('Attributes shared');
    expect(done.body).toBe('2 attributes have been shared with:');
  });

  it('shows the exact value of every sent field, also where the row shows a friendly word', async () => {
    const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
    const {everyLeaf, plainFactShown} = require('../credentialFormat');
    const {ATTESTATION_TYPE, DataDescriptor} = require('verus-typescript-primitives');
    const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
    const {__state} = require('../useStoredCredentials');
    // The stored pass with two binary fields added: a picture and other data, with known bytes.
    const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1d9a3c20000000049454e44ae426082', 'hex');
    const BLOB = Buffer.from('00ff10deadbeef0102030405060708090a0b0c0d0e0f', 'hex');
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
    mmrDescriptor.dataDescriptors.push(
      new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, label: 'iPhotoLeafForTheTestxxxxxxxxxxxxxx', mimeType: 'image/png', objectdata: PNG}),
      new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, label: 'iBlobLeafForTheTestxxxxxxxxxxxxxxx', mimeType: 'application/octet-stream', objectdata: BLOB}),
    );
    mmrDescriptor.dataDescriptors.forEach(d => d.SetFlags?.());
    const data = serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
    const saved = __state.items;
    __state.items = [{...saved[0], entry: {...saved[0].entry, data}}];
    try {
      const fields = everyLeaf(mmrDescriptor);
      expect(fields.filter(f => f.bytes)).toHaveLength(2);
      const {tree} = await open(hexOf(askRequest()));
      await press(tree, 'share-all-fields');
      const list = find(tree, 'share-sent-fields');
      // Two leaves without a salt: no salt row.
      expect(find(tree, 'share-salt-note')).toBeUndefined();
      const sentTexts = list.findAll(n => n.type === 'Text').map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join(''));
      // Without the invisible places where the name of an ID may wrap (breakAtDots).
      const text = JSON.stringify(sentTexts).replaceAll('\u200b', '');
      const typeField = fields.find(f => f.leafKey === ATTESTATION_TYPE.vdxfid);
      expect(typeField).toBeTruthy();
      expect(text).toContain(JSON.stringify(typeField.value));
      for (const f of fields) {
        if (f.bytes) continue;
        // Real human and Age show as plain facts, with no raw true/false under them.
        if (plainFactShown(f.value, f.leafKey) != null) {
          expect(text).toContain(JSON.stringify(plainFactShown(f.value, f.leafKey)));
          continue;
        }
        expect(text).toContain(JSON.stringify(f.value));
      }
      expect(text).not.toMatch(/"(true|false)"/);
      // The picture shows as the image sent; other data as its type, size and exact bytes (hex).
      const images = list.findAll(n => n.type === 'Image' && n.props.source?.uri);
      expect(images.map(i => i.props.source.uri)).toEqual([`data:image/png;base64,${PNG.toString('base64')}`]);
      expect(text).toContain(JSON.stringify(`image/png, ${PNG.length} bytes`));
      expect(text).toContain(JSON.stringify(`application/octet-stream, ${BLOB.length} bytes`));
      expect(text).toContain(JSON.stringify('00ff10deadbeef0102030405060708090a0b0c0d0e0f'));
      // In the list of what is sent, a text value shows as sent, never as "Yes" or "No".
      expect(fields.some(f => f.value === 'true' || f.value === 'false')).toBe(true);
      // Only the two plain facts (Real human, Age) read as words: one "Yes", no "No".
      expect(text.split('"Yes"')).toHaveLength(2);
      expect(text).not.toContain('"No"');
    } finally {
      __state.items = saved;
    }
  });

  it('shows an image field the decoder cannot show as its exact bytes (hex)', async () => {
    const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
    const {DataDescriptor} = require('verus-typescript-primitives');
    const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
    const {__state} = require('../useStoredCredentials');
    const NOT_AN_IMAGE = Buffer.from('0badc0ffee0badc0ffee0badc0ffee', 'hex');
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
    mmrDescriptor.dataDescriptors.push(
      new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, label: 'iPhotoLeafForTheTestxxxxxxxxxxxxxx', mimeType: 'image/png', objectdata: NOT_AN_IMAGE}),
    );
    mmrDescriptor.dataDescriptors.forEach(d => d.SetFlags?.());
    const data = serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
    const saved = __state.items;
    __state.items = [{...saved[0], entry: {...saved[0].entry, data}}];
    try {
      const {tree} = await open(hexOf(askRequest()));
      await press(tree, 'share-all-fields');
      const list = find(tree, 'share-sent-fields');
      const [image] = list.findAll(n => n.type === 'Image' && n.props.source?.uri);
      await act(async () => image.props.onError({nativeEvent: {error: 'decode failed'}}));
      expect(list.findAll(n => n.type === 'Image' && n.props.source?.uri)).toHaveLength(0);
      const text = JSON.stringify(list.findAll(n => n.type === 'Text').map(n => [].concat(n.props.children).filter(c => typeof c === 'string').join('')));
      expect(text).toContain(JSON.stringify(`image/png, ${NOT_AN_IMAGE.length} bytes`));
      expect(text).toContain(JSON.stringify(NOT_AN_IMAGE.toString('hex')));
    } finally {
      __state.items = saved;
    }
  });

  it("names each card's issuer on that card's own chain", async () => {
    const {__state} = require('../useStoredCredentials');
    const {__resetIdentityNamesForTests} = require('../identityNames');
    const saved = __state.items;
    const [onA] = saved;
    const CHAIN_A = onA.signatureData.systemID;
    const CHAIN_B = 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV';
    const onB = {...onA, id: `b${onA.id.slice(1)}`, signatureData: {...onA.signatureData, systemID: CHAIN_B}};
    __state.items = [onA, onB];
    // No name known yet: each card's issuer must be looked up on that card's own chain.
    __resetIdentityNamesForTests();
    const issuer = onA.card.issuer.iAddress;
    const NAMES = {[CHAIN_A]: 'IssuerOnChainA@', [CHAIN_B]: 'IssuerOnChainB@'};
    mockGetIdentity.mockImplementation((systemId, id) =>
      id === issuer ? Promise.resolve({result: {identity: {identityaddress: id}, fullyqualifiedname: NAMES[systemId]}}) : Promise.reject(new Error('offline')),
    );
    try {
      const {tree} = await open(hexOf(askRequest()));
      await act(async () => {});
      expect(mockGetIdentity).toHaveBeenCalledWith(CHAIN_A, issuer);
      expect(mockGetIdentity).toHaveBeenCalledWith(CHAIN_B, issuer);
      const label = id => find(tree, `share-item-${id.slice(0, 8)}`).props.accessibilityLabel;
      expect(label(onA.id)).toContain('issued by IssuerOnChainA@');
      expect(label(onB.id)).toContain('issued by IssuerOnChainB@');
    } finally {
      __state.items = saved;
      __resetIdentityNamesForTests();
      mockGetIdentity.mockReset();
      mockGetIdentity.mockImplementation(() => Promise.reject(new Error('offline')));
    }
  });

  it('turns the swipe down of the iOS sheet off while the response is sent, and on again after', async () => {
    let finish;
    mockDeliver.mockImplementation(() => new Promise(resolve => (finish = () => resolve('post'))));
    const navigation = {goBack: jest.fn(), setOptions: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hexOf(askRequest())}}} />);
    });
    expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: false});
    // The confirm sheet is locked, and holds an action (Android: drawn by the app, so no drag hides it).
    const confirm = tree.root.findAll(n => n.props.testID === 'share-confirm')[0].props;
    expect(confirm.swipe).toBe(false);
    expect(confirm.holdsAction).toBe(true);
    await act(async () => finish());
    expect(find(tree, 'share-done')).toBeTruthy();
    // The result is drawn the same way as the confirm sheet before it.
    expect(tree.root.findAll(n => n.props.testID === 'share-done')[0].props.holdsAction).toBe(true);
    expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
  });

  it('drops a request that no linked ID can answer when the sheet is left by X, Back or the swipe down', async () => {
    mockLinked.ids = [GYM_ID];
    const listeners = {};
    const navigation = {goBack: jest.fn(), addListener: (name, fn) => ((listeners[name] = fn), () => delete listeners[name])};
    const hex = hexOf(askRequest());
    let tree;
    await act(async () => {
      tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
    });
    expect(find(tree, 'share-blocked')).toBeTruthy();
    expect(mockClose).not.toHaveBeenCalled();
    await act(async () => listeners.beforeRemove());
    expect(mockClose).toHaveBeenCalledWith(hex);
  });

  it('ends a stalled recipient-name lookup within the time limit and offers Try again', async () => {
    const {__state} = require('../useStoredCredentials');
    const saved = __state.items;
    const [item] = saved;
    __state.items = [{...item, entry: {...item.entry, recipientId: null}, card: {...item.card, recipient: 'testalice@'}}];
    mockGetIdentity.mockImplementation(() => new Promise(() => {}));
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    try {
      const {tree} = await open(hexOf(askRequest()));
      // Waiting for the lookup: no action yet.
      expect(find(tree, 'share-continue')).toBeUndefined();
      expect(find(tree, 'share-lookup-failed')).toBeUndefined();
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
      expect(find(tree, 'share-lookup-retry')).toBeTruthy();
    } finally {
      jest.useRealTimers();
      __state.items = saved;
      mockGetIdentity.mockReset();
      mockGetIdentity.mockImplementation(() => Promise.reject(new Error('offline')));
    }
  });

  it('lets an ID that is not the requested issuer answer a request filtered by issuer', async () => {
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    // The pass issuer (credential-lab verification ID) is not in the account; Alice holds the pass.
    const {CompactIAddressObject, UserDataRequestDetails} = require('verus-typescript-primitives');
    detail.signer = CompactIAddressObject.fromAddress(passFixture.issuer);
    detail.flags = detail.flags.or(UserDataRequestDetails.FLAG_HAS_SIGNER);
    const {tree} = await open(hexOf(request));
    expect(find(tree, 'share-blocked')).toBeUndefined();
    expect(find(tree, 'share-id-VRSCTEST-iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg')).toBeTruthy();
  });

  it('selects the first ID that holds a match and keeps the ID choice usable', async () => {
    mockLinked.ids = [GYM_ID, ALICE_ID];
    const {tree} = await open(hexOf(askRequest()));
    expect(find(tree, 'share-blocked')).toBeUndefined();
    expect(find(tree, `share-id-VRSCTEST-${ALICE_ID.iAddress}`).props.selected).toBe(true);
    expect(find(tree, 'share-continue').props.disabled).toBe(false);
    await press(tree, `share-id-VRSCTEST-${GYM_ID.iAddress}`);
    expect(find(tree, `share-id-VRSCTEST-${GYM_ID.iAddress}`).props.selected).toBe(true);
    expect(find(tree, `share-id-VRSCTEST-${ALICE_ID.iAddress}`)).toBeTruthy();
    expect(find(tree, 'share-continue').props.disabled).toBe(true);
    expect(textOf(tree)).toContain('No matching credential or pass');
  });

  it('signs with the ID on the chain the user chose when one ID is linked on two chains', async () => {
    const {getGenericResponseSigner} = require('../../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
    const ALICE_ON_VRSC = {...ALICE_ID, name: 'TestAlice@ on VRSC', chainId: 'VRSC'};
    mockLinked.ids = [ALICE_ID, ALICE_ON_VRSC];
    const {tree} = await open(hexOf(askRequest()));
    // The two rows of Share as (Choice: a label, a selected state and a test ID).
    const rows = () => tree.root.findAll(n => typeof n.type !== 'string' && n.props.selected !== undefined && String(n.props.testID).startsWith('share-id-'));
    const row = name => rows().find(n => n.props.label === name);
    expect(rows().map(n => n.props.label)).toEqual([ALICE_ID.name, ALICE_ON_VRSC.name]);
    await act(async () => {
      row(ALICE_ON_VRSC.name).props.onPress();
    });
    // Exactly one row shows as chosen: the one tapped.
    expect(rows().map(n => n.props.selected)).toEqual([false, true]);
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(mockDeliver).toHaveBeenCalledTimes(1);
    expect(getGenericResponseSigner(mockDeliver.mock.calls[0][0].response)).toEqual({systemID: 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV', identityID: ALICE_ID.iAddress});
    // Each row has its own test ID.
    expect(rows().map(n => n.props.testID)).toEqual([`share-id-VRSCTEST-${ALICE_ID.iAddress}`, `share-id-VRSC-${ALICE_ID.iAddress}`]);
  });

  it('closes the confirm sheet and shows the error when the response app does not open', async () => {
    mockDeliver.mockImplementation(() => Promise.reject(new Error('No app on this phone opens the address for the answer. Nothing was sent.')));
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(find(tree, 'share-send')).toBeUndefined();
    expect(find(tree, 'share-error')).toBeTruthy();
    expect(textOf(tree)).toContain('Nothing was sent.');
    expect(mockClose).not.toHaveBeenCalled();
  });

  describe('the real delivery, with signing held at the network', () => {
    const {ResponseURI} = require('verus-typescript-primitives');
    const postRequest = () => {
      const request = askRequest();
      request.responseURIs = [ResponseURI.fromUriString('https://example.test/answer', ResponseURI.TYPE_POST)];
      request.setFlags();
      return request;
    };
    // Each signing call waits until the test releases it.
    let signings;
    beforeEach(() => {
      signings = [];
      mockSign.mockReset();
      mockSign.mockImplementation((coin, response) => new Promise(resolve => signings.push(() => resolve(response))));
      mockVerify.mockClear();
      mockPost.mockClear();
      mockDeliver.mockImplementation((...a) => jest.requireActual('../shareResponse').deliverShareResponse(...a));
      jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    });
    afterEach(() => jest.useRealTimers());
    const openPost = async () => {
      const navigation = {goBack: jest.fn(), setOptions: jest.fn()};
      let tree;
      await act(async () => {
        tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hexOf(postRequest())}}} />);
      });
      return {tree, navigation};
    };

    it('ends the lock at the time limit, and the late signature of that run sends nothing after Try again', async () => {
      const {tree, navigation} = await openPost();
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      expect(signings).toHaveLength(1);
      expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: false});
      await act(async () => {
        jest.advanceTimersByTime(45000);
      });
      expect(find(tree, 'share-send')).toBeUndefined();
      expect(find(tree, 'share-error')).toBeTruthy();
      expect(textOf(tree)).toContain('This took too long. Nothing was sent. Try again.');
      expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
      // Try again: a new Send, the user's own choice. Its signing waits too.
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      expect(signings).toHaveLength(2);
      const before = textOf(tree);
      // The first run's signature arrives late: dropped, and the new run stays as it is.
      await act(async () => signings[0]());
      expect(mockVerify).not.toHaveBeenCalled();
      expect(mockPost).not.toHaveBeenCalled();
      expect(textOf(tree)).toBe(before);
      expect(find(tree, 'share-done').props.visible).toBe(false);
      expect(mockClose).not.toHaveBeenCalled();
      // The new run signs and sends once.
      await act(async () => signings[1]());
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(find(tree, 'share-done').props.visible).toBe(true);
    });

    it('sends nothing when the signature arrives after the sheet is gone, before the time limit', async () => {
      const {tree} = await openPost();
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      expect(signings).toHaveLength(1);
      const errors = jest.spyOn(console, 'error');
      try {
        await act(async () => tree.unmount());
        const closes = mockClose.mock.calls.length;
        await act(async () => signings[0]());
        await act(async () => {
          jest.advanceTimersByTime(45000);
        });
        expect(mockVerify).not.toHaveBeenCalled();
        expect(mockPost).not.toHaveBeenCalled();
        expect(mockClose).toHaveBeenCalledTimes(closes);
        expect(errors).not.toHaveBeenCalled();
      } finally {
        errors.mockRestore();
      }
    });

    // The issuer signature check runs after Sign, before the delivery: it waits until the test
    // releases it.
    const holdIssuerCheck = () => {
      let release;
      mockVerifyIssuer.mockImplementation(() => new Promise(resolve => (release = () => resolve({signed: true}))));
      return () => release();
    };
    const TOO_LONG = 'This took too long. Nothing was sent. Try again.';

    it('counts the issuer check in the time limit: the lock ends 45 s after Sign, not 45 s after the check', async () => {
      const releaseCheck = holdIssuerCheck();
      const {tree, navigation} = await openPost();
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      await act(async () => {
        jest.advanceTimersByTime(15000);
      });
      await act(async () => releaseCheck());
      expect(signings).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(29999);
      });
      expect(find(tree, 'share-error')).toBeUndefined();
      expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: false});
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(textOf(tree)).toContain(TOO_LONG);
      expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
      // The late signature of that run sends nothing.
      await act(async () => signings[0]());
      expect(mockVerify).not.toHaveBeenCalled();
      expect(mockPost).not.toHaveBeenCalled();
      expect(mockClose).not.toHaveBeenCalled();
    });

    it('signs and sends nothing when the issuer check ends after the time limit, before a late timer fired', async () => {
      const releaseCheck = holdIssuerCheck();
      const {tree} = await openPost();
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      // The clock passes the limit, but no timer has fired (a busy or paused JS thread).
      jest.setSystemTime(Date.now() + 45001);
      await act(async () => releaseCheck());
      expect(signings).toHaveLength(0);
      expect(mockPost).not.toHaveBeenCalled();
      expect(textOf(tree)).toContain(TOO_LONG);
      expect(find(tree, 'share-done').props.visible).toBe(false);
      expect(mockClose).not.toHaveBeenCalled();
    });

    it('drops a late issuer check result after its own 20 s limit: nothing is signed or sent, the sheet stays as it is', async () => {
      const releaseCheck = holdIssuerCheck();
      const {tree, navigation} = await openPost();
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      await act(async () => {
        jest.advanceTimersByTime(20000);
      });
      expect(textOf(tree)).toContain('could not check the issuer signature');
      expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
      const before = textOf(tree);
      await act(async () => releaseCheck());
      await act(async () => {
        jest.advanceTimersByTime(45000);
      });
      expect(signings).toHaveLength(0);
      expect(mockPost).not.toHaveBeenCalled();
      expect(textOf(tree)).toBe(before);
      expect(mockClose).not.toHaveBeenCalled();
    });
  });

  it('sends nothing when the pass expires while the answer is signed', async () => {
    jest.useFakeTimers({...ONLY_DATE, now: new Date('2026-12-10T12:00:00Z')});
    try {
      // The delivery asks this right before the send.
      let sent = false;
      mockDeliver.mockImplementationOnce(async ({assertActive}) => {
        assertActive();
        jest.setSystemTime(new Date('2060-01-01T00:00:00Z'));
        assertActive();
        sent = true;
        return 'post';
      });
      const {tree} = await open(hexOf(askRequest()));
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      expect(mockDeliver).toHaveBeenCalledTimes(1);
      expect(sent).toBe(false);
      expect(textOf(tree)).toContain('This pass has expired. Nothing was sent.');
    } finally {
      jest.useRealTimers();
    }
  });

  it('ends the lock when the account changes while the sheet stays open, and sends nothing', async () => {
    let resume;
    mockDeliver.mockImplementationOnce(({assertActive}) => new Promise(r => (resume = r)).then(() => {
      assertActive();
      return 'post';
    }));
    const navigation = {goBack: jest.fn(), setOptions: jest.fn()};
    let tree;
    await act(async () => {
      tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hexOf(askRequest())}}} />);
    });
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: false});
    mockScopeCurrent = false;
    await act(async () => resume());
    expect(find(tree, 'share-send')).toBeUndefined();
    expect(find(tree, 'share-done').props.visible).toBe(false);
    expect(textOf(tree)).toContain('The profile changed. Nothing was sent.');
    expect(navigation.setOptions).toHaveBeenLastCalledWith({gestureEnabled: true});
    expect(mockClose).not.toHaveBeenCalled();
  });

  it('sends nothing when the stored credentials are read again while the confirm sheet is open', async () => {
    const {__state} = require('../useStoredCredentials');
    const hex = hexOf(askRequest());
    const {tree, navigation} = await open(hex);
    await press(tree, 'share-continue');
    // The store text changed (for example the item was removed elsewhere): the old list is not current.
    __state.current = false;
    try {
      await act(async () => {
        tree.update(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
      });
      await press(tree, 'share-send');
    } finally {
      __state.current = true;
    }
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(find(tree, 'share-send')).toBeUndefined();
    expect(textOf(tree)).toContain('changed or was removed. Nothing was sent.');
  });

  describe('lookups of IDs and recipient names', () => {
    const {__state} = require('../useStoredCredentials');
    const VRSCTEST = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
    let saved;
    beforeEach(() => {
      saved = {items: __state.items, loaded: __state.loaded};
      const [item] = saved.items;
      // A recipient written as a name: the sheet looks it up before it compares.
      __state.items = [{...item, entry: {...item.entry, recipientId: null}, card: {...item.card, recipient: 'testalice@'}}];
      jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    });
    afterEach(() => {
      jest.useRealTimers();
      __state.items = saved.items;
      __state.loaded = saved.loaded;
      __state.error = false;
      __state.retry.mockClear();
      mockGetIdentity.mockReset();
      mockGetIdentity.mockImplementation(() => Promise.reject(new Error('offline')));
    });
    const leaveListeners = () => {
      const listeners = {};
      return {listeners, navigation: {goBack: jest.fn(), addListener: (name, fn) => ((listeners[name] = fn), () => delete listeners[name])}};
    };

    it('runs the request check and both lookups again on either Try again', async () => {
      const {validateIncomingRequest} = require('../credentialRequests');
      const {AuthenticationRequestOrdinalVDXFObject, RecipientConstraint} = require('verus-typescript-primitives');
      const request = askRequest();
      const offer = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
      const authDetail = offer.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject);
      authDetail.data.recipientConstraints = [RecipientConstraint.requiredParentFromAddress(VRSCTEST)];
      request.details = [...request.details, authDetail];
      request.setFlags();
      const linkedIds = [ALICE_ID.iAddress, GYM_ID.iAddress];
      // Names already known, so only the parent lookups ask the network for these IDs.
      const {rememberIdentityName, __resetIdentityNamesForTests} = require('../identityNames');
      rememberIdentityName(VRSCTEST, ALICE_ID.iAddress, ALICE_ID.name);
      rememberIdentityName(VRSCTEST, GYM_ID.iAddress, GYM_ID.name);
      // The parents answer; the name lookup never ends.
      mockGetIdentity.mockImplementation((systemId, id) =>
        linkedIds.includes(id) ? Promise.resolve({result: {identity: {parent: VRSCTEST}}}) : new Promise(() => {}),
      );
      validateIncomingRequest.mockClear();
      mockGetIdentity.mockClear();
      const counts = () => ({
        check: validateIncomingRequest.mock.calls.length,
        parents: mockGetIdentity.mock.calls.filter(([, id]) => linkedIds.includes(id)).length,
        names: mockGetIdentity.mock.calls.filter(([, id]) => id === 'testalice@').length,
      });
      const {tree} = await open(hexOf(request));
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
      expect(counts()).toEqual({check: 1, parents: 2, names: 1});
      // Try again after a lookup time-out: the request check runs again too.
      await press(tree, 'share-lookup-retry');
      expect(counts()).toEqual({check: 2, parents: 4, names: 2});
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      // The request check cannot reach the network on the next try; its Try again runs the lookups too.
      validateIncomingRequest.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('Network Error'), {code: 'ERR_NETWORK'})));
      await press(tree, 'share-lookup-retry');
      // The refusal and its Try again show once the lookups of this attempt have ended.
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      expect(find(tree, 'share-retry')).toBeTruthy();
      const before = counts();
      await press(tree, 'share-retry');
      expect(counts()).toEqual({check: before.check + 1, parents: before.parents + 2, names: before.names + 1});
      __resetIdentityNamesForTests();
    });

    it('keeps the credential the user chose while Try again runs the lookups, and sends that one', async () => {
      // Two items for Alice by i-address, and one whose recipient is a name that cannot be looked up
      // (the notice with Try again shows).
      const [named] = __state.items;
      const [first] = saved.items;
      const second = {...first, id: `b${first.id.slice(1)}`, card: {...first.card, name: 'Second HumanPass'}};
      __state.items = [first, second, {...named, id: `c${named.id.slice(1)}`}];
      const checked = id => find(tree, `share-item-${id.slice(0, 8)}`).props.accessibilityState.checked;
      const {tree} = await open(hexOf(askRequest()));
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
      expect([checked(first.id), checked(second.id)]).toEqual([true, false]);
      await press(tree, `share-item-${second.id.slice(0, 8)}`);
      expect([checked(first.id), checked(second.id)]).toEqual([false, true]);
      // Try again: the name lookup now hangs. Nothing can be sent while no credential shows.
      mockGetIdentity.mockImplementation(() => new Promise(() => {}));
      await press(tree, 'share-lookup-retry');
      expect(find(tree, `share-item-${first.id.slice(0, 8)}`)).toBeUndefined();
      expect(find(tree, 'share-continue')).toBeUndefined();
      // The lookup fails again at the time limit: the same two items, the user's choice kept.
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
      expect([checked(first.id), checked(second.id)]).toEqual([false, true]);
      await press(tree, 'share-continue');
      await press(tree, 'share-send');
      expect(mockDeliver).toHaveBeenCalledTimes(1);
    });

    it('gives a lookup that starts late only the time left of the 20 seconds', async () => {
      mockGetIdentity.mockImplementation(() => new Promise(() => {}));
      __state.loaded = false;
      const hex = hexOf(askRequest());
      const {tree, navigation} = await open(hex);
      await act(async () => {
        jest.advanceTimersByTime(15000);
      });
      // The stored items arrive at second 15; the name lookup starts then.
      __state.loaded = true;
      await act(async () => {
        tree.update(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
      });
      expect(find(tree, 'share-lookup-failed')).toBeUndefined();
      await act(async () => {
        jest.advanceTimersByTime(5001);
      });
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
    });

    it('drops the request on X or Back while a lookup runs, and keeps it when a lookup could not be done', async () => {
      mockGetIdentity.mockImplementation(() => new Promise(() => {}));
      const hex = hexOf(askRequest());
      const pending = leaveListeners();
      await act(async () => {
        create(<ShareRequest navigation={pending.navigation} route={{params: {requestHex: hex}}} />);
      });
      await act(async () => pending.listeners.beforeRemove());
      expect(mockClose).toHaveBeenCalledWith(hex);

      mockClose.mockClear();
      const failed = leaveListeners();
      let tree;
      await act(async () => {
        tree = create(<ShareRequest navigation={failed.navigation} route={{params: {requestHex: hex}}} />);
      });
      await act(async () => {
        jest.advanceTimersByTime(20001);
      });
      expect(find(tree, 'share-lookup-failed')).toBeTruthy();
      await act(async () => failed.listeners.beforeRemove());
      expect(mockClose).not.toHaveBeenCalled();
    });

    it('refuses a request no linked ID may answer, also when a recipient-name lookup failed', async () => {
      // The ID check completes with no ID to answer with; the name lookup of the stored item fails.
      mockLinked.ids = [];
      const hex = hexOf(askRequest());
      const {listeners, navigation} = leaveListeners();
      let tree;
      await act(async () => {
        tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
      });
      expect(mockGetIdentity).toHaveBeenCalledWith(VRSCTEST, 'testalice@');
      expect(find(tree, 'share-blocked')).toBeTruthy();
      expect(find(tree, 'share-lookup-failed')).toBeUndefined();
      expect(find(tree, 'share-retry')).toBeUndefined();
      await act(async () => listeners.beforeRemove());
      expect(mockClose).toHaveBeenCalledWith(hex);
    });

    it('says the stored credentials could not be read, reads again on Try again, and keeps the request', async () => {
      __state.items = [];
      __state.error = true;
      const hex = hexOf(askRequest());
      const {listeners, navigation} = leaveListeners();
      let tree;
      await act(async () => {
        tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
      });
      expect(find(tree, 'share-store-failed')).toBeTruthy();
      expect(find(tree, 'share-blocked')).toBeUndefined();
      expect(textOf(tree)).not.toContain('No credential or pass in this profile answers this request.');
      await press(tree, 'share-store-retry');
      expect(__state.retry).toHaveBeenCalledTimes(1);
      await act(async () => listeners.beforeRemove());
      expect(mockClose).not.toHaveBeenCalled();
    });
  });
});
