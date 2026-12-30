// The pages of the Connect app sheet (types/connectApp.js): the first page and the ones one level down. What
// they show and do comes from connectAppFlow.js (`flow`).
import React, {useState} from 'react';
import {View} from 'react-native';
import {AppAuthorizationOfferRole} from 'verus-typescript-primitives';
import {PasswordField} from '../components/PasswordFields';
import {FieldGroup} from '../credentials/sheetKeyboard';
import ValuButton from '../components/ValuButton';
import {Choice, FactsCard, Heading, IdRow, InfoRow, LoadingState, Notice, RowsCard} from './parts';
import {whenText} from './words';
import {feeText, networkName} from './connectAppFlow';
import StepNotices from '../privateAddress/StepNotices';

const ROLE_WORDS = {storageIdentity: 'Storage ID', revocationIdentity: 'Revoke with', recoveryIdentity: 'Recover with'};
const ROLE_ICONS = {storageIdentity: 'rowDocument', revocationIdentity: 'rowKey', recoveryIdentity: 'rowRefresh'};
const OFFER_WORDS = {
  [AppAuthorizationOfferRole.STORAGE]: 'Shared storage',
  [AppAuthorizationOfferRole.AUTHORITY]: 'Your ID',
  [AppAuthorizationOfferRole.REVOCATION]: 'Revoke with',
  [AppAuthorizationOfferRole.RECOVERY]: 'Recover with',
};
const CHOICES = {gap: 12};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The engine gives the address when the node did not name the currency.
const currencyName = c => (c.name === c.currencyId ? networkName(c.currencyId) : c.name);
const giftWords = plan => [...(plan?.currencies || []).map(c => `${c.amount} ${currencyName(c)}`), ...(plan?.identities || []).map(i => i.fullyQualifiedName || i.identityAddress)];

// Who can take the ID back: the user must know when it is not the ID itself.
function recoveryLine(f) {
  if (f.giftedUser) return null;
  const who = f.recoveryID ? f.nameOf(f.recoveryID) : null;
  if (f.revoked) return `This ID is revoked. ${who} can recover it.`;
  if (!who || f.recoveryID === f.identity?.identityID) return null;
  return `${who} can replace the keys of this ID and spend its funds.`;
}

const storageNames = f => f.storage.bindings.map(b => (b.storageIdentity ? f.nameOf(b.storageIdentity, b.storageSystemID) : null)).filter(Boolean);

function feeLine(f) {
  const {details, loading, unaffordable, foreign} = f.fee;
  if (f.signingIn) return {value: 'None. This phone is already connected.'};
  if (loading || (f.checking && !details)) return {value: 'Checking the fee'};
  if (unaffordable) return {value: 'Balance too low'};
  if (!details) return {value: 'Not known yet'};
  const from = details.paidFromGift ? 'Paid from the gift' : /^i/.test(details.payer ?? '') ? `Paid from ${f.nameOf(details.payer, details.systemID)}` : ['Paid from your wallet', details.payer].filter(Boolean).join(' ');
  const pays = foreign ? `For the shared storage on ${networkName(details.systemID)}` : f.storageNetworks ? 'For the connection' : null;
  return {value: feeText(details), sub: [from, pays].filter(Boolean).join('. ')};
}

// What a gift pays for, once the fee is known: nothing of it may stay unseen.
function GiftFacts({f}) {
  const plan = f.fee.details?.giftAllocation;
  if (!plan || f.signingIn) return null;
  const unit = networkName(plan.currency);
  return (
    <FactsCard
      testID="connect-gift-facts"
      rows={[
        {label: `Stays at ${f.nameOf(plan.reserve.identityID)}`, value: `${plan.reserve.coins} ${unit}`},
        ...plan.storage.map(s => ({label: `To the storage ${f.nameOf(s.identityID)}`, value: `${s.coins} ${unit}`})),
      ]}
    />
  );
}

