// Real credential-lab outputs (VRSCTEST test data): parse, verify and store a good offer; refuse
// each bad case for its own reason. The network is the only mock: the issuer's identity record is a
// recorded `getidentity` answer, and the signature check itself runs in verusid-ts-client.
import {
  CrossChainDataRefKey,
  DataDescriptor,
  GenericRequest,
  IdentityUpdateRequestOrdinalVDXFObject,
  MMRDescriptorKey,
  SignatureDataKey,
  URLRef,
  VdxfUniValue,
} from 'verus-typescript-primitives';
import {BN} from 'bn.js';
import {VerusIdInterface} from 'verusid-ts-client';
import createHash from 'create-hash';
import {
  classifyRequest,
  decodeHostedPacket,
  hostedBytes,
  readOffer,
  verifyOffer,
  NETWORK_SYSTEM,
  OFFER_PROBLEM,
  REQUEST_KIND,
} from '../credentialOffer';
import {checkIssuerSignature, issuerOf, verifyIssuerWith} from '../issuerSignature';
import {buildStoreEntry, listCredentials} from '../credentialStore';
import {describeCredential, DERIVED_KEYS, isExpired} from '../credentialFormat';

const fixture = name => require(`./fixtures/${name}.json`);
const identities = {
  iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn: require('./fixtures/identity-iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn.json'),
  i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC: require('./fixtures/identity-i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC.json'),
};
// No endpoint is called: getSignatureInfo and verifyHash get the system and the identity record.
const verusId = new VerusIdInterface('iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', 'http://127.0.0.1:1');
const verifyIssuer = async signatureData => ({
  signed: await checkIssuerSignature({signatureData, identityRecord: identities[signatureData.identityID], verusId}),
  issuer: issuerOf(signatureData, identities[signatureData.identityID]),
});

const RECIPIENT = 'iQjVunnXvHswZhmNnqT4ucbRmvDkr5hBAg';
// Before the expiry dates of the good outputs, after the expiry of the "expired" case.
const NOW = new Date('2026-12-10T12:00:00Z');

const check = name => {
  const f = fixture(name);
  const request = GenericRequest.fromWalletDeeplinkUri(f.deeplink);
  const offer = readOffer(request);
  return {request, offer, result: verifyOffer({offer, bytes: hostedBytes(f.dataHex), verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW})};
};

