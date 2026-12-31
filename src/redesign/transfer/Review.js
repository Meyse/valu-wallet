// Review: exactly what is signed, and the one button that signs it. Every value on this page comes from the
// frozen review of the engine (engine/review.js); the button sends that object and nothing else. The form
// gives only the skeleton while the first review is prepared.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Platform, View} from 'react-native';
import BigNumber from 'bignumber.js';
import NetInfo from '@react-native-community/netinfo';
import {usePreventRemove} from '@react-navigation/native';
import {useSelector} from 'react-redux';
import {openUrl} from '../../utils/linking';
import CopyButton from '../components/CopyButton';
import {Text} from '../components/Text';
import ValuButton, {TextLink} from '../components/ValuButton';
import {useConfirmUser} from '../components/useConfirmUser';
import {useReduceMotion} from '../components/stackMotion';
import {useHoldSheet} from '../requests/oneSheet';
import {fonts, type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {amountText, currencyDisplay, getSubmission, priceText, shortAddress, subscribeSubmission, useMoney, useNetworkFee, useReview, useSubmission} from './engine';
import {isName} from './addressSheets';
import {publishDone} from './done';
import {FeeSheet, feeTitle, SpeedSheet} from './feeSheets';
import PartSheet from './PartSheet';
import {ROUTES} from './routes';
import {wide} from './SendRecipient';
import {EstimateSheet, PriceSheet} from './sheets';
import TransferPage, {useCramped} from './TransferPage';
import {useTransfer} from './TransferContext';
import {Card, Disc, FactRow, IconButton, Logo, Message, Paragraph, Skeleton, TextButton} from './ui';
import LineIcon from './icons';
import {ABOUT, BUSY_TEXT, changedText, coinText, feeAmount, feeText, forKind, LOST_TEXT, NOT_CONFIRMED, problemText, sourceTitle, withoutNothingSent, wrapName} from './words';

const IS_IOS = Platform.OS === 'ios';
const VERB = {send: 'Send', convert: 'Convert', preconvert: 'Convert at launch', burn: 'Burn'};
const WORKING = {send: 'Sending…', convert: 'Converting…', preconvert: 'Converting…', burn: 'Burning…'};
const KIND_OF_LEVEL = {info: 'info', warning: 'warning', danger: 'error'};
const feeTone = {danger: 'danger', warning: 'warning'};
// A send takes seconds; a token over the bridge first waits for its approval in a block.
const SLOW_AFTER_MS = 20000;
// Problems that a new try can solve.
const RETRY = new Set(['connection', 'offline', 'fee', 'prepare', 'changed', 'unconfirmed']);

export default function Review({navigation}) {
  const {job, onClose, labelOf, setUnclear, hidden} = useTransfer();
  const styles = useStyles();
  const money = useMoney();
  const biometry = useSelector(state => state.authentication.activeAccount?.biometry === true);
  const submission = useSubmission();
  const user = useConfirmUser({body: 'Enter your Valu password to confirm this payment.', action: 'Confirm'});
  const fee = useNetworkFee({source: job?.source, target: job?.target, route: job?.route});
  // With a fee to choose the review waits for the rates of now; an own Bitcoin rate works without them.
  const feeReady = !fee.kind || fee.quote != null || fee.choice.id === 'custom';
  const form = useMemo(() => (job && feeReady ? {...job, feeChoice: fee.kind ? fee.choice : null, feeQuote: fee.kind ? fee.quote : null} : null), [job, feeReady, fee.kind, fee.choice, fee.quote]);
  const prepared = useReview(form);
  // What the last press gave: {kind, text, approval}. It stays until the next press.
  // approval: the coins were not sent, but an approval of the token was.
  const [note, setNote] = useState(null);
  const [asking, setAsking] = useState(null);
  // The questions that the user said yes to, for one review only: another one asks again.
  const [accepted, setAccepted] = useState({review: null, kinds: []});
  const acceptedFor = shown => (accepted.review === shown ? accepted.kinds : []);
  const [sheet, setSheet] = useState(null);
  const close = () => setSheet(null);
  const scroll = useRef(null);
  const still = useReduceMotion();
  const cramped = useCramped();

  // A send that runs, also one that an earlier sheet started: its own review shows, never another one.
  const busy = submission.step != null;
  const running = useRef(null);
  if (busy) running.current = submission.review;
  // A request link that comes in while a send runs waits for its end: its sheet would open over this one, and iOS
  // takes it away when this one closes.
  useHoldSheet(busy);
  // The last step that this page saw, until its result came.
  const seen = useRef(null);
  if (busy) seen.current = submission.step;
  // Heard at once, not at the next render: a payment on its way must never count as not sent.
  useEffect(() => subscribeSubmission(() => (seen.current = getSubmission().step ?? seen.current)), []);
  const review = busy ? submission.review : prepared.review ?? prepared.last ?? (job ? null : running.current);
  const current = !busy && prepared.review != null && prepared.review === review;
  // Nothing leaves this page while a send runs: no Back, no drag, no X.
  usePreventRemove(busy, () => {});

  const {result, clear} = submission;
  // Each result is taken once, by the page that is open.
  const take = useRef(null);
  take.current = () => {
    seen.current = null;
    const sent = submission.review;
    clear();
    if (result.status === 'sent') {
      publishDone({kind: 'sent', review: sent, txid: result.txid, label: labelOf(sent.to.address, sent.to.name)});
      onClose();
    } else if (result.status === 'unclear') {
      setUnclear({txid: result.txid, message: forKind(result.problem.message, sent.mode === 'convert'), coinId: sent.pay.coinId});
      navigation.reset({index: 0, routes: [{name: ROUTES.UNCLEAR}]});
    } else if (result.status === 'changed') {
      prepared.show(result.review);
      setNote({kind: 'warning', text: changedText(result.changes, (VERB[result.review.kind] ?? 'send').split(' ')[0].toLowerCase())});
    } else if (result.problem?.kind === 'earlier-sent') {
      // The payment of before did go out: a second one is a new payment, never a retry from here.
      setUnclear({title: 'Earlier payment was sent', txid: null, message: result.problem.message, coinId: sent.pay.coinId});
      navigation.reset({index: 0, routes: [{name: ROUTES.UNCLEAR}]});
    } else if (result.status === 'refused') {
      setNote({kind: 'error', text: result.problem.message, masked: result.problem.masked, guideUrl: result.problem.guideUrl, offline: result.problem.kind === 'offline', approval: result.problem.kind === 'approval-sent'});
      // This review is used up: the next press needs a new one.
      if (result.again) prepared.prepare();
    } else if (result.status === 'not-confirmed') setNote({kind: 'error', text: NOT_CONFIRMED[result.reason] ?? NOT_CONFIRMED.error});
    else if (result.status === 'needs-answer') setAsking({...result.asks[0], review: sent});
    // The page of an earlier sheet has no form to go back to.
    else if (result.status === 'cancelled' && !job) setNote({kind: 'error', text: 'You did not confirm this payment.'});
  };
  // A lock or another profile took the send away from this page: it has no result here. Before the last step
  // nothing was signed; after it only the history can tell.
  const lose = useRef(null);
  lose.current = () => {
    const step = seen.current;
    seen.current = null;
    if (step === 'sending') {
      setUnclear({txid: null, message: forKind(LOST_TEXT, running.current.mode === 'convert'), coinId: running.current.pay.coinId});
      navigation.reset({index: 0, routes: [{name: ROUTES.UNCLEAR}]});
      return;
    }
    setNote({kind: 'error', text: NOT_CONFIRMED.session});
    prepared.prepare();
  };
  useEffect(() => {
    if (result) take.current();
    else if (!busy && seen.current) lose.current();
  }, [result, busy]);

  const sending = submission.step === 'sending';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!sending) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [sending]);

  // "No internet connection" goes away when it is back.
  const offline = note?.offline === true;
  useEffect(() => {
    if (!offline) return undefined;
    return NetInfo.addEventListener(state => state.isConnected && setNote(null));
  }, [offline]);

  const submit = async (yes = acceptedFor(prepared.review)) => {
    if (!current || busy) return;
    setNote(null);
    // After the sheet of a question has left: iOS drops a sheet that opens while another one leaves.
    const {status} = await submission.submit(prepared.review, {confirm: () => user.confirm({reason: 'Confirm the payment'}), accepted: yes});
    // A second tap on this page also gives `busy`: that payment shows here already.
    if (status === 'busy' && getSubmission().step == null) setNote({kind: 'warning', text: BUSY_TEXT});
  };
  const answered = useRef(null);
  const answer = () => {
    answered.current = {review: asking.review, kinds: [...acceptedFor(asking.review), asking.kind]};
    setAccepted(answered.current);
    setAsking(null);
  };
  const askGone = () => {
    const yes = answered.current;
    answered.current = null;
    if (yes && yes.review === prepared.review) submit(yes.kinds);
  };

  const kind = review?.kind ?? (job?.target?.isConversion ? 'convert' : 'send');
  const problem = busy ? null : fee.kind && !feeReady ? fee.problem : prepared.problem;
  const said = problem && problemText(problem, hidden);
  const problemSaid = said && (note?.approval ? withoutNothingSent(said) : said);
  const noteSaid = note && problemText({message: note.text, masked: note.masked}, hidden);
  const title = 'Review';

  // Nothing could be prepared: a page of its own. A payment with a fee to choose keeps this page, because another
  // fee can help.
  if (problem && !fee.kind) {
    const again = RETRY.has(problem.kind) || problem.retry;
    return (
      <TransferPage title={title} testID="transfer-review">
        <Failure
          title={problem.kind === 'many-inputs' ? 'Send from Verus Desktop' : 'Couldn’t prepare transaction'}
          message={note?.kind === 'error' && note.text !== problem.message ? `${noteSaid}\n${problemSaid}` : problemSaid}
          actions={
            <>
              {problem.guideUrl ? <ValuButton label="Open guide" onPress={() => openUrl(problem.guideUrl)} style={wide} testID="transfer-guide" /> : again ? <ValuButton label="Try again" onPress={prepared.prepare} style={wide} testID="transfer-retry" /> : null}
              {problem.guideUrl || again ? <TextLink label="Go back" onPress={() => navigation.goBack()} testID="transfer-failed-back" /> : <ValuButton label="Go back" onPress={() => navigation.goBack()} style={wide} testID="transfer-failed-back" />}
            </>
          }
        />
      </TransferPage>
    );
  }
  // A send that an earlier sheet started was refused: there is no form to prepare again.
  if (!job && !busy) {
    return (
      <TransferPage title={title} onClose={onClose} testID="transfer-review">
        {note ? <Failure title={note.approval ? `${running.current?.pay.ticker ?? 'Payment'} not sent` : 'Nothing was sent'} message={noteSaid} actions={<ValuButton label="Close" onPress={onClose} style={wide} testID="transfer-close" />} /> : null}
      </TransferPage>
    );
  }

  const isBurn = kind === 'burn';
  const verb = isBurn && review ? `Burn ${review.pay.amountText} ${review.pay.ticker}` : VERB[kind];
  const feeFailed = Boolean(fee.kind && !feeReady && fee.problem);
  // The review can have newer rates than the page: a choice of a speed is from the ones that the review shows.
  const rates = review?.fee?.quote;
  const picker = rates && rates !== fee.quote ? {...fee, quote: rates, choose: next => fee.choose(next, rates)} : fee;
  // What the last press gave, at the end of the page. A long one scrolls, so the button always stays on the screen; a
  // new one comes into view.
  const messages =
    note || problem || slow ? (
      <View onLayout={() => scroll.current?.scrollToEnd({animated: !still})} style={styles.messages}>
        {note ? (
          <Message kind={note.kind} testID="transfer-note">
            {noteSaid}
          </Message>
        ) : null}
        {note?.guideUrl ? <TextButton center label="Open guide" onPress={() => openUrl(note.guideUrl)} /> : null}
        {problem && problem.message !== note?.text ? <Message testID="transfer-problem">{problemSaid}</Message> : null}
        {slow ? <Message kind="info" testID="transfer-slow">Still sending. This can take several minutes. Keep Valu Wallet open.</Message> : null}
      </View>
    ) : null;
  // To another network the total is in view next to the button. On a short screen it is the last row of the page.
  const pinsTotal = Boolean(review?.network.crossChain) && !cramped;
  const footer = (
    <>
      {pinsTotal ? (
        <View style={styles.total}>
          <FactRow first loud icon="wallet" label="Total" value={totalText(review)} testID="transfer-fact-total" />
        </View>
      ) : null}
      {feeFailed ? (
        <ValuButton label="Try again" onPress={fee.retry} style={wide} testID="transfer-fee-retry" />
      ) : (
        <ValuButton
          label={verb}
          variant={isBurn ? 'danger' : 'accent'}
          icon={biometry ? <LineIcon name="finger" size={22} color={isBurn ? 'textOnDanger' : 'textOnAccent'} /> : null}
          onPress={() => submit()}
          disabled={!current}
          loading={busy || prepared.loading || fee.loading}
          busyLabel={sending ? WORKING[kind] : 'Preparing…'}
          // The password sheet is glass (iOS): a filled button under it shows through as a blur.
          style={[wide, IS_IOS && user.open && styles.notDrawn]}
          testID="transfer-confirm"
        />
      )}
      {isBurn && !busy ? <TextLink label="Cancel" onPress={() => navigation.goBack()} testID="transfer-burn-cancel" /> : null}
    </>
  );

  return (
    <TransferPage title={title} locked={busy} footer={footer} scrollRef={scroll} testID="transfer-review">
      {review ? (
        <Facts review={review} listsTotal={!pinsTotal} advanced={job?.advanced === true} fee={fee} money={money} labelOf={labelOf} hidden={hidden} locked={busy} onSheet={setSheet} />
      ) : (
        <Waiting job={job} labelOf={labelOf} fee={fee} onFee={() => setSheet('speed')} />
      )}
      {(review?.notices ?? []).map(n => (
        <Message key={n.kind} kind={KIND_OF_LEVEL[n.level]} testID={`transfer-notice-${n.kind}`}>
          {n.message}
        </Message>
      ))}
      <View style={styles.space} />
      {messages}
      {review ? (
        <>
          <PartSheet visible={sheet === 'to'} onClose={close} title="To" buttons={[{label: 'Done', onPress: close}]} testID="transfer-to-details">
            <View style={styles.toHead}>
              <Disc icon="person" size={64} />
              <Text style={[type.titlePage, styles.text, styles.center]}>{review.to.name ?? labelOf(review.to.address)}</Text>
            </View>
            <Card>
              <FactRow first label={isName(review.to.name) ? 'VerusID address' : 'Address'} value={review.to.address} end={<CopyButton value={review.to.address} label="address" />} />
            </Card>
          </PartSheet>
          <PriceSheet visible={sheet === 'price'} onClose={close} price={review.price} pay={review.pay.ticker} receive={review.receive?.ticker} routeName={review.route?.name} />
          <EstimateSheet visible={sheet === 'estimate'} onClose={close} />
          <FeeSheet visible={sheet === 'fees'} onClose={close} fees={review.fees} title="Fees" lowered={review.pay.enteredText != null} />
          <FeeSheet visible={sheet === 'gas'} onClose={close} fees={review.fees.filter(f => f.kind === 'network')} title="Network fee" lowered={review.pay.enteredText != null} />
          <PartSheet visible={sheet === 'memo'} onClose={close} title={review.memo ? 'Memo' : 'Note, not sent'} buttons={[{label: 'Done', onPress: close}]} testID="transfer-memo-details">
            <Paragraph>{review.memo ?? review.note ?? ''}</Paragraph>
          </PartSheet>
        </>
      ) : null}
      {fee.kind ? <SpeedSheet visible={sheet === 'speed'} onClose={close} fee={picker} size={review?.size} coin={job.source.coin} feeCoin={feeCoinOf(fee.kind, job.source.coin)} money={money} /> : null}
      <PartSheet
        visible={asking != null}
        onClose={() => setAsking(null)}
        onDismiss={askGone}
        title={asking?.kind === 'maybe-sent' ? (asking.review.mode === 'convert' ? 'Convert again?' : 'Send again?') : 'Check this VerusID'}
        buttons={[
          {label: 'Go back', onPress: () => setAsking(null), testID: 'transfer-ask-back'},
          {label: 'Continue', onPress: answer, testID: 'transfer-ask-continue'},
        ]}
        testID="transfer-ask">
        <Paragraph>{asking?.message ?? ''}</Paragraph>
      </PartSheet>
      {user.element}
    </TransferPage>
  );
}

