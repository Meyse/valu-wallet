// The identity credential of the identity check (Max, 2026-12-17): the full "Valu Proof of
// Personhood" next to the HumanPass. The credential here is built like the server's: flat text
// leaves with the Sumsub applicant's data (name, recipient, names, date of birth, sex, nationality,
// document, email, phone, home address, account id, account dates, the check's answer, over 21).
import * as crypto from 'crypto';
import {
  ATTESTATION_ID,
  ATTESTATION_NAME,
  ATTESTATION_TYPE,
  BigNumber,
  DataDescriptor,
  GenericRequest,
  IDENTITY_ATTESTATION_RECIPIENT,
  IDENTITY_ATTESTOR,
  MMRDescriptor,
  MMRDescriptorKey,
  SignatureDataKey,
  VdxfUniValue,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
  VectorUint256Key,
  fromBase58Check,
} from 'verus-typescript-primitives';
import * as K from 'verus-typescript-primitives/dist/vdxf/identitydatakeys';
import {primitives} from 'verusid-ts-client';

jest.mock('../../../utils/auth/authBox', () => ({requestAttestationData: (...a) => mockStoreRead(...a)}));
const mockStoreRead = jest.fn();

const {decodeHostedPacket, hostedBytes, verifyOffer} = require('../credentialOffer');
const {buildStoreEntry, listCredentials} = require('../credentialStore');
const {describeCredential, isIdentityCredentialCard, shownName, shownValue, checkLeafShown} = require('../credentialFormat');
const {sharedFields, shareCandidates} = require('../shareResponse');
const {cardFieldGroups, firstPageFields} = require('../shareFields');
const {rowStatus} = require('../credentialSections');
const {hasIdentityCredential, hasHumanPass, isProofEntry} = require('../proofOfPersonhoodStatus');
const {clearRequests, closeRequest, openRequests, orderedRequests} = require('../credentialRequests');
const {requestRowFor} = require('../HomeRequests');
const {OFFER, fetchOffer, offerHumanPass, offerIdentityCredential, resetHumanPassMemory} = require('../humanPassOffer');

const ISSUER = 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn';
const HOLDER = 'i9yEitSmjtq13ESeuqaP4KeS4kMNHkUjcc';
const labPass = require('./fixtures/humanpass-none.json');
const labPassport = require('./fixtures/uk-passport-none.json');
const labAsk = require('./fixtures/first-last-name-attestation-partial.json');

const LEAVES = [
  [ATTESTATION_NAME.vdxfid, 'Valu Proof of Personhood'],
  // The offer check needs these (credentialOffer.js REQUIRED_LABELS); the server's must carry them.
  [ATTESTATION_TYPE.vdxfid, 'credential/identity'],
  [ATTESTATION_ID.vdxfid, '6761f0c2a9b1e3d4c5f60799'],
  [IDENTITY_ATTESTOR.vdxfid, ISSUER],
  [IDENTITY_ATTESTATION_RECIPIENT.vdxfid, HOLDER],
  [K.IDENTITY_FIRSTNAME.vdxfid, 'Hanna'],
  [K.IDENTITY_LASTNAME.vdxfid, 'Pass'],
  [K.IDENTITY_DATEOFBIRTH.vdxfid, '1990-04-12'],
  [K.IDENTITY_GENDER.vdxfid, 'F'],
  [K.IDENTITY_NATIONALITY.vdxfid, 'DEU'],
  [K.IDENTITY_IDNUMBER_VALUE.vdxfid, 'C01X00T47'],
  [K.IDENTITY_IDNUMBER_TYPE.vdxfid, 'PASSPORT'],
  [K.IDENTITY_EMAIL.vdxfid, 'hanna@example.com'],
  [K.IDENTITY_PHONENUMBER.vdxfid, '+49301234567'],
  [K.IDENTITY_HOMEADDRESS_STREET1.vdxfid, '1 Test Street'],
  [K.IDENTITY_HOMEADDRESS_CITY.vdxfid, 'Berlin'],
  [K.IDENTITY_HOMEADDRESS_REGION.vdxfid, 'Berlin'],
  [K.IDENTITY_HOMEADDRESS_POSTCODE.vdxfid, '10115'],
  [K.IDENTITY_HOMEADDRESS_COUNTRY.vdxfid, 'DEU'],
  [K.IDENTITY_ACCOUNT_ID.vdxfid, '6761f0c2a9b1e3d4c5f60718'],
  [K.IDENTITY_ACCOUNT_CREATEDAT.vdxfid, '2026-12-16T13:23:00.000Z'],
  [K.IDENTITY_ACCOUNT_COMPLETEDAT.vdxfid, '2026-12-17T01:40:00.000Z'],
  [K.IDENTITY_VERIFICATION_STATUS.vdxfid, 'GREEN'],
  [K.IDENTITY_OVER21.vdxfid, 'true'],
];

