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
jest.mock('react-redux', () => ({
  useSelector: fn => fn({authentication: {activeAccount: {accountHash: 'acc', testnetOverrides: {VRSCTEST: {}}}, signedIn: true}}),
}));
// SheetConfirmButton: the iOS confirm button in the top row of the sheet; here a plain stand-in.
jest.mock('../../components/Layout', () => ({BACK_SIZE: 44, BackButton: () => null, SheetConfirmButton: () => null}));
jest.mock('../../components/Icon', () => () => null);
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../useLinkedIdentities', () => {
  const linked = {loaded: true, ids: [{iAddress: 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg', name: 'TestAlice@', chainId: 'VRSCTEST'}]};
  return {useLinkedIdentities: () => linked};
});
// The accepted credentials of the profile (none unless a test puts one there).
const mockStored = {loaded: true, current: true, error: false, items: []};
jest.mock('../useStoredCredentials', () => ({useStoredCredentials: () => mockStored}));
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
  const {checkIssuerSignature, issuerOf} = jest.requireActual('../issuerSignature');
  const verusId = new VerusIdInterface('iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', 'http://127.0.0.1:1');
  const identityRecord = require('./fixtures/identity-iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn.json');
  const gym = require('./fixtures/identity-i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC.json');
  return {
    verifyIssuerSignature: async signatureData => {
      const record = signatureData.identityID === gym.identity.identityaddress ? gym : identityRecord;
      return {signed: await checkIssuerSignature({signatureData, identityRecord: record, verusId}), issuer: issuerOf(signatureData, record)};
    },
    verifyPacketSignature: () => Promise.resolve(false),
  };
});
import axios from 'axios';
import ReceiveCredential, {download, downloadAllowed} from '../ReceiveCredential';
import {readOffer} from '../credentialOffer';

// The download as axios gives it: the data and the final address after redirects.
const served = f => ({data: f.dataHex, request: {responseURL: readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink)).url}});
const hexOf = f => GenericRequest.fromWalletDeeplinkUri(f.deeplink).toBuffer().toString('hex');
const find = (tree, id) => tree.root.findAll(n => n.props.testID === id && typeof n.type !== 'string')[0];

