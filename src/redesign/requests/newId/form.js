// The page "ask for a new ID" of a request sheet (mock-up newid): the name with its live check, or the
// fixed name of the request, how long it takes, and one button. RequestSheet.js shows it in the place of
// the sign-in page when no ID fits, or when the user picks "Request a new ID" on the ID page.
import React, {useContext, useEffect, useRef, useState} from 'react';
import {ReactReduxContext} from 'react-redux';
import {createIdChecker, IDLE} from '../../credentials/freeIdCheck';
import {isNetworkFailure, withTimeLimit} from '../../credentials/credentialRequests';
import {FactsCard, Heading, InfoRow, LoadingState, NameField, Notice, RowsCard} from '../parts';
import {PROBLEM, problemOf} from '../problems';
import {whenText} from '../words';
import {askForId, assertNameFree, nameProblem, prepareOffer, shownFqn} from './ask';
import {ASKED_BEFORE, isOnItsWay, newIdOfRequest, useNewIds} from './store';

const PUBLIC_NAME = 'Everyone can see this name. You cannot change it later.';
const CHECK_TEXT = {
  checking: 'Checking…',
  free: 'This name is free.',
  unavailable: 'This name is taken. Try another one.',
  offline: 'Valu Wallet could not check this name. Check your connection and try again.',
};

