// An address for encrypted data (AppEncryptionRequest; mock-up encrypt). The app gets an address that is
// only for it, the viewing key of that address and, when it asks for one, the spending key, which is
// opened and approved by itself first. The keys are made and encrypted by the code of the old screen
// (appEncryptionRequestHandler.js) at the tap; they are never shown, kept or logged.
import React from 'react';
import {APP_ENCRYPTION_REQUEST_VDXF_KEY, AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';
import {assertRequestTimesValid} from '../../credentials/credentialRequests';
import {FactsCard, InfoRow, Notice, PageButton, RowsCard} from '../parts';
import {problemError, PROBLEM} from '../problems';
import {answerRows, approval, approvedBy, encryptedForOf, expiryOf, inSendTime} from '../requestFacts';

const SPENDING = {key: 'spending', title: 'Spending key'};
const DETAILS = {key: 'details', title: 'Details'};
const spendingOpen = a => a.view.spendingKey && !approvedBy('spending', a);

// A profile without a private (Z) seed cannot make the address. Final false: the request stays on Home.
const NO_SEED = {
  kind: 'noSeed',
  final: false,
  title: 'No private address',
  text: 'This profile has no private (Z) seed, so it cannot make this address. Open a profile that has a private address, or add a profile from its 24 recovery words. Then open this request again.',
};

// The seed is there, but its key is not loaded in this session (Verus Mobile: "Restart required").
const NOT_LOADED = {
  kind: 'keyNotLoaded',
  final: false,
  retry: true,
  title: 'Private address not ready',
  text: 'Valu Wallet did not load the private key of this profile yet. Close the app, open it again and unlock this profile. Then open this request again.',
};

const bytesOf = detail => detail.data.toBuffer().toString('hex');
// The app that the address is for: the requester, or another app that the request names.
const forOther = ({loaded, requester}) => loaded.appID !== requester.signer?.identityID;

function Page(a) {
  const {view, loaded, requester, destination, openDetail} = a;
  const {name} = requester;
  return (
    <>
      <RowsCard testID="encrypt-rows">
        <InfoRow
          icon="rowKey"
          tone="key"
          label={forOther(a) ? 'Address for one app only' : 'Address for this app only'}
          value={`${name} can send encrypted data to it`}
          sub={forOther(a) ? `For the app: ${loaded.appName}` : null}
          testID="encrypt-address"
        />
        <InfoRow icon="rowEye" tone="warning" label="Viewing key" value={`${name} can read what arrives there`} testID="encrypt-viewing" />
        {view.spendingKey ? (
          <InfoRow
            icon="rowWarning"
            tone="warning"
            label="Spending key"
            value={`${name} can spend what arrives there`}
            word={spendingOpen(a) ? 'High risk' : 'Checked'}
            wordTone={spendingOpen(a) ? 'warning' : undefined}
            onPress={() => openDetail(SPENDING)}
            hint="Shows what this key can do"
            testID="encrypt-spending"
          />
        ) : null}
        {answerRows({destination, expires: view.expires, encrypted: true, what: 'Address and keys'}).map(({key, ...row}) => (
          <InfoRow key={key} {...row} testID={`encrypt-${key}`} />
        ))}
      </RowsCard>
      <RowsCard testID="encrypt-more">
        <InfoRow icon="rowDocument" tone="quiet" label="Details" value="The app, the key numbers and who can open the answer" onPress={() => openDetail(DETAILS)} testID="encrypt-details" />
      </RowsCard>
    </>
  );
}

function DetailPage(a) {
  const {view, loaded, requester, setChoice, param, back} = a;
  const {name} = requester;
  if (param?.key === SPENDING.key) {
    const approve = () => {
      setChoice(approval('spending', a));
      back();
    };
    return (
      <>
        <Notice text={`With this key ${name} can spend all funds that arrive at this address, without asking you. It can also read all data that arrives there.`} testID="encrypt-spending-risk" />
        <Notice
          text={
            view.nested
              ? 'The key opens this address and the addresses made from it. It does not open the rest of your wallet.'
              : 'This is the main key for the app. It also opens every other address that the app gets for this ID and key number. It does not open the rest of your wallet.'
          }
          testID="encrypt-spending-scope"
        />
        <Notice text="You cannot take the key back. Share it only if you fully trust the app." testID="encrypt-spending-final" />
        {spendingOpen(a) ? <PageButton label="Allow the spending key" onPress={approve} testID="encrypt-spending-allow" /> : null}
      </>
    );
  }
  return (
    <FactsCard
      testID="encrypt-facts"
      rows={[
        {label: 'For the app', value: loaded.appName, sub: loaded.appName === loaded.appID ? undefined : loaded.appID},
        {label: 'Key number', value: String(view.number)},
        view.nested ? {label: 'For the ID in the app', value: loaded.nestedName, sub: loaded.nestedName === view.nested ? undefined : view.nested} : null,
        view.nested ? {label: 'Second key number', value: String(view.secondNumber)} : null,
        view.requestID ? {label: 'Request number', value: view.requestID} : null,
        {label: 'Only this address can open the keys', value: view.encryptTo},
        view.encryptedFor ? {label: 'The content of the answer is also encrypted for', value: view.encryptedFor} : null,
      ]}
    />
  );
}

export default {
  id: 'encryptionAddress',
  status: 'ready',
  detailKeys: [APP_ENCRYPTION_REQUEST_VDXF_KEY.vdxfid],
  // The sign-in detail next to it only limits the ID (the old handler skips its screen too).
  absorbs: [AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid],
  title: 'Share Address',
  needsId: true,
  idVerb: 'Share as',
  verb: 'share an address for encrypted data',

  read: ({request, detail}) => {
    const {checkedNativeIndex} = require('../../../utils/deeplink/validator/appEncryptionRequestValidator');
    const d = detail.data;
    const nested = d.hasSecondaryDerivationID();
    return {
      spendingKey: d.returnESK(),
      number: checkedNativeIndex(d.derivationNumber),
      nested: nested ? d.secondaryDerivationID.toIAddress() : null,
      secondNumber: nested ? checkedNativeIndex(d.secondaryDerivationNumber, 'secondary derivation number') : null,
      requestID: d.hasRequestID() ? d.requestID.toIAddress() : null,
      encryptTo: d.encryptResponseToAddress.toAddressString(),
      encryptedFor: encryptedForOf(request),
      expires: expiryOf(request),
      bytes: bytesOf(detail),
    };
  },
  load: async ({request, index}) => {
    const store = require('../../../store').default;
    const {CoinDirectory} = require('../../../utils/CoinData/CoinDirectory');
    const {assertShieldedSeedConfigured} = require('../../../utils/crypto/getKeyMaterial');
    const {handleAppEncryptionRequestVDXFObject} = require('../../../utils/deeplink/handlers/appEncryptionRequestHandler');
    const account = store.getState().authentication.activeAccount;
    try {
      assertShieldedSeedConfigured(account, CoinDirectory.getBasicCoinObj(request.signature.systemID.toIAddress()).id);
    } catch (e) {
      throw problemError(account?.seeds?.dlight_private != null ? NOT_LOADED : NO_SEED);
    }
    const {displayProps: p} = await handleAppEncryptionRequestVDXFObject(request, null, index);
    return {appID: p.appScopeID, appName: p.appScopeFqn, nestedName: p.derivationIdFqn};
  },

  topic: () => 'Private address',
  summary: ({requester}) => `${requester.name} asks for an address for encrypted data.`,
  step: ({view, requester}) => ({
    icon: view.spendingKey ? 'rowWarning' : 'rowKey',
    tone: view.spendingKey ? 'warning' : 'key',
    label: 'Share a private address',
    value: `${requester.name} can ${view.spendingKey ? 'read and spend' : 'read'} what arrives there`,
  }),
  Page,
  DetailPage,
  detailTitle: param => param?.title,
  button: a =>
    spendingOpen(a) ? {label: 'Check the spending key', opens: SPENDING} : a.view.spendingKey ? 'Share address and spending key' : 'Share address',

  answer: async a => {
    const {request, detail, index, view, identity, assertActive} = a;
    if (spendingOpen(a)) throw Object.assign(new Error('Check the spending key before you share.'), {plain: true});
    // Only what the page showed.
    if (bytesOf(detail) !== view.bytes) throw problemError(PROBLEM.invalid);
    const {processAppEncryptionRequest} = require('../../../utils/deeplink/handlers/appEncryptionRequestHandler');
    const {responseDetail} = await inSendTime(assertActive, guard =>
      processAppEncryptionRequest({
        request,
        detailIndex: index,
        responseSignerID: identity.iAddress,
        responseSignerSystemID: identity.systemID,
        assertActive: () => {
          guard();
          assertRequestTimesValid(request);
        },
      }),
    );
    assertActive();
    return {details: [responseDetail]};
  },

  result: ({view, identity, delivered, destination}) => {
    const what = view.spendingKey ? 'Address and spending key' : 'Address';
    return delivered === 'post'
      ? {title: `${what} shared`, body: `You shared as ${identity.name} with:`}
      : delivered === 'redirect'
        ? {title: 'Address opened', body: `Finish on ${destination.host}. You shared as ${identity.name} with:`}
        : {title: 'Address made', body: 'This request gives no address for the answer, so nothing was sent.'};
  },
  homeLine: ({view}) => (view.spendingKey ? 'Asks for a private address and its spending key' : 'Asks for a private address'),
  activityLine: ({view, delivered}) => (delivered === 'none' ? 'Made a private address' : view.spendingKey ? 'You shared a private address and its spending key' : 'You shared a private address'),
};
