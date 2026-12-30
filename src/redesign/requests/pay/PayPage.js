// The page of an invoice (mock-up pay): the amount, who is paid, what the user pays with, the cost. The
// payment is prepared while the page shows, so the fee on it is the real one.
import React, {useEffect, useState} from 'react';
import {View} from 'react-native';
import {Text} from '../../components/Text';
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import {MAX_AMOUNT_LENGTH} from '../../money/receiveLogic';
import {isNetworkFailure, withTimeLimit} from '../../credentials/credentialRequests';
import {Amount, Choice, FactsCard, InfoRow, Notice, RowsCard} from '../parts';
import {FieldGroup} from '../../credentials/sheetKeyboard';
import {Field} from '../fields';
import {PROBLEM} from '../problems';
import {amountText} from '../amounts';
import {amountProblem, costRows, expiryText, optionOf, paidBefore, payeeOf, prepare, quoteOf, shortfall, wanted} from './review';

const TYPING_MS = 500;

// Prepares the payment for what the page shows now, once for each choice.
function usePreparedPayment({view, detail, loaded, choice, setChoice}) {
  const want = wanted({view, loaded, choice});
  const key = want?.key ?? null;
  const again = choice.again ?? 0;
  useEffect(() => {
    if (!key || loaded.quotes.has(key)) return undefined;
    let alive = true;
    const typed = view.sats == null || (!view.to && !view.burn);
    const timer = setTimeout(
      () =>
        withTimeLimit(prepare({view, detail, want})).then(
          quote => quote,
          e => ({error: e?.plain ? e.message : e?.problem ? e.problem.text : isNetworkFailure(e) ? PROBLEM.offline.text : 'Valu Wallet could not prepare this payment. Try again.'}),
        ).then(quote => {
          if (!alive) return;
          loaded.quotes.set(key, quote);
          // Draws the page again; plain text only (choice is kept with a sent payment).
          setChoice({prepared: key});
        }),
      typed ? TYPING_MS : 0,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // `want` is what the key names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loaded, again]);
}

export function PayPage(a) {
  const {request, view, loaded, choice, setChoice, openDetail} = a;
  const styles = useStyles();
  usePreparedPayment(a);
  const option = optionOf(a);
  const quote = quoteOf(a);
  const ready = quote && !quote.error ? quote : null;
  const cost = ready ? costRows(a, ready) : null;
  const less = ready ? shortfall(a, ready.facts) : null;
  const before = paidBefore(request);
  const payee = payeeOf(a, ready);
  const ticker = option.coin.display_ticker;
  const tryAgain = () => {
    loaded.quotes.clear();
    setChoice({again: (choice.again ?? 0) + 1});
  };
  const failed = quote?.error ? <Notice testID="pay-problem" text={quote.error} action={{label: 'Try again', onPress: tryAgain, testID: 'pay-again'}} /> : null;
  // What the user typed can be the reason: then it shows under the field that was typed in last, above the keyboard.
  const asksTo = !view.to && !view.burn;
  const [typedIn, setTypedIn] = useState(null);
  const underAmount = !view.sats && (!asksTo || typedIn === 'amount');
  return (
    <>
      {view.sats ? (
        <Amount label={view.burn ? 'Amount to burn' : 'Amount'} value={amountText(view.sats)} unit={loaded.ticker} note={loaded.fiat} testID="pay-amount" />
      ) : (
        <FieldGroup style={styles.field}>
          <Field
            label={view.burn ? 'Amount to burn' : 'Amount'}
            unit={ticker}
            value={choice.amount ?? ''}
            onChangeText={amount => {
              setTypedIn('amount');
              setChoice({amount});
            }}
            error={amountProblem(a)}
            inputMode="decimal"
            keyboardType="decimal-pad"
            maxLength={MAX_AMOUNT_LENGTH}
            placeholder="0"
            testID="pay-amount-field"
          />
          {underAmount ? failed : null}
        </FieldGroup>
      )}
      {asksTo ? (
        <FieldGroup style={styles.field}>
          <Field
            label="Pay to (a VerusID or an address)"
            value={choice.to ?? ''}
            onChangeText={to => {
              setTypedIn('to');
              setChoice({to});
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="name@"
            testID="pay-to-field"
          />
          {underAmount ? null : failed}
        </FieldGroup>
      ) : null}
      {before ? <Notice testID="pay-before" text={`You paid this request before, on ${before}. Continue only if you want to pay again.`} /> : null}
      {view.burn ? <Notice testID="pay-burn" text="This burns the amount: it goes out of circulation for good. Nobody receives it, and you cannot undo it." /> : null}
      <RowsCard testID="pay-rows">
        {payee ? <InfoRow key="to" icon="rowPerson" label="Paid to" value={payee} whole testID="pay-to" /> : null}
        <InfoRow
          key="with"
          icon="rowCoin"
          label={`${view.burn ? 'Burn from' : 'Pay with'} ${ticker}`}
          value={`Balance ${amountText(option.balance)} ${ticker}`}
          onPress={loaded.options.length > 1 ? () => openDetail('source') : undefined}
          hint="Shows the other ways to pay"
          testID="pay-with"
        />
      </RowsCard>
      <FactsCard
        testID="pay-facts"
        rows={[
          ...(cost ? [...cost.conversion, ...cost.route, cost.fee] : quote?.error ? [] : wanted(a) ? [{label: 'Network fee', value: 'Checking the fee'}] : []),
          loaded.expires ? {label: 'Expires', value: expiryText(loaded)} : null,
          view.tag ? {label: 'Payment tag', value: view.tag.name ?? view.tag.address, sub: view.tag.name ? view.tag.address : null} : null,
        ]}
      />
      {view.tag ? <Notice testID="pay-tag" text="Everybody can see the tag of this payment on the network. It makes the payment easy to recognise." /> : null}
      {less ? <Notice testID="pay-less" text={`At the price of now they get about ${amountText(less.gets)} ${loaded.ticker}. The invoice asks for ${amountText(less.asked)} ${loaded.ticker}. They may not take it as paid.`} /> : null}
      {view.sats && !asksTo ? failed : null}
      {loaded.routesFailed ? <Notice testID="pay-routes" text="Valu Wallet could not look up which other currencies you can pay with." /> : null}
    </>
  );
}

const optionDetail = (o, several) =>
  [o.viaName ? `Through ${o.viaName}` : o.converts ? 'Converted' : null, `Balance ${amountText(o.balance)} ${o.coin.display_ticker}`, several ? o.wallet.name : null].filter(Boolean).join(' · ');

// "Pay with", one level down: only what can pay.
export function PayWithPage({view, loaded, choice, setChoice, back}) {
  const styles = useStyles();
  const current = optionOf({loaded, choice});
  const several = new Set(loaded.options.map(o => o.wallet.name)).size > 1;
  return (
    <>
      <View accessibilityRole="radiogroup" style={styles.list} testID="pay-options">
        {loaded.options.map(o => (
          <Choice
            key={o.key}
            label={o.sats ? `${amountText(o.sats)} ${o.coin.display_ticker}` : o.coin.display_ticker}
            detail={optionDetail(o, several)}
            selected={o.key === current.key}
            onPress={() => {
              setChoice({source: o.key});
              back();
            }}
            testID={`pay-option-${o.key}`}
          />
        ))}
      </View>
      {loaded.networks.length ? (
        <Text style={[type.body, styles.muted]} testID="pay-networks">
          {`This invoice can be ${view.burn ? 'burned' : 'paid'} on ${loaded.networks.join(', ')}${loaded.moreNetworks ? ` and ${loaded.moreNetworks} more` : ''}.`}
        </Text>
      ) : null}
    </>
  );
}

const useStyles = themedStyles(colors => ({
  list: {gap: 12},
  field: {gap: 12},
  muted: {color: colors.textSecondary},
}));