// active: the page shows. offer: newId/offer.js, or null. why: the first words of the line under the
// heading. busy: the sheet's own lock (a ref): nothing closes the sheet while the order goes out.
// Returns {way, page, button, error, working, done}: way: the ID of this request that is on its way.
export function useNewIdForm({active, offer, request, hex, link, requester, why, expires, sessionScope, assertActive, assertInTime, busy, mounted}) {
  const store = useContext(ReactReduxContext)?.store;
  const {ids, failed: unread} = useNewIds(!!offer);
  const [attempt, setAttempt] = useState(0);
  // {ctx} or {problem}, or null while it loads.
  const [prepared, setPrepared] = useState(null);
  const [typed, setTyped] = useState('');
  const [check, setCheck] = useState(IDLE);
  const [send, setSend] = useState({phase: 'idle'});
  const record = offer ? newIdOfRequest(ids, offer) : null;
  // Also one with no clear answer yet: it is not asked for again.
  const way = isOnItsWay(record) || record?.reason === 'unsure' ? record : null;
  const ctx = prepared?.ctx ?? null;

  const wants = active && !!offer && !way;
  useEffect(() => {
    if (!wants) return undefined;
    let alive = true;
    setPrepared(null);
    withTimeLimit(prepareOffer({offer, request, account: store?.getState().authentication.activeAccount})).then(
      next => alive && setPrepared({ctx: next}),
      e => alive && setPrepared({problem: problemOf(e)}),
    );
    return () => {
      alive = false;
    };
  }, [wants, offer, request, store, attempt]);

  const name = ctx?.fixed ?? typed.trim();
  const wrong = ctx && name ? nameProblem(ctx, name, request) : null;
  const checkable = ctx && !ctx.exists && name && !wrong ? name : null;
  const checker = useRef(null);
  useEffect(() => {
    if (!ctx) return undefined;
    checker.current = createIdChecker({check: label => assertNameFree(ctx, label), onChange: setCheck});
    return () => {
      checker.current.stop();
      checker.current = null;
      setCheck(IDLE);
    };
  }, [ctx]);
  useEffect(() => {
    checker.current?.request(checkable, {now: ctx?.fixed != null});
  }, [checkable, ctx]);
  const shown = check.label === checkable ? check : IDLE;
  const free = !!ctx && !wrong && (ctx.exists || shown.status === 'available');
  const unchecked = shown.status === 'error' && shown.error !== 'unavailable';
  const working = send.phase === 'working';

  const submit = async () => {
    if (busy.current || !free) return;
    busy.current = true;
    setSend({phase: 'working'});
    try {
      const {record: asked, clear} = await askForId({ctx, name, request, hex, link, requester, sessionScope, getState: store.getState, assertActive, assertInTime});
      if (!mounted.current) return;
      setSend({
        phase: 'done',
        done: clear
          ? {title: 'Your ID is on its way', body: `${asked.fqn} takes about 5 minutes. ${offer.only ? 'Home shows when it is ready.' : 'Home shows when you can sign in.'} You asked:`}
          : {title: 'ID requested', body: `The answer was not clear. Home shows ${asked.fqn} when it is ready. You asked:`},
      });
    } catch (e) {
      if (!mounted.current) return;
      const known = problemOf(e);
      if (e?.refusal) {
        checker.current?.request(checkable, {now: true});
        return setSend({phase: 'idle', error: e.refusal === 'unavailable' ? CHECK_TEXT.unavailable : CHECK_TEXT.offline});
      }
      setSend({
        phase: 'idle',
        error:
          e?.code === ASKED_BEFORE ? `You asked for ${e.record?.fqn ?? 'this ID'} already. Home shows when it is ready.`
          : e?.code === 'SESSION_CHANGED' ? 'The profile changed. Nothing was sent.'
          : known.kind === 'expired' ? 'The request expired. Nothing was sent.'
          : e?.plain ? e.message
          : isNetworkFailure(e) ? PROBLEM.offline.text
          : 'This did not work. Nothing was sent. Try again.',
      });
    } finally {
      busy.current = false;
    }
  };

  if (!offer) return {way: null, page: null, button: null, error: null, working: false, done: null};

  const topic = offer.only ? 'New ID' : 'Sign in';
  const ready = offer.only ? 'Home shows when it is ready' : 'Home shows when you can sign in';
  const heading = body => <Heading title={`Request: ${topic}`} body={body} />;
  // row: the ID row of the sheet (a tap opens the ID page), or null.
  const page = row => {
    if (way) {
      return (
        <>
          {heading(`${requester} makes an ID for you.`)}
          {row}
          <RowsCard testID="new-id-way">
            <InfoRow icon="rowPerson" label={way.fqn} value={way.reason ? `${requester} did not confirm it yet` : 'On its way'} testID="new-id-way-name" />
            <InfoRow icon="rowClock" tone="quiet" label="It usually takes about 5 minutes" value={ready} />
          </RowsCard>
        </>
      );
    }
    const problem = unread ? {title: 'Not ready', text: 'Valu Wallet could not read its list of your new IDs. Close the app and open it again.'} : prepared?.problem;
    if (problem) {
      return (
        <>
          {heading(why)}
          {row}
          <Notice testID="new-id-problem" text={`${problem.title}. ${problem.text}`} action={problem.retry ? {label: 'Try again', onPress: () => setAttempt(a => a + 1), testID: 'new-id-retry'} : undefined} />
        </>
      );
    }
    const message = wrong ?? (shown.status === 'checking' ? CHECK_TEXT.checking : shown.status === 'available' ? CHECK_TEXT.free : shown.status === 'error' ? CHECK_TEXT[shown.error] ?? CHECK_TEXT.offline : PUBLIC_NAME);
    const bad = !!wrong || shown.status === 'error';
    return (
      <>
        {heading(why ? `${why} ${requester} can make one for you.` : `${requester} can make a new VerusID for you.`)}
        {row}
        {!ctx || ids == null ? (
          <LoadingState testID="new-id-loading" />
        ) : (
          <>
            {ctx.fixed ? (
              <>
                <FactsCard testID="new-id-fixed" rows={[{label: 'Your new ID', value: shownFqn(ctx, ctx.fixed)}]} />
                <Notice testID="new-id-fixed-note" text={bad ? message : `${requester} chose this name. ${PUBLIC_NAME}`} />
              </>
            ) : (
              <NameField
                label="Choose a name"
                value={typed}
                onChangeText={text => {
                  setTyped(text);
                  setSend(s => (s.phase === 'idle' ? {phase: 'idle'} : s));
                }}
                tail={ctx.tail}
                placeholder="yourname"
                message={message}
                tone={bad ? 'bad' : shown.status === 'available' ? 'good' : 'quiet'}
                mark={bad ? 'bad' : shown.status === 'checking' ? 'busy' : shown.status === 'available' ? 'good' : null}
                maxLength={64}
                disabled={working}
                testID="new-id-name"
              />
            )}
            <RowsCard testID="new-id-rows">
              <InfoRow icon="rowClock" tone="quiet" label="Ready in about 5 minutes" value={ready} testID="new-id-time" />
              {expires ? <InfoRow icon="rowClock" tone="quiet" label="The sign-in expires" value={whenText(expires)} testID="new-id-expires" /> : null}
              <InfoRow icon="rowPencil" label="The name, an address and a signature" value={`Sent to ${ctx.host}`} testID="new-id-sent" />
            </RowsCard>
          </>
        )}
      </>
    );
  };
  const button =
    way || unread || prepared?.problem
      ? null
      : unchecked
        ? {label: 'Check again', onPress: () => checker.current?.request(checkable, {now: true}), testID: 'new-id-check'}
        : {label: 'Request this ID', onPress: submit, disabled: !free || ids == null, loading: working, testID: 'new-id-request'};
  return {way, page, button, error: send.error ?? null, working, done: send.phase === 'done' ? send.done : null};
}
