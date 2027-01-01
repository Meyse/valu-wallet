// Partial sharing (contract: partial-sharing-contract.md). Fixtures from credential-lab: a UK passport
// (test) issued by iLDXrg… to i9yEit…, and the lab's "first-last-name" ATTESTATION + PARTIAL_DATA
// request. Expected values come from the lab's passport template (first name "Alex", last name
// "Sample", passport number "000000001", date of birth "1990-04-12", place of birth "Testford").
// Home draws its sheet with native parts.
jest.mock('../../components/Sheet', () => () => null);
import * as crypto from 'crypto';
import {
  ATTESTATION_NAME,
  BigNumber,
  GenericRequest,
  GenericResponse,
  MMRDescriptorKey,
  SignatureDataKey,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
  VectorUint256Key,
} from 'verus-typescript-primitives';
import {IDENTITY_FIRSTNAME, IDENTITY_LASTNAME, IDENTITY_PASSPORT_IDNUMBER} from 'verus-typescript-primitives/dist/vdxf/identitydatakeys';
import {primitives} from 'verusid-ts-client';
import {findMatchingAttestations, searchValueMatches} from '../../../utils/deeplink/userData/matchAttestations';
import {validateUserDataRequestVDXFObject} from '../../../utils/deeplink/validator/userDataRequestValidator';
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';
import {buildStoreEntry, listCredentials} from '../credentialStore';
import {describeCredential, RECIPIENT_KEY} from '../credentialFormat';
import {buildShareResponse, describeAsk, sentLeavesCarrySalts, sharedFields, sharedMmrDescriptor, shareCandidates} from '../shareResponse';

const passport = require('./fixtures/uk-passport-none.json');
const partialAsk = require('./fixtures/first-last-name-attestation-partial.json');

const ISSUER = 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn';
const HOLDER = 'i9yEitSmjtq13ESeuqaP4KeS4kMNHkUjcc';
const OTHER = 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg';
const TESTNET = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const NOW = new Date('2026-12-11T12:00:00Z');
const TITLE = 'UK passport (test)';

const store = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
  return buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: HOLDER, now: 1});
};
const labRequest = () => GenericRequest.fromWalletDeeplinkUri(partialAsk.deeplink);
const detailOf = request => request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;

// A request like the lab's, with other User Data fields.
const requestWith = fields => {
  const request = labRequest();
  const lab = detailOf(request);
  const data = new UserDataRequestDetails({
    flags: new BigNumber(0),
    requestType: UserDataRequestDetails.ATTESTATION,
    dataType: UserDataRequestDetails.PARTIAL_DATA,
    requestID: lab.requestID,
    searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.alloc(0)}],
    requestedKeys: [IDENTITY_FIRSTNAME.vdxfid],
    ...fields,
  });
  request.details = [new UserDataRequestOrdinalVDXFObject({data})];
  return request;
};

const candidates = detail => {
  const s = store();
  return shareCandidates({detail, storeData: s, items: listCredentials(s, NOW), identityID: HOLDER, now: NOW});
};

// The verifier's checks from the contract (section 4), written apart from the wallet code.
const decodeShared = response => {
  const back = new GenericResponse();
  back.fromBuffer(response.toBuffer(), 0);
  const uni = new VdxfUniValue();
  uni.fromBuffer(Buffer.from(back.details[0].data.data.objectdata));
  return {
    back,
    mmr: uni.values.find(v => v[MMRDescriptorKey.vdxfid])[MMRDescriptorKey.vdxfid],
    signature: uni.values.find(v => v[SignatureDataKey.vdxfid])[SignatureDataKey.vdxfid],
  };
};
const leafHashes = mmr => {
  const vec = new primitives.VDXFData();
  vec.fromBuffer(Buffer.from(mmr.mmrHashes.objectdata));
  expect(vec.vdxfkey).toBe(VectorUint256Key.vdxfid);
  const data = Buffer.from(vec.data);
  return Array.from({length: data[0]}, (_, i) => data.subarray(1 + 32 * i, 33 + 32 * i).toString('hex'));
};
const rootOf = hashes => {
  const range = new primitives.MerkleMountainRange();
  hashes.forEach(h => range.add(new primitives.MMRNode(Buffer.from(h, 'hex'))));
  return Buffer.from(new primitives.MerkleMountainView(range).getRoot()).toString('hex');
};
const leafHash = d => crypto.createHash('sha256').update(Buffer.concat([Buffer.from(d.objectdata), Buffer.from(d.salt ?? [])])).digest('hex');
const leafOf = d => {
  const nested = d.toJson().objectdata?.['i4GC1YGEVD21afWudGoFJVdnfjJ5XWnCQv'];
  return {key: nested.label, text: nested.objectdata?.message};
};

