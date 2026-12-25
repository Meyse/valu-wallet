// The Share Request sheet with the credential-lab "first-last-name" PARTIAL_DATA request and a stored
// UK passport (test) issued to HOLDER. Mocked like shareSheet.unit.test.js: the network checks, the
// linked IDs, the stored items, the store session and the delivery (sign and send).
import React from 'react';
import {act, create} from 'react-test-renderer';
import {GenericRequest, UserDataRequestOrdinalVDXFObject} from 'verus-typescript-primitives';

const askFixture = require('./fixtures/first-last-name-attestation-partial.json');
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
jest.mock('../../../actions/actions/updates/sessionRequests', () => ({captureSessionScope: () => 'scope', sessionScopeIsCurrent: () => true}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({
  CoinDirectory: {
    findCoinObj: () => ({system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq'}),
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
const HOLDER_ID = {iAddress: 'i9yEitSmjtq13ESeuqaP4KeS4kMNHkUjcc', name: 'gamemaxnormal@', chainId: 'VRSCTEST'};
const mockLinked = {loaded: true, ids: [HOLDER_ID]};
jest.mock('../useLinkedIdentities', () => ({useLinkedIdentities: () => mockLinked}));
jest.mock('../useStoredCredentials', () => {
  const {decodeHostedPacket, hostedBytes} = jest.requireActual('../credentialOffer');
  const {buildStoreEntry, listCredentials} = jest.requireActual('../credentialStore');
  const {describeCredential} = jest.requireActual('../credentialFormat');
  const f = require('./fixtures/uk-passport-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient, now: 1});
  const state = {loaded: true, current: true, error: false, retry: jest.fn(), items: listCredentials(store, new Date('2026-12-11T12:00:00Z'))};
  return {useStoredCredentials: () => state, __state: state};
});
jest.mock('../credentialRequests', () => ({
  ...jest.requireActual('../credentialRequests'),
  validateIncomingRequest: jest.fn(() => Promise.resolve()),
  closeRequest: (...a) => mockClose(...a),
}));
// The issuer signature check at Send (a network check): it verifies unless a test says otherwise.
const mockVerifyIssuer = jest.fn(() => Promise.resolve({signed: true}));
jest.mock('../issuerSignature', () => ({
  ...jest.requireActual('../issuerSignature'),
  verifyIssuerSignature: (...a) => mockVerifyIssuer(...a),
}));
let mockDestination = null;
jest.mock('../shareResponse', () => ({
  ...jest.requireActual('../shareResponse'),
  describeDestination: request => mockDestination ?? jest.requireActual('../shareResponse').describeDestination(request),
  deliverShareResponse: (...a) => mockDeliver(...a),
}));
import ShareRequest from '../ShareRequest';
import {MMRDescriptorKey, ResponseURI, UserDataRequestDetails, VdxfUniValue} from 'verus-typescript-primitives';
import {IDENTITY_FIRSTNAME, IDENTITY_NATIONALITY} from 'verus-typescript-primitives/dist/vdxf/identitydatakeys';

const hexOf = request => request.toBuffer().toString('hex');
// The lab posts to http://127.0.0.1, which the app refuses (POST needs HTTPS): the sheet tests use an
// HTTPS address. withPost: another POST address.
const withPost = (request, uri) => {
  request.responseURIs = [ResponseURI.fromUriString(uri, ResponseURI.TYPE_POST)];
  return request;
};
const askRequest = () => withPost(GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink), 'https://lab.example.test/response');
// The lab request with other requested keys.
const askFor = keys => {
  const request = askRequest();
  const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
  request.details = [new UserDataRequestOrdinalVDXFObject({data: new UserDataRequestDetails({...detail, flags: detail.flags, requestedKeys: keys})})];
  return request;
};
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];
const textOf = tree => JSON.stringify(tree.toJSON());
// The screen reader label of the element with this test ID.
const labelOf = (tree, id) => tree.root.findAll(n => n.props.testID === id && n.props.accessibilityLabel)[0]?.props.accessibilityLabel;
const press = async (tree, id) => {
  await act(async () => {
    find(tree, id).props.onPress();
  });
};

async function open(hex) {
  const navigation = {goBack: jest.fn()};
  let tree;
  await act(async () => {
    tree = create(<ShareRequest navigation={navigation} route={{params: {requestHex: hex}}} />);
  });
  return {tree, navigation};
}

describe('Share Request sheet, partial data', () => {
  beforeEach(() => {
    jest.requireActual('../credentialRequests').clearRequests();
    mockDeliver.mockReset();
    mockDeliver.mockImplementation(() => Promise.resolve('post'));
    mockClose.mockClear();
    mockDestination = null;
    mockVerifyIssuer.mockReset();
    mockVerifyIssuer.mockImplementation(() => Promise.resolve({signed: true}));
    mockGetIdentity.mockClear();
  });

  it('sends nothing when the issuer signature of the credential does not verify', async () => {
    mockVerifyIssuer.mockImplementation(() => Promise.resolve({signed: false}));
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(mockVerifyIssuer).toHaveBeenCalledTimes(1);
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(textOf(tree)).toContain('The issuer signature of this credential does not verify. Nothing was sent.');
  });

  it('refuses a POST address Valu Wallet cannot send to before the user confirms', async () => {
    const {tree} = await open(hexOf(withPost(askRequest(), 'http://lab.example.test/response')));
    expect(find(tree, 'share-blocked')).toBeTruthy();
    expect(textOf(tree)).toContain('Response POST URLs must use HTTPS.');
    expect(find(tree, 'share-continue')).toBeUndefined();
  });

  it('looks up no parent of a linked ID before the request is checked', async () => {
    const {AuthenticationRequestOrdinalVDXFObject, RecipientConstraint} = require('verus-typescript-primitives');
    const {validateIncomingRequest} = require('../credentialRequests');
    const request = askRequest();
    const offer = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
    const authDetail = offer.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject);
    authDetail.data.recipientConstraints = [RecipientConstraint.requiredParentFromAddress('iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq')];
    request.details = [...request.details, authDetail];
    request.setFlags();
    validateIncomingRequest.mockImplementationOnce(() => new Promise(() => {}));
    // Fake timers: the check's 20-second limit is cleared after the test, so Jest exits at once.
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    let tree;
    try {
      ({tree} = await open(hexOf(request)));
      expect(mockGetIdentity.mock.calls.some(call => call[1] === HOLDER_ID.iAddress)).toBe(false);
    } finally {
      if (tree) await act(async () => tree.unmount());
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('looks up no recipient name before the request is checked', async () => {
    const {__state} = require('../useStoredCredentials');
    const {validateIncomingRequest} = require('../credentialRequests');
    const saved = __state.items;
    __state.items = saved.map(i => ({...i, entry: {...i.entry, recipientId: null}, card: {...i.card, recipient: 'gamemaxnormal@'}}));
    validateIncomingRequest.mockImplementationOnce(() => new Promise(() => {}));
    // Fake timers: the check's 20-second limit is cleared after the test, so Jest exits at once.
    jest.useFakeTimers({doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask']});
    let tree;
    try {
      ({tree} = await open(hexOf(askRequest())));
      expect(mockGetIdentity.mock.calls.some(call => call[1] === 'gamemaxnormal@')).toBe(false);
    } finally {
      __state.items = saved;
      // The check never ends here: unmount so its time limit does not update the sheet after the test.
      if (tree) await act(async () => tree.unmount());
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('lists only the asked fields with their values, and sends only those', async () => {
    const {tree} = await open(hexOf(askRequest()));
    const text = textOf(tree);
    // The Figma request form (2026-12-17): "Request: <what>", who asks, the answering ID, the
    // credential as one row, then each asked field once as a row with its value and "Required" (no
    // second list of asked fields, no full card). Not a HumanPass: the layout holds for other asks.
    expect(find(tree, 'share-headline').props.children).toBe('Request: UK passport (test)');
    expect(find(tree, 'share-summary').props.children).toBe('CredentialLab@ asks for the details below to continue.');
    expect(labelOf(tree, 'share-as')).toBe('Share as gamemaxnormal@');
    const asked = [...new Set(tree.root.findAll(n => n.props.testID === 'share-asked-row' && n.props.accessibilityLabel).map(n => n.props.accessibilityLabel))];
    expect(asked).toEqual(['First name, Alex, required', 'Last name, Sample, required']);
    expect(tree.root.findAllByType(require('../CredentialCard').default)).toHaveLength(0);
    for (const shown of ['First name', 'Alex', 'Last name', 'Sample']) expect(text).toContain(shown);
    expect(text.split('"First name"').length - 1).toBe(1);
    for (const hidden of ['Passport number', '000000001', 'Date of birth', '1990-04-12', 'Testford', 'Issued to']) expect(text).not.toContain(hidden);

    mockDestination = {kind: 'post', host: 'example.test'};
    await press(tree, 'share-continue');
    const confirm = tree.root.findAll(n => n.props.testID === 'share-confirm')[0].props;
    expect(confirm.title).toBe('Send selected attributes?');
    expect(confirm.body).toBe('Are you sure you want to send your selected data to:');
    // main's sheet rule: the confirm and result sheets hold an action (Android: drawn by the app).
    expect(confirm.holdsAction).toBe(true);
    // The requester as the pill of the first page, plain (no tap: no sheet on a sheet).
    expect(labelOf(tree, 'share-destination')).toBe('CredentialLab@, signature valid');
    expect(tree.root.findAll(n => n.props.testID === 'share-destination' && typeof n.props.onPress === 'function')).toHaveLength(0);
    expect(textOf(tree)).toContain('Valu Wallet sends it to lab.example.test.');
    await press(tree, 'share-send');

    expect(mockDeliver).toHaveBeenCalledTimes(1);
    const {response} = mockDeliver.mock.calls[0][0];
    const uni = new VdxfUniValue();
    uni.fromBuffer(Buffer.from(response.details[0].data.data.objectdata));
    const mmr = uni.values.find(v => v[MMRDescriptorKey.vdxfid])[MMRDescriptorKey.vdxfid];
    expect(mmr.dataDescriptors).toHaveLength(2);
    expect(response.toBuffer().includes(Buffer.from('000000001'))).toBe(false);
    const done = tree.root.findAll(n => n.props.testID === 'share-done')[0].props;
    expect(done.title).toBe('Attributes shared');
    expect(done.body).toBe('2 attributes have been shared with:');
    expect(labelOf(tree, 'share-done-requester')).toBe('CredentialLab@, signature valid');
    expect(tree.root.findAll(n => n.props.testID === 'share-done')[0].props.holdsAction).toBe(true);
  });

  it('says so and offers no Continue when no stored credential has every asked field', async () => {
    // The passport has a first name and a nationality, but not a Railcard number.
    const {tree} = await open(hexOf(askFor([IDENTITY_FIRSTNAME.vdxfid, IDENTITY_NATIONALITY.vdxfid, 'iHczT8r35abEJpJe21NVXD714YDK9EV38v'])));
    expect(find(tree, 'share-blocked')).toBeTruthy();
    expect(textOf(tree)).toContain('No credential or pass in this profile has all the fields this request asks for.');
    expect(find(tree, 'share-continue')).toBeUndefined();
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it('says no credential matches when the searched title is not in the wallet', async () => {
    const {ATTESTATION_NAME} = require('verus-typescript-primitives');
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    request.details = [
      new UserDataRequestOrdinalVDXFObject({
        data: new UserDataRequestDetails({...detail, flags: detail.flags, searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from('Proof of residence')}]}),
      }),
    ];
    const {tree} = await open(hexOf(request));
    const text = textOf(tree);
    expect(text).toContain('From a credential named “Proof of residence”');
    expect(text).toContain('No credential in this profile matches this request.');
    expect(text).not.toContain('has all the fields');
    expect(find(tree, 'share-continue')).toBeUndefined();
  });

  it('names the title and the issuer that choose the credential', async () => {
    const {ATTESTATION_NAME, CompactIAddressObject} = require('verus-typescript-primitives');
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    request.details = [
      new UserDataRequestOrdinalVDXFObject({
        data: new UserDataRequestDetails({
          ...detail,
          flags: detail.flags,
          searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from('UK passport (test)')}],
          signer: CompactIAddressObject.fromAddress('iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn', 'VRSCTEST'),
        }),
      }),
    ];
    const {tree} = await open(hexOf(request));
    const text = textOf(tree);
    // The matching credential's row says its name and issuer once; the search lines show only when
    // nothing matches.
    expect(text).toContain('UK passport (test)');
    expect(text).toContain('Issued by iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn');
    expect(text).not.toContain('From a credential');
    // The row shows the name: no "Sending also confirms that this credential is named …" (Max 2026-12-17), and no empty line.
    expect(text).not.toContain('is named');
    expect(tree.root.findAll(n => n.props?.testID === 'share-confirms' && typeof n.type === 'string')).toHaveLength(0);
    expect(find(tree, 'share-continue')).toBeTruthy();
  });

  it('a request answered already (kept from an earlier run) offers no Continue and no Send', async () => {
    const hex = hexOf(askRequest());
    require('../credentialRequests').rememberShare(hex, 'CredentialLab@');
    const {tree} = await open(hex);
    expect(textOf(tree)).toContain('This request was already answered.');
    expect(find(tree, 'share-continue')).toBeUndefined();
    expect(mockDeliver).not.toHaveBeenCalled();
    require('../credentialRequests').clearRequests();
  });

  it('a 409 reply (answered elsewhere) marks the request answered: no Send again, no Activity row', async () => {
    const kept = require('../credentialRequests');
    const hex = hexOf(askRequest());
    mockDeliver.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('This request was already answered.'), {code: 'ALREADY_ANSWERED'})));
    const {tree} = await open(hex);
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(textOf(tree)).toContain('This request was already answered.');
    expect(find(tree, 'share-continue')).toBeUndefined();
    expect(kept.requestAnswered(hex)).toBe(true);
    expect(kept.sharedActivity()).toEqual([]);
  });

  it('says before Send what a search on a field that is not sent confirms', async () => {
    const {IDENTITY_PASSPORT_DATEOFBIRTH} = require('verus-typescript-primitives/dist/vdxf/identitydatakeys');
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    request.details = [
      new UserDataRequestOrdinalVDXFObject({
        data: new UserDataRequestDetails({
          ...detail,
          flags: detail.flags,
          searchDataKey: [{[IDENTITY_PASSPORT_DATEOFBIRTH.vdxfid]: Buffer.from('1990-04-12')}],
          requestedKeys: [IDENTITY_FIRSTNAME.vdxfid],
        }),
      }),
    ];
    const {tree} = await open(hexOf(request));
    expect(textOf(tree)).toContain('Sending also confirms that the date of birth is “1990-04-12”.');
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    const {response} = mockDeliver.mock.calls[0][0];
    expect(response.toBuffer().includes(Buffer.from('1990-04-12'))).toBe(false);
  });

  // Figma: one Continue at the bottom, no Decline (2026-12-17). The X leaves; the request stays on
  // Home, where its row has a close mark.
  it('has one button, Continue; Cancel in the confirm sheet sends nothing', async () => {
    const {tree} = await open(hexOf(askRequest()));
    expect(find(tree, 'share-decline')).toBeUndefined();
    expect(tree.root.findAll(n => n.props.testID === 'share-continue' && n.props.variant)[0].props.variant).toBe('accent');
    await press(tree, 'share-continue');
    await press(tree, 'share-cancel');
    expect(mockDeliver).not.toHaveBeenCalled();
    expect(tree.root.findAll(n => n.props.testID === 'share-confirm' && n.props.visible).length).toBe(0);
  });
});