export function ConnectPage({flow: f, requester, openDetail, step}) {
  const {review, storage, gift, fee} = f;
  const channel = review.appEncryption;
  const recovery = recoveryLine(f);
  const names = storageNames(f);
  const feeRow = feeLine(f);
  const app = requester.app.name;
  return (
    <>
      {f.identity ? (
        <IdRow
          identity={{name: f.identityName, iAddress: f.identity.identityID}}
          verb={f.signingIn ? 'Sign in as' : 'Connect as'}
          onPress={f.users.length > 1 && !storage.locked && !f.acting ? () => openDetail({page: 'ids'}) : undefined}
        />
      ) : null}
      {step ? (
        <StepNotices
          step={step}
          why={step.needsId ? `${f.identityName} has no private address. The connection is saved encrypted on your ID, so your ID needs one.` : 'This profile has no private address. The connection is saved encrypted, so it needs one.'}
        />
      ) : null}
      {f.lookupError ? <Notice testID="connect-lookup-error" text={f.lookupError} action={{label: 'Try again', onPress: f.retry, testID: 'connect-lookup-retry'}} /> : null}
      {/* What stops the connection is above the rows: at the end of the page it was behind the button. */}
      {gift?.error && !gift.locked ? <Notice testID="connect-gift-error" text={gift.error} action={{label: 'Try again', onPress: f.retry, testID: 'connect-gift-retry'}} /> : null}
      {storage.error ? <Notice testID="connect-storage-error" text={storage.error} action={{label: 'Try again', onPress: f.retry, testID: 'connect-storage-retry'}} /> : null}
      {fee.error ? <Notice testID="connect-fee-error" text={fee.error} action={{label: 'Try again', onPress: f.retry, testID: 'connect-fee-retry'}} /> : null}
      <RowsCard testID="connect-rows">
        <InfoRow
          icon="rowPerson"
          label={f.signingIn ? 'Sign in' : f.addingPhone ? 'A new phone of this app' : 'Sends you requests'}
          value={
            f.signingIn
              ? `${requester.name} is already connected.`
              : `${requester.name} can send you requests as ${app}. You approve each one.`
          }
          sub={f.approvalProblem ? 'An earlier approval of this phone could not be checked, so it needs a new one.' : null}
          testID="connect-what"
        />
        <InfoRow icon="rowClock" tone="quiet" label="Stays connected" value="Until you disconnect it" testID="connect-stays" />
        {channel ? (
          <InfoRow
            icon="rowKey"
            tone={channel.returnESK ? 'warning' : 'key'}
            label="Encrypted channel"
            value={
              channel.returnESK
                ? 'The app gets the keys to read this data and to spend funds sent to its address.'
                : f.addingPhone
                  ? 'The app gets keys to read this data, also what your other phones saved.'
                  : 'The app gets keys to encrypt and read this data.'
            }
            word={channel.returnESK ? 'High risk' : null}
            wordTone="warning"
            onPress={() => openDetail({page: 'channel'})}
            testID="connect-channel"
          />
        ) : null}
        {storage.used && !f.signingIn ? (
          <InfoRow
            icon="rowDocument"
            tone="warning"
            label="Shared storage"
            value={
              storage.checking
                ? 'Checking the storage of this ID'
                : storage.kept && f.addingPhone
                  ? 'This phone can save data there and spend its funds, as your other phones can.'
                  : 'The app can save data there and spend funds sent to it.'
            }
            sub={names.length ? names.join(', ') : null}
            word={storage.complete ? null : 'Choose'}
            onPress={() => openDetail({page: 'storage'})}
            testID="connect-storage"
          />
        ) : null}
        {!storage.used && storage.offered && !storage.locked && !f.signingIn && f.identity ? (
          <InfoRow icon="rowDocument" tone="quiet" label="Add shared storage" value="Optional. The app keeps your data at an ID that you control." onPress={() => openDetail({page: 'storage'})} testID="connect-add-storage" />
        ) : null}
        {recovery ? <InfoRow icon="rowRefresh" tone="warning" label="Recovery" value={recovery} testID="connect-recovery" /> : null}
        {gift ? (
          <InfoRow
            icon="rowCoin"
            tone={gift.used ? 'action' : 'quiet'}
            label="Gift from the app"
            value={
              gift.waits
                ? 'Checked after your profile has a private address.'
                : !gift.used
                ? 'You are already connected to this app. The gift stays with the app.'
                : gift.locked
                  ? 'It needs a password.'
                  : gift.loading
                    ? 'Checking the gift'
                    : gift.plan
                      ? giftWords(gift.plan).join(', ') || 'Nothing is left in it.'
                      : gift.error
                        ? 'It could not be checked.'
                        : 'It pays for this connection.'
            }
            onPress={gift.waits ? undefined : () => openDetail({page: 'gift'})}
            testID="connect-gift"
          />
        ) : null}
        {review.status === 'review' ? <InfoRow icon="rowCoin" tone={fee.unaffordable ? 'warning' : 'action'} label="Network fee" {...feeRow} wordTone="warning" testID="connect-fee" /> : null}
        <InfoRow icon="rowGlobe" tone="quiet" label="All details" value={`Expires: ${whenText(review.expiryTime)}`} onPress={() => openDetail({page: 'details'})} testID="connect-details" />
      </RowsCard>
      <GiftFacts f={f} />
      {fee.foreign ? <Notice testID="connect-two-payments" text={`${f.storageNetworks === 1 ? 'The connection needs a second payment.' : 'The connection needs a payment for each network, and one of its own.'} After one block, Home shows the next one. The app is connected only after the last one.`} /> : null}
      {fee.resuming && fee.details && !fee.foreign ? <Notice testID="connect-resumed" text="The shared storage is ready. Only the connection is left." /> : null}
      {f.signingIn || review.status !== 'review' ? null : <Notice testID="connect-started" text={`Connect only if you started this. Your app must show the name ${requester.name}.`} />}
    </>
  );
}