describe('partial share request validation', () => {
  const validate = request => validateUserDataRequestVDXFObject(request, 0);

  it("accepts the lab's ATTESTATION + PARTIAL_DATA request", () => {
    expect(() => validate(labRequest())).not.toThrow();
  });

  it('refuses CLAIM requests and COLLECTION requests', () => {
    expect(() => validate(requestWith({requestType: UserDataRequestDetails.CLAIM}))).toThrow('Only credential user data requests');
    expect(() => validate(requestWith({dataType: UserDataRequestDetails.COLLECTION}))).toThrow('Only full or partial');
  });

  it('refuses a partial request without fields, with a field twice, and a full request with fields', () => {
    expect(() => validate(requestWith({requestedKeys: []}))).toThrow('must name the fields');
    expect(() => validate(requestWith({requestedKeys: [IDENTITY_FIRSTNAME.vdxfid, IDENTITY_FIRSTNAME.vdxfid]}))).toThrow('same field twice');
    expect(() => validate(requestWith({dataType: UserDataRequestDetails.FULL_DATA}))).toThrow('must not name single fields');
    // The requested-keys flag with no keys on a full request (review finding).
    const flagOnly = requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: [], flags: UserDataRequestDetails.FLAG_HAS_REQUESTED_KEYS});
    expect(detailOf(flagOnly).hasRequestedKeys()).toBe(true);
    expect(() => validate(flagOnly)).toThrow('must not name single fields');
  });

  it('refuses an unsigned request', () => {
    const request = labRequest();
    request.isSigned = () => false;
    expect(() => validate(request)).toThrow('require a signed GenericRequest');
  });

  it('keeps the old screens to CREDENTIAL + FULL_DATA', async () => {
    const {handleUserDataRequestVDXFObject} = require('../../../utils/deeplink/handlers/userDataRequestHandler');
    await expect(handleUserDataRequestVDXFObject(labRequest(), null, 0)).rejects.toThrow('full credential requests only');
  });
});

describe('finding the credential', () => {
  it("finds the passport for the lab's partial request (every search key present)", () => {
    expect(candidates(detailOf(labRequest())).map(c => c.card.name)).toEqual([TITLE]);
  });

  it('finds it by its title as text, not by another title, and not by a hash the user cannot read', () => {
    const byTitle = value => candidates(detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: value}]})));
    expect(byTitle(Buffer.from(TITLE, 'utf8'))).toHaveLength(1);
    expect(byTitle(Buffer.from('Proof of personhood', 'utf8'))).toHaveLength(0);
    expect(byTitle(crypto.createHash('sha256').update(TITLE, 'utf8').digest())).toHaveLength(0);
  });

  it('needs every search entry to match, not only the first', () => {
    const detail = detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.alloc(0)}, {[ATTESTATION_NAME.vdxfid]: Buffer.from('Proof of personhood')}]}));
    expect(findMatchingAttestations(detail.searchDataKey, null, false, store())).toHaveLength(0);
  });

  it('limits the match to the requested issuer', () => {
    const {CompactIAddressObject} = require('verus-typescript-primitives');
    const signer = id => CompactIAddressObject.fromAddress(id, 'VRSCTEST');
    expect(candidates(detailOf(requestWith({signer: signer(ISSUER)})))).toHaveLength(1);
    expect(candidates(detailOf(requestWith({signer: signer(OTHER)})))).toHaveLength(0);
  });

  it('does not offer a credential that lacks an asked field', () => {
    const detail = detailOf(requestWith({requestedKeys: [IDENTITY_FIRSTNAME.vdxfid, OTHER]}));
    expect(candidates(detail)).toHaveLength(0);
  });

  it('compares a binary search value with the leaf text', () => {
    expect(searchValueMatches(Buffer.from('Alex'), 'Alex')).toBe(true);
    expect(searchValueMatches(Buffer.from('Alex'), 'Alexa')).toBe(false);
    expect(searchValueMatches(Buffer.alloc(0), 'Alex')).toBe(true);
  });
});