describe('credential offer', () => {
  it('takes a good credential through parse, verify and store', async () => {
    const {request, offer, result} = check('gym-membership-none');
    expect(classifyRequest(request)).toBe(REQUEST_KIND.offer);
    expect(offer.requiredRecipient).toBe(RECIPIENT);
    const verified = await result;
    expect(verified.problem).toBeNull();
    expect(verified.card.kind).toBe('credential');
    expect(verified.card.name).toBe('Gym membership (test)');
    expect(verified.card.colour).toBe('#1F7A5C');
    expect(verified.card.photo).not.toBeNull();

    // The issuer shown is the checked signer's on-chain name, not the name claimed in the data.
    expect(verified.card.issuer).toEqual({iAddress: 'i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC', name: identities.i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC.fullyqualifiedname});
    expect(verified.card.claimedIssuerName).toBe('TEST Gym Club (not real)');

    const entry = buildStoreEntry({...verified, recipientId: offer.requiredRecipient, now: 1});
    const [listed] = listCredentials(entry, NOW);
    expect(listed.card.attestationId).toBe(verified.card.attestationId);
    expect(listed.card.issuer).toEqual(verified.card.issuer);
    expect(listed.entry.recipientId).toBe(RECIPIENT);
    expect(listed.expired).toBe(false);
  });

  it('reads a pass as a pass', async () => {
    const verified = await check('humanpass-none').result;
    expect(verified.problem).toBeNull();
    expect(verified.card.kind).toBe('pass');
  });

  it.each([
    ['uk-driving-licence-broken-signature', OFFER_PROBLEM.badSignature],
    ['uk-driving-licence-wrong-hash', OFFER_PROBLEM.wrongHash],
    ['uk-driving-licence-wrong-recipient', OFFER_PROBLEM.wrongRecipient],
    ['uk-driving-licence-expired', OFFER_PROBLEM.expired],
  ])('refuses %s', async (name, problem) => {
    expect((await check(name).result).problem).toBe(problem);
  });

  // Device round 2026-12-14: the old page showed "Hash verified" for an offer the new sheet
  // refused as "Data changed". The old page skips the hash check when the URLRef has no
  // FLAG_HAS_HASH; the parser then leaves dataHash at 32 zero bytes. Such an offer is refused,
  // with its own reason (not "Data changed").
  it('refuses an offer whose issuer named no data hash, as "no hash"', async () => {
    const f = fixture('gym-membership-none');
    const request = GenericRequest.fromWalletDeeplinkUri(f.deeplink);
    const descriptor = request.details.find(d => d.data?.signableObjects).data.signableObjects[0];
    const uni = new VdxfUniValue();
    uni.fromBuffer(Buffer.from(descriptor.objectdata));
    const ref = uni.values.find(v => v[CrossChainDataRefKey.vdxfid])[CrossChainDataRefKey.vdxfid].ref;
    expect(ref.flags.and(URLRef.FLAG_HAS_HASH).isZero()).toBe(false);
    ref.flags = new BN(0);
    descriptor.objectdata = uni.toBuffer();
    const reparsed = new URLRef();
    reparsed.fromBuffer(ref.toBuffer());
    expect(reparsed.dataHash.equals(Buffer.alloc(32))).toBe(true);

    const offer = readOffer(request);
    expect(offer.dataHash).toBeNull();
    const result = await verifyOffer({offer, bytes: hostedBytes(f.dataHex), verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW});
    expect(result.problem).toBe('no-hash');
    expect(OFFER_PROBLEM.noHash).toBe('no-hash');
  });

  it('refuses an offer for an identity that is not in this wallet', async () => {
    const f = fixture('gym-membership-none');
    const offer = readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink));
    const result = await verifyOffer({offer, bytes: hostedBytes(f.dataHex), verifyIssuer, ownIdentityIds: ['iOther'], now: NOW});
    expect(result.problem).toBe(OFFER_PROBLEM.notMine);
  });

  it('says "could not be checked" when the issuer check cannot run', async () => {
    const f = fixture('gym-membership-none');
    const offer = readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink));
    const failing = () => Promise.reject(new Error('network'));
    const result = await verifyOffer({offer, bytes: hostedBytes(f.dataHex), verifyIssuer: failing, now: NOW});
    expect(result.problem).toBe(OFFER_PROBLEM.unverified);
  });

  it('sends a share request to the share flow', () => {
    const request = GenericRequest.fromWalletDeeplinkUri(fixture('prove-18-none').deeplink);
    expect(classifyRequest(request)).toBe(REQUEST_KIND.share);
  });

  it('sends a share or offer request with one more detail (an Identity Update) to the old screens', () => {
    for (const name of ['prove-18-none', 'gym-membership-none']) {
      const request = GenericRequest.fromWalletDeeplinkUri(fixture(name).deeplink);
      request.details = [...request.details, new IdentityUpdateRequestOrdinalVDXFObject()];
      expect(classifyRequest(request)).toBe(REQUEST_KIND.other);
    }
  });
});

// Re-packs a hosted credential after a change to its MMR descriptor, with a matching data hash, so
// only the MMR check can refuse it.
const repack = (name, change) => {
  const f = fixture(name);
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  change(mmrDescriptor);
  const bytes = new DataDescriptor({
    version: DataDescriptor.DEFAULT_VERSION,
    objectdata: new VdxfUniValue({values: [{[MMRDescriptorKey.vdxfid]: mmrDescriptor}, {[SignatureDataKey.vdxfid]: signatureData}]}).toBuffer(),
  }).toBuffer();
  const offer = {...readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink)), dataHash: createHash('sha256').update(bytes).digest()};
  return {offer, bytes};
};

