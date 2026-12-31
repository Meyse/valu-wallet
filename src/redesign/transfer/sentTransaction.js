// The transaction of a review, in the form of money/moneyLogic.js parseTransaction: for the sheet right after Confirm
// (DoneHost.js) and for a conversion in the history (money/conversionRows.js).
import BigNumber from 'bignumber.js';
import {feeTitle} from './feeSheets';
import {feeText, sourceTitle} from './words';

export const sentTransaction = ({review, txid, label, hidden = false}) => {
  const {to, receive, network} = review;
  const converts = review.mode === 'convert';
  const burned = review.kind === 'burn';
  const launches = Boolean(receive?.atLaunch);
  const you = to.name ?? (to.address === review.from.address ? sourceTitle(review.from) : null);
  return {
    key: `sent-${txid}`,
    kind: 'sent',
    label: burned ? 'You burned' : converts ? 'You paid' : 'You sent',
    amount: new BigNumber(review.pay.amount),
    // As Review showed it: ETH and its tokens can have more than 8 decimals.
    amountText: review.pay.amountText,
    sign: '−',
    ticker: null,
    timestamp: null,
    status: 'pending',
    from: [],
    place: {title: sourceTitle(review.from)},
    to: burned ? [] : [to.address],
    facts: [
      review.pay.enteredText && !hidden ? {id: 'entered', label: 'You entered', value: `${review.pay.enteredText} ${review.pay.ticker}. Lowered for fees`} : null,
      launches ? {id: 'launch', label: 'You receive', value: `${receive.name}, price set at launch`} : null,
      !burned && (label || you) ? {id: 'to-name', label: 'Recipient', value: to.own && you ? `You, ${you}` : label ?? you} : null,
      network.crossChain ? {id: 'network', label: 'Arrives on', value: [network.to.name, review.arrives ? `in ${review.arrives}` : null].filter(Boolean).join(', ')} : review.arrives ? {id: 'arrives', label: 'Arrives', value: review.arrives} : null,
    ].filter(Boolean),
    // Every fee of Review, also the one that a conversion takes from the amount.
    fees: review.fees.map(f => ({id: `fee-${f.kind}-${f.currencyId}`, label: feeTitle(f), value: feeText({...f, fiatText: null, maximumFiatText: null})})),
    memo: review.memo,
    txid,
    gets: converts && !launches && receive?.amountText ? `≈ ${to.own ? '+' : ''}${receive.amountText} ${receive.ticker}${review.route?.via ? ` via ${review.route.name}` : ''}` : null,
    note: launches
      ? 'You get the new coin when it launches.'
      : converts
        ? 'The final amount can change slightly until it confirms.'
        : network.crossChain
          ? 'Cross-chain transfers need confirmations on both networks.'
          : to.self && !burned
            ? 'It stayed in your wallet. Only the network fee left it.'
            : null,
  };
};