const feeCoinOf = (kind, coin) => {
  const id = kind === 'eth' ? (coin.testnet ? 'GETH' : 'ETH') : coin.id;
  return {id, ticker: currencyDisplay(id).ticker};
};

// "To": the address book name, the VerusID, or the whole address.
const recipientOf = (review, labelOf) => {
  const {to} = review;
  const label = labelOf(to.address, to.name);
  return {title: label ?? to.name ?? to.address, sub: label ? to.name ?? to.address : null, named: to.name != null};
};
const names = who => [who.title, who.sub].filter(Boolean);
const ownName = review => (review.to.name ? review.to.name : review.to.address === review.from.address ? sourceTitle(review.from) : shortAddress(review.to.address));

export function Amount({label, amount, ticker, fiat, about = false, end, struck, testID}) {
  const styles = useStyles();
  const spoken = `${label} ${about ? 'about ' : ''}${amount} ${ticker}`;
  return (
    <View style={styles.amounts}>
      <View style={styles.labelRow}>
        <Text style={[type.bodySmall, styles.quiet]}>{label}</Text>
        {end}
      </View>
      {IS_IOS ? (
        // a11y-reason: an amount is one number on one line: it shrinks to fit rather than wrap digits.
        <Text selectable style={[styles.amount, styles.text]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4} accessibilityLabel={spoken} testID={testID}>
          {about ? '≈ ' : ''}
          {amount}
          <Text style={[type.label, styles.text]}>{` ${ticker}`}</Text>
        </Text>
      ) : (
        // Android: never selectable. A selectable text scrolls to its second line before it shrinks to one, and stays
        // scrolled: the digits are cut or gone. A coin that does not fit next to the number goes under it.
        <View style={styles.amountRow} accessible accessibilityLabel={spoken} testID={testID}>
          {/* a11y-reason: an amount is one number on one line: it shrinks to fit rather than wrap digits. */}
          <Text style={[styles.amount, styles.text]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.4}>
            {about ? ABOUT : ''}
            {amount}
          </Text>
          <Text style={[type.label, styles.text]}>{ticker}</Text>
        </View>
      )}
      {struck ? (
        <Text style={[type.bodySmall, styles.quiet]} accessibilityLabel={`You entered ${struck}. Lowered for fees`}>
          <Text style={styles.struck}>{struck}</Text>
          {' Lowered for fees'}
        </Text>
      ) : null}
      {fiat ? <Text style={[type.bodySmall, styles.quiet]}>{fiat}</Text> : null}
    </View>
  );
}

