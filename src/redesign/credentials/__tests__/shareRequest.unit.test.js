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
    expect((await run()).ids.map(i => i.name)).toEqual(['Alice@', 'Bob@']);
    // The credential-lab offer requires one ID; the same Authentication detail on the share request.
    const offer = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
    request.details = [...request.details, offer.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject)];
    expect((await run()).ids.map(i => i.iAddress)).toEqual(['iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg']);
  });

  it('keeps an ID whose parent lookup failed as unchecked, not dropped', async () => {
    const request = GenericRequest.fromWalletDeeplinkUri(askFixture.deeplink);
    const {getAppEncryptionIdentityConstraints} = require('../../../utils/deeplink/validator/appEncryptionIdentityConstraints');
    expect(getAppEncryptionIdentityConstraints(request).parentIDs.size).toBe(0);
    // A request that names a required parent: the parent of each ID is looked up.
    const {RecipientConstraint} = require('verus-typescript-primitives');
    const offer = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/gym-membership-none.json').deeplink);
    const authDetail = offer.details.find(d => d instanceof AuthenticationRequestOrdinalVDXFObject);
    authDetail.data.recipientConstraints = [RecipientConstraint.requiredParentFromAddress(VRSCTEST)];
    request.details = [...request.details, authDetail];
    expect(getAppEncryptionIdentityConstraints(request).parentIDs.size).toBe(1);
    const ids = [
      {iAddress: passFixture.recipient, name: 'Alice@', chainId: 'VRSCTEST'},
      {iAddress: OTHER, name: 'Bob@', chainId: 'VRSCTEST'},
    ];
    const parentOf = async (systemID, iAddress) => {
      if (iAddress === OTHER) throw new Error('network');
      return VRSCTEST;
    };
    const result = await answeringIdentities({request, ids, systemOf: () => VRSCTEST, parentOf});
    expect(result.ids.map(i => i.name)).toEqual(['Alice@']);
    expect(result.unchecked.map(i => i.name)).toEqual(['Bob@']);
  });

  it('does not share an item that has expired by the time of Send', () => {
    const [item] = listCredentials(storedPass());
    expect(shareableBy(item, passFixture.recipient, new Date('2026-12-10T12:00:00Z'))).toBe(true);
    expect(shareableBy(item, passFixture.recipient, new Date('2028-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('share review and label checks (second review)', () => {
  const {DataDescriptor} = require('verus-typescript-primitives');
  const {everyLeaf, fieldLabel} = require('../credentialFormat');
  const {describeAsk} = require('../shareResponse');
  const passMmr = () => decodeHostedPacket(hostedBytes(passFixture.dataHex)).mmrDescriptor;

  it('lists an unlabeled descriptor as a row and counts every descriptor that is sent', () => {
    const mmr = passMmr();
    const unlabeled = new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, objectdata: Buffer.from('secret', 'utf8')});
    const image = new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, mimeType: 'image/png', objectdata: Buffer.from([1, 2, 3])});
    mmr.dataDescriptors = [...mmr.dataDescriptors, unlabeled, image];
    const rows = everyLeaf(mmr);
    expect(rows).toHaveLength(mmr.dataDescriptors.length);
    const unnamed = rows.filter(r => r.label === 'Unnamed data');
    expect(unnamed.map(r => r.value)).toEqual(['Data, 6 bytes', 'image/png, 3 bytes']);
  });

  it('shows the bytes of a labeled field whose value is a structured object, not 0 bytes', () => {
    const {DataDescriptorKey} = require('verus-typescript-primitives');
    const {DataStringKey} = require('verus-typescript-primitives/dist/vdxf/vdxfdatakeys');
    const mmr = passMmr();
    const inner = {version: 1, label: 'iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR', objectdata: {[DataStringKey.vdxfid]: 'hello'}};
    const structured = DataDescriptor.fromJson({version: 1, objectdata: {[DataDescriptorKey.vdxfid]: inner}});
    mmr.dataDescriptors = [...mmr.dataDescriptors, structured];
    const row = everyLeaf(mmr).pop();
    expect(row.label).toBe('Membership number');
    expect(row.bytes).toEqual(structured.objectdata);
    expect(row.value).toBe(`Data (${structured.objectdata.length} bytes)`);
  });

  it('gives a string label for a field named after an inherited key', () => {
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(fieldLabel(key)).toBe(key);
    }
    const mmr = passMmr();
    mmr.dataDescriptors = [{label: '__proto__', objectdata: {message: 'x'}}, {label: 'constructor', objectdata: {message: 'y'}}];
    expect(everyLeaf(mmr).every(r => typeof r.label === 'string' && typeof r.value === 'string')).toBe(true);
    const card = describeCredential(mmr);
    expect(card.fields.map(f => f.label)).toEqual(['__proto__', 'constructor']);
    const ask = describeAsk({searchDataKey: [JSON.parse('{"__proto__": ""}')]});
    expect(ask.labels).toEqual(['__proto__']);
  });
});