describe('the partial response', () => {
  const build = request => {
    const [candidate] = candidates(detailOf(request));
    return {candidate, response: buildShareResponse({request, storedHex: candidate.entry.data, systemID: TESTNET, identityID: HOLDER})};
  };

  it('holds only the asked fields, and the verifier can prove them', () => {
    const {candidate, response} = build(labRequest());
    const {back, mmr, signature} = decodeShared(response);
    expect(back.details[0].data.requestID.toIAddress()).toBe(detailOf(labRequest()).requestID.toIAddress());

    const shared = mmr.dataDescriptors.map(leafOf);
    expect(shared).toHaveLength(2);
    expect(shared).toEqual(
      expect.arrayContaining([
        {key: IDENTITY_FIRSTNAME.vdxfid, text: 'Alex'},
        {key: IDENTITY_LASTNAME.vdxfid, text: 'Sample'},
      ]),
    );

    // Root and issuer signature are the stored ones; the vector holds the hashes of all 20 leaves.
    const hashes = leafHashes(mmr);
    expect(hashes).toHaveLength(20);
    expect(rootOf(hashes)).toBe(Buffer.from(mmr.mmrRoot.objectdata).toString('hex'));
    expect(Buffer.from(mmr.mmrRoot.objectdata).reverse().toString('hex')).toBe(candidate.id);
    expect(signature.identityID).toBe(ISSUER);
    const indexes = mmr.dataDescriptors.map(d => hashes.indexOf(leafHash(d)));
    expect(indexes.every(i => i >= 0)).toBe(true);
    expect(new Set(indexes).size).toBe(2);
  });

  it('sends no value of a field that was not asked for', () => {
    const {response} = build(labRequest());
    const bytes = response.toBuffer();
    for (const secret of ['000000001', '1990-04-12', 'Testford', 'British citizen', TITLE, HOLDER]) {
      expect(bytes.includes(Buffer.from(secret, 'utf8'))).toBe(false);
    }
    // The passport number leaf is not there either (not as text, not as a leaf).
    expect(decodeShared(response).mmr.dataDescriptors.some(d => leafOf(d).key === IDENTITY_PASSPORT_IDNUMBER.vdxfid)).toBe(false);
  });

  it('lists in the sheet exactly the fields the response holds', () => {
    const request = labRequest();
    const {candidate, response} = build(request);
    const listed = sharedFields(detailOf(request), candidate.entry.data).map(f => [f.leafKey, f.value]);
    const sent = decodeShared(response).mmr.dataDescriptors.map(leafOf).map(l => [l.key, l.text]);
    expect(listed).toEqual(sent);
  });

  it('sends no label or other data outside the hashed bytes of the root, the hash vector and the leaves', () => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
    mmrDescriptor.mmrRoot.label = 'iDocNumberInRootLabe1';
    mmrDescriptor.mmrRoot.setFlags();
    mmrDescriptor.mmrHashes.mimeType = 'text/doc-number-in-hashes';
    mmrDescriptor.mmrHashes.setFlags();
    const shared = sharedMmrDescriptor(detailOf(labRequest()), mmrDescriptor);
    const bytes = shared.toBuffer();
    expect(bytes.includes(Buffer.from('doc-number-in-hashes'))).toBe(false);
    expect(shared.mmrRoot.label).toBeUndefined();
    expect(Buffer.from(shared.mmrRoot.objectdata).equals(Buffer.from(mmrDescriptor.mmrRoot.objectdata))).toBe(true);
    // The verifier still finds every shared leaf in the vector.
    const hashes = leafHashes(shared);
    expect(shared.dataDescriptors.every(d => hashes.includes(leafHash(d)))).toBe(true);
    expect(signatureData.identityID).toBe(ISSUER);
  });

  it('refuses a partial share when a leaf has no salt or two leaves share a salt', () => {
    const fresh = () => decodeHostedPacket(hostedBytes(passport.dataHex)).mmrDescriptor;
    const detail = detailOf(labRequest());
    const reused = fresh();
    reused.dataDescriptors[12].salt = Buffer.from(reused.dataDescriptors[10].salt);
    expect(() => sharedMmrDescriptor(detail, reused)).toThrow('cannot share single fields safely');
    const unsalted = fresh();
    unsalted.dataDescriptors[15].salt = Buffer.alloc(0);
    expect(() => sharedMmrDescriptor(detail, unsalted)).toThrow('cannot share single fields safely');
    expect(() => sharedMmrDescriptor(detail, fresh())).not.toThrow();
  });

  it('rebuilds the hash vector from its hashes and refuses one with trailing bytes', () => {
    const fresh = () => decodeHostedPacket(hostedBytes(passport.dataHex)).mmrDescriptor;
    const detail = detailOf(labRequest());
    const clean = fresh();
    // The rebuilt vector has the daemon's own bytes.
    expect(Buffer.from(sharedMmrDescriptor(detail, clean).mmrHashes.objectdata).equals(Buffer.from(clean.mmrHashes.objectdata))).toBe(true);
    const padded = fresh();
    padded.mmrHashes.objectdata = Buffer.concat([Buffer.from(padded.mmrHashes.objectdata), Buffer.from('000000001')]);
    expect(() => sharedMmrDescriptor(detail, padded)).toThrow('cannot share single fields safely');
  });

  it('refuses to split a credential whose asked leaf or issuer signature carries more than the value', () => {
    const {DataDescriptor, DataDescriptorKey} = require('verus-typescript-primitives');
    const detail = detailOf(labRequest());
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
    expect(() => sharedMmrDescriptor(detail, mmrDescriptor, signatureData)).not.toThrow();
    // A mimetype with a parameter on the first-name leaf.
    const index = mmrDescriptor.dataDescriptors.findIndex(d => leafOf(d).key === IDENTITY_FIRSTNAME.vdxfid);
    const json = mmrDescriptor.dataDescriptors[index].toJson();
    json.objectdata[DataDescriptorKey.vdxfid].mimetype = 'text/plain;doc=000000001';
    const withParameter = decodeHostedPacket(hostedBytes(passport.dataHex)).mmrDescriptor;
    withParameter.dataDescriptors[index] = DataDescriptor.fromJson(json);
    expect(() => sharedMmrDescriptor(detail, withParameter, signatureData)).toThrow('cannot share single fields safely');
    // Key names in the issuer signature.
    signatureData.vdxfKeyNames = ['000000001'];
    expect(() => sharedMmrDescriptor(detail, mmrDescriptor, signatureData)).toThrow('cannot share single fields safely');
  });

  it('refuses a search value the user cannot read, and marks a search key that is not sent', () => {
    expect(describeAsk(detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from([0, 1, 2])}]}))).supported).toBe(false);
    const ask = describeAsk(detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from(TITLE)}, {[IDENTITY_FIRSTNAME.vdxfid]: Buffer.alloc(0)}]})));
    expect(ask.supported).toBe(true);
    expect(ask.criteria).toEqual([
      {key: ATTESTATION_NAME.vdxfid, label: 'Credential name', known: true, text: TITLE, shared: false},
      {key: IDENTITY_FIRSTNAME.vdxfid, label: 'First name', known: true, text: null, shared: true},
    ]);
  });

  it('sends the recipient leaf only when the request asks for it', () => {
    const {response} = build(requestWith({requestedKeys: [IDENTITY_FIRSTNAME.vdxfid, RECIPIENT_KEY]}));
    expect(decodeShared(response).mmr.dataDescriptors.map(leafOf)).toEqual(
      expect.arrayContaining([{key: IDENTITY_FIRSTNAME.vdxfid, text: 'Alex'}, {key: RECIPIENT_KEY, text: HOLDER}]),
    );
    expect(decodeShared(response).mmr.dataDescriptors).toHaveLength(2);
  });

  it('sends the whole credential for a full data request', () => {
    const {response} = build(requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: undefined}));
    expect(decodeShared(response).mmr.dataDescriptors).toHaveLength(20);
  });

  it('describes a partial ask by its fields and by its title criterion', () => {
    const ask = describeAsk(detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from('Proof of personhood')}], requestedKeys: [IDENTITY_FIRSTNAME.vdxfid, IDENTITY_LASTNAME.vdxfid]})));
    expect(ask).toMatchObject({partial: true, supported: true, labels: ['First name', 'Last name']});
    expect(ask.criteria).toEqual([{key: ATTESTATION_NAME.vdxfid, label: 'Credential name', known: true, text: 'Proof of personhood', shared: false}]);
  });
});

