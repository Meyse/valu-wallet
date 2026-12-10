// The receive sheet with real credential-lab offers: a broken issuer signature shows a refusal and
// no Accept; a good offer is stored only after Accept. Mocked: the download (axios), the request
// checks that need the network, the linked IDs, Redux and the store write.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {GenericRequest} from 'verus-typescript-primitives';

const RECIPIENT = 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg';
const mockSave = jest.fn(() => Promise.resolve());
jest.mock('axios', () => {
  const instance = {get: jest.fn(), post: jest.fn()};
  const mock = {get: jest.fn(), post: jest.fn(), create: () => instance};
  return mock;
});
jest.mock('react-redux', () => ({useSelector: fn => fn({authentication: {activeAccount: {accountHash: 'acc'}, signedIn: true}})}));
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../useLinkedIdentities', () => {
  const linked = {loaded: true, ids: [{iAddress: 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg', name: 'TestAlice@', chainId: 'VRSCTEST'}]};
  return {useLinkedIdentities: () => linked};
});
jest.mock('../credentialRequests', () => ({
  ...jest.requireActual('../credentialRequests'),
  validateIncomingRequest: jest.fn(() => Promise.resolve()),
}));
jest.mock('../credentialStore', () => ({
  ...jest.requireActual('../credentialStore'),
  saveCredential: (...a) => mockSave(...a),
}));
jest.mock('../issuerSignature', () => {
  const {VerusIdInterface} = require('verusid-ts-client');
  const {checkIssuerSignature} = jest.requireActual('../issuerSignature');
  const verusId = new VerusIdInterface('iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', 'http://127.0.0.1:1');
  const identityRecord = require('./fixtures/identity-iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn.json');
  const gym = require('./fixtures/identity-i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC.json');
  return {
    verifyIssuerSignature: signatureData =>
      checkIssuerSignature({
        signatureData,
        identityRecord: signatureData.identityID === gym.identity.identityaddress ? gym : identityRecord,
        verusId,
      }),
  };
});
import axios from 'axios';
import ReceiveCredential from '../ReceiveCredential';

const hexOf = f => GenericRequest.fromWalletDeeplinkUri(f.deeplink).toBuffer().toString('hex');
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];

async function open(name) {
  const f = require(`./fixtures/${name}.json`);
  axios.get.mockResolvedValue({data: f.dataHex});
  let tree;
  await act(async () => {
    tree = create(<ReceiveCredential navigation={{goBack: jest.fn()}} route={{params: {requestHex: hexOf(f)}}} />);
  });
  return tree;
}

describe('Receive Credential sheet', () => {
  beforeEach(() => mockSave.mockClear());

  it('refuses a credential with a broken issuer signature and offers no Accept', async () => {
    const tree = await open('uk-driving-licence-broken-signature');
    expect(find(tree, 'receive-refusal')).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('The issuer signature is not valid.');
    expect(find(tree, 'receive-accept')).toBeUndefined();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('stores a good credential only after Accept', async () => {
    const tree = await open('gym-membership-none');
    expect(find(tree, 'receive-refusal')).toBeUndefined();
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => {
      find(tree, 'receive-accept').props.onPress();
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    const [entry, accountHash] = mockSave.mock.calls[0];
    expect(accountHash).toBe('acc');
    expect(Object.values(entry)[0]).toMatchObject({name: 'Gym membership (test)', recipientId: RECIPIENT, validated: true});
  });
});
