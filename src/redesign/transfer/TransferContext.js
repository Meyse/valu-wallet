// The state of the open Send and Convert sheet, for all its pages: form.js plus what the engine says about
// it. The rules of the money are in engine/; this file only joins its hooks.
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {useSelector} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {
  ADDRESS_TYPE,
  checkAmount,
  currentSource,
  defaultSource,
  firstRoute,
  isReady,
  maximumAmount,
  maximumEntry,
  memoApplies,
  MODE,
  ownAddressType,
  switchUnit,
  amountDecimals,
  useExportFee,
  useMaximum,
  useMoney,
  useNetworks,
  useQuotes,
  useRecipient,
  useSpendable,
  useTargets,
  useTransferAssets,
  wholeAddressType,
} from './engine';
import {canReach, holdSource, moveRecipient, networkKeyOf, pickConvertSource, pickSendNetwork, pickSendSource, pickTarget, sendNetwork, setRecipient, startState, takeRequest, typeForNetwork, withoutPrice} from './form';

const TransferContext = createContext(null);
export const useTransfer = () => useContext(TransferContext);

// The source that the form holds (form.js) with the balance of now, else the one to start with. The start does not move
// to another address of the coin when that one gets the higher balance while the sheet is open, as long as `fits` holds.
function useSource(chosen, start, fits = () => true) {
  const kept = useRef(null);
  const stays = kept.current && start && kept.current.coin.id === start.coin.id && fits(kept.current);
  if (!stays) kept.current = start;
  const base = chosen ?? kept.current;
  // null once it is gone: another profile, a removed coin.
  return useObjectSelector(useCallback(state => (base ? currentSource(state, base) : null), [base]));
}

// checking: what the address can spend now is not known yet, so MAX waits.
const amountTools = ({entry, source, checking, rate, isConversion, isCrossChain, fee, update}) => {
  const decimals = source ? amountDecimals({coin: source.coin, isConversion, isCrossChain}) : 8;
  const maximum = source ? maximumAmount({coin: source.coin, balance: source.balance, isConversion, isCrossChain, exportFee: fee.fee, exportFeeLoading: fee.loading || checking}) : {amount: '0', disabled: true};
  return {
    rate,
    decimals,
    maximum,
    // Shown while the entry itself has no problem.
    waits: source?.waits ? {message: `Your last transaction is not confirmed yet. Until then you can’t use all of your ${source.coin.display_ticker}.`, short: 'Your last transaction is not confirmed yet.'} : null,
    text: entry.text,
    fiat: entry.fiat,
    // Every edit is a new entry, also when it gives the same text.
    setText: text => update({text, fiat: entry.fiat, kept: null}),
    setCoinAmount: text => update({text, fiat: false, kept: null}),
    takeMaximum: () => {
      const {text, fiat, kept = null} = maximumEntry({maximum, fiat: entry.fiat, rate});
      update({text, fiat, kept});
    },
    // Gives the new text, so the field can select it. Without a price only the way back to the coin is open.
    switchUnit: () => {
      const next = rate == null && entry.fiat ? withoutPrice(entry) : switchUnit({...entry, rate, decimals});
      if (!next) return null;
      const {text, fiat, kept = null} = next;
      update({text, fiat, kept});
      return text;
    },
  };
};