// ---- One level down --------------------------------------------------------------------------------

const Choices = ({list, selected, onPick, testID}) => (
  <View accessibilityRole="radiogroup" style={CHOICES} testID={testID}>
    {list.map(c => (
      <Choice key={c.key} label={c.name} detail={c.refused ?? c.detail} disabled={!!c.refused} selected={c.key === selected} onPress={() => onPick(c)} testID={`${testID}-${c.identityID}`} />
    ))}
  </View>
);

function StoragePage({flow: f, back}) {
  const {storage} = f;
  // The role whose IDs show: a tap on it opens them under its card.
  const [at, setAt] = useState(null);
  const systemOf = b => b.storageSystemID || f.review.systemId;
  if (!storage.used) {
    return (
      <>
        <Heading title="Add shared storage" body="The app can sign with this ID: it saves your data there and can spend funds sent to it. You keep the keys to take it back." />
        <ValuButton label="Add storage" variant="accent" disabled={f.acting} onPress={() => f.setStorage(true)} testID="connect-storage-on" />
      </>
    );
  }
  const fixed = storage.locked || storage.checking || f.acting;
  return (
    <>
      <Heading title="Shared storage" body="The app can sign with this ID: it saves your data there and can spend funds sent to it. You keep the keys to take it back." />
      {storage.kept ? <Notice text="Your other phones of this app use the same storage." /> : null}
      {storage.bindings.map((b, index) => (
        <React.Fragment key={index}>
          <RowsCard testID={`connect-storage-${index}`}>
            {systemOf(b) !== f.review.systemId ? <InfoRow icon="rowGlobe" tone="quiet" label="Network" value={`${networkName(systemOf(b))}. It needs a payment of its own.`} /> : null}
            {Object.keys(ROLE_WORDS).map(field => {
              const still = fixed || (storage.kept && field === 'storageIdentity');
              return (
                <InfoRow
                  key={field}
                  icon={ROLE_ICONS[field]}
                  tone="key"
                  label={ROLE_WORDS[field]}
                  value={b[field] ? f.nameOf(b[field], systemOf(b)) : 'Choose an ID'}
                  onPress={still ? undefined : () => setAt(at?.index === index && at.field === field ? null : {index, field})}
                  hint="Shows the IDs you can choose"
                  testID={`connect-role-${index}-${field}`}
                />
              );
            })}
          </RowsCard>
          {at?.index === index ? (
            <Choices
              list={f.choicesFor(at.field, index)}
              selected={b[at.field] ? `${systemOf(b)}:${b[at.field]}` : null}
              onPick={c => {
                f.editStorage(index, at.field, c);
                setAt(null);
              }}
              testID="connect-role-choices"
            />
          ) : null}
          {at?.index === index && !f.choicesFor(at.field, index).length ? <Notice text="No ID in this profile can take this role." /> : null}
          {!fixed && !storage.kept && storage.bindings.length > 1 ? <ValuButton label={`Remove storage ${index + 1}`} variant="subtle" onPress={() => f.removeStorage(index)} testID={`connect-storage-remove-${index}`} /> : null}
        </React.Fragment>
      ))}
      {storage.checking ? <LoadingState /> : null}
      <Notice text={storage.error ?? (storage.someUnavailable ? 'New storage must be empty. An ID that another app uses is not in the list: take it back under Connected apps first.' : 'New storage must be empty.')} />
      {!fixed && !storage.kept ? <ValuButton label="Add another storage" variant="subtle" onPress={f.addStorage} testID="connect-storage-add" /> : null}
      {!fixed && storage.offered && !storage.required ? (
        <ValuButton
          label="Connect without storage"
          variant="subtle"
          onPress={() => {
            f.setStorage(false);
            back?.();
          }}
          testID="connect-storage-off"
        />
      ) : null}
    </>
  );
}

