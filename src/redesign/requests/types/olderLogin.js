// The older login link (LoginConsentRequest). The page of ./signIn.js, with what an old request can also
// bring: a text to agree to, a credential to save, an offer to make an ID (../newId). A request with a part
// that only the old screens take goes there as a whole (../olderLogin/read.js oldScreenParts says which and
// why). The request has no expiry of its own. The contract is in ../registry.js ("Older links").
import React from 'react';
import {
  Attestation,
  AuthenticationRequestDetails,
  AuthenticationRequestOrdinalVDXFObject,
  CompactIAddressObject,
  LOGIN_CONSENT_REQUEST_VDXF_KEY,
  LoginConsentRequest,
  RecipientConstraint,
} from 'verus-typescript-primitives';
import {offerOfLogin} from '../newId/offer';
import {FactsCard, InfoRow, Notice, RowsCard} from '../parts';
import {PROBLEM, problemError} from '../problems';
import {destinationOfLogin, hasContext, oldScreenParts, readLogin} from '../olderLogin/read';
import signIn from './signIn';

// Late imports: these load the Redux store and the network, and the registry is also read without them.
const checks = () => require('../olderLogin/check');
const credentials = () => require('../olderLogin/credential');
const delivery = () => require('../olderLogin/deliver');

const offerOf = request => offerOfLogin(request, {answers: destinationOfLogin(request).kind !== 'none'});
// Nothing goes back to the requester: the request only brings a credential.
const onlySaves = ({request}) => readLogin(request).credentials.length > 0 && destinationOfLogin(request).kind === 'none';

function Page(a) {
  const {view, loaded, requester, destination, openDetail} = a;
  const answers = destination?.kind !== 'none';
  const card = loaded?.credential?.card;
  return (
    <>
      {onlySaves(a) ? null : <signIn.Page {...a} />}
      {card ? (
        <RowsCard testID="login-credential">
          <InfoRow icon="rowDocument" label={card.name} value={onlySaves(a) ? 'Saved in this wallet' : `${loaded.credential.held ? 'Already in this wallet' : 'Saved in this wallet'}. It also goes back with your answer.`} sub={`Issued by ${card.issuer.name}`} onPress={() => openDetail('credential')} hint="Shows what is in it" testID="login-credential-row" />
        </RowsCard>
      ) : null}
      {view.agreements.map((text, i) => (
        <Notice key={`agreement-${i}`} testID="login-agreement" text={`${onlySaves(a) ? 'By saving' : 'By signing in'} you agree to this: ${text}`} />
      ))}
      {view.unusedCredentials ? <Notice testID="login-unused-credentials" text={`This request holds a credential. Valu Wallet does not save it${answers ? ', but it goes back with your answer' : ''}.`} /> : null}
      {view.asksCredentials ? <Notice testID="login-asks-credentials" text={`${requester.name} also asks for credentials. Valu Wallet does not send them.`} /> : null}
    </>
  );
}

const isImage = card => card.photo || card.logoImage;
function DetailPage({loaded}) {
  const card = loaded?.credential?.card;
  if (!card) return null;
  return (
    <>
      <FactsCard rows={[{label: 'Name', value: card.name}, {label: 'Issued by', value: card.issuer.name}, ...card.fields.map((f, i) => ({label: card.fields.findIndex(o => o.label === f.label) === i ? f.label : `${f.label} (${i + 1})`, value: f.value}))]} testID="login-credential-fields" />
      {isImage(card) ? <Notice text="It also holds a picture. You see it in Credentials after you save it." /> : null}
    </>
  );
}

export default {
  ...signIn,
  id: 'olderLogin',
  detailKeys: [],
  absorbs: undefined,
  repeats: undefined,

  read: ({request}) => {
    const view = readLogin(request);
    // As on the old screen.
    if (view.credentials.length > 1) throw problemError(PROBLEM.unsupported);
    return {...view, expires: null, encrypted: false, asksStorage: false, makesId: offerOf(request)?.only === true};
  },
  load: async ({request, view}) => {
    const credential = view.credentials.length ? await credentials().checkCredential(view.credentials[0], request.system_id) : null;
    // Nothing left to do, as on the old screen. Next to a sign-in it goes on: the credential can be there from
    // an earlier try whose answer was not delivered.
    if (credential?.held && onlySaves({request})) throw problemError({title: 'Already in your wallet', text: 'You have this credential already. Nothing changed.'});
    return {credential};
  },

  signs: request => !onlySaves({request}),
  topic: a => (onlySaves(a) ? 'New credential' : 'Sign in'),
  summary: a => (onlySaves(a) ? `${a.requester.name} has a credential for you.` : signIn.summary(a)),
  Page,
  DetailPage,
  detailTitle: () => 'Credential',
  button: a => (onlySaves(a) ? 'Save credential' : 'Sign in'),

  // The answer itself is made and signed at delivery. The credential is saved first: one that cannot be
  // saved stops the request, so the requester never reads "signed in" for a credential that got lost.
  answer: async ({request, loaded, view, sessionScope, assertActive}) => {
    if (loaded.credential) await credentials().keepCredential(loaded.credential, {accountHash: sessionScope.accountHash, assertActive});
    return {details: onlySaves({request}) ? [] : [view]};
  },

  result: a => {
    const {loaded, identity, delivered} = a;
    if (onlySaves(a)) return {title: 'Credential saved', body: `${loaded.credential.card.name} is in this wallet now. It is from:`};
    const words = signIn.result(a);
    return loaded?.credential && !loaded.credential.held && delivered === 'post' ? {...words, body: `The credential is saved. You signed in as ${identity.name} to:`} : words;
  },
  homeLine: ({request, view}) => (onlySaves({request}) ? 'Has a credential for you' : view.makesId ? 'Can make an ID for you' : 'Asks you to sign in'),
  activityLine: a => (onlySaves(a) ? 'You saved a credential' : signIn.activityLine(a)),

  link: {
    id: LOGIN_CONSENT_REQUEST_VDXF_KEY.vdxfid,
    // Throws for a request that only the old screens take: the router then opens them. One with a context is
    // refused by the check, whatever else is in it.
    hexOf: data => {
      const request = new LoginConsentRequest(data);
      // The library makes objects of every list but this one.
      const {challenge} = request;
      challenge.attestations = (challenge.attestations || []).map(a => (a instanceof Attestation ? a : new Attestation(a.data, a.vdxfkey)));
      if (!hasContext(request) && oldScreenParts(request).length) throw new Error('Only the old screens take this login.');
      return request.toBuffer().toString('hex');
    },
    parse: hex => {
      const request = new LoginConsentRequest();
      request.fromBuffer(Buffer.from(hex, 'hex'));
      return request;
    },
    detailOf: request => request,
    check: request => checks().checkLogin(request),
    // No expiry in this format. The age of the signature is part of the check.
    assertInTime: () => {},
    // An ID on the chain that the login is for.
    constraintsOf: request => ({
      details: [
        new AuthenticationRequestOrdinalVDXFObject({
          data: new AuthenticationRequestDetails({recipientConstraints: [new RecipientConstraint({type: RecipientConstraint.REQUIRED_SYSTEM, identity: CompactIAddressObject.fromAddress(request.system_id)})]}),
        }),
      ],
    }),
    destinationOf: destinationOfLogin,
    offerOf,
    deliver: a => delivery().deliverLogin(a),
  },
};