describe('where the answer goes', () => {
  const {ResponseURI} = require('verus-typescript-primitives');
  const {describeDestination} = require('../shareResponse');
  const to = (uri, type = ResponseURI.TYPE_POST) => describeDestination({responseURIs: [ResponseURI.fromUriString(uri, type)]});

  it('shows the host only: no user information, path or query', () => {
    expect(to('https://bank.example@evil.example/answer?token=t1')).toEqual({kind: 'post', host: 'evil.example'});
    expect(to('https://alice:secret@example.test:8443/answer?token=t1')).toEqual({kind: 'post', host: 'example.test:8443'});
    expect(to('https://example.test/back', ResponseURI.TYPE_REDIRECT)).toEqual({kind: 'redirect', host: 'example.test'});
  });

  it('names an app callback without a host by its scheme, without path or query', () => {
    expect(to('requesterapp:answer/alice?token=t1', ResponseURI.TYPE_REDIRECT)).toEqual({kind: 'redirect', host: 'the app requesterapp'});
    expect(to('requesterapp:///answer?token=t1', ResponseURI.TYPE_REDIRECT).host).toBe('the app requesterapp');
  });
});

// A whole-credential response sends the stored descriptor unchanged: the root's label or other
// metadata leaves too, so "All fields" must list it.
describe('the whole-credential response lists the metadata it carries', () => {
  const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
  const fullDetail = () => detailOf(requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: undefined}));
  const storedWith = change => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
    change(mmrDescriptor);
    return serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
  };
  const cleanHex = () => storedWith(() => {});
  const valueOf = (fields, label) => fields.find(f => f.label === label)?.value;

  it('lists exactly the 20 leaves for a credential with no metadata on its root', () => {
    expect(sharedFields(fullDetail(), cleanHex())).toHaveLength(20);
  });

  it('lists a document number in the root label and mimetype, and counts it', () => {
    const hex = storedWith(m => {
      m.mmrRoot.label = 'DOC-4417-ROOT';
      m.mmrRoot.mimeType = 'text/doc-4417';
      m.mmrRoot.setFlags();
    });
    const fields = sharedFields(fullDetail(), hex);
    expect(fields).toHaveLength(22);
    expect(valueOf(fields, 'Credential root label')).toBe('DOC-4417-ROOT');
    expect(valueOf(fields, 'Credential root MIME type')).toBe('text/doc-4417');
    // They are technical data, and the response holds them.
    const {groupSentFields} = require('../shareFields');
    const technical = groupSentFields(fields).find(g => g.title === 'Technical data').fields.map(f => f.label);
    expect(technical).toEqual(expect.arrayContaining(['Credential root label', 'Credential root MIME type']));
    const request = requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: undefined});
    const response = buildShareResponse({request, storedHex: hex, systemID: TESTNET, identityID: HOLDER});
    expect(response.toBuffer().includes(Buffer.from('DOC-4417-ROOT'))).toBe(true);
    expect(response.toBuffer().includes(Buffer.from('text/doc-4417'))).toBe(true);
  });

  it('names a carried value that cannot be shown as text, with its size and bytes', () => {
    const hex = storedWith(m => {
      m.mmrRoot.salt = Buffer.from('0102030405060708090a', 'hex');
      m.mmrHashes.label = 'hash-list-label';
      m.mmrHashes.objectdata = Buffer.concat([Buffer.from(m.mmrHashes.objectdata), Buffer.from('ff00ff', 'hex')]);
      m.mmrRoot.setFlags();
      m.mmrHashes.setFlags();
    });
    const fields = sharedFields(fullDetail(), hex);
    expect(fields).toHaveLength(23);
    const salt = fields.find(f => f.label === 'Credential root salt');
    expect(salt.value).toBe('Data (10 bytes)');
    expect(salt.bytes.toString('hex')).toBe('0102030405060708090a');
    expect(valueOf(fields, 'Leaf hash list label')).toBe('hash-list-label');
    expect(fields.find(f => f.label === 'Leaf hash list data').value).toMatch(/^Data \(\d+ bytes\)$/);
  });

  it('does not list root metadata for a partial share (it is not sent)', () => {
    const hex = storedWith(m => {
      m.mmrRoot.label = 'DOC-4417-ROOT';
      m.mmrRoot.setFlags();
    });
    expect(sharedFields(detailOf(labRequest()), hex)).toHaveLength(2);
  });
});