function Facts({review, listsTotal, advanced, fee, money, labelOf, hidden, locked, onSheet}) {
  const styles = useStyles();
  const {pay, receive, to, network, route, price, fees, launch} = review;
  const converts = review.mode === 'convert';
  const who = recipientOf(review, labelOf);
  const open = name => (locked ? undefined : () => onSheet(name));
  const rows = [];
  const add = (key, props) => rows.push({key, ...props});

  if (review.kind === 'burn' || advanced || review.from.kind !== 'address') add('from', {icon: 'wallet', label: 'From', value: sourceTitle(review.from)});
  if (converts) {
    const label = to.refunds ? 'To, and for refunds' : 'To';
    if (to.own) add('to', {icon: 'person', label, value: `You, ${ownName(review)}`});
    else if (who.named) add('to', {icon: 'person', label, value: names(who).map(n => (isName(n) ? wrapName(n) : n)).join('\n'), spoken: [label, ...names(who)].join(', '), onPress: open('to')});
    else add('to', {icon: 'person', label, value: names(who).join('\n'), end: <CopyButton value={to.address} label="address" />});
  }
  if (network.crossChain || (review.kind === 'send' && !isHome(review))) add('network', {icon: 'net', label: 'Arrives on', value: network.to.name});
  if (converts && !receive?.atLaunch && (price?.percentText || route?.via)) {
    const loss = price?.lossText ? (price.level === 'danger' ? `you lose ${price.lossText}` : price.lossText) : null;
    add('price', {icon: 'swapv', label: 'Slippage', value: [[price?.percentText ?? 'Not known', loss].filter(Boolean).join(', '), route?.via ? `via ${route.name}` : null].filter(Boolean).join(' '), tone: feeTone[price?.level], onPress: open('price')});
  }
  if (launch?.minimums?.length) add('minimum', {icon: 'wallet', label: 'Needed to launch', value: launch.minimums.map(m => `${amountText(m.amount)} ${m.ticker}`).join(' + ')});
  if (review.fee) {
    add('fee', {icon: 'fee', label: 'Network fee', value: feeText(fees[0]), note: review.fee.title, onPress: review.fee.canChoose && fee.kind ? open('speed') : undefined});
  } else if (network.crossChain && fees.length > 1) {
    fees.forEach(f => add(`fee-${f.kind}`, {icon: 'fee', label: feeTitle(f), value: feeText(f), onPress: f.upTo ? open('gas') : undefined}));
  } else if (fees.length) {
    add('fee', {icon: 'fee', label: 'Fees', value: totalFees(fees, money), onPress: open('fees')});
  } else add('fee', {icon: 'fee', label: 'Fees', value: 'Set by the wallet'});
  if (review.arrives) add('arrives', {icon: 'clock', label: 'Arrives', value: review.arrives});
  // What leaves the wallet, when that is not the amount: the conversion fee is a part of the amount, the network fee is not.
  const leavesMore = converts && review.total.some(t => t.ticker !== pay.ticker || t.amount !== pay.amount);
  if (listsTotal && (network.crossChain || review.total.length > 1 || leavesMore)) add('total', {icon: 'wallet', label: 'Total', value: totalText(review)});
  if (advanced) add('after', {icon: 'wallet', label: 'Balance after', value: coinText(review.balanceAfter.amount, review.balanceAfter.ticker, hidden)});
  if (review.memo) add('memo', {icon: 'note', label: 'Memo', value: review.memo.length > 80 ? `${review.memo.slice(0, 80)}…` : review.memo, onPress: open('memo')});
  if (review.note) add('note', {icon: 'note', label: 'Note, not sent', value: review.note.length > 80 ? `${review.note.slice(0, 80)}…` : review.note, onPress: open('memo')});

  return (
    <>
      <Card style={styles.nodes}>
        <View style={styles.node}>
          <Logo of={pay} size={40} />
          <Amount label={converts ? 'You pay' : review.kind === 'burn' ? 'You burn' : 'You send'} amount={pay.amountText} ticker={pay.ticker} fiat={pay.fiatText} struck={pay.enteredText} testID="transfer-review-amount" />
        </View>
        {review.kind === 'burn' ? null : (
          <View style={styles.between}>
            <LineIcon name="down" />
            {price?.unit ? <Text style={[type.bodySmall, styles.quiet, styles.price]} accessibilityLabel={`1 ${pay.ticker} is about ${priceText(price.unit)} ${receive.ticker}`}>{`1 ${pay.ticker} ≈ ${priceText(price.unit)} ${receive.ticker}`}</Text> : null}
          </View>
        )}
        {converts && receive?.atLaunch ? (
          <View style={styles.node}>
            <Logo of={receive} size={40} />
            <View style={styles.amounts}>
              <Text style={[type.bodySmall, styles.quiet]}>You receive</Text>
              <Text style={[type.label, styles.text]}>{receive.name}</Text>
              <Text style={[type.bodySmall, styles.quiet]}>Price set at launch</Text>
            </View>
          </View>
        ) : converts && receive?.amountText == null ? (
          <View style={styles.node}>
            <Logo of={receive} size={40} />
            <View style={styles.amounts}>
              <Text style={[type.bodySmall, styles.quiet]}>You receive</Text>
              <Text style={[type.label, styles.text]}>{receive?.ticker}</Text>
            </View>
          </View>
        ) : converts ? (
          <View style={styles.node}>
            <Logo of={receive} size={40} />
            <Amount label="You receive" about amount={receive.amountText} ticker={receive.ticker} fiat={receive.fiatText} end={locked ? null : <IconButton inText icon="info" size={18} color="textSecondary" label="About the estimated amount" onPress={() => onSheet('estimate')} />} testID="transfer-review-receive" />
          </View>
        ) : review.kind === 'burn' ? null : (
          <View style={styles.node}>
            <Disc icon={review.memo ? 'lock' : 'person'} size={40} />
            <View style={styles.amounts}>
              <Text style={[type.bodySmall, styles.quiet]}>To</Text>
              <Text style={[type.label, styles.text]} accessibilityLabel={who.title} testID="transfer-review-to">
                {isName(who.title) ? wrapName(who.title) : who.title}
              </Text>
              {who.sub ? (
                <Text style={[type.bodySmall, styles.quiet]} accessibilityLabel={who.sub}>
                  {isName(who.sub) ? wrapName(who.sub) : who.sub}
                </Text>
              ) : null}
              {who.named && !locked ? <TextButton label="Show address" onPress={() => onSheet('to')} testID="transfer-review-address" /> : null}
            </View>
            {who.named ? null : <CopyButton value={to.address} label="address" testID="transfer-review-copy" />}
          </View>
        )}
      </Card>
      <View style={styles.rows}>
        {rows.map(({key, ...row}, i) => (
          <FactRow key={key} first={i === 0} {...row} testID={`transfer-fact-${key}`} />
        ))}
      </View>
    </>
  );
}