async function open(name) {
  const f = require(`./fixtures/${name}.json`);
  axios.get.mockResolvedValue(served(f));
  let tree;
  await act(async () => {
    tree = create(<ReceiveCredential navigation={{goBack: jest.fn()}} route={{params: {requestHex: hexOf(f)}}} />);
  });
  return tree;
}
const ONLY_DATE = {doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback']};

describe('Receive Credential sheet', () => {
  beforeEach(() => {
    mockSave.mockClear();
    mockStored.items = [];
  });

  it('an offer whose credential is stored already (answered, kept from an earlier run) offers no Accept', async () => {
    const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
    const {storeKeyOf} = require('../credentialStore');
    const {mmrDescriptor} = decodeHostedPacket(hostedBytes(require('./fixtures/gym-membership-none.json').dataHex));
    mockStored.items = [{id: storeKeyOf(mmrDescriptor)}];
    const tree = await open('gym-membership-none');
    expect(JSON.stringify(tree.toJSON())).toContain('This credential is already in your wallet.');
    expect(find(tree, 'receive-accept')).toBeUndefined();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('does not say that the ID is not in this profile when its IDs cannot be read, and offers Try again', async () => {
    const linked = require('../useLinkedIdentities').useLinkedIdentities();
    const {ids} = linked;
    Object.assign(linked, {ids: [], failed: true, again: jest.fn()});
    const tree = await open('gym-membership-none');
    expect(JSON.stringify(tree.toJSON())).toContain('could not read the IDs of this profile');
    expect(find(tree, 'receive-accept')).toBeUndefined();
    await act(async () => find(tree, 'receive-retry').props.onPress());
    expect(linked.again).toHaveBeenCalledTimes(1);
    Object.assign(linked, {ids, failed: false});
  });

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
    // The stored signer is the checked signer's on-chain name, not the name in the data.
    expect(Object.values(entry)[0]).toMatchObject({signer: 'test1.antafri.VRSCTEST@', signerID: 'i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC'});
  });

  // Max, 2026-12-18: only the HumanPass that Home fetches from Valu is stored by itself. One from a
  // scan or a deeplink keeps this sheet and its Accept, whoever signed it.
  it('a scanned HumanPass is stored only after Accept, as an accepted pass (no auto mark)', async () => {
    const {clearRequests, openRequests} = require('../credentialRequests');
    clearRequests();
    const tree = await open('humanpass-none');
    expect(find(tree, 'receive-refusal')).toBeUndefined();
    expect(find(tree, 'receive-accept').props.label).toBe('Accept Pass');
    expect(mockSave).not.toHaveBeenCalled();
    // Kept on Home as this profile's HumanPass request row until Accept.
    expect(openRequests()).toEqual([expect.objectContaining({kind: 'pass', humanPassOf: 'acc'})]);
    await act(async () => {
      find(tree, 'receive-accept').props.onPress();
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    const [entry] = Object.values(mockSave.mock.calls[0][0]);
    expect(entry.name).toBe('HumanPass (test)');
    expect(entry.autoStored).toBeUndefined();
  });

  it('shows the text of the credentials file error when the save cannot read the file', async () => {
    mockSave.mockRejectedValueOnce(Object.assign(new Error('The credentials file could not be read'), {code: 'ATTESTATION_READ_ERROR'}));
    const tree = await open('gym-membership-none');
    await act(async () => {
      find(tree, 'receive-accept').props.onPress();
    });
    const shown = JSON.stringify(tree.toJSON());
    expect(shown).toContain('The credentials file could not be read');
    expect(shown).not.toContain('Valu Wallet could not save it. Try again.');
  });

  // Small phones (360 x 640): the issuer verdict and a refusal show above the card, so they are seen
  // before Accept without scrolling.
  it('shows the issuer line and a refusal above the card', async () => {
    const order = tree => {
      const ids = [];
      const walk = node => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) return node.forEach(walk);
        if (node.props?.testID) ids.push(node.props.testID);
        walk(node.children);
      };
      walk(tree.toJSON());
      return ids;
    };
    const good = order(await open('gym-membership-none'));
    expect(good.indexOf('receive-issuer')).toBeGreaterThan(-1);
    expect(good.indexOf('receive-issuer')).toBeLessThan(good.indexOf('receive-card'));
    const broken = order(await open('uk-driving-licence-broken-signature'));
    expect(broken.indexOf('receive-refusal')).toBeGreaterThan(-1);
    expect(broken.indexOf('receive-refusal')).toBeLessThan(broken.indexOf('receive-card'));
  });

  it('shows the checked signer as the issuer, not the name inside the credential', async () => {
    const tree = await open('gym-membership-none');
    expect(JSON.stringify(tree.toJSON())).toContain('test1.antafri.VRSCTEST@');
    expect(JSON.stringify(tree.toJSON())).not.toContain('TEST Gym Club (not real)');
  });

  it('does not store a credential that expired while the sheet was open', async () => {
    const tree = await open('gym-membership-none');
    jest.useFakeTimers({...ONLY_DATE, now: new Date('2028-01-01T00:00:00Z')});
    try {
      await act(async () => {
        find(tree, 'receive-accept').props.onPress();
      });
    } finally {
      jest.useRealTimers();
    }
    expect(mockSave).not.toHaveBeenCalled();
    expect(find(tree, 'receive-refusal')).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).toContain('This credential has expired.');
  });

  it('does not store a credential when the request expired while the sheet was open', async () => {
    const BN = require('bn.js');
    const {AuthenticationRequestDetails, AuthenticationRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
    const f = require('./fixtures/gym-membership-none.json');
    const request = GenericRequest.fromWalletDeeplinkUri(f.deeplink);
    const auth = request.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject).data;
    auth.expiryTime = new BN(Math.floor(new Date('2027-06-01T00:00:00Z').getTime() / 1000));
    auth.flags = auth.flags.or(AuthenticationRequestDetails.FLAG_HAS_EXPIRY_TIME);
    axios.get.mockResolvedValue(served(f));
    let tree;
    jest.useFakeTimers({...ONLY_DATE, now: new Date('2026-12-10T12:00:00Z')});
    try {
      await act(async () => {
        tree = create(<ReceiveCredential navigation={{goBack: jest.fn()}} route={{params: {requestHex: request.toBuffer().toString('hex')}}} />);
      });
      expect(find(tree, 'receive-accept')).toBeTruthy();
      jest.setSystemTime(new Date('2027-06-02T00:00:00Z'));
      await act(async () => {
        find(tree, 'receive-accept').props.onPress();
      });
    } finally {
      jest.useRealTimers();
    }
    expect(mockSave).not.toHaveBeenCalled();
    expect(find(tree, 'receive-refusal')).toBeTruthy();
    expect(find(tree, 'receive-accept')).toBeUndefined();
    expect(JSON.stringify(tree.toJSON())).toContain('Authentication request has expired.');
  });

  it('does not put a request on Home when its check ends after the user left the sheet', async () => {
    const {openRequests, clearRequests} = require('../credentialRequests');
    clearRequests();
    const f = require('./fixtures/gym-membership-none.json');
    let finish;
    axios.get.mockImplementation(() => new Promise(resolve => (finish = () => resolve(served(f)))));
    const listeners = {};
    const navigation = {goBack: jest.fn(), addListener: (name, fn) => ((listeners[name] = fn), () => delete listeners[name])};
    let tree;
    await act(async () => {
      tree = create(<ReceiveCredential navigation={navigation} route={{params: {requestHex: hexOf(f)}}} />);
    });
    expect(tree.root.findAll(n => n.props.testID === 'receive-accept')).toHaveLength(0);
    // X, Back or the iOS swipe down while it says "Checking"; the check ends during the closing animation.
    await act(async () => listeners.beforeRemove());
    await act(async () => finish());
    expect(openRequests().some(r => r.hex === hexOf(f))).toBe(false);
    axios.get.mockReset();
  });

  it('keeps reviewing the first request when a second one arrives', async () => {
    const gym = require('./fixtures/gym-membership-none.json');
    const pass = require('./fixtures/humanpass-none.json');
    axios.get.mockResolvedValue(served(gym));
    let tree;
    const navigation = {goBack: jest.fn()};
    await act(async () => {
      tree = create(<ReceiveCredential navigation={navigation} route={{params: {requestHex: hexOf(gym)}}} />);
    });
    axios.get.mockResolvedValue(served(pass));
    await act(async () => {
      tree.update(<ReceiveCredential navigation={navigation} route={{params: {requestHex: hexOf(pass)}}} />);
    });
    await act(async () => {
      find(tree, 'receive-accept').props.onPress();
    });
    expect(Object.values(mockSave.mock.calls[0][0])[0].name).toBe('Gym membership (test)');
  });

  it('downloads only over https, or http on testnet, and asks for no cache', async () => {
    expect(downloadAllowed('https://a.example/x', {testnet: false})).toBe(true);
    expect(downloadAllowed('http://a.example/x', {testnet: false})).toBe(false);
    expect(downloadAllowed('http://a.example/x', {testnet: true})).toBe(true);
    expect(downloadAllowed('ftp://a.example/x', {testnet: true})).toBe(false);
    // Bytes that are not UTF-8 reach the checks unchanged.
    const raw = Buffer.from([0x01, 0xff, 0xfe, 0x80, 0x00]);
    axios.get.mockResolvedValue({data: raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), request: {responseURL: 'https://a.example/x'}});
    expect((await download('https://a.example/x')).equals(raw)).toBe(true);
    const [, options] = axios.get.mock.calls[axios.get.mock.calls.length - 1];
    expect(options.responseType).toBe('arraybuffer');
    expect(options.headers['Cache-Control']).toContain('no-store');
  });

  it('refuses a download that a redirect ended on an address the first one could not use', async () => {
    const data = Buffer.from('00', 'hex');
    axios.get.mockResolvedValue({data, request: {responseURL: 'http://b.example/x'}});
    await expect(download('https://a.example/x', {testnet: false})).rejects.toMatchObject({code: 'INSECURE'});
    await expect(download('https://a.example/x', {testnet: true})).resolves.toBeTruthy();
    axios.get.mockResolvedValue({data});
    await expect(download('https://a.example/x', {testnet: true})).rejects.toMatchObject({code: 'INSECURE'});
  });
});