// "All fields", Technical data: the row "Each field also carries a random salt" shows only when every
// field of the answer carries its own salt (16 to 32 bytes, no two the same). The lab passport: 20
// leaves, each with its own 32-byte salt.
describe('the salt row of All fields', () => {
  const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
  const {groupSentFields} = require('../shareFields');
  const fullDetail = () => detailOf(requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: undefined}));
  const storedWith = change => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
    change(mmrDescriptor);
    mmrDescriptor.dataDescriptors.forEach(d => d.setFlags());
    return serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
  };
  const noteOf = groups => groups.find(g => g.title === 'Technical data')?.note;

  it('shows for a whole credential whose every field has its own salt', () => {
    const hex = storedWith(() => {});
    expect(sentLeavesCarrySalts(fullDetail(), hex)).toBe(true);
    expect(noteOf(groupSentFields(sharedFields(fullDetail(), hex), {saltNote: true}))).toBe('Each field also carries a random salt');
  });

  it('shows for a partial share (every shared field carries its salt)', () => {
    expect(sentLeavesCarrySalts(detailOf(labRequest()), storedWith(() => {}))).toBe(true);
  });

  it('does not show when one field of a whole credential has no salt, a short one, or the salt of another', () => {
    expect(sentLeavesCarrySalts(fullDetail(), storedWith(m => (m.dataDescriptors[4].salt = Buffer.alloc(0))))).toBe(false);
    expect(sentLeavesCarrySalts(fullDetail(), storedWith(m => (m.dataDescriptors[4].salt = Buffer.alloc(8, 7))))).toBe(false);
    expect(sentLeavesCarrySalts(fullDetail(), storedWith(m => (m.dataDescriptors[4].salt = Buffer.from(m.dataDescriptors[5].salt))))).toBe(false);
  });

  it('does not show when the wallet cannot build the answer', () => {
    expect(sentLeavesCarrySalts(fullDetail(), 'not hex')).toBe(false);
  });

  it('is a row of Technical data, not a field: the groups and counts stay the same without it', () => {
    const fields = sharedFields(fullDetail(), storedWith(() => {}));
    const without = groupSentFields(fields);
    const withNote = groupSentFields(fields, {saltNote: true});
    expect(noteOf(without)).toBeUndefined();
    expect(withNote.map(g => [g.title, g.fields.length])).toEqual(without.map(g => [g.title, g.fields.length]));
    // No technical field: the group shows for the row alone.
    expect(groupSentFields([], {saltNote: true})).toEqual([{title: 'Technical data', fields: [], note: 'Each field also carries a random salt'}]);
  });
});