// The coin of the network itself (VRSC on Verus, ETH, BTC): nobody asks where it arrives. A token, or a request that
// named another network, always says it.
const isHome = ({network, pay, notices}) => network.to.name === pay.name && !notices.some(n => n.kind === 'other-network');
const totalText = ({total, fees, totalFiatText}) => [total.map(t => `${fees.some(f => f.ticker === t.ticker) ? feeAmount(t.amount) : amountText(t.amount)} ${t.ticker}`).join(' + '), totalFiatText].filter(Boolean).join(', ');

// One line for all fees: amounts of one coin together, others joined with "+". Their value only when every price is known.
const totalFees = (fees, money) => {
  const sums = new Map();
  fees.forEach(f => sums.set(f.ticker, new BigNumber(sums.get(f.ticker) ?? 0).plus(f.amount)));
  const values = fees.map(f => money.valueOf(f.amount, f.coinId));
  const fiat = fees.length === 1 ? fees[0].fiatText : values.every(Boolean) ? money.format(values.reduce((a, b) => a.plus(b))) : null;
  return [[...sums].map(([ticker, amount]) => `${feeAmount(amount)} ${ticker}`).join(' + '), fiat].filter(Boolean).join(', ');
};

// While the first review is prepared: what the form already knows, and lines for the rest.
function Waiting({job, labelOf, fee, onFee}) {
  const styles = useStyles();
  if (!job?.source || job.amount == null) return null;
  const converts = job.target?.isConversion;
  const own = {...currencyDisplay(job.source.coin.id, job.source.coin.display_name)};
  return (
    <>
      <Card style={styles.nodes}>
        <View style={styles.node}>
          <Logo of={own} size={40} />
          <Amount label={converts ? 'You pay' : 'You send'} amount={amountText(job.amount)} ticker={own.ticker} />
        </View>
        <View style={styles.between}>
          <LineIcon name="down" />
        </View>
        <View style={styles.node}>
          {converts ? <Logo of={job.target} size={40} /> : <Disc icon="person" size={40} />}
          <View style={styles.amounts}>
            <Text style={[type.bodySmall, styles.quiet]}>{converts ? 'You receive' : 'To'}</Text>
            {converts ? <Skeleton width={150} height={28} /> : <Text style={[type.label, styles.text]}>{labelOf(job.recipient) ?? job.recipient}</Text>}
          </View>
        </View>
      </Card>
      <View style={styles.rows}>
        {fee.kind && !fee.loading ? (
          <FactRow first icon="fee" label="Network fee" value={fee.problem && !fee.quote ? 'Fee unavailable' : 'Choose a speed'} onPress={onFee} testID="transfer-fact-fee" />
        ) : (
          <FactRow first icon="fee" label="Fees" spoken="Fees, loading">
            <Skeleton />
          </FactRow>
        )}
        <FactRow icon="clock" label="Arrives" spoken="Arrives, loading">
          <Skeleton />
        </FactRow>
      </View>
    </>
  );
}