const hashVector = hashes => {
  const body = Buffer.concat([Buffer.from([hashes.length]), ...hashes]);
  const size = body.length < 253 ? Buffer.from([body.length]) : Buffer.from([0xfd, body.length & 0xff, body.length >> 8]);
  return Buffer.concat([fromBase58Check(VectorUint256Key.vdxfid).hash, Buffer.from([1]), size, body]);
};
function serverCredential() {
  const leaves = LEAVES.map(
    ([label, value], i) =>
      new DataDescriptor({version: 1, label, mimeType: 'text/plain', objectdata: Buffer.from(value), salt: crypto.createHash('sha256').update(`salt-${i}`).digest()}),
  );
  const hashes = leaves.map(d => crypto.createHash('sha256').update(Buffer.concat([Buffer.from(d.objectdata), Buffer.from(d.salt)])).digest());
  const range = new primitives.MerkleMountainRange();
  hashes.forEach(h => range.add(new primitives.MMRNode(h)));
  const root = Buffer.from(new primitives.MerkleMountainView(range).getRoot());
  const lab = decodeHostedPacket(hostedBytes(labPass.dataHex));
  const mmrDescriptor = new MMRDescriptor({
    version: lab.mmrDescriptor.version,
    objectHashType: lab.mmrDescriptor.objectHashType,
    mmrHashType: lab.mmrDescriptor.mmrHashType,
    mmrRoot: new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, objectdata: root}),
    mmrHashes: new DataDescriptor({version: DataDescriptor.DEFAULT_VERSION, objectdata: hashVector(hashes)}),
    dataDescriptors: leaves,
  });
  const signatureData = lab.signatureData;
  signatureData.signatureHash = root;
  signatureData.identityID = ISSUER;
  return {mmrDescriptor, signatureData};
}
const storedCredential = () => {
  const {mmrDescriptor, signatureData} = serverCredential();
  const card = {...describeCredential(mmrDescriptor), issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}};
  return buildStoreEntry({mmrDescriptor, signatureData, card, recipientId: HOLDER, now: 3});
};
const storedPassport = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(labPassport.dataHex));
  return buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: HOLDER, now: 1});
};
const RAW_KEY = /\bi[1-9A-HJ-NP-Za-km-z]{33}\b/;

describe('the identity credential as the wallet shows it', () => {
  const [stored] = listCredentials(storedCredential());

  it('passes the full offer check (hash, MMR, issuer signature, recipient) as a credential, not a pass', async () => {
    const {mmrDescriptor, signatureData} = serverCredential();
    const bytes = new DataDescriptor({
      version: DataDescriptor.DEFAULT_VERSION,
      objectdata: new VdxfUniValue({values: [{[MMRDescriptorKey.vdxfid]: mmrDescriptor}, {[SignatureDataKey.vdxfid]: signatureData}]}).toBuffer(),
    }).toBuffer();
    const offer = {dataHash: crypto.createHash('sha256').update(bytes).digest(), isTestnet: true, systemID: 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', requiredRecipient: HOLDER, packet: null};
    const verifyIssuer = async () => ({signed: true, issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}});
    const result = await verifyOffer({offer, bytes, verifyIssuer, ownIdentityIds: [HOLDER], accountIsTestnet: true});
    expect(result.problem).toBeNull();
    expect(result.card).toMatchObject({kind: 'credential', name: 'Valu Proof of Personhood'});
    expect(isIdentityCredentialCard(result.card)).toBe(true);
    // A pass of that name is not the identity credential.
    expect(isIdentityCredentialCard({...result.card, kind: 'pass'})).toBe(false);
  });

  it('is named "Identity credential" on screen; the signed name stays in the data and the store', () => {
    expect(stored.verified).toBe(true);
    expect(stored.card.name).toBe('Valu Proof of Personhood');
    expect(shownName(stored.card)).toBe('Identity credential');
    expect(rowStatus(stored).label).toBe('Identity credential');
    expect(Object.values(storedCredential())[0].name).toBe('Valu Proof of Personhood');
    // Any other card keeps its own name.
    expect(shownName({name: 'HumanPass', type: 'pass/humanpass'})).toBe('HumanPass');
  });

  it('labels every leaf in plain words: no raw key, no raw code; the check leaves in plain words', () => {
    const shown = stored.card.fields.map(f => `${f.label}: ${shownValue(f.value, f.key)}`);
    expect(shown.join('\n')).not.toMatch(RAW_KEY);
    expect(shown.join('\n')).not.toMatch(/GREEN|PASSPORT|Createdat|Completedat|Status:|Value:|Type:|Id:/);
    expect(shown).toEqual(
      expect.arrayContaining([
        'First name: Hanna',
        'Sex: Female',
        'Nationality: Germany',
        'Country: Germany',
        'Document number: C01X00T47',
        'Document type: Passport',
        'Valu account: 6761f0c2a9b1e3d4c5f60718',
        'Account created: 16 Dec 2026',
        'Checked on: 17 Dec 2026',
        'Identity check: Verified',
        'Age: 21+',
      ]),
    );
    // Another answer than GREEN never shows as its code.
    expect(shownValue('RED', K.IDENTITY_VERIFICATION_STATUS.vdxfid)).toBe('Not verified');
    // The share list shows the word with the exact value under it.
    expect(checkLeafShown('GREEN', K.IDENTITY_VERIFICATION_STATUS.vdxfid)).toBe('Verified');
    expect(checkLeafShown('Hanna', K.IDENTITY_FIRSTNAME.vdxfid)).toBeNull();
  });

  it('opens with its fields grouped: personal data, document, the technical leaves last', () => {
    const groups = cardFieldGroups(stored.card.fields);
    expect(groups.map(g => g.title)).toEqual(['Personal data', 'Document', 'Technical data']);
    expect(groups[2].fields.map(f => f.label)).toEqual(['Valu account', 'Account created', 'Checked on', 'Identity check']);
    expect(groups[0].fields.map(f => f.label)).toEqual(expect.arrayContaining(['First name', 'Last name', 'Date of birth', 'Email', 'City']));
    // A card with one group shows no headings (as before).
    expect(cardFieldGroups(stored.card.fields.slice(2, 4)).map(g => g.title)).toEqual([null]);
  });
});