const GIFT_FIELD = {gap: 12};
function GiftPage({flow: f}) {
  const {gift} = f;
  const [text, setText] = useState('');
  const names = giftWords(gift.plan);
  return (
    <>
      <Heading title="Gift from the app" body={gift.used ? 'The gift can pay for this connection. What is in it becomes yours.' : 'You are already connected to this app, so the gift stays with the app.'} />
      {gift.used && gift.locked ? (
        <>
          <FieldGroup style={GIFT_FIELD}>
            <PasswordField label="Gift password" value={text} onChangeText={setText} error={!!gift.error} onSubmit={() => text && f.unlockGift(text)} returnKeyType="done" testID="connect-gift-password" />
            {gift.error ? <Notice text={gift.error} testID="connect-gift-wrong" /> : null}
          </FieldGroup>
          <ValuButton label="Unlock gift" variant="accent" disabled={!text || f.acting} loading={gift.loading} onPress={() => f.unlockGift(text)} testID="connect-gift-unlock" />
        </>
      ) : null}
      {gift.used && gift.loading && !gift.locked ? <LoadingState /> : null}
      {gift.used && names.length ? (
        <RowsCard testID="connect-gift-list">
          {gift.plan.currencies.map(c => (
            <InfoRow key={`${c.systemId}:${c.currencyId}`} icon="rowCoin" label={currencyName(c)} value={String(c.amount)} />
          ))}
          {gift.plan.identities.map(i => (
            <InfoRow key={`${i.systemId}:${i.identityAddress}`} icon="rowPerson" label={f.nameOf(i.identityAddress, i.systemId)} value="Yours after its keys move to you" />
          ))}
        </RowsCard>
      ) : null}
      {gift.canSwitch ? (
        gift.used ? (
          <ValuButton label="Continue without the gift" variant="subtle" disabled={f.acting} onPress={() => f.useGift(false)} testID="connect-gift-off" />
        ) : (
          <ValuButton label="Use the gift instead" variant="subtle" disabled={f.acting} onPress={() => f.useGift(true)} testID="connect-gift-on" />
        )
      ) : null}
    </>
  );
}

