// Real credential-lab outputs (VRSCTEST test data): parse, verify and store a good offer; refuse
// each bad case for its own reason. The network is the only mock: the issuer's identity record is a
// recorded `getidentity` answer, and the signature check itself runs in verusid-ts-client.
import {GenericRequest} from 'verus-typescript-primitives';
import {VerusIdInterface} from 'verusid-ts-client';
import {classifyRequest, hostedBytes, readOffer, verifyOffer, OFFER_PROBLEM, REQUEST_KIND} from '../credentialOffer';
import {checkIssuerSignature} from '../issuerSignature';
import {buildStoreEntry, listCredentials} from '../credentialStore';

const fixture = name => require(`./fixtures/${name}.json`);
const identities = {
  iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn: require('./fixtures/identity-iLDXrgGXHxQRaQ9x7AAWKortf7T98YZ1Tn.json'),
  i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC: require('./fixtures/identity-i3ZLu4jgD78KBQnPdncBzRJh326GVMjmFC.json'),
};
// No endpoint is called: getSignatureInfo and verifyHash get the system and the identity record.
const verusId = new VerusIdInterface('iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq', 'http://127.0.0.1:1');
const verifyIssuer = signatureData =>
  checkIssuerSignature({signatureData, identityRecord: identities[signatureData.identityID], verusId});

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

    const entry = buildStoreEntry({...verified, recipientId: offer.requiredRecipient, now: 1});
    const [listed] = listCredentials(entry, NOW);
    expect(listed.card.attestationId).toBe(verified.card.attestationId);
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
});
