// The HumanPass flow (handoff note valu-humanpass-demo.md, 2026-12-17): the offer request to Valu,
// the one-fetch rule, the stored pass as the proof (S8), its two facts, and the over-21 share.
// The pass here is built like the server's HumanPass (valuapi utils/sumSubAttestation.js,
// buildHumanPassDescriptors): name "HumanPass", type "pass/humanpass", attestation id, attestor,
// recipient, pass kind "humanpass", real human "true", over 21 "true" or "false". Nothing else (no
// dates, no colour).
import * as crypto from 'crypto';
import {
  ATTESTATION_ID,
  ATTESTATION_NAME,
  ATTESTATION_TYPE,
  BigNumber,
  DataDescriptor,
  DataDescriptorKey,
  GenericRequest,
  GenericResponse,
  IDENTITY_ATTESTATION_RECIPIENT,
  IDENTITY_ATTESTOR,
  MMRDescriptor,
  MMRDescriptorKey,
  SignatureDataKey,
  UserDataRequestDetails,
  UserDataRequestOrdinalVDXFObject,
  VdxfUniValue,
  VectorUint256Key,
  fromBase58Check,
} from 'verus-typescript-primitives';
import {primitives} from 'verusid-ts-client';

jest.mock('../../../utils/auth/authBox', () => ({requestAttestationData: (...a) => mockStoreRead(...a)}));
const mockStoreRead = jest.fn();
// The store write (credentialStore.saveCredentialOnce): the locked update of the attestation
// dispatcher. mockSave records each entry that reached the file.
jest.mock('../../../actions/actions/attestations/dispatchers/attestations', () => ({updateAttestationTypeForUser: (...a) => mockUpdate(...a)}));
const mockUpdate = jest.fn();
const mockSave = jest.fn();

const {validateMMRfromMmrDatadescriptor} = require('../../../utils/attestations/validateMmr');
const {decodeHostedPacket, hostedBytes, verifyOffer} = require('../credentialOffer');
const {buildStoreEntry, listCredentials} = require('../credentialStore');
const {describeCredential, shownValue} = require('../credentialFormat');
const {buildShareResponse, describeAsk, sharedFields, shareCandidates} = require('../shareResponse');
const {IDENTITY, isProofEntry, loadLocalIdentityStatus} = require('../proofOfPersonhoodStatus');
const {clearRequests, openRequests} = require('../credentialRequests');
const {clearHumanPassMemory, fetchHumanPassOffer, offerHumanPass, resetHumanPassMemory, RETRY_MIN_MS, VALU_HUMANPASS_ISSUER} = require('../humanPassOffer');

// Keys from the handoff note.
const PASS_KIND = 'iDTZUXv3dpJMVPuuZ9dp5uixUSeLrzxkY9';
const REAL_HUMAN = 'iEZpGqf2LPJhsJ9F8gktPb1iNR7ttAHUdJ';
const OVER_21 = 'iAXYYrZaipc4DAmAKXUFYZxavsf6uBJqaj'; // vrsc::identity.over21
const ISSUER = 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn'; // ValuAttestation@ stands in: a VRSCTEST ID
const HOLDER = 'i9yEitSmjtq13ESeuqaP4KeS4kMNHkUjcc';
const TESTNET = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';

const labPass = require('./fixtures/humanpass-none.json');
const labPassport = require('./fixtures/uk-passport-none.json');
const labAsk = require('./fixtures/first-last-name-attestation-partial.json');

// ── A HumanPass with the server's leaves ──────────────────────────────────────────────────────
const nestedLeaf = (label, message, salt) =>
  new DataDescriptor({
    version: DataDescriptor.DEFAULT_VERSION,
    objectdata: new VdxfUniValue({
      values: [{[DataDescriptorKey.vdxfid]: DataDescriptor.fromJson({version: 1, label, mimetype: 'text/plain', objectdata: {message}})}],
    }).toBuffer(),
    salt,
  });
