// The engine for React screens. Each hook only connects a part of the engine to the redux state and to
// the life of the screen; the rules are in the other files.
import BigNumber from 'bignumber.js';
import {useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useSelector, useStore} from 'react-redux';
import {useObjectSelector} from '../../../hooks/useObjectSelector';
import {selectAddressBlocklist} from '../../../selectors/settings';
import {MODE, moneyOf, withLimit} from './core';
import {ownAddresses, transferAssets, transferAvailability} from './assets';
import {carrySpendable, loadSpendable, refreshCoins, withSpendable} from './balances';
import {DEFAULT_CHOICE, chosenFeeKind, feeOfChoice, hasExportFee, loadExportFee, loadFeeQuote} from './fees';
import {createQuotes} from './quotes';
import {checkRecipient, isSaved, lookUpRecipient, RECIPIENT, savedRecipients} from './recipient';
import {loadNetworks, loadTargets, sendTarget} from './routes';
import {prepareReview} from './review';
import {clearSubmission, getSubmission, submitReview, subscribeSubmission} from './submit';

const problemOf = error => error?.problem ?? {kind: 'connection', message: 'Could not connect. Check your connection and try again.', retry: true};

// {assets, hidden}: the coins to choose from. options: transferAssets (assets.js).
export function useTransferAssets({mode = MODE.SEND, identityAddress = null, scan = null, all = false} = {}) {
  const scanAddress = scan?.address ?? null;
  const scanCoin = scan?.coinId ?? null;
  return useObjectSelector(
    useCallback(
      state => transferAssets(state, {mode, identityAddress, all, scan: scanAddress || scanCoin ? {address: scanAddress, coinId: scanCoin} : null}),
      [mode, identityAddress, all, scanAddress, scanCoin],
    ),
  );
}

// {canSend, canConvert, reason}: for the buttons that open the sheet.
export function useTransferAvailability({coinId = null, identityAddress = null} = {}) {
  return useObjectSelector(useCallback(state => transferAvailability(state, {coinId, identityAddress}), [coinId, identityAddress]));
}

// Prices in the display currency: core.js moneyOf.
export function useMoney() {
  const settings = useSelector(state => state.settings);
  const ledger = useSelector(state => state.ledger);
  return useMemo(() => moneyOf({settings, ledger}), [settings, ledger]);
}

// One request that depends on `key`. A later key drops the answer of an earlier one.
function useLoaded(key, load) {
  const [found, setFound] = useState({key: null, value: null, problem: null});
  const [round, setRound] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (key == null) return undefined;
    let alive = true;
    setFound({key, value: null, problem: null, loading: true});
    latest.current().then(
      value => alive && setFound({key, value, problem: null}),
      error => alive && setFound({key, value: null, problem: problemOf(error)}),
    );
    return () => {
      alive = false;
    };
  }, [key, round]);
  const retry = useCallback(() => setRound(r => r + 1), []);
  const own = found.key === key && key != null;
  return {value: own ? found.value : null, problem: own ? found.problem : null, loading: key != null && (!own || found.loading === true), retry};
}

const sourceKey = source => (source ? `${source.coin.id}|${source.channel}|${source.address}` : null);

const SPENDABLE_TIMEOUT_MS = 15000;
const SPENDABLE_AGAIN_MS = 30000;
// What the source can spend now: {source, checking, known, read}. The source has a smaller `balance` while an unconfirmed transaction
// holds a part of it (balances.js withSpendable), and is read again until that is in a block. checking: the first answer
// is on its way, or the one that read() asked for. known: there was an answer. Without one the balance of the wallet
// counts, but it is no maximum (useMaximum). active false: nothing is read.
export function useSpendable(source, active = true) {
  const store = useStore();
  const key = active ? sourceKey(source) : null;
  // before: the balance of the wallet at the read. now undefined: no answer yet.
  const [found, setFound] = useState({key: null, now: undefined, before: null});
  const latest = useRef(source);
  latest.current = source;
  const again = useRef(null);
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    let timer = null;
    const read = async () => {
      clearTimeout(timer);
      const asked = latest.current;
      const now = await withLimit(loadSpendable(asked, store.getState().authentication.activeAccount), SPENDABLE_TIMEOUT_MS).catch(() => undefined);
      if (!alive) return;
      setFound(old => (now !== undefined ? {key, now, before: asked.balance} : old.key === key ? {...old, asked: false} : {key, now, before: null}));
      // The balance of the wallet is an old one: the lists read it from there.
      if (now && !new BigNumber(now.confirmed ?? now.amount).isEqualTo(asked.balance)) refreshCoins({coinIds: [asked.coin.id], getState: store.getState, dispatch: store.dispatch});
      if (now === undefined || withSpendable(asked, now)?.waits) timer = setTimeout(read, SPENDABLE_AGAIN_MS);
    };
    again.current = () => {
      setFound(old => ({...old, asked: true}));
      read();
    };
    read();
    return () => {
      alive = false;
      again.current = null;
      clearTimeout(timer);
    };
    // Another balance in the wallet: something came in or went out.
  }, [key, source?.balance, store]);
  const own = key != null && found.key === key;
  return {
    source: useMemo(() => withSpendable(source, own ? carrySpendable(found.now, found.before, source.balance) : null), [source, own, found.now, found.before]),
    checking: key != null && (!own || found.asked === true),
    known: own && found.now !== undefined,
    read: useCallback(() => again.current?.(), []),
  };
}

