// Sign in (AuthenticationRequest; mock-ups signin, signin-done). One page, one tap. The answer is the
// one of the old screen (AuthenticationRequestInfo.js): an AuthenticationResponse with the request's
// ID, signed by the chosen VerusID. An example of a finished type; the contract is in ../registry.js.
import React from 'react';
import {
  AUTHENTICATION_REQUEST_VDXF_KEY,
  AuthenticationResponseDetails,
  AuthenticationResponseOrdinalVDXFObject,
  PROVISION_IDENTITY_DETAILS_VDXF_KEY,
} from 'verus-typescript-primitives';
import {InfoRow, Notice, RowsCard} from '../parts';
import {sentToLine, whenText} from '../words';

const WHAT_LEAVES = 'Your ID and a signature';

function Page({view, requester, destination}) {
  return (
    <>
      <RowsCard testID="signin-rows">
        {requester.app ? <InfoRow icon="rowPerson" tone="quiet" label="Connected app" value={requester.app.name} sub={`Phone: ${requester.name}`} testID="signin-app" /> : null}
        <InfoRow icon="rowPencil" label={WHAT_LEAVES} value={sentToLine(destination, view)} testID="signin-sent" />
        {view.expires ? <InfoRow icon="rowClock" tone="quiet" label="Expires" value={whenText(view.expires)} testID="signin-expires" /> : null}
      </RowsCard>
      {view.asksStorage ? (
        <Notice
          testID="signin-storage"
          text={
            requester.app
              ? `The answer also names the storage IDs that you share with ${requester.app.name}.`
              : `${requester.name} also asks which of your IDs hold its data. Valu Wallet does not send that list.`
          }
        />
      ) : null}
    </>
  );
}

export default {
  id: 'signIn',
  status: 'ready',
  detailKeys: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
  // An offer to make an ID (types/newId.js) belongs to the sign-in.
  absorbs: [PROVISION_IDENTITY_DETAILS_VDXF_KEY.vdxfid],
  title: 'Sign In',
  needsId: true,
  idVerb: 'Sign in as',
  inline: true,
  verb: 'sign in',

  // A sign-in code with no end and no number of its own (a poster) can be used again.
  repeats: request => {
    const data = request.details.find(d => d.getIAddressKey() === AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid)?.data;
    return !!data && !data.hasExpiryTime() && !data.hasRequestID() && !request.hasRequestID();
  },

  read: ({request, detail}) => ({
    // The old screen answers with the ID of the envelope, else the one of the detail.
    requestID: request.requestID ?? detail.data.requestID ?? null,
    expires: detail.data.hasExpiryTime() ? detail.data.expiryTime.toNumber() : null,
    encrypted: request.hasEncryptResponseToAddress(),
    asksStorage: detail.data.returnStorageIdentities(),
  }),

  topic: () => 'Sign in',
  // A phone of a connected app asks for that app: the page names both.
  summary: ({requester}) =>
    requester.app ? `${requester.app.name} asks you to sign in with your VerusID. Its phone ${requester.name} sent this.` : `${requester.name} asks you to sign in with your VerusID.`,
  // It has no page of its own in a request with more steps: this row says what the page says.
  step: ({view, destination, requester}) => ({
    icon: 'rowPerson',
    label: 'Sign in',
    value: `${WHAT_LEAVES}. ${sentToLine(destination, view)}`,
    sub: [requester?.app ? `For ${requester.app.name}` : null, view.expires ? `Expires: ${whenText(view.expires)}` : null].filter(Boolean).join('. ') || null,
  }),
  Page,
  button: () => 'Sign in',

  answer: async ({view}) => ({
    details: [
      new AuthenticationResponseOrdinalVDXFObject({
        data: new AuthenticationResponseDetails(view.requestID ? {requestID: view.requestID} : undefined),
      }),
    ],
  }),

  result: ({identity, delivered, destination}) =>
    delivered === 'post'
      ? {title: 'You are signed in', body: `You signed in as ${identity.name} to:`}
      : delivered === 'redirect'
        ? {title: 'Sign-in opened', body: `Finish on ${destination.host}. You sign in as ${identity.name} to:`}
        : {title: 'Sign-in signed', body: `You signed as ${identity.name}. This request gives no address, so nothing was sent.`},
  homeLine: () => 'Asks you to sign in',
  activityLine: ({identity, delivered}) => (delivered === 'none' ? `Signed as ${identity.name}` : `You signed in as ${identity.name}`),
};