const hashVector = hashes => {
  const count = Buffer.from([hashes.length]);
  const body = Buffer.concat([count, ...hashes]);
  // Compact size of the body (257 bytes for 8 hashes: 0xfd and two bytes).
  const size = body.length < 253 ? Buffer.from([body.length]) : Buffer.from([0xfd, body.length & 0xff, body.length >> 8]);
  return Buffer.concat([fromBase58Check(VectorUint256Key.vdxfid).hash, Buffer.from([1]), size, body]);
};
function serverHumanPass({over21 = 'true', recipient = HOLDER} = {}) {
  const leaves = [
    [ATTESTATION_NAME.vdxfid, 'HumanPass'],
    [ATTESTATION_TYPE.vdxfid, 'pass/humanpass'],
    [ATTESTATION_ID.vdxfid, '6761f0c2a9b1e3d4c5f60718'],
    [IDENTITY_ATTESTOR.vdxfid, ISSUER],
    [IDENTITY_ATTESTATION_RECIPIENT.vdxfid, recipient],
    [PASS_KIND, 'humanpass'],
    [REAL_HUMAN, 'true'],
    [OVER_21, over21],
  ].map(([label, value], i) => nestedLeaf(label, value, crypto.createHash('sha256').update(`salt-${i}-${over21}`).digest()));
  const hashes = leaves.map(d => crypto.createHash('sha256').update(Buffer.concat([Buffer.from(d.objectdata), Buffer.from(d.salt)])).digest());
  const range = new primitives.MerkleMountainRange();
  hashes.forEach(h => range.add(new primitives.MMRNode(h)));
  const root = Buffer.from(new primitives.MerkleMountainView(range).getRoot());
  // The lab pass gives the daemon's MMR numbers and a signature record of the daemon's shape.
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
const storedHumanPass = opts => {
  const {mmrDescriptor, signatureData} = serverHumanPass(opts);
  const card = {...describeCredential(mmrDescriptor), issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}};
  return buildStoreEntry({mmrDescriptor, signatureData, card, recipientId: HOLDER, now: 2});
};
const storedPassport = () => {
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(labPassport.dataHex));
  return buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: HOLDER, now: 1});
};

describe('the HumanPass built like the server', () => {
  it('passes the offer check as a pass named HumanPass (hash, MMR, issuer signature, recipient)', async () => {
    const {mmrDescriptor, signatureData} = serverHumanPass();
    expect(validateMMRfromMmrDatadescriptor(mmrDescriptor)).toBe(true);
    const bytes = new DataDescriptor({
      version: DataDescriptor.DEFAULT_VERSION,
      objectdata: new VdxfUniValue({values: [{[MMRDescriptorKey.vdxfid]: mmrDescriptor}, {[SignatureDataKey.vdxfid]: signatureData}]}).toBuffer(),
    }).toBuffer();
    const offer = {dataHash: crypto.createHash('sha256').update(bytes).digest(), isTestnet: true, systemID: TESTNET, requiredRecipient: HOLDER, packet: null};
    const verifyIssuer = jest.fn(async () => ({signed: true, issuer: {iAddress: ISSUER, name: 'ValuAttestation@'}}));
    const result = await verifyOffer({offer, bytes, verifyIssuer, ownIdentityIds: [HOLDER], accountIsTestnet: true});
    expect(result.problem).toBeNull();
    expect(result.card).toMatchObject({kind: 'pass', name: 'HumanPass', type: 'pass/humanpass', issuer: {name: 'ValuAttestation@'}});
    // The issuer signature is checked over this root.
    expect(Buffer.from(verifyIssuer.mock.calls[0][1]).equals(Buffer.from(mmrDescriptor.mmrRoot.objectdata))).toBe(true);
  });

  it('shows two plain facts: "Real human: Yes" and "Age: 21+" ("Age: Under 21" for false); no pass kind', () => {
    const facts = over21 =>
      describeCredential(serverHumanPass({over21}).mmrDescriptor).fields.map(f => `${f.label}: ${shownValue(f.value, f.key)}`);
    expect(facts('true')).toEqual(['Real human: Yes', 'Age: 21+']);
    expect(facts('false')).toEqual(['Real human: Yes', 'Age: Under 21']);
    expect(JSON.stringify(facts('true'))).not.toMatch(/humanpass|iDTZUX/i);
  });

  it('the Share Request sheet shows the same two facts and no raw true/false for them', () => {
    const {everyLeaf, plainFactShown} = require('../credentialFormat');
    const leaves = serverHumanPass({over21: 'true'}).mmrDescriptor;
    const rows = everyLeaf(leaves).filter(l => plainFactShown(l.value, l.leafKey) != null);
    expect(rows.map(l => `${l.label}: ${plainFactShown(l.value, l.leafKey)}`).sort()).toEqual(['Age: 21+', 'Real human: Yes']);
    expect(plainFactShown('false', OVER_21)).toBe('Under 21');
    expect(plainFactShown('true', 'iSomethingElse')).toBeNull();
  });
});