// The MAX button: {press, unknown}. While nobody knows what the source can spend, a press reads it again and then fills
// the field. Any edit and another source end that wait, also when the field shows the same text again.
// unknown: {message, short} when that read gave no answer either.
//   spendable  of useSpendable; maximum: maximumAmount(); take: fills the field
//   entry      the object that holds what the user entered: a new one after each edit, null while its page is not shown
export function useMaximum({spendable, entry, maximum, take}) {
  const {source, checking, known, read} = spendable;
  const key = sourceKey(source);
  const [wanted, setWanted] = useState(null);
  const own = wanted != null && wanted.key === key && wanted.entry === entry;
  useEffect(() => {
    if (!wanted) return;
    if (!own) return setWanted(null);
    if (wanted.failed || checking) return;
    setWanted(known ? null : {...wanted, failed: true});
    if (known && !maximum.disabled) take();
  }, [wanted, own, checking]); // eslint-disable-line react-hooks/exhaustive-deps -- once for each press, when its read ends
  const press = () => {
    if (known) return take();
    setWanted({key, entry, failed: false});
    return read();
  };
  return {press, unknown: own && wanted.failed && !known && !checking ? MAXIMUM_UNKNOWN : null};
}
const MAXIMUM_UNKNOWN = Object.freeze({message: 'The maximum is not known yet. Press MAX again in a moment, or enter an amount.', short: 'The maximum is not known yet.'});

// The check of the recipient field while the user types; a VerusID is looked up after a short pause.
// {state, address, name, problem, checking, retry} (recipient.js RECIPIENT), and the lists of the page:
// {saved, own, canSave}. text: the field. The review looks a VerusID up once more by itself.
export function useRecipient({text, source, route}) {
  const store = useStore();
  const blocklist = useSelector(selectAddressBlocklist);
  const book = useObjectSelector(state => state.addressBook?.addresses ?? []);
  const own = useObjectSelector(useCallback(state => ownAddresses(state, route), [route]));
  const checked = useMemo(
    () => (source && route ? checkRecipient(text, {source, route, blocklist}) : {state: RECIPIENT.EMPTY, text: '', address: null, name: null, problem: null}),
    [text, source, route, blocklist],
  );
  const key = checked.state === RECIPIENT.LOOKUP ? `${sourceKey(source)}|${route.key}|${checked.text}` : null;
  const looked = useLoaded(key, async () => {
    await new Promise(resolve => setTimeout(resolve, 400));
    return lookUpRecipient(checked.text, {source, route, blocklist, account: store.getState().authentication.activeAccount});
  });
  const saved = useMemo(() => (source && route ? savedRecipients(book, {source, route, blocklist}) : []), [book, source, route, blocklist]);
  const result = key ? looked.value ?? checked : checked;
  return {
    ...result,
    checking: key != null && looked.value == null,
    // The page can go on. Without an answer it still can: the review checks again.
    canContinue: [RECIPIENT.VALID, RECIPIENT.UNAVAILABLE].includes(result.state),
    canSave: result.state === RECIPIENT.VALID && !isSaved(book, text),
    saved,
    own,
    retry: looked.retry,
  };
}

// "Arrives on": the networks load when `open` is true (a tap), and stay for this source.
// {target, networks, loading, problem, retry}. Before that: only the coin's own network.
export function useNetworks({source, open}) {
  const [asked, setAsked] = useState(null);
  const key = sourceKey(source);
  useEffect(() => {
    if (open && key) setAsked(key);
  }, [open, key]);
  const loaded = useLoaded(asked === key ? key : null, () => loadNetworks(source));
  const target = useMemo(() => loaded.value ?? (source ? sendTarget(source) : null), [loaded.value, source]);
  return {target, networks: target?.networks ?? [], loaded: loaded.value != null, loading: loaded.loading, problem: loaded.problem, retry: loaded.retry};
}

// "You receive": {targets, estimateSource, loading, problem, retry}.
export function useTargets(source) {
  const {value, loading, problem, retry} = useLoaded(sourceKey(source), () => loadTargets(source));
  return {targets: value?.targets ?? [], estimateSource: value?.estimateSource ?? null, loading, problem, retry};
}