// "All fields", Technical data: after the salt row, one row when fields of the answer carry key data
// from the issuer (a key, a public key, a viewing key or a secret key). Expected copy from the task
// of 2026-12-15. The lab passport carries none.
describe('the key data row of All fields', () => {
  const {DataDescriptor, DataDescriptorKey} = require('verus-typescript-primitives');
  const {serializeStoredAttestation} = require('../../../utils/attestations/serializedAttestation');
  const {groupSentFields, keyDataNote} = require('../shareFields');
  const {sentLeavesKeyData} = require('../shareResponse');
  const fullDetail = () => detailOf(requestWith({dataType: UserDataRequestDetails.FULL_DATA, requestedKeys: undefined}));
  const storedWith = change => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(passport.dataHex));
    change(mmrDescriptor);
    mmrDescriptor.dataDescriptors.forEach(d => d.setFlags());
    return serializeStoredAttestation(mmrDescriptor, signatureData).toString('hex');
  };
  const KEY = Buffer.alloc(32, 9);
  const technical = groups => groups.find(g => g.title === 'Technical data');
  // The leaf of a key in the stored passport.
  const indexOf = (m, key) => m.dataDescriptors.findIndex(d => leafOf(d).key === key);
  // The descriptor nested in a leaf's object data, changed and written back.
  const changeNested = (d, change) => {
    const uni = new VdxfUniValue();
    uni.fromBuffer(Buffer.from(d.objectdata));
    const nested = uni.values[0][DataDescriptorKey.vdxfid];
    change(nested);
    nested.setFlags();
    d.objectdata = new VdxfUniValue({values: [{[DataDescriptorKey.vdxfid]: nested}]}).toBuffer();
  };

  it('has no row when no field carries key data', () => {
    const note = keyDataNote(sentLeavesKeyData(fullDetail(), storedWith(() => {})));
    expect(note).toBeNull();
    expect(technical(groupSentFields(sharedFields(fullDetail(), storedWith(() => {})), {saltNote: true, keyNote: note})).keyNote).toBeUndefined();
  });

  it('counts one field with a public key', () => {
    const hex = storedWith(m => (m.dataDescriptors[indexOf(m, IDENTITY_FIRSTNAME.vdxfid)].epk = KEY));
    expect(keyDataNote(sentLeavesKeyData(fullDetail(), hex))).toEqual({
      title: '1 field also carries key data from the issuer',
      kinds: 'Public key',
    });
  });

  it('counts each field once and names every kind in the fixed order, also a key in the nested descriptor', () => {
    const hex = storedWith(m => {
      // A secret key and a viewing key on one field, a VDXF key on another, a public key nested in a third.
      const [first, last, number] = [IDENTITY_FIRSTNAME, IDENTITY_LASTNAME, IDENTITY_PASSPORT_IDNUMBER].map(k => m.dataDescriptors[indexOf(m, k.vdxfid)]);
      first.ssk = KEY;
      first.ivk = KEY;
      last.vdxfKey = ISSUER;
      changeNested(number, n => (n.epk = KEY));
    });
    expect(keyDataNote(sentLeavesKeyData(fullDetail(), hex))).toEqual({
      title: '3 fields also carry key data from the issuer',
      kinds: 'Key, Public key, Viewing key, Secret key',
    });
  });

  // Wraps a descriptor three levels deep inside a leaf: leaf > a > b > c, c changed by `change`.
  const nestDeep = (leaf, change) => {
    const c = new DataDescriptor({version: leaf.version, flags: 0, objectdata: Buffer.from('c')});
    change(c);
    c.setFlags();
    const wrap = inner => {
      const w = new DataDescriptor({version: leaf.version, flags: 0, objectdata: new VdxfUniValue({values: [{[DataDescriptorKey.vdxfid]: inner}]}).toBuffer()});
      w.setFlags();
      return w;
    };
    leaf.objectdata = new VdxfUniValue({values: [{[DataDescriptorKey.vdxfid]: wrap(wrap(c))}]}).toBuffer();
  };

  it('finds a key three levels deep as the only keyed field', () => {
    const hex = storedWith(m => nestDeep(m.dataDescriptors[indexOf(m, IDENTITY_FIRSTNAME.vdxfid)], c => (c.epk = KEY)));
    expect(keyDataNote(sentLeavesKeyData(fullDetail(), hex))).toEqual({
      title: '1 field also carries key data from the issuer',
      kinds: 'Public key',
    });
  });

  it('counts a field nested past the depth limit as carrying key data, and does not throw', () => {
    const hex = storedWith(m => {
      const leaf = m.dataDescriptors[indexOf(m, IDENTITY_FIRSTNAME.vdxfid)];
      let inner = new DataDescriptor({version: leaf.version, flags: 0, objectdata: Buffer.from('c')});
      for (let i = 0; i < 60; i++) {
        inner = new DataDescriptor({version: leaf.version, flags: 0, objectdata: new VdxfUniValue({values: [{[DataDescriptorKey.vdxfid]: inner}]}).toBuffer()});
      }
      leaf.objectdata = new VdxfUniValue({values: [{[DataDescriptorKey.vdxfid]: inner}]}).toBuffer();
    });
    expect(sentLeavesKeyData(fullDetail(), hex).count).toBe(1);
  });

  it('counts a top-level public key and a secret key three levels deep as 2 fields', () => {
    const hex = storedWith(m => {
      m.dataDescriptors[indexOf(m, IDENTITY_FIRSTNAME.vdxfid)].epk = KEY;
      nestDeep(m.dataDescriptors[indexOf(m, IDENTITY_LASTNAME.vdxfid)], c => (c.ssk = KEY));
    });
    expect(keyDataNote(sentLeavesKeyData(fullDetail(), hex))).toEqual({
      title: '2 fields also carry key data from the issuer',
      kinds: 'Public key, Secret key',
    });
  });

  it('reads the answer that is sent: a partial share drops the keys of a shared field', () => {
    const hex = storedWith(m => (m.dataDescriptors[indexOf(m, IDENTITY_FIRSTNAME.vdxfid)].epk = KEY));
    expect(sentLeavesKeyData(detailOf(labRequest()), hex)).toEqual({count: 0, kinds: []});
    expect(sentLeavesKeyData(fullDetail(), 'not hex')).toEqual({count: 0, kinds: []});
  });

  it('is a row of Technical data after the salt row, not a field: the groups and counts stay the same', () => {
    const fields = sharedFields(fullDetail(), storedWith(() => {}));
    const keyNote = {title: '2 fields also carry key data from the issuer', kinds: 'Key, Secret key'};
    const without = groupSentFields(fields, {saltNote: true});
    const withRow = groupSentFields(fields, {saltNote: true, keyNote});
    expect(withRow.map(g => [g.title, g.fields.length])).toEqual(without.map(g => [g.title, g.fields.length]));
    expect(technical(withRow)).toMatchObject({note: 'Each field also carries a random salt', keyNote});
    // No technical field and no salt row: the group shows for the key data row alone.
    expect(groupSentFields([], {keyNote})).toEqual([{title: 'Technical data', fields: [], keyNote}]);
  });
});