describe('a share request for names or the date of birth', () => {
  const askFor = keys => {
    const request = GenericRequest.fromWalletDeeplinkUri(labAsk.deeplink);
    const lab = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    const data = new UserDataRequestDetails({
      flags: new BigNumber(0),
      requestType: UserDataRequestDetails.ATTESTATION,
      dataType: UserDataRequestDetails.PARTIAL_DATA,
      requestID: lab.requestID,
      searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.alloc(0)}],
      requestedKeys: keys,
    });
    return data;
  };
  const store = () => ({...storedCredential()});

  it.each([
    [[K.IDENTITY_FIRSTNAME.vdxfid, K.IDENTITY_LASTNAME.vdxfid], ['First name: Hanna', 'Last name: Pass']],
    [[K.IDENTITY_DATEOFBIRTH.vdxfid], ['Date of birth: 1990-04-12']],
  ])('matches the identity credential and shows the values that leave (%#)', (keys, expected) => {
    const s = store();
    const detail = askFor(keys);
    const found = shareCandidates({detail, storeData: s, items: listCredentials(s), identityID: HOLDER});
    expect(found.map(c => shownName(c.card))).toEqual(['Identity credential']);
    const sent = sharedFields(detail, found[0].entry.data);
    expect(sent.map(f => `${f.label}: ${f.value}`)).toEqual(expected);
    // The first page lists each of them with its value.
    expect(firstPageFields(sent, found[0].card).map(f => f.value)).toEqual(expected.map(e => e.split(': ')[1]));
  });
});

