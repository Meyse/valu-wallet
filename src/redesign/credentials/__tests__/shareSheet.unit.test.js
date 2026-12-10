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

jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/Sheet', () => {
  const {View} = require('react-native');
  const ValuButton = require('../../components/ValuButton').default;
  return ({visible, title, body, children, buttons = [], testID}) =>
    visible ? (
      <View testID={testID} title={title} body={body}>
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
  CoinDirectory: {findCoinObj: () => ({system_id: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq'})},
}));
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
  const state = {loaded: true, items: listCredentials(store, new Date('2026-12-10T12:00:00Z'))};
  return {useStoredCredentials: () => state};
});
jest.mock('../credentialRequests', () => ({
  ...jest.requireActual('../credentialRequests'),
  validateIncomingRequest: jest.fn(() => Promise.resolve()),
  closeRequest: (...a) => mockClose(...a),
}));
jest.mock('../shareResponse', () => ({
  ...jest.requireActual('../shareResponse'),
  deliverShareResponse: (...a) => mockDeliver(...a),
}));
import ShareRequest from '../ShareRequest';

const hexOf = request => request.toBuffer().toString('hex');
const askRequest = () => GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];
const textOf = tree => JSON.stringify(tree.toJSON());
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
    mockDeliver.mockReset();
    mockDeliver.mockImplementation(() => Promise.resolve('post'));
    mockClose.mockClear();
    mockLinked.ids = [ALICE_ID, GYM_ID];
  });

  it('lists every field that leaves the wallet, and the destination before Send', async () => {
    const {tree} = await open(hexOf(askRequest()));
    expect(find(tree, 'share-sent-fields')).toBeTruthy();
    const text = textOf(tree);
    expect(text).toContain('The wallet sends the whole pass');
    for (const label of ['Real human', 'Over 18', 'Over 21', 'Issued to', 'Expiry date', 'Credential name']) {
      expect(text).toContain(label);
    }
    await press(tree, 'share-continue');
    expect(find(tree, 'share-destination')).toBeTruthy();
    expect(textOf(tree)).toContain('Signed as ');
    expect(textOf(tree)).toContain('TestAlice@');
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
    expect(mockClose).toHaveBeenCalledWith(hexOf(first));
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

  it('lets an ID that is not the requested issuer answer a request filtered by issuer', async () => {
    const request = askRequest();
    const detail = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    // The pass issuer (credential-lab verification ID) is not in the account; Alice holds the pass.
    const {CompactIAddressObject, UserDataRequestDetails} = require('verus-typescript-primitives');
    detail.signer = CompactIAddressObject.fromAddress(passFixture.issuer);
    detail.flags = detail.flags.or(UserDataRequestDetails.FLAG_HAS_SIGNER);
    const {tree} = await open(hexOf(request));
    expect(find(tree, 'share-blocked')).toBeUndefined();
    expect(find(tree, 'share-id-iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg')).toBeTruthy();
  });

  it('selects the first ID that holds a match and keeps the ID choice usable', async () => {
    mockLinked.ids = [GYM_ID, ALICE_ID];
    const {tree} = await open(hexOf(askRequest()));
    expect(find(tree, 'share-blocked')).toBeUndefined();
    expect(find(tree, `share-id-${ALICE_ID.iAddress}`).props.selected).toBe(true);
    expect(find(tree, 'share-continue').props.disabled).toBe(false);
    await press(tree, `share-id-${GYM_ID.iAddress}`);
    expect(find(tree, `share-id-${GYM_ID.iAddress}`).props.selected).toBe(true);
    expect(find(tree, `share-id-${ALICE_ID.iAddress}`)).toBeTruthy();
    expect(find(tree, 'share-continue').props.disabled).toBe(true);
    expect(textOf(tree)).toContain('No matching credential or pass');
  });

  it('closes the confirm sheet and shows the error when the response app does not open', async () => {
    mockDeliver.mockImplementation(() => Promise.reject(new Error('No app on this phone opens the response address. Nothing was sent.')));
    const {tree} = await open(hexOf(askRequest()));
    await press(tree, 'share-continue');
    await press(tree, 'share-send');
    expect(find(tree, 'share-send')).toBeUndefined();
    expect(find(tree, 'share-error')).toBeTruthy();
    expect(textOf(tree)).toContain('Nothing was sent.');
    expect(mockClose).not.toHaveBeenCalled();
  });
});