// Fix round 4 (review 3). The rule (contract, "What a partial share holds"): every byte that leaves in
// a partial share is a value the sheet shows, or one of a fixed, known set of values.
describe('a partial share carries no data past what the sheet shows', () => {
  const {CompactIAddressObject, DataDescriptor} = require('verus-typescript-primitives');
  const {CompactAddressObject} = require('verus-typescript-primitives/dist/vdxf/classes/CompactAddressObject');
  const {toBase58Check} = require('verus-typescript-primitives/dist/utils/address');
  const {everyLeaf} = require('../credentialFormat');
  const detail = () => detailOf(labRequest());
  const fresh = () => decodeHostedPacket(hostedBytes(passport.dataHex));
  const firstNameAt = mmr => mmr.dataDescriptors.findIndex(d => leafOf(d).key === IDENTITY_FIRSTNAME.vdxfid);

  it('refuses an issuer signature with bytes past its declared signatures, and sends the stored record otherwise', () => {
    const {mmrDescriptor, signatureData} = fresh();
    const clean = sharedMmrDescriptor(detail(), mmrDescriptor, signatureData);
    expect(clean.dataDescriptors).toHaveLength(2);
    const padded = fresh();
    padded.signatureData.signatureAsVch = Buffer.concat([Buffer.from(padded.signatureData.signatureAsVch), Buffer.from('000000001')]);
    expect(() => sharedMmrDescriptor(detail(), padded.mmrDescriptor, padded.signatureData)).toThrow('cannot share single fields safely');
    // A signature hash that is not the root's hash.
    const otherHash = fresh();
    otherHash.signatureData.signatureHash = Buffer.from('000000001'.padEnd(32, '0'));
    expect(() => sharedMmrDescriptor(detail(), otherHash.mmrDescriptor, otherHash.signatureData)).toThrow('cannot share single fields safely');
    // The response holds the issuer's record byte for byte.
    const request = labRequest();
    const [candidate] = candidates(detailOf(request));
    const response = buildShareResponse({request, storedHex: candidate.entry.data, systemID: TESTNET, identityID: HOLDER});
    expect(decodeShared(response).signature.toBuffer().equals(signatureData.toBuffer())).toBe(true);
  });

  it('refuses an asked nested leaf whose mimetype is not a known type', () => {
    const {mmrDescriptor, signatureData} = fresh();
    const index = firstNameAt(mmrDescriptor);
    const json = mmrDescriptor.dataDescriptors[index].toJson();
    json.objectdata['i4GC1YGEVD21afWudGoFJVdnfjJ5XWnCQv'].mimetype = 'text/x-000000001';
    mmrDescriptor.dataDescriptors[index] = DataDescriptor.fromJson(json);
    expect(() => sharedMmrDescriptor(detail(), mmrDescriptor, signatureData)).toThrow('cannot share single fields safely');
  });

  it('shows a flat text leaf as its text, and sends no mimetype the wallet does not know', () => {
    const flat = mimeType => {
      const {mmrDescriptor, signatureData} = fresh();
      const index = firstNameAt(mmrDescriptor);
      const salt = Buffer.from(mmrDescriptor.dataDescriptors[index].salt);
      mmrDescriptor.dataDescriptors[index] = new DataDescriptor({version: 1, label: IDENTITY_FIRSTNAME.vdxfid, mimeType, objectdata: Buffer.from('Alex'), salt});
      return sharedMmrDescriptor(detail(), mmrDescriptor, signatureData);
    };
    const plain = flat('text/plain');
    expect(everyLeaf(plain).find(f => f.leafKey === IDENTITY_FIRSTNAME.vdxfid).value).toBe('Alex');
    const odd = flat('text/plain;doc=000000001');
    expect(odd.toBuffer().includes(Buffer.from('000000001'))).toBe(false);
  });

  it('refuses a hash vector wrapper of another version', () => {
    const {mmrDescriptor, signatureData} = fresh();
    const bytes = Buffer.from(mmrDescriptor.mmrHashes.objectdata);
    expect(bytes[20]).toBe(1);
    bytes[20] = 2;
    mmrDescriptor.mmrHashes.objectdata = bytes;
    expect(() => sharedMmrDescriptor(detail(), mmrDescriptor, signatureData)).toThrow('cannot share single fields safely');
  });

  it('refuses a request whose request ID is not an i-address', () => {
    const xAddress = toBase58Check(Buffer.alloc(20, 7), 137);
    const requestID = new CompactIAddressObject({address: xAddress, type: CompactAddressObject.TYPE_X_ADDRESS});
    expect(() => validateUserDataRequestVDXFObject(requestWith({requestID}), 0)).toThrow('request ID');
  });
});

