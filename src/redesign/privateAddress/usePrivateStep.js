// The private address step on a screen: a request sheet (requests/RequestSheet.js) or the Private address page. The work is
// in step.js; this file holds what shows.
//   target   {systemID, identity: {iAddress, name} or null}, or null: no step here.
//   closing  what the user reads about leaving while the network confirms: 'home', 'link' or 'page' (WAIT).
//   onAdded  runs once when all of it is there: the request goes on.
//   onNothing  runs when the first look finds nothing missing: what the screen knows is old.
// Returns {label, needsId, phase, title, text, tx, error, found, busy, working, tap, retry, sheet}:
//   phase    null, 'checking', 'offer' (tap() leads to the confirm sheet), 'refused' (title and text say why),
//            'waiting' (tx: the update on its way), 'added', 'failed' (retry()), 'nothing' (nothing was missing).
//   needsId  the ID lacks it on the chain; false: only the profile lacks it.
//   working  the user confirmed: nothing closes the screen until it ends.
//   found    another object for each thing that the step found (StepNotices.js).
//   sheet    the confirm sheet, to draw on the screen.
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {AppState, useWindowDimensions} from 'react-native';
import Icon from '../components/Icon';
import Sheet from '../components/Sheet';
import {Text} from '../components/Text';
import {FactsCard} from '../requests/parts';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {assertSession, sessionNow} from './keys';
import {checkStep, prepareStep, runStep, wordsOf} from './step';

export const POLL_MS = 10000;
const LONG_MS = 5 * 60 * 1000;
const LABEL = 'Add private address';
// On a narrow screen with large text (320 dp at 200 %) the button cuts LABEL off; the title above still says what it adds.
// SHORT_UNDER is the screen width per text scale: 360 dp at 200 % still shows LABEL.
const SHORT_LABEL = 'Add address';
const SHORT_UNDER = 180;
const WAIT = {
  home: 'You can close this: the request waits on Home.',
  link: 'Keep this open. If you close it, open the request again later.',
  page: 'You can leave this page.',
};
export const waitText = (record, closing) => `${Date.now() - record.at > LONG_MS ? 'The network needs longer than usual.' : 'This takes about 1 minute.'} ${WAIT[closing]}`;

function confirmWords({profile, id, fee, payer}, identity) {
  const words = 'No new words to save. Recovering your profile brings it back.';
  return {
    body: !id ? 'Valu Wallet adds it to your profile.' : profile ? `Valu Wallet adds it to your profile and to ${identity.name}.` : `Valu Wallet adds the private address of this profile to ${identity.name}.`,
    // An ID that pays is named: its money goes, not the wallet's.
    facts: [profile ? {label: 'Made from', value: 'Your recovery phrase'} : null, id ? {label: 'Network fee', value: fee} : null, id && payer.address.startsWith('i') ? {label: 'Paid from', value: payer.name} : null],
    note: profile ? words : 'The name and the keys of your ID stay the same.',
  };
}