describe('credential checks after review', () => {
  it('refuses a credential with a data field that has no MMR hash', async () => {
    const {offer, bytes} = repack('gym-membership-none', mmr => {
      const extra = new DataDescriptor();
      extra.fromBuffer(mmr.dataDescriptors[mmr.dataDescriptors.length - 1].toBuffer());
      mmr.dataDescriptors.push(extra);
    });
    const result = await verifyOffer({offer, bytes, verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW});
    expect(result.problem).toBe(OFFER_PROBLEM.invalid);
  });

  it('records for each field whether its name is signed', async () => {
    const verified = await check('gym-membership-none').result;
    expect(verified.card.allLabelsSigned).toBe(true);
    expect(verified.card.fields.every(f => f.labelSigned === true)).toBe(true);
  });

  it('looks up the issuer identity at the signature height', async () => {
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(fixture('gym-membership-none').dataHex));
    const lookup = jest.fn(async () => identities[signatureData.identityID]);
    const result = await verifyIssuerWith({signatureData, verusId, lookup});
    expect(result.signed).toBe(true);
    const [systemId, identityID, height] = lookup.mock.calls[0];
    expect([systemId, identityID]).toEqual([NETWORK_SYSTEM.testnet, 'i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC']);
    expect(Number.isInteger(height) && height > 0).toBe(true);
    // An identity record with other keys at that height fails the check.
    const other = identities.iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn;
    const wrongKeys = {...identities[signatureData.identityID], identity: {...identities[signatureData.identityID].identity, primaryaddresses: other.identity.primaryaddresses}};
    expect((await verifyIssuerWith({signatureData, verusId, lookup: async () => wrongKeys})).signed).toBe(false);
    expect(mmrDescriptor).toBeTruthy();
  });

  it('refuses a credential from another network than the offer and the account', async () => {
    const f = fixture('gym-membership-none');
    const offer = readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink));
    const bytes = hostedBytes(f.dataHex);
    const asMainnet = {...offer, isTestnet: false, systemID: NETWORK_SYSTEM.mainnet};
    expect((await verifyOffer({offer: asMainnet, bytes, verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW})).problem).toBe(OFFER_PROBLEM.wrongNetwork);
    expect((await verifyOffer({offer, bytes, verifyIssuer, accountIsTestnet: false, now: NOW})).problem).toBe(OFFER_PROBLEM.wrongNetwork);
    expect((await verifyOffer({offer, bytes, verifyIssuer, accountIsTestnet: true, ownIdentityIds: [RECIPIENT], now: NOW})).problem).toBeNull();
  });

  it('checks the Data Packet signature when the offer has one', async () => {
    const f = fixture('gym-membership-none');
    const offer = {...readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink)), packet: {signed: 'packet'}};
    const bytes = hostedBytes(f.dataHex);
    const run = verifyPacket => verifyOffer({offer, bytes, verifyIssuer, verifyPacket, ownIdentityIds: [RECIPIENT], now: NOW});
    expect((await run(async () => false)).problem).toBe(OFFER_PROBLEM.badPacketSignature);
    expect((await run(() => Promise.reject(new Error('network')))).problem).toBe(OFFER_PROBLEM.unverified);
    expect((await run(async () => true)).problem).toBeNull();
  });

  it('treats an expiry value that is not a date as expired, not as "no expiry"', () => {
    const {mmrDescriptor} = decodeHostedPacket(hostedBytes(fixture('gym-membership-none').dataHex));
    const card = describeCredential(mmrDescriptor);
    expect(isExpired(card, NOW)).toBe(false);
    const leaf = mmrDescriptor.dataDescriptors.find(d => JSON.stringify(d.toJson()).includes(DERIVED_KEYS.expiryDate));
    const json = leaf.toJson();
    const nested = Object.values(json.objectdata)[0];
    const unreadable = describeCredential({
      ...mmrDescriptor,
      dataDescriptors: [
        ...mmrDescriptor.dataDescriptors.filter(d => d !== leaf),
        {label: nested.label, objectdata: {message: 'never'}},
      ],
    });
    expect(unreadable.expiryUnreadable).toBe(true);
    expect(isExpired(unreadable, NOW)).toBe(true);
  });
});

