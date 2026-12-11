// Partial sharing (contract: partial-sharing-contract.md). Fixtures from credential-lab: a UK passport
// (test) issued by iLDXrg… to i9yEit…, and the lab's "first-last-name" ATTESTATION + PARTIAL_DATA
// request. Expected values come from the lab's passport template (first name "Alex", last name
// "Sample", passport number "000000001", date of birth "1990-04-12", place of birth "Testford").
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
import {buildShareResponse, describeAsk, sharedFields, shareCandidates} from '../shareResponse';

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

  it('finds it by its title as text or as a SHA-256 hash, and not by another title', () => {
    const byTitle = value => candidates(detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: value}]})));
    expect(byTitle(Buffer.from(TITLE, 'utf8'))).toHaveLength(1);
    expect(byTitle(crypto.createHash('sha256').update(TITLE, 'utf8').digest())).toHaveLength(1);
    expect(byTitle(Buffer.from('Proof of personhood', 'utf8'))).toHaveLength(0);
  });

  it('needs every search entry to match, not only the first', () => {
    const detail = detailOf(requestWith({searchDataKey: [{[ATTESTATION_NAME.vdxfid]: Buffer.alloc(0)}, {[ATTESTATION_NAME.vdxfid]: Buffer.from('Proof of personhood')}]}));
    expect(findMatchingAttestations(detail.searchDataKey, null, false, store(), detail.searchDataKeyHashType)).toHaveLength(0);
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

  it('compares a binary search value with the leaf text, and a hash only for a hash type', () => {
    expect(searchValueMatches(Buffer.from('Alex'), 'Alex')).toBe(true);
    expect(searchValueMatches(Buffer.from('Alex'), 'Alexa')).toBe(false);
    const hash = crypto.createHash('sha256').update('Alex').digest();
    expect(searchValueMatches(hash, 'Alex', null)).toBe(false);
    expect(searchValueMatches(hash, 'Alex', new BigNumber(5))).toBe(true);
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
    expect(ask.criteria).toEqual([{label: expect.any(String), text: 'Proof of personhood'}]);
  });
});