describe('stored items and recipients (second review)', () => {
  const {DataDescriptor} = require('verus-typescript-primitives');
  const {listCredentials} = require('../credentialStore');
  const {shareableBy, shareCandidates, recipientNameKey, recipientNamesToResolve} = require('../shareResponse');
  const ALICE = passFixture.recipient;
  const OTHER = 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn';
  const NOW = new Date('2026-12-10T12:00:00Z');

  it('shows a stored item with a data field that has no MMR hash as not verified and does not share it', () => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passFixture.dataHex));
    const good = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: ALICE, now: 1});
    expect(listCredentials(good, NOW)[0].verified).toBe(true);
    const extra = new DataDescriptor();
    extra.fromBuffer(mmrDescriptor.dataDescriptors[mmrDescriptor.dataDescriptors.length - 1].toBuffer());
    mmrDescriptor.dataDescriptors.push(extra);
    const bad = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: ALICE, now: 1});
    const items = listCredentials(bad, NOW);
    expect(items).toHaveLength(1);
    expect(items[0].verified).toBe(false);
    expect(shareableBy(items[0], ALICE, NOW)).toBe(false);
    expect(shareCandidates({detail: askDetail(), storeData: bad, items, identityID: ALICE, now: NOW})).toHaveLength(0);
  });

  it('does not share an item whose stored recipient differs from the recipient in the data', () => {
    const [item] = listCredentials(storedPass(), NOW);
    expect(item.card.recipient).toBe(ALICE);
    const other = {...item, entry: {...item.entry, recipientId: OTHER}};
    expect(shareableBy(other, OTHER, NOW)).toBe(false);
    expect(shareableBy(other, ALICE, NOW)).toBe(false);
    expect(shareableBy({...item, entry: {...item.entry, recipientId: ALICE}}, ALICE, NOW)).toBe(true);
  });

  it('resolves a recipient written as a friendly name before it compares', () => {
    const [item] = listCredentials(storedPass(), NOW);
    const legacy = {...item, entry: {...item.entry, recipientId: null}, card: {...item.card, recipient: 'alice@'}};
    const key = recipientNameKey(item.signatureData.systemID, 'alice@');
    expect(recipientNamesToResolve([legacy])).toEqual([{name: 'alice@', systemID: item.signatureData.systemID, key}]);
    expect(shareableBy(legacy, ALICE, NOW)).toBe(false);
    expect(shareableBy(legacy, ALICE, NOW, {[key]: ALICE})).toBe(true);
    expect(shareableBy(legacy, OTHER, NOW, {[key]: ALICE})).toBe(false);
    // A stored i-address and a name that resolves to another ID: not offered.
    expect(shareableBy({...legacy, entry: {...legacy.entry, recipientId: ALICE}}, ALICE, NOW, {[key]: OTHER})).toBe(false);
  });

  it('resolves a recipient name on the chain of each item and never uses a result of another chain', () => {
    const [item] = listCredentials(storedPass(), NOW);
    const CHAIN_A = item.signatureData.systemID;
    const CHAIN_B = 'i5w5MuNik5NtLcYmNzcvaoixooEebB6MGV';
    const onA = {...item, entry: {...item.entry, recipientId: null}, card: {...item.card, recipient: 'alice@'}};
    const onB = {...onA, id: 'chain-b', signatureData: {...item.signatureData, systemID: CHAIN_B}};
    // Two lookups: the same name on two chains.
    expect(recipientNamesToResolve([onA, onB]).map(r => r.systemID)).toEqual([CHAIN_A, CHAIN_B]);
    // Only chain A's lookup gave a result: the item of chain B is not offered under chain A's Alice.
    const names = {[recipientNameKey(CHAIN_A, 'alice@')]: ALICE};
    expect(shareableBy(onA, ALICE, NOW, names)).toBe(true);
    expect(shareableBy(onB, ALICE, NOW, names)).toBe(false);
    // Chain B's own result counts for chain B only.
    const both = {...names, [recipientNameKey(CHAIN_B, 'alice@')]: OTHER};
    expect(shareableBy(onB, OTHER, NOW, both)).toBe(true);
    expect(shareableBy(onB, ALICE, NOW, both)).toBe(false);
  });

  it('reads a present expiry leaf with binary data as not valid, not as "no expiry"', () => {
    const {DERIVED_KEYS} = require('../credentialFormat');
    const mmr = decodeHostedPacket(hostedBytes(passFixture.dataHex)).mmrDescriptor;
    const leaves = mmr.dataDescriptors.filter(d => !JSON.stringify(d.toJson()).includes(DERIVED_KEYS.expiryDate));
    const binary = describeCredential({...mmr, dataDescriptors: [...leaves, {label: DERIVED_KEYS.expiryDate, objectdata: '0102'}]});
    expect(binary.expiryUnreadable).toBe(true);
    expect(describeCredential({...mmr, dataDescriptors: leaves}).expiryUnreadable).toBe(false);
  });
});

describe('could not check, or checked and refused', () => {
  const {isNetworkFailure} = require('../credentialRequests');
  it('counts a failure of the connection or the server as "could not check"', () => {
    expect(isNetworkFailure(Object.assign(new Error('Request failed with status code 503'), {isAxiosError: true, response: {status: 503}}))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('x'), {response: {status: 429}}))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('Network Error'), {isAxiosError: true}))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('timeout of 30000ms exceeded'), {code: 'ECONNABORTED'}))).toBe(true);
    expect(isNetworkFailure(Object.assign(new Error('x'), {code: 'ECONNRESET'}))).toBe(true);
  });
  it('counts a refusal of the request as "checked and refused"', () => {
    expect(isNetworkFailure(new Error('Failed to verify request signature'))).toBe(false);
    expect(isNetworkFailure(new Error('Authentication request has expired.'))).toBe(false);
    expect(isNetworkFailure(Object.assign(new Error('Request failed with status code 404'), {isAxiosError: true, response: {status: 404}}))).toBe(false);
    expect(isNetworkFailure(undefined)).toBe(false);
  });
});