describe('scanned and pasted text', () => {
  const {classifyScan, MAX_SCAN_TEXT_LENGTH} = require('../credentialRequests');
  it('takes a request link and refuses a text longer than any QR code before parsing', () => {
    const link = fixture('prove-18-none').deeplink;
    expect(classifyScan(link).kind).toBe('deeplink');
    expect(classifyScan(`verus://${'a'.repeat(MAX_SCAN_TEXT_LENGTH)}`).kind).toBe('tooLong');
  });
});

describe('Data Packet signature (second review)', () => {
  const {checkPacketSignature} = require('../issuerSignature');
  const {DataPacketRequestDetails} = require('verus-typescript-primitives');

  it('checks the packet signature with the signer identity at the signature height', async () => {
    const request = GenericRequest.fromWalletDeeplinkUri(fixture('gym-membership-none').deeplink);
    const packet = request.details.find(d => d.data instanceof DataPacketRequestDetails).data;
    // The request signature stands in for a packet signature: only the identity lookup is checked.
    const details = Object.assign(Object.create(Object.getPrototypeOf(packet)), packet, {signature: request.signature});
    const signer = request.signature.identityID.toIAddress();
    const atHeight = {identity: 'record at 4242'};
    const lookup = jest.fn(async () => atHeight);
    const verifyHash = jest.fn(async (...args) => args[3] === atHeight);
    const fakeVerusId = {getSignatureInfo: jest.fn(async () => ({height: 4242, version: 1, hashtype: 5})), verifyHash};
    expect(await checkPacketSignature({details, verusId: fakeVerusId, lookup})).toBe(true);
    expect(lookup).toHaveBeenCalledWith(request.signature.systemID.toIAddress(), signer, 4242);
    expect(verifyHash.mock.calls[0][0]).toBe(signer);
    // A signer record from another height (here: none) fails.
    lookup.mockResolvedValueOnce({identity: 'current record'});
    expect(await checkPacketSignature({details, verusId: fakeVerusId, lookup})).toBe(false);
  });

  it('refuses malformed signature data as not valid, and keeps "could not check" for a failed lookup', async () => {
    const f = fixture('gym-membership-none');
    const request = GenericRequest.fromWalletDeeplinkUri(f.deeplink);
    const packet = request.details.find(d => d.data instanceof DataPacketRequestDetails).data;
    const details = Object.assign(Object.create(Object.getPrototypeOf(packet)), packet, {signature: request.signature});
    const {signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
    const lookup = jest.fn(async () => ({identity: 'record'}));
    const malformed = [() => Promise.resolve({height: 0}), () => Promise.resolve({}), () => Promise.reject(new Error('Invalid signature'))];
    for (const getSignatureInfo of malformed) {
      const fakeVerusId = {getSignatureInfo, verifyHash: async () => true};
      expect(await checkPacketSignature({details, verusId: fakeVerusId, lookup})).toBe(false);
      const issuer = verifyIssuer => verifyOffer({offer: readOffer(request), bytes: hostedBytes(f.dataHex), verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW});
      const result = await issuer(sd => verifyIssuerWith({signatureData: sd, verusId: fakeVerusId, lookup}));
      expect(result.problem).toBe(OFFER_PROBLEM.badSignature);
      // Through the offer with a packet signature: refused, not "could not check".
      const withPacket = {...readOffer(request), packet: details};
      const packetResult = await verifyOffer({offer: withPacket, bytes: hostedBytes(f.dataHex), verifyIssuer, verifyPacket: d => checkPacketSignature({details: d, verusId: fakeVerusId, lookup}), ownIdentityIds: [RECIPIENT], now: NOW});
      expect(packetResult.problem).toBe(OFFER_PROBLEM.badPacketSignature);
    }
    expect(lookup).not.toHaveBeenCalled();
    // A lookup that fails is still "could not check".
    const goodInfo = {getSignatureInfo: async () => ({height: 4242, version: 1, hashtype: 5}), verifyHash: async () => true};
    const offline = async () => Promise.reject(new Error('Network Error'));
    await expect(verifyIssuerWith({signatureData, verusId: goodInfo, lookup: offline})).rejects.toThrow();
    const unverified = await verifyOffer({offer: readOffer(request), bytes: hostedBytes(f.dataHex), verifyIssuer: sd => verifyIssuerWith({signatureData: sd, verusId: goodInfo, lookup: offline}), ownIdentityIds: [RECIPIENT], now: NOW});
    expect(unverified.problem).toBe(OFFER_PROBLEM.unverified);
  });

  it('refuses a signature with a valid height and no signatures as not valid, not "could not check"', async () => {
    const f = fixture('gym-membership-none');
    const request = GenericRequest.fromWalletDeeplinkUri(f.deeplink);
    const packet = request.details.find(d => d.data instanceof DataPacketRequestDetails).data;
    // Version, hash type and height stay; the count of signatures is 0.
    const noSignatures = vch => Buffer.concat([vch.slice(0, vch[0] === 2 ? 6 : 5), Buffer.from([0])]);
    const withoutSignatures = sig => Object.assign(Object.create(Object.getPrototypeOf(sig)), sig, {signatureAsVch: noSignatures(sig.signatureAsVch)});
    const {signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
    const lookup = jest.fn(async (systemId, id) => identities[id]);
    const issuerResult = await verifyIssuerWith({signatureData: withoutSignatures(signatureData), verusId, lookup});
    expect(issuerResult.signed).toBe(false);
    expect(lookup).toHaveBeenCalled();
    const details = Object.assign(Object.create(Object.getPrototypeOf(packet)), packet, {signature: withoutSignatures(request.signature)});
    expect(identities[request.signature.identityID.toIAddress()]).toBeTruthy();
    const withPacket = {...readOffer(request), packet: details};
    const result = await verifyOffer({offer: withPacket, bytes: hostedBytes(f.dataHex), verifyIssuer, verifyPacket: d => checkPacketSignature({details: d, verusId, lookup}), ownIdentityIds: [RECIPIENT], now: NOW});
    expect(result.problem).toBe(OFFER_PROBLEM.badPacketSignature);
  });
});

// Valu's GET /attestations/dl/:id answers with res.json(hex): the body is one JSON string, so the
// hex text comes with its double quotes.
describe('hosted data body', () => {
  // Worked example: 0a 1b ff 00 7e.
  const EXPECTED = Buffer.from([0x0a, 0x1b, 0xff, 0x00, 0x7e]);

  it('decodes bare hex, and one quoted JSON string of hex, to the same bytes', () => {
    expect(hostedBytes('0a1bff007e').equals(EXPECTED)).toBe(true);
    expect(hostedBytes('0A1BFF007E').equals(EXPECTED)).toBe(true);
    expect(hostedBytes('"0a1bff007e"').equals(EXPECTED)).toBe(true);
    expect(hostedBytes('  "0a1bff007e"\n').equals(EXPECTED)).toBe(true);
    expect(hostedBytes(Buffer.from('"0A1BFF007E"', 'utf8')).equals(EXPECTED)).toBe(true);
  });

  it('keeps any other body as the raw bytes', () => {
    for (const body of ['"not hex"', '"0a1bff007"', '""', '{"data":"0a1bff007e"}', '"0a1bff007e" extra', 'x"0a1bff007e"', '"0a1b""ff"', '""0a1bff007e""']) {
      expect(hostedBytes(body).equals(Buffer.from(body, 'utf8'))).toBe(true);
    }
  });

  it('passes the hash check for the quoted body, and still fails for a changed one', async () => {
    const f = fixture('gym-membership-none');
    const offer = readOffer(GenericRequest.fromWalletDeeplinkUri(f.deeplink));
    const run = body => verifyOffer({offer, bytes: hostedBytes(body), verifyIssuer, ownIdentityIds: [RECIPIENT], now: NOW});
    expect((await run(`"${f.dataHex}"`)).problem).toBeNull();
    expect((await run(`"${f.dataHex}" `)).problem).toBeNull();
    expect((await run(`"${f.dataHex}" extra`)).problem).toBe(OFFER_PROBLEM.wrongHash);
    expect((await run(JSON.stringify({data: f.dataHex}))).problem).toBe(OFFER_PROBLEM.wrongHash);
  });
});