function useSend({entry, state, setSend}) {
  const {send} = state;
  const {request, coinId, cardId, identityAddress} = entry;
  const {assets, hidden} = useTransferAssets({mode: MODE.SEND, identityAddress, scan: request});
  const money = useMoney();
  const type = wholeAddressType(send.recipient);
  // The coins that can pay the recipient; a coin of the same network comes first.
  const fitting = useMemo(() => assets.filter(a => a.ready.some(s => canReach(s, send.recipient))), [assets, send.recipient]);
  const start = useMemo(() => {
    const given = coinId ? assets.find(a => a.id === coinId) : null;
    // The address with the most, of the ones that can pay the recipient: a private recipient needs the private one.
    if (given?.ready.length) return defaultSource({ready: given.ready.filter(s => canReach(s, send.recipient))}, cardId) ?? defaultSource(given, cardId);
    if (coinId) return null;
    // A scan that names no coin, and more than one fits: the user chooses.
    if (request && !request.coinId && assets.length !== 1) return null;
    const direct = type ? assets.find(a => a.ready.some(s => canReach(s, send.recipient) && ownNetworkFits(s, type))) : null;
    const asset = direct ?? fitting[0] ?? assets.find(a => a.ready.length) ?? null;
    return asset ? asset.ready.find(s => canReach(s, send.recipient)) ?? defaultSource(asset) : null;
  }, [assets, coinId, cardId, request, type, fitting, send.recipient]);
  const spendable = useSpendable(useSource(send.source, start, s => canReach(s, send.recipient)), state.mode === MODE.SEND);
  const {source, checking} = spendable;

  // The networks load at a tap on "Arrives on", and at once for an address of another network.
  const [asked, setAsked] = useState(false);
  const wanted = typeForNetwork(send.recipient);
  const elsewhere = Boolean(source && wanted) && !ownNetworkFits(source, wanted) && canReach(source, send.recipient);
  const networks = useNetworks({source, open: asked || elsewhere || send.networkId != null || send.askedNetworkId != null});
  const network = useMemo(() => sendNetwork(networks.networks, send), [networks.networks, send]);
  const route = useMemo(() => (network ? firstRoute(network) : null), [network]);
  // A request for another network: the same address can be right on both, so the user says where it arrives. With one
  // network there is nothing to choose; the notice then stays, here and on Review.
  const chooseNetwork = send.askedNetworkId != null && send.networkId == null && (!networks.loaded || networks.networks.length > 1);
  const notice = send.askedNetworkId != null && network?.networkId === send.askedNetworkId ? null : send.scanNotice;
  const found = useRecipient({text: send.recipient, source, route});
  // Until the networks are known, an address of another network is neither right nor wrong.
  const waiting = elsewhere && !networks.loaded;
  const recipient = waiting
    ? {...found, state: networks.problem ? 'unavailable' : 'lookup', problem: networks.problem, checking: networks.loading, canContinue: false, canSave: false, retry: networks.retry}
    : found;
  const fee = useExportFee({source, target: network, route});
  const isCrossChain = Boolean(route?.crossChain);
  const rate = source ? money.rate(source.coin.id) : null;
  const {text, fiat, kept} = send;
  const check = useMemo(
    () =>
      source
        ? checkAmount({coin: source.coin, channel: source.channel, text, fiat, rate, kept, balance: source.balance, held: source.held, isCrossChain, exportFee: fee.fee, exportFeeLoading: fee.loading})
        : {amount: '', valid: false, problem: null},
    [source, text, fiat, rate, kept, isCrossChain, fee.fee, fee.loading],
  );
  const update = useCallback(next => setSend(s => ({...s, ...next, asScanned: false})), [setSend]);
  const tools = amountTools({entry: send, source, checking, rate, isConversion: false, isCrossChain, fee, update});
  const {press: takeMaximum, unknown: maximumUnknown} = useMaximum({spendable, entry: state.mode === MODE.SEND ? send : null, maximum: tools.maximum, take: tools.takeMaximum});
  const hasMemo = Boolean(source) && memoApplies(source.channel, recipient.address ?? send.recipient);
  return {
    ...send,
    // The text of the field; `recipient` is what the check says about it.
    recipientText: send.recipient,
    assets,
    fitting,
    hidden,
    money,
    source,
    networks,
    network,
    route,
    recipient,
    fee,
    check,
    hasMemo,
    // A scanned request gives the address: it is no field then.
    fixed: Boolean(request),
    // The coin is chosen: a scan for another one does not fit any more.
    bound: Boolean(coinId || send.source),
    chooseNetwork,
    notice,
    canReview: Boolean(source && route) && isReady(source) && check.valid && recipient.canContinue && !chooseNetwork,
    hold: () => setSend(s => holdSource(s, source)),
    askNetworks: () => setAsked(true),
    pickSource: next => setSend(s => pickSendSource({...s, source: s.source ?? source}, next)),
    pickNetwork: id => setSend(s => pickSendNetwork(s, id)),
    setRecipient: to => setSend(s => setRecipient(s, to, {assets, pageCoin: coinId})),
    takeRequest: asks => setSend(s => takeRequest(s, asks, {assets})),
    setMemo: memo => update({memo}),
    ...tools,
    takeMaximum,
    maximumUnknown,
    job: () => ({source, target: network, route, amount: check.amount, recipient: send.recipient, memo: hasMemo ? send.memo : '', note: send.note, scanNotice: notice}),
  };
}
const ownNetworkFits = (source, type) => ownAddressType(source.coin) === (type === ADDRESS_TYPE.PRIVATE ? ADDRESS_TYPE.VERUS : type);