describe('two offers per profile', () => {
  let state;
  const getState = () => state;
  const pass = {kind: 'pass', name: 'HumanPass', type: 'pass/humanpass', issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}};
  const credential = {...describeCredential(serverCredential().mmrDescriptor), issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}};
  let valu;
  let check;
  const deps = () => ({valu, check, linkedIds: async () => [HOLDER], hasStored: async () => false, dev: false, now: () => 1000000});
  beforeEach(() => {
    resetHumanPassMemory();
    clearRequests();
    state = {authentication: {signedIn: true, sessionEpoch: 1, activeAccount: {accountHash: 'acc1', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
    // The HumanPass and the identity credential replies are two offers (two hexes).
    valu = {getValuAttestationStatus: jest.fn(async body => ({data: body ? labPass.deeplink : labPassport.deeplink}))};
    check = jest.fn(async ({hex}) => {
      const isPass = hex === fetchedHex.pass;
      return {phase: 'ready', result: {card: isPass ? pass : credential, signatureData: {}}};
    });
  });
  const fetchedHex = {};
  beforeAll(async () => {
    const fetchWith = deeplink => fetchOffer(OFFER.humanPass, {scope: {}, guard: () => {}}, {getValuAttestationStatus: async () => ({data: deeplink})});
    fetchedHex.pass = await fetchWith(labPass.deeplink);
  });

  it('asks for the HumanPass with {credential: "humanpass"} and the identity credential with no credential field', async () => {
    const post = jest.fn(async () => ({data: labPass.deeplink}));
    await fetchOffer(OFFER.humanPass, {scope: {}, guard: () => {}}, {getValuAttestationStatus: post});
    await fetchOffer(OFFER.identity, {scope: {}, guard: () => {}}, {getValuAttestationStatus: post});
    expect(post.mock.calls[0][0]).toEqual({credential: 'humanpass'});
    expect(post.mock.calls[1][0]).toBeUndefined();
  });

  it('the HumanPass first, then the identity credential; one fetch each; Home lists the HumanPass row first', async () => {
    // Nothing for the identity credential before the HumanPass offer is there.
    expect(await offerIdentityCredential({getState}, deps())).toBe('later');
    expect(valu.getValuAttestationStatus).not.toHaveBeenCalled();
    expect(await offerHumanPass({getState}, deps())).toBe('shown');
    expect(await offerIdentityCredential({getState}, deps())).toBe('shown');
    expect(valu.getValuAttestationStatus.mock.calls.map(c => c[0])).toEqual([{credential: 'humanpass'}, undefined]);
    // Both rows open: no new fetch.
    expect(await offerHumanPass({getState}, deps())).toBe('open');
    expect(await offerIdentityCredential({getState}, deps())).toBe('open');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
    const rows = orderedRequests(openRequests()).map(r => requestRowFor(r, r.receivedAt));
    expect(rows.map(r => [r.title, r.tag, r.line])).toEqual([
      ['HumanPass', 'Pass', 'ValuAttestation@ · Just now'],
      ['Identity credential', 'Credential', 'ValuAttestation@ · Just now'],
    ]);
    // Dismissed: back at a later Home visit, checked again, no new record.
    closeRequest(openRequests().find(r => r.identityCredentialOf === 'acc1').hex);
    expect(await offerIdentityCredential({getState}, deps())).toBe('shown');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it('a stored HumanPass lets the identity credential come without a HumanPass offer; accepted first, the kept HumanPass still shows', async () => {
    expect(await offerIdentityCredential({getState, hasPass: true}, deps())).toBe('shown');
    expect(valu.getValuAttestationStatus.mock.calls.map(c => c[0])).toEqual([undefined]);
    clearRequests();
    resetHumanPassMemory();
    // HumanPass fetched, identity credential accepted (state DONE): the kept HumanPass only.
    await offerHumanPass({getState}, deps());
    closeRequest(openRequests()[0].hex);
    expect(await offerHumanPass({getState, keptOnly: true}, deps())).toBe('shown');
    resetHumanPassMemory();
    clearRequests();
    expect(await offerHumanPass({getState, keptOnly: true}, deps())).toBe('none');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it('waits while the HumanPass offer is not checked; sends nothing when the store already holds the item', async () => {
    check.mockResolvedValueOnce({phase: 'refused', problem: 'download'});
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    expect(await offerIdentityCredential({getState}, deps())).toBe('later');
    resetHumanPassMemory();
    // An entry the card list cannot read (an old UI proof) still counts: no new record.
    expect(await offerIdentityCredential({getState, hasPass: true}, {...deps(), hasStored: async () => true})).toBe('none');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
  });

  it('a HumanPass offer reply that is not the identity credential is refused as the identity credential', async () => {
    valu.getValuAttestationStatus.mockImplementation(async () => ({data: labPass.deeplink}));
    check.mockImplementation(async () => ({phase: 'ready', result: {card: pass, signatureData: {}}}));
    await offerHumanPass({getState}, deps());
    expect(await offerIdentityCredential({getState}, deps())).toBe('failed');
    expect(openRequests().filter(r => r.identityCredentialOf)).toEqual([]);
  });

  it('a stored "Valu Proof of Personhood" (old UI too): no fetch, and the identity check is done', async () => {
    expect(await offerIdentityCredential({getState, hasCredential: true, hasPass: true}, deps())).toBe('none');
    expect(valu.getValuAttestationStatus).not.toHaveBeenCalled();
    const old = {proof: {name: 'Valu Proof of Personhood', data: 'not-a-packet'}};
    mockStoreRead.mockResolvedValue(old);
    expect(await hasIdentityCredential()).toBe(true);
    expect(await hasHumanPass()).toBe(false);
    expect(isProofEntry(old.proof)).toBe(true);
    mockStoreRead.mockResolvedValue(storedPassport());
    expect(await hasIdentityCredential()).toBe(false);
  });
});