function ChannelPage({flow: f}) {
  const spends = f.review.appEncryption?.returnESK;
  return (
    <RowsCard testID="connect-channel-rows">
      <InfoRow icon="rowKey" tone="key" label="The app gets" value="The address of the channel and the keys to read it. It can encrypt and read data for storage or sharing." />
      {spends ? <InfoRow icon="rowWarning" tone="warning" label="The app also gets" value="The key that spends. It can spend funds sent to the address of the channel." word="High risk" wordTone="warning" /> : null}
      <InfoRow
        icon="lockSmall"
        tone="quiet"
        label="Stays in the wallet"
        value={f.signingIn ? 'Your recovery phrase. The app gets the keys when you sign in.' : 'Your recovery phrase. The app gets the keys only after the connection is on the network.'}
      />
    </RowsCard>
  );
}

function DetailsPage({flow: f, requester, destination}) {
  const {review, storage} = f;
  const keys = review.delegateAuthorities || [];
  return (
    <>
      <FactsCard
        copy
        testID="connect-facts"
        rows={[
          {label: 'App', value: requester.app.name, ...(requester.app.name === review.appId ? null : {sub: review.appId})},
          review.appSystemId && review.appSystemId !== review.systemId ? {label: 'App network', value: networkName(review.appSystemId)} : null,
          {label: 'Phone', value: requester.name, ...(requester.name === review.delegateId ? null : {sub: review.delegateId})},
          {label: 'Network', value: networkName(review.systemId)},
          f.identity ? {label: 'Your ID', value: f.identityName, ...(f.identityName === f.identity.identityID ? null : {sub: f.identity.identityID})} : null,
          f.recoveryID ? {label: 'Can recover your ID', value: f.nameOf(f.recoveryID), ...(f.nameOf(f.recoveryID) === f.recoveryID ? null : {sub: f.recoveryID})} : null,
          destination?.host ? {label: 'The answer goes to', value: destination.host} : null,
          {label: 'Expires', value: whenText(review.expiryTime)},
        ]}
      />
      {keys.length ? (
        <>
          <Heading title="Keys of the phone" body={`${review.delegateThreshold} of ${plural(keys.length, 'key')} must sign. The connection holds every key below.`} titleTestID="connect-keys-title" bodyTestID="connect-keys" />
          <FactsCard copy testID="connect-key-list" rows={keys.map((k, i) => ({label: `Key ${i + 1}`, value: k}))} />
        </>
      ) : null}
      {storage.bindings.map((b, index) => (
        <FactsCard
          key={index}
          copy
          testID={`connect-storage-facts-${index}`}
          rows={[
            {label: 'Storage network', value: networkName(b.storageSystemID || review.systemId)},
            ...Object.keys(ROLE_WORDS).map(field => (b[field] ? {label: ROLE_WORDS[field], value: f.nameOf(b[field], b.storageSystemID), sub: b[field]} : null)),
          ]}
        />
      ))}
      {review.offers?.length ? (
        <>
          <Heading title="Offered by the app" titleTestID="connect-offers-title" />
          <RowsCard testID="connect-offers">
            {review.offers.map((o, i) => (
              <InfoRow key={i} icon="rowPerson" tone="quiet" label={OFFER_WORDS[o.role]} value={f.nameOf(o.identityID, o.systemID)} sub={o.systemID !== review.systemId ? networkName(o.systemID) : null} />
            ))}
          </RowsCard>
        </>
      ) : null}
    </>
  );
}

export function ConnectDetailPage(props) {
  const {flow: f, param, back} = props;
  if (param?.page === 'ids') {
    return (
      <Choices
        list={f.users}
        selected={f.identity ? `${f.identity.systemID}:${f.identity.identityID}` : null}
        onPick={c => {
          if (f.acting) return;
          f.chooseIdentity(c);
          back?.();
        }}
        testID="connect-ids"
      />
    );
  }
  if (param?.page === 'storage') return <StoragePage {...props} />;
  if (param?.page === 'gift' && f.gift) return <GiftPage {...props} />;
  if (param?.page === 'channel') return <ChannelPage {...props} />;
  return <DetailsPage {...props} />;
}