const NONE = {phase: null};
export function usePrivateStep({target: wanted, closing = 'home', onAdded, onNothing}) {
  const styles = useStyles();
  const {width, fontScale} = useWindowDimensions();
  // The text grows to 200 % at most (components/Text.js).
  const label = width / Math.min(fontScale, 2) < SHORT_UNDER ? SHORT_LABEL : LABEL;
  const [busy, setBusy] = useState(null); // 'preparing' | 'sending'
  // The step changes what the screen knows of the profile while it runs: it stays about the same ID until it ends.
  const held = useRef(null);
  if (busy !== 'sending') held.current = wanted;
  const target = held.current;
  const key = target ? `${target.systemID}|${target.identity?.iAddress ?? ''}` : null;
  const [attempt, setAttempt] = useState(0);
  // {key, phase, title, text, record}. The state of another target counts as "checking".
  const [state, setState] = useState(NONE);
  const [error, setError] = useState(null);
  const [plan, setPlan] = useState(null); // the confirm sheet: what it shows is what goes out
  const lock = useRef(false);
  const latest = useRef({});
  latest.current = {target, onAdded, onNothing, key};
  // The page and the session that the step began with.
  const [scope] = useState(sessionNow);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Shows what checkStep, prepareStep or runStep found, when it still is about this target.
  const show = useCallback((forKey, found) => {
    if (!mounted.current || latest.current.key !== forKey) return;
    if (found.added) {
      setState({key: forKey, phase: 'added'});
      latest.current.onAdded?.();
    } else if (found.waiting) setState({key: forKey, phase: 'waiting', record: found.waiting});
    else if (found.refused) setState({key: forKey, phase: 'refused', ...found.refused});
    else if (found.profile || found.id) setState({key: forKey, phase: 'offer', needsId: found.id});
    else {
      setState({key: forKey, phase: 'nothing'});
      latest.current.onNothing?.();
    }
  }, []);
  const fail = useCallback((forKey, e) => {
    if (mounted.current && latest.current.key === forKey) setState({key: forKey, phase: 'failed', text: wordsOf(e).text});
  }, []);

  useEffect(() => {
    setError(null);
    setPlan(null);
    if (!key) return undefined;
    let alive = true;
    setState({key, phase: 'checking'});
    checkStep(latest.current.target).then(
      found => alive && show(key, found),
      e => alive && fail(key, e),
    );
    return () => {
      alive = false;
    };
  }, [key, attempt, show, fail]);

  // The network confirms: looked up again and again, and when the app comes to the front.
  const phase = key ? (state.key === key ? state.phase : 'checking') : state.phase === 'added' ? 'added' : null;
  const waiting = phase === 'waiting';
  useEffect(() => {
    if (!waiting) return undefined;
    let looking = false;
    const look = () => {
      if (looking) return;
      looking = true;
      checkStep(latest.current.target)
        // Nothing is missing now: the ID has it.
        .then(found => show(key, !found.waiting && !found.refused && !found.profile && !found.id ? {added: true} : found))
        .catch(() => {}) // The next look can work.
        .finally(() => {
          looking = false;
        });
    };
    const timer = setInterval(look, POLL_MS);
    const sub = AppState.addEventListener('change', s => s === 'active' && look());
    return () => {
      clearInterval(timer);
      sub?.remove?.();
    };
  }, [waiting, key, show]);

  const once = async (name, work) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(name);
    setError(null);
    const forKey = key;
    try {
      await work(forKey);
    } catch (e) {
      if (mounted.current) {
        setPlan(null);
        if (latest.current.key === forKey) setError(wordsOf(e));
      }
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(null);
    }
  };
  const tap = () =>
    once('preparing', async forKey => {
      const found = await prepareStep(target);
      if (!mounted.current || latest.current.key !== forKey) return;
      if (found.profile || found.id) setPlan(found);
      else show(forKey, found.refused || found.waiting ? found : {added: true});
    });
  const agree = () =>
    once('sending', async forKey => {
      const done = await runStep(target, plan, () => {
        if (!mounted.current) throw Object.assign(new Error('The page was closed.'), {code: 'SESSION_CHANGED'});
        assertSession(scope);
      });
      if (mounted.current) setPlan(null);
      show(forKey, done);
    });

  // The sheet keeps its words while it closes.
  const shown = useRef(null);
  if (plan) shown.current = confirmWords(plan, target?.identity);
  const words = shown.current;
  const sending = busy === 'sending';
  const cancel = () => !lock.current && setPlan(null);
  return {
    label,
    needsId: state.needsId === true,
    phase,
    title: state.title,
    text: waiting ? waitText(state.record, closing) : state.text,
    tx: waiting ? [{txid: state.record.txid, systemId: state.record.systemID}] : null,
    error: key ? error : null,
    found: state,
    busy: busy != null || phase === 'checking' || waiting,
    working: sending,
    isBusy: () => lock.current,
    asking: !!plan,
    tap,
    retry: () => (phase === 'failed' || phase === 'nothing' ? setAttempt(n => n + 1) : tap()),
    sheet: (
      <Sheet
        visible={!!plan}
        onClose={cancel}
        swipe={!sending}
        holdsAction
        facts
        icon={<Icon name="send48" />}
        title="Add a private address?"
        body={words?.body}
        testID="private-confirm"
        buttons={[
          {label, variant: 'accent', onPress: agree, loading: sending, testID: 'private-confirm-add'},
          {label: 'Cancel', onPress: cancel, disabled: sending, testID: 'private-confirm-cancel'},
        ]}>
        <FactsCard rows={words?.facts} testID="private-confirm-facts" />
        {words?.note ? <Text style={[type.body, styles.muted]}>{words.note}</Text> : null}
      </Sheet>
    ),
  };
}

const useStyles = themedStyles(colors => ({muted: {color: colors.textSecondary}}));