// Last fix round (review 4): the signature record, the salt bound, photo location data and the
// items whose recipient names are looked up.
describe('hardening after review 4', () => {
  const {itemsAnsweringAsk} = require('../shareResponse');
  const {jpegHasLocationData} = require('../photoMetadata');
  const detail = () => detailOf(labRequest());
  const fresh = () => decodeHostedPacket(hostedBytes(passport.dataHex));

  it('refuses to split a record with more than one signature entry (an extra entry may not verify)', () => {
    const {mmrDescriptor, signatureData} = fresh();
    const vch = Buffer.from(signatureData.signatureAsVch);
    // Version 2: version, hash type, height (4 bytes), count, then each entry as length 65 + bytes.
    expect([vch[0], vch[6], vch.length]).toEqual([2, 1, 73]);
    const entry = vch.subarray(7);
    const two = Buffer.concat([vch.subarray(0, 6), Buffer.from([2]), entry, Buffer.concat([Buffer.from([65]), Buffer.alloc(65, 0x31)])]);
    signatureData.signatureAsVch = two;
    expect(() => sharedMmrDescriptor(detail(), mmrDescriptor, signatureData)).toThrow('cannot share single fields safely');
  });

  it('accepts only the contract values of hashType (1 or 5) and sigType (1) in the signature record', () => {
    const {BN} = require('bn.js');
    const {mmrDescriptor, signatureData} = fresh();
    expect([Number(signatureData.hashType), Number(signatureData.sigType)]).toEqual([1, 1]);
    expect(() => sharedMmrDescriptor(detail(), mmrDescriptor, signatureData)).not.toThrow();
    const odd = fresh();
    odd.signatureData.sigType = new BN(7);
    expect(() => sharedMmrDescriptor(detail(), odd.mmrDescriptor, odd.signatureData)).toThrow('cannot share single fields safely');
    const oddHash = fresh();
    oddHash.signatureData.hashType = new BN(3);
    expect(() => sharedMmrDescriptor(detail(), oddHash.mmrDescriptor, oddHash.signatureData)).toThrow('cannot share single fields safely');
  });

  it('refuses a salt longer than the 32 bytes the daemon writes', () => {
    const {mmrDescriptor, signatureData} = fresh();
    expect(new Set(mmrDescriptor.dataDescriptors.map(d => d.salt.length))).toEqual(new Set([32]));
    mmrDescriptor.dataDescriptors[3].salt = Buffer.concat([Buffer.from(mmrDescriptor.dataDescriptors[3].salt), Buffer.from('000000001')]);
    expect(() => sharedMmrDescriptor(detail(), mmrDescriptor, signatureData)).toThrow('cannot share single fields safely');
  });

  it('finds GPS data in a JPEG EXIF block, and nothing in other or broken bytes', () => {
    // A big-endian TIFF block: IFD0 with one entry, then (for GPS) a GPS IFD with one entry.
    const tiff = tag => {
      const t = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 12 + 4);
      t.write('MM', 0, 'latin1');
      t.writeUInt16BE(42, 2);
      t.writeUInt32BE(8, 4);
      t.writeUInt16BE(1, 8);
      t.writeUInt16BE(tag, 10);
      t.writeUInt16BE(4, 12);
      t.writeUInt32BE(1, 14);
      t.writeUInt32BE(26, 18); // GPS IFD offset (tag 0x8825), or a value for another tag
      t.writeUInt16BE(1, 26); // GPS IFD: one entry (GPSLatitudeRef "N")
      t.writeUInt16BE(1, 28);
      t.writeUInt16BE(2, 30);
      t.writeUInt32BE(2, 32);
      t.write('N', 36, 'latin1');
      return t;
    };
    const jpeg = body => {
      const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), body]);
      const len = Buffer.alloc(2);
      len.writeUInt16BE(app1.length + 2);
      return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xda, 0, 2, 0xff, 0xd9])]);
    };
    expect(jpegHasLocationData(jpeg(tiff(0x8825)))).toBe(true);
    expect(jpegHasLocationData(jpeg(tiff(0x010f)))).toBe(false);
    expect(jpegHasLocationData(jpeg(tiff(0x8825)).subarray(0, 30))).toBe(false);
    // A GPS directory that says it has an entry, cut off before that entry ends.
    expect(jpegHasLocationData(jpeg(tiff(0x8825).subarray(0, 30)))).toBe(false);
    expect(jpegHasLocationData(Buffer.from('89504e470d0a1a0a', 'hex'))).toBe(false);
    expect(jpegHasLocationData(null)).toBe(false);
  });

  it('looks up recipient names only of items the user could pick (MMR check holds, not expired)', () => {
    const s = store();
    const items = listCredentials(s, NOW);
    expect(itemsAnsweringAsk({detail: detail(), storeData: s, items, now: NOW})).toHaveLength(1);
    expect(itemsAnsweringAsk({detail: detail(), storeData: s, items: items.map(i => ({...i, verified: false})), now: NOW})).toHaveLength(0);
    expect(itemsAnsweringAsk({detail: detail(), storeData: s, items, now: new Date('2100-01-01T00:00:00Z')})).toHaveLength(0);
  });
});

// Device findings on the Android check (004658e9): labels, delivery errors and test ids.
describe('share sheet words', () => {
  const {criterionSentence, confirmSentence, deliveryErrorMessage} = require('../shareResponse');
  const {requestTestId} = require('../HomeRequests');

  it('names the credential title key "Credential name" wherever the request is shown', () => {
    const ask = describeAsk(detailOf(requestWith({
      searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.from('Proof of personhood')}],
      requestedKeys: [ATTESTATION_NAME.vdxfid, IDENTITY_FIRSTNAME.vdxfid],
    })));
    expect(ask.labels).toEqual(['Credential name', 'First name']);
    expect(criterionSentence(ask.criteria[0])).toBe('From a credential named “Proof of personhood”');
    const first = describeAsk(detailOf(requestWith({searchDataKey: [{[IDENTITY_FIRSTNAME.vdxfid]: Buffer.from('Alex')}]}))).criteria[0];
    expect(criterionSentence(first)).toBe('From a credential where the first name is “Alex”');
    // An unknown key shows as it is, with its case kept.
    const unknown = describeAsk(detailOf(requestWith({searchDataKey: [{[OTHER]: Buffer.from('x')}]}))).criteria[0];
    expect(criterionSentence(unknown)).toBe(`From a credential where ${OTHER} is “x”`);
    expect(confirmSentence({...unknown, text: null}, 'credential')).toBe(`Sending also confirms that this credential has the field ${OTHER}.`);
    // The name search: the credential row shows the name, so no sentence (Max 2026-12-17).
    expect(confirmSentence(ask.criteria[0], 'credential')).toBeNull();
    expect(confirmSentence(first, 'pass')).toBe('Sending also confirms that the first name is “Alex”.');
  });

  it('says a request was already answered for HTTP 409, and never shows the library text', () => {
    expect(deliveryErrorMessage({message: 'Request failed with status code 409', response: {status: 409}})).toBe('This request was already answered.');
    expect(deliveryErrorMessage({message: 'Request failed with status code 500', response: {status: 500}})).toBe('The answer was not delivered. Try again.');
    expect(deliveryErrorMessage({message: 'Network Error', isAxiosError: true})).toBe('The answer was not delivered. Try again.');
    expect(deliveryErrorMessage({message: 'Response POST URLs must use HTTPS.', isResponsePostError: true})).toBe('Response POST URLs must use HTTPS.');
  });

  it('gives two requests that end with the same bytes different Home test ids', () => {
    const a = `aa${'00'.repeat(40)}12345678`;
    const b = `bb${'00'.repeat(40)}12345678`;
    expect(requestTestId(a)).not.toBe(requestTestId(b));
    expect(requestTestId(a)).toBe(requestTestId(a));
  });
});