describe('POST /get-attestation for the HumanPass', () => {
  it('sends {credential: "humanpass"} with the request options; the old UI call sends no body', async () => {
    const ValuService = require('../../../utils/services/ValuService').default;
    // A plain object with the class's methods (the constructor builds axios clients).
    const post = jest.fn(async () => ({data: {data: labPass.deeplink}}));
    const service = new ValuService('/api', {post, interceptors: {request: {use: () => {}}, response: {use: () => {}}}});
    const guard = () => {};
    await service.getValuAttestationStatus({credential: 'humanpass'}, {valuSessionScope: {accountHash: 'a'}, valuGuard: guard});
    expect(post).toHaveBeenLastCalledWith('/api/get-attestation', {credential: 'humanpass'}, {valuSessionScope: {accountHash: 'a'}, valuGuard: guard});
    await service.getValuAttestationStatus();
    expect(post).toHaveBeenLastCalledWith('/api/get-attestation', undefined, undefined);
  });

  it('takes only a verus:// offer deeplink; a refusal or any other reply is a failure (its text is not kept)', async () => {
    const scope = {sessionScoped: true, accountHash: 'a', sessionEpoch: 1};
    const fetchWith = reply => fetchHumanPassOffer({scope, guard: () => {}}, {getValuAttestationStatus: async () => reply});
    expect(await fetchWith({data: labPass.deeplink})).toMatch(/^[0-9a-f]+$/);
    await expect(fetchWith({success: false, error: 'Applicant has no valid date of birth'})).rejects.toThrow('no offer');
    await expect(fetchWith({data: 'https://example.com/offer'})).rejects.toThrow();
    // A share request is not an offer.
    await expect(fetchWith({data: labAsk.deeplink})).rejects.toThrow('not an offer');
  });
});