function useConvert({entry, state, setConvert}) {
  const {convert} = state;
  const {coinId, cardId, identityAddress, targetCurrencyId, payWith} = entry;
  const active = state.mode === MODE.CONVERT;
  const {assets, hidden} = useTransferAssets({mode: MODE.CONVERT, identityAddress});
  const money = useMoney();
  const start = useMemo(() => {
    if (coinId) return defaultSource(assets.find(a => a.id === coinId), cardId);
    // Before a launch: a coin that the launch accepts, the chain's own first.
    const accepted = (payWith ?? []).map(id => assets.find(a => a.ready.length && (a.coin.currency_id ?? a.id) === id)).find(Boolean);
    if (payWith) return defaultSource(accepted ?? null);
    return defaultSource(assets.find(a => a.ready.length) ?? null);
  }, [assets, coinId, cardId, payWith]);
  const spendable = useSpendable(useSource(convert.source, start), active);
  const {source, checking} = spendable;
  const targets = useTargets(active ? source : null);

  // The coin that a page of a coin before its launch asked for: chosen once.
  const preset = useRef(targetCurrencyId ?? null);
  const [askNetwork, setAskNetwork] = useState(null);
  useEffect(() => {
    if (!preset.current || !targets.targets.length) return;
    const found = targets.targets.find(t => t.networks.some(n => n.currencyId === preset.current));
    preset.current = null;
    if (!found) return;
    setConvert(c => pickTarget(c, found.id, found.networks.length === 1 ? networkKeyOf(found.networks[0]) : null));
    if (found.networks.length > 1) setAskNetwork(found.id);
  }, [targets.targets, setConvert]);

  const target = useMemo(() => targets.targets.find(t => t.id === convert.targetId) ?? null, [targets.targets, convert.targetId]);
  const network = useMemo(() => (!target ? null : target.networks.length === 1 ? target.networks[0] : target.networks.find(n => networkKeyOf(n) === convert.networkKey) ?? null), [target, convert.networkKey]);
  const rate = source ? money.rate(source.coin.id) : null;
  const {text, fiat, kept} = convert;
  const crossing = Boolean(network && firstRoute(network)?.crossChain);
  // The estimates do not wait for the bridge fee: their route decides which fee it is.
  const typed = useMemo(
    () => (source ? checkAmount({coin: source.coin, channel: source.channel, text, fiat, rate, kept, balance: source.balance, held: source.held, isConversion: true, isCrossChain: crossing}) : {amount: '', valid: false, problem: null}),
    [source, text, fiat, rate, kept, crossing],
  );
  const quotes = useQuotes({source, target: network, estimateSource: targets.estimateSource, amount: typed.valid ? typed.amount : null, rate: rate?.toFixed() ?? null});
  const route = useMemo(() => (network ? network.routes.find(r => r.key === quotes.route?.key) ?? firstRoute(network) : null), [network, quotes.route]);
  const fee = useExportFee({source, target: network, route});
  const check = useMemo(
    () =>
      source
        ? checkAmount({coin: source.coin, channel: source.channel, text, fiat, rate, kept, balance: source.balance, held: source.held, isConversion: true, isCrossChain: crossing, exportFee: fee.fee, exportFeeLoading: fee.loading})
        : {amount: '', valid: false, problem: null},
    [source, text, fiat, rate, kept, crossing, fee.fee, fee.loading],
  );
  const mine = useRecipient({text: '', source, route}).own;
  // "To: you", the address that pays when it can receive there.
  const self = useMemo(() => mine.find(o => o.address === source?.address) ?? mine[0] ?? null, [mine, source?.address]);
  const recipient = useRecipient({text: convert.to?.text ?? self?.address ?? '', source, route});
  const isLaunch = quotes.status === 'launch';
  const update = useCallback(next => setConvert(c => ({...c, ...next})), [setConvert]);
  const tools = amountTools({entry: convert, source, checking, rate, isConversion: true, isCrossChain: crossing, fee, update});
  const {press: takeMaximum, unknown: maximumUnknown} = useMaximum({spendable, entry: active ? convert : null, maximum: tools.maximum, take: tools.takeMaximum});
  // Of the amount that the field shows now.
  const settled = isLaunch || (['ready', 'failed'].includes(quotes.status) && quotes.amount === typed.amount);
  return {
    ...convert,
    assets,
    hidden,
    money,
    source,
    targets,
    target,
    network,
    route,
    quotes,
    fee,
    check,
    own: mine,
    self,
    recipient,
    isLaunch,
    askNetwork,
    networkAsked: () => setAskNetwork(null),
    canReview: Boolean(source && network && route) && isReady(source) && check.valid && settled && !quotes.checkingMore && (isLaunch || recipient.canContinue),
    hold: () => setConvert(c => holdSource(c, source)),
    pickSource: next => setConvert(c => pickConvertSource({...c, source: c.source ?? source}, next)),
    pickTarget: (id, key) => setConvert(c => pickTarget(c, id, key)),
    // to: {text}, or null for the user's own address.
    setTo: to => update({to}),
    ...tools,
    takeMaximum,
    maximumUnknown,
    job: () => ({
      source,
      target: network,
      route,
      amount: check.amount,
      recipient: isLaunch ? '' : recipient.text,
      estimateSource: targets.estimateSource,
      shown: isLaunch ? null : {output: quotes.output, marketPrice: quotes.marketPrice},
    }),
  };
}

