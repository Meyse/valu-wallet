// A share request from credential-lab (prove-18, CREDENTIAL + FULL_DATA) against an accepted
// HumanPass: the wallet must find the stored pass and build the response from its stored bytes.
import {GenericRequest, UserDataRequestOrdinalVDXFObject} from 'verus-typescript-primitives';
import {findMatchingAttestations} from '../../../utils/deeplink/userData/matchAttestations';
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';
import {buildStoreEntry} from '../credentialStore';
import {describeCredential} from '../credentialFormat';

const passFixture = require('./fixtures/humanpass-none.json');
const askFixture = require('./fixtures/prove-18-none.json');

const storedPass = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
  return buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), now: 1});
};
const askDetail = () =>
  GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink).details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;

describe('share request matching', () => {
  it('finds the stored pass for a request whose search value is an empty Buffer', () => {
    const detail = askDetail();
    expect(Buffer.isBuffer(Object.values(detail.searchDataKey[0])[0])).toBe(true);
    const matches = findMatchingAttestations(detail.searchDataKey, null, false, storedPass());
    expect(matches).toHaveLength(1);
  });

  it('finds nothing when the search value differs from the leaf', () => {
    const detail = askDetail();
    const key = Object.keys(detail.searchDataKey[0])[0];
    const matches = findMatchingAttestations([{[key]: Buffer.from('no')}], null, false, storedPass());
    expect(matches).toHaveLength(0);
  });
});

describe('share response', () => {
  const {GenericResponse, VdxfUniValue, MMRDescriptorKey, SignatureDataKey} = require('verus-typescript-primitives');
  const {buildShareResponse, describeAsk, shareCandidates} = require('../shareResponse');
  const {listCredentials} = require('../credentialStore');

  it('picks the stored pass and sends it whole, signed by the chosen ID', () => {
    const request = GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
    const detail = askDetail();
    const store = storedPass();
    const items = listCredentials(store);
    expect(describeAsk(detail)).toMatchObject({labels: ['Over 18'], supported: true});

    const [candidate] = shareCandidates({detail, storeData: store, items, identityID: passFixture.recipient});
    expect(candidate.card.kind).toBe('pass');

    const response = buildShareResponse({
      request,
      storedHex: candidate.entry.data,
      systemID: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq',
      identityID: passFixture.recipient,
    });
    const back = new GenericResponse();
    back.fromBuffer(response.toBuffer(), 0);
    expect(back.signature.identityID.toIAddress()).toBe(passFixture.recipient);
    const sent = back.details[0].data;
    expect(sent.requestID.toIAddress()).toBe(detail.requestID.toIAddress());
    const uni = new VdxfUniValue();
    uni.fromBuffer(Buffer.from(sent.data.objectdata));
    const mmr = uni.values.find(v => v[MMRDescriptorKey.vdxfid])[MMRDescriptorKey.vdxfid];
    expect(uni.values.some(v => v[SignatureDataKey.vdxfid])).toBe(true);
    expect(Buffer.from(mmr.mmrRoot.objectdata).reverse().toString('hex')).toBe(candidate.id);
  });
});

describe('share rules after review', () => {
  const {AuthenticationRequestOrdinalVDXFObject} = require('verus-typescript-primitives');
  const {answeringIdentities, shareableBy, shareCandidates} = require('../shareResponse');
  const {listCredentials} = require('../credentialStore');
  const OTHER = 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn';
  const VRSCTEST = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';

  it('never offers a stored item under an ID it was not issued to, even without a stored recipient', () => {
    const detail = askDetail();
    const store = storedPass();
    const [key] = Object.keys(store);
    delete store[key].recipientId;
    const items = listCredentials(store);
    expect(shareCandidates({detail, storeData: store, items, identityID: OTHER})).toHaveLength(0);
    expect(shareCandidates({detail, storeData: store, items, identityID: null})).toHaveLength(0);
    expect(shareCandidates({detail, storeData: store, items, identityID: passFixture.recipient})).toHaveLength(1);
  });

  it('filters stored items by the requested issuer, not the answering ID', () => {
    const detail = askDetail();
    const store = storedPass();
    const items = listCredentials(store);
    const issuer = items[0].signatureData.identityID;
    const withIssuer = id => Object.assign(Object.create(Object.getPrototypeOf(detail)), detail, {hasSigner: () => true, signer: {toIAddress: () => id}});
    expect(shareCandidates({detail: withIssuer(issuer), storeData: store, items, identityID: passFixture.recipient})).toHaveLength(1);
    expect(issuer).not.toBe('i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC');
    expect(shareCandidates({detail: withIssuer('i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC'), storeData: store, items, identityID: passFixture.recipient})).toHaveLength(0);
  });

  it("takes the answering IDs from the request's recipient constraints", async () => {
    const request = GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
    const ids = [
      {iAddress: passFixture.recipient, name: 'Alice@', chainId: 'VRSCTEST'},
      {iAddress: OTHER, name: 'Bob@', chainId: 'VRSCTEST'},
    ];
    const run = () => answeringIdentities({request, ids, systemOf: () => VRSCTEST, parentOf: async () => VRSCTEST});
    expect((await run()).map(i => i.name)).toEqual(['Alice@', 'Bob@']);
    // The credential-lab offer requires one ID; the same Authentication detail on the share request.
    const offer = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
    request.details = [...request.details, offer.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject)];
    expect((await run()).map(i => i.iAddress)).toEqual(['iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg']);
  });

  it('does not share an item that has expired by the time of Send', () => {
    const [item] = listCredentials(storedPass());
    expect(shareableBy(item, passFixture.recipient, new Date('2026-12-10T12:00:00Z'))).toBe(true);
    expect(shareableBy(item, passFixture.recipient, new Date('2028-01-01T00:00:00Z'))).toBe(false);
  });
});