// Max, 2026-12-18: the HumanPass that Home fetched is stored by itself when the pinned Valu identity
// of the profile's network signed it (no request row, no Accept). Before, the tests here expected an
// open request row ('shown') for the fetched offer.
describe('one fetch per profile per app run; the fetched pass is stored by itself', () => {
  let state;
  const getState = () => state;
  const PIN = VALU_HUMANPASS_ISSUER.VRSCTEST; // the profiles here are testnet profiles
  const checked = (identityID = PIN) => {
    const {mmrDescriptor, signatureData} = serverHumanPass();
    signatureData.identityID = identityID;
    const card = {...describeCredential(mmrDescriptor), issuer: {iAddress: identityID, name: 'ValuAttestation@'}};
    return {phase: 'ready', result: {card, mmrDescriptor, signatureData, issuerID: identityID}};
  };
  let valu;
  let check;
  let clock;
  let storeData;
  let linkedIds;
  const deps = () => ({valu, check, linkedIds, dev: false, now: () => clock});
  const savedNames = () => mockSave.mock.calls.map(([entry, type, hash]) => [Object.values(entry)[0].name, Object.values(entry)[0].autoStored, type, hash]);
  beforeEach(() => {
    resetHumanPassMemory();
    clearRequests();
    clock = 1000000;
    storeData = {};
    linkedIds = jest.fn(async () => [HOLDER]);
    mockSave.mockReset();
    // The file under its lock: build gets the decrypted entries; a throw writes nothing.
    mockUpdate.mockReset();
    mockUpdate.mockImplementation(async (hash, type, build) => {
      const next = build({...storeData});
      const added = Object.fromEntries(Object.entries(next).filter(([k]) => !(k in storeData)));
      mockSave(added, type, hash);
      storeData = next;
      return next;
    });
    state = {authentication: {signedIn: true, sessionEpoch: 3, activeAccount: {accountHash: 'acc1', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
    valu = {getValuAttestationStatus: jest.fn(async () => ({data: labPass.deeplink}))};
    check = jest.fn(async () => checked());
  });

  it('PROOF_READY: fetches once and stores the HumanPass of the pinned Valu identity, marked as stored by itself; no request row', async () => {
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
    expect(valu.getValuAttestationStatus.mock.calls[0][1].valuSessionScope).toEqual({sessionScoped: true, accountHash: 'acc1', sessionEpoch: 3});
    expect(savedNames()).toEqual([['HumanPass', true, 'attestations_provisioned', 'acc1']]);
    // The entry of Accept: the store key, the checked signer, the recipient the request names.
    const [[key, entry]] = Object.entries(mockSave.mock.calls[0][0]);
    expect(listCredentials({[key]: entry})[0]).toMatchObject({card: {name: 'HumanPass', issuer: {iAddress: PIN}}, verified: true});
    const {readOffer} = require('../credentialOffer');
    const {parseRequestHex} = require('../credentialRequests');
    const {offerHexOf} = require('../humanPassOffer');
    expect(entry.recipientId).toBe(readOffer(parseRequestHex(offerHexOf(labPass.deeplink))).requiredRecipient);
    expect(openRequests()).toEqual([]);
    // Home has not read the new store yet: the next run checks the store and writes nothing more.
    expect(await offerHumanPass({getState}, deps())).toBe('none');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another signer', 'iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn'],
    ['the Valu identity of the other network', VALU_HUMANPASS_ISSUER.VRSC],
  ])('%s: refused as a refused offer (nothing stored, no row); a new fetch only after the gap', async (name, signer) => {
    check.mockResolvedValueOnce(checked(signer));
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    expect(mockSave).not.toHaveBeenCalled();
    expect(openRequests()).toEqual([]);
    expect(await offerHumanPass({getState}, deps())).toBe('wait');
    clock += RETRY_MIN_MS;
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a failed store write', () => mockUpdate.mockRejectedValueOnce(new Error('disk full')), 2],
    ['a store that cannot be read', () => mockUpdate.mockRejectedValueOnce(Object.assign(new Error('unreadable'), {code: 'ATTESTATIONS_UNREADABLE'})), 2],
    ['linked IDs that cannot be read', () => linkedIds.mockRejectedValueOnce(new Error('Unable to decrypt service data')), 1],
  ])('%s: nothing stored, no row; the next try uses the same offer (no new record)', async (name, breakIt, checks) => {
    breakIt();
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    expect(Object.keys(storeData)).toEqual([]);
    expect(openRequests()).toEqual([]);
    expect(await offerHumanPass({getState}, deps())).toBe('wait');
    clock += RETRY_MIN_MS;
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(checks);
  });

  it('the profile changes before the locked write: nothing is written for the other profile', async () => {
    const write = mockUpdate.getMockImplementation();
    mockUpdate.mockImplementationOnce(async (...a) => {
      state = {authentication: {...state.authentication, activeAccount: {accountHash: 'acc2', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
      return write(...a);
    });
    expect(await offerHumanPass({getState}, deps())).toBe('stale');
    expect(mockSave).not.toHaveBeenCalled();
    // Back on the first profile: its kept offer is stored, with no new record.
    state = {authentication: {...state.authentication, activeAccount: {accountHash: 'acc1', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(savedNames()).toEqual([['HumanPass', true, 'attestations_provisioned', 'acc1']]);
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
  });

  it('a stored HumanPass: nothing is fetched', async () => {
    expect(await offerHumanPass({getState, hasPass: true}, deps())).toBe('none');
    expect(valu.getValuAttestationStatus).not.toHaveBeenCalled();
  });

  it('a failed fetch or a refused offer: nothing stored; a new fetch only after the gap', async () => {
    valu.getValuAttestationStatus.mockResolvedValueOnce({success: false, error: 'No applicant'});
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    expect(await offerHumanPass({getState}, deps())).toBe('wait');
    clock += RETRY_MIN_MS;
    check.mockResolvedValueOnce({phase: 'refused', problem: 'bad-signature', card: checked().result.card});
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    expect(mockSave).not.toHaveBeenCalled();
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
    // The gap doubles after a second failure.
    clock += RETRY_MIN_MS;
    expect(await offerHumanPass({getState}, deps())).toBe('wait');
    clock += RETRY_MIN_MS;
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(3);
  });

  it('another profile or session during the fetch: no check; the answer is dropped', async () => {
    valu.getValuAttestationStatus.mockImplementationOnce(async () => {
      state = {authentication: {...state.authentication, activeAccount: {accountHash: 'acc2'}}};
      return {data: labPass.deeplink};
    });
    expect(await offerHumanPass({getState}, deps())).toBe('stale');
    expect(check).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
    // Back on the first profile: a fetch of its own (no wait: that fetch did not fail).
    state = {authentication: {...state.authentication, activeAccount: {accountHash: 'acc1', testnetOverrides: {VRSC: 'VRSCTEST'}}}};
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(2);
  });

  it('a check that could not finish keeps the offer: the next try checks the same one, no new record', async () => {
    check.mockResolvedValueOnce({phase: 'refused', problem: 'download'});
    expect(await offerHumanPass({getState}, deps())).toBe('failed');
    clock += RETRY_MIN_MS;
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
    expect(valu.getValuAttestationStatus).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('a HumanPass in the file (accepted from a scan; the Redux copy may be behind): nothing written, nothing replaced', async () => {
    Object.assign(storeData, storedHumanPass());
    const before = JSON.stringify(storeData);
    expect(await offerHumanPass({getState}, deps())).toBe('none');
    expect(mockSave).not.toHaveBeenCalled();
    expect(JSON.stringify(storeData)).toBe(before);
  });

  it('a profile removed while its check runs (its name used again): the late run stores nothing', async () => {
    let release;
    check.mockImplementationOnce(() => new Promise(resolve => (release = resolve)));
    const late = offerHumanPass({getState}, deps());
    for (let i = 0; i < 10; i++) await Promise.resolve();
    clearHumanPassMemory('acc1');
    release(checked());
    expect(await late).toBe('stale');
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('a removed profile (its name used again): its kept offer and its wait are gone; a late run writes nothing', async () => {
    valu.getValuAttestationStatus.mockResolvedValueOnce({success: false});
    await offerHumanPass({getState}, deps());
    expect(await offerHumanPass({getState}, deps())).toBe('wait');
    clearHumanPassMemory('acc1');
    // A run that began before the removal ends after it: it leaves nothing for the new profile.
    let release;
    valu.getValuAttestationStatus.mockImplementationOnce(() => new Promise(resolve => (release = resolve)));
    const late = offerHumanPass({getState}, deps());
    await Promise.resolve();
    clearHumanPassMemory('acc1');
    release({success: false});
    await late;
    expect(await offerHumanPass({getState}, deps())).toBe('stored');
  });

  it('a dev build on a mainnet profile sends nothing (the dev mainnet guard)', async () => {
    state.authentication.activeAccount = {accountHash: 'acc1'};
    expect(await offerHumanPass({getState}, {...deps(), dev: true})).toBe('blocked');
    expect(valu.getValuAttestationStatus).not.toHaveBeenCalled();
  });
});

describe('a stored HumanPass is the proof (S8)', () => {
  it('counts by its name and by its type; another pass does not', async () => {
    const [entry] = Object.values(storedHumanPass());
    expect(isProofEntry(entry)).toBe(true);
    expect(isProofEntry({...entry, name: 'Renamed'})).toBe(true);
    const [lab] = Object.values(storedPassport());
    expect(isProofEntry(lab)).toBe(false);
    mockStoreRead.mockResolvedValue({...storedPassport(), ...storedHumanPass()});
    expect((await loadLocalIdentityStatus()).state).toBe(IDENTITY.DONE);
    mockStoreRead.mockResolvedValue(storedPassport());
    expect((await loadLocalIdentityStatus()).state).toBe(IDENTITY.NOT_STARTED);
  });
});

describe('a website asks "are you 21+"', () => {
  // A signed lab request with the User Data detail replaced (the signature is not checked here; the
  // sheet checks it before it shows the request).
  const askOver21 = fields => {
    const request = GenericRequest.fromWalletDeeplinkUri(labAsk.deeplink);
    const lab = request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
    const data = new UserDataRequestDetails({
      flags: new BigNumber(0),
      requestType: UserDataRequestDetails.CREDENTIAL,
      dataType: UserDataRequestDetails.PARTIAL_DATA,
      requestID: lab.requestID,
      searchDataKey: [{[OVER_21]: Buffer.alloc(0)}],
      requestedKeys: [OVER_21],
      ...fields,
    });
    request.details = [new UserDataRequestOrdinalVDXFObject({data})];
    return request;
  };
  const detailOf = request => request.details.find(d => d instanceof UserDataRequestOrdinalVDXFObject).data;
  const store = () => ({...storedPassport(), ...storedHumanPass()});
  const candidatesFor = request => {
    const s = store();
    return shareCandidates({detail: detailOf(request), storeData: s, items: listCredentials(s), identityID: HOLDER});
  };

  it.each([
    ['CREDENTIAL', 'PARTIAL_DATA'],
    ['ATTESTATION', 'PARTIAL_DATA'],
    ['CREDENTIAL', 'FULL_DATA'],
  ])('%s + %s: the HumanPass is the only match; "Age: 21+" is among what leaves the wallet', (requestType, dataType) => {
    const request = askOver21({
      requestType: UserDataRequestDetails[requestType],
      dataType: UserDataRequestDetails[dataType],
      ...(dataType === 'FULL_DATA' ? {requestedKeys: undefined} : {}),
    });
    // The ask names its threshold; the sent field shows as "Age" / "21+".
    expect(describeAsk(detailOf(request))).toMatchObject({labels: ['Over 21'], supported: true});
    const found = candidatesFor(request);
    expect(found.map(c => c.card.name)).toEqual(['HumanPass']);
    const sent = sharedFields(detailOf(request), found[0].entry.data);
    const age = sent.filter(f => f.leafKey === OVER_21);
    expect(age.map(f => `${f.label}: ${shownValue(f.value, f.leafKey)}`)).toEqual(['Age: 21+']);
    if (dataType === 'PARTIAL_DATA') expect(sent).toHaveLength(1);
  });

  it('builds the response with the over-21 leaf only, the issuer root and signature', () => {
    const request = askOver21();
    const [candidate] = candidatesFor(request);
    const response = buildShareResponse({request, storedHex: candidate.entry.data, systemID: TESTNET, identityID: HOLDER});
    const back = new GenericResponse();
    back.fromBuffer(response.toBuffer(), 0);
    const uni = new VdxfUniValue();
    uni.fromBuffer(Buffer.from(back.details[0].data.data.objectdata));
    const mmr = uni.values.find(v => v[MMRDescriptorKey.vdxfid])[MMRDescriptorKey.vdxfid];
    const signature = uni.values.find(v => v[SignatureDataKey.vdxfid])[SignatureDataKey.vdxfid];
    const leaves = mmr.dataDescriptors.map(d => d.toJson().objectdata[DataDescriptorKey.vdxfid]);
    expect(leaves.map(l => [l.label, l.objectdata.message])).toEqual([[OVER_21, 'true']]);
    const {mmrDescriptor} = serverHumanPass();
    expect(Buffer.from(mmr.mmrRoot.objectdata).equals(Buffer.from(mmrDescriptor.mmrRoot.objectdata))).toBe(true);
    expect(signature.identityID).toBe(ISSUER);
    // Nothing of the other leaves leaves the wallet.
    expect(response.toBuffer().includes(Buffer.from('6761f0c2a9b1e3d4c5f60718'))).toBe(false);
  });

  it('a HumanPass that says under 21 is no match for a request for "true"', () => {
    const request = askOver21({searchDataKey: [{[OVER_21]: Buffer.from('true')}]});
    const s = {...storedPassport(), ...storedHumanPass({over21: 'false'})};
    expect(shareCandidates({detail: detailOf(request), storeData: s, items: listCredentials(s), identityID: HOLDER})).toEqual([]);
  });
});