export function Failure({icon = 'info', tone = 'error', title, message, actions, children}) {
  const styles = useStyles();
  return (
    <View style={styles.failure} testID="transfer-failure">
      <LineIcon name={icon} size={48} color={tone} />
      <Text style={[type.titlePage, styles.text, styles.center]} accessibilityRole="header">
        {title}
      </Text>
      <Text style={[type.bodyLarge, styles.quiet, styles.center]} accessibilityLiveRegion="polite">
        {message}
      </Text>
      {children ? <View style={styles.more}>{children}</View> : null}
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  nodes: {paddingVertical: 20, paddingHorizontal: 16},
  node: {flexDirection: 'row', alignItems: 'center', gap: 16},
  between: {flexDirection: 'row', alignItems: 'center', gap: 24, paddingVertical: 10, paddingHorizontal: 8},
  price: {flex: 1},
  amounts: {flex: 1, minWidth: 0, gap: 2},
  labelRow: {flexDirection: 'row', alignItems: 'center', gap: 2},
  amount: {fontFamily: fonts.semibold, fontSize: 36, lineHeight: 44, letterSpacing: -0.8},
  amountRow: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4},
  struck: {textDecorationLine: 'line-through'},
  rows: {paddingTop: 8},
  space: {flexGrow: 1},
  messages: {gap: 4},
  // The row has the same edges as the rows of the page (TransferPage.js: the footer is narrower).
  total: {alignSelf: 'stretch', marginHorizontal: Platform.OS === 'android' ? -4 : -24},
  notDrawn: {opacity: 0},
  toHead: {alignItems: 'center', gap: 8, paddingBottom: 16},
  failure: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 24},
  // With the gap of the box: 16 under the text.
  more: {alignSelf: 'stretch', paddingTop: 6},
  actions: {alignSelf: 'stretch', alignItems: 'center', gap: 8, paddingTop: 16},
}));