const NO_QUOTES = Object.freeze({status: 'idle', route: null, output: null, rows: [], suggestion: null, problem: null});
const nothing = () => () => {};
// The estimates while the user types: quotes.js getState(), and pickRoute, checkMore, retry.
// target: one network of a target. amount: checkAmount().amount when it is valid, else null.
export function useQuotes({source, target, estimateSource, amount, rate}) {
  const key = source && target?.isConversion && target.routes.length ? `${sourceKey(source)}|${target.id}|${target.currencyId}|${target.networkId}` : null;
  const input = useRef(null);
  input.current = {source, target, estimateSource, rate};
  const [made, setMade] = useState(null);
  useEffect(() => {
    if (!key) return undefined;
    const value = createQuotes(input.current);
    setMade({key, value});
    return () => {
      value.close();
      setMade(now => (now?.value === value ? null : now));
    };
  }, [key]);
  // The estimates of another source or target are gone at once, not a render later.
  const quotes = made?.key === key ? made.value : null;
  useEffect(() => {
    quotes?.setAmount(amount);
  }, [quotes, amount]);
  const state = useSyncExternalStore(quotes?.subscribe ?? nothing, quotes?.getState ?? (() => NO_QUOTES));
  return useMemo(() => ({...state, pickRoute: k => quotes?.pickRoute(k), checkMore: () => quotes?.checkMore(), retry: () => quotes?.retry()}), [state, quotes]);
}

// The fee that a Verus coin pays to go to Ethereum: {fee, loading, problem, retry}; fee null for others.
export function useExportFee({source, target, route}) {
  const store = useStore();
  const applies = hasExportFee({source, route});
  const key = applies ? `${sourceKey(source)}|${target?.isConversion ? target.currencyId : ''}|${route.exportTo}|${route.via ?? ''}|${route.preconvert}` : null;
  const {value, loading, problem, retry} = useLoaded(key, () => loadExportFee({source, target, route, account: store.getState().authentication.activeAccount}));
  return {fee: value, loading, problem, retry};
}

// The fee that the user can choose (ETH, tokens, BTC): {kind, quote, choice, choose, fee, loading,
// problem, retry}. kind null: this payment has no choice. The choice counts for this payment only.
export function useNetworkFee({source, target, route}) {
  const minGasPriceGwei = useSelector(state => state.settings.generalWalletSettings?.minGasPriceGwei);
  const kind = chosenFeeKind({source, target, route});
  const key = kind ? `${kind}|${sourceKey(source)}|${minGasPriceGwei}` : null;
  const {value, loading, problem, retry} = useLoaded(key, () => loadFeeQuote({kind, source, minGasPriceGwei}));
  const [picked, setPicked] = useState({key: null, choice: DEFAULT_CHOICE, quote: null});
  const own = picked.key === key;
  const choice = own ? picked.choice : DEFAULT_CHOICE;
  const quote = (own ? picked.quote : null) ?? value;
  // now: the rates that the user chose from, when they are newer than the ones of here (a review that was prepared again).
  const choose = useCallback((next, now = null) => setPicked({key, choice: next, quote: now}), [key]);
  return {kind, quote, choice, choose, fee: feeOfChoice(quote, choice), loading, problem, retry};
}

// Prepares the review of a form (review.js prepareReview) and keeps the newest one.
// {review, problem, loading, prepare, show}. form null: nothing to prepare. It prepares again when
// `form` is another object, so the screen makes it with useMemo.
// A form with its own `prepare` (the advanced form, a burn: advanced.js) is prepared by that.
// show(review): the review of a CHANGED result takes the place of the old one.
export function useReview(form) {
  const [found, setFound] = useState({form: null, review: null, problem: null});
  const run = useRef(0);
  const prepare = useCallback(async () => {
    run.current += 1;
    const mine = run.current;
    if (!form) return;
    setFound(old => ({form, review: null, problem: null, last: old.review ?? old.last ?? null}));
    const result = await (form.prepare ? form.prepare(form) : prepareReview(form));
    if (mine === run.current) setFound(old => ({form, review: result.review ?? null, problem: result.problem ?? null, last: result.review ?? old.last ?? null}));
  }, [form]);
  useEffect(() => {
    prepare();
    return () => {
      run.current += 1;
    };
  }, [prepare]);
  const show = useCallback(
    review => {
      run.current += 1;
      setFound({form, review, problem: null, last: review});
    },
    [form],
  );
  const own = found.form === form && form != null;
  return {
    review: own ? found.review : null,
    problem: own ? found.problem : null,
    loading: form != null && (!own || (!found.review && !found.problem)),
    // The review before this one, for the page that stays while a new fee is prepared. Never send it.
    last: found.last ?? null,
    prepare,
    show,
  };
}

// The one send of the app: {step, review, result, submit, clear}. step: submit.js STEP, or null. While
// it is not null the sheet must not close. It also shows a send that started on a screen that is gone.
// Another session sees nothing of it, so the redux state (which session is open) counts too.
export function useSubmission() {
  const store = useStore();
  const subscribe = useCallback(
    listener => {
      const stops = [subscribeSubmission(listener), store.subscribe(listener)];
      return () => stops.forEach(stop => stop());
    },
    [store],
  );
  const state = useSyncExternalStore(subscribe, () => getSubmission(store.getState));
  return {...state, submit: submitReview, clear: clearSubmission};
}