// job: what Review prepares, set by Continue. One object for each press (Review.js).
export function TransferProvider({entry, onClose, children}) {
  const [state, setState] = useState(() => startState(entry));
  const setSend = useCallback(change => setState(s => ({...s, send: change(s.send)})), []);
  const setConvert = useCallback(change => setState(s => ({...s, convert: change(s.convert)})), []);
  const send = useSend({entry, state, setSend});
  const convert = useConvert({entry, state, setConvert});
  const [job, setJob] = useState(null);
  const book = useSelector(s => s.addressBook?.addresses);
  // The user's own name for an address, from the address book.
  const labelOf = useCallback(
    (...values) => {
      const wanted = values.filter(Boolean).map(v => String(v).toLowerCase());
      return (book ?? []).find(e => wanted.includes(String(e.address ?? '').trim().toLowerCase()))?.label ?? null;
    },
    [book],
  );
  // What the scan page does with a code: {take, onText} (ScanAddress.js).
  const scan = useRef(null);
  const scanFor = useCallback(next => {
    scan.current = next;
  }, []);
  // An end with no second try: {txid, message, coinId, title}. Without a title: the result is not known (Unclear in
  // TransferSheet.js).
  const [unclear, setUnclear] = useState(null);
  const value = {
    hidden: send.hidden,
    unclear,
    setUnclear,
    scan,
    scanFor,
    entry,
    mode: state.mode,
    setMode: mode => setState(s => ({...s, mode})),
    send,
    convert,
    job,
    setJob,
    labelOf,
    recipientMoved: (before, after) => setState(s => moveRecipient(s, before, after, {assets: send.assets, pageCoin: entry.coinId})),
    onClose,
  };
  return <TransferContext.Provider value={value}>{children}</TransferContext.Provider>;
}
