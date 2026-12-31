// Pure helpers of the Money screens (Money tab, Money details, coin detail). They read the same
// redux shapes as the old wallet screens and never change wallet data.
import BigNumber from 'bignumber.js';
import {DLIGHT_PRIVATE} from '../../utils/constants/intervalConstants';
import {formatFiat} from '../logic/balances';

// Fiat text: symbol and two decimals. An unknown value (no price: testnet, a new coin) is zero in
// the display currency, never a dash (Max, 2026-11-29).
export const fiatText = (symbol, amount) => `${symbol}${formatFiat(amount ?? 0)}`;

// Total Balance: the sum of the assets that have a fiat value; zero when none has one.
export function moneyTotal(assets = []) {
  return assets.reduce((sum, a) => (a.fiat != null ? sum.plus(a.fiat) : sum), new BigNumber(0));
}

// "RExamp…V8pL3sB": the start and the end of a long address.
export function shortAddress(address, head = 6, tail = 7) {
  if (typeof address !== 'string') return null;
  return address.length > head + tail + 1 ? `${address.slice(0, head)}…${address.slice(-tail)}` : address;
}

export const isPrivateWallet = subWallet => subWallet?.id === 'PRIVATE_WALLET' || subWallet?.channel === DLIGHT_PRIVATE;
// Same rule as the old Receive screen: a VerusID sub-wallet has a name that ends with @.
export const isIdWallet = subWallet => typeof subWallet?.name === 'string' && subWallet.name.endsWith('@');

// A dynamic Verus sub-wallet has its address in the channel: vrpc.<address>.<system>.
const channelAddress = subWallet => {
  const parts = typeof subWallet?.channel === 'string' ? subWallet.channel.split('.') : [];
  return parts.length === 3 && parts[0] === 'vrpc' ? parts[1] : null;
};

// One place per sub-wallet of the coin: {key, kind, title, sub, address, crypto, known}.
// kind: 'transparent' | 'private' | 'verusid' | 'address' (a non-Verus main wallet).
// mainAddress: the first address of the main (non-Verus) wallet, or null.
export function placesOf({coin, subWallets = [], balances = {}, mainAddress = null}) {
  const verus = coin?.proto === 'vrsc';
  return subWallets.map(subWallet => {
    const total = balances[subWallet.id]?.total;
    const known = total != null;
    const crypto = known ? new BigNumber(total) : new BigNumber(0);
    if (isPrivateWallet(subWallet)) {
      return {key: subWallet.id, kind: 'private', title: 'Private', sub: 'Private address', crypto, known};
    }
    const address = channelAddress(subWallet) ?? (subWallet.id === 'MAIN_WALLET' ? mainAddress : null);
    if (isIdWallet(subWallet)) {
      return {key: subWallet.id, kind: 'verusid', title: subWallet.name, sub: shortAddress(address), address, crypto, known};
    }
    return {
      key: subWallet.id,
      kind: verus ? 'transparent' : 'address',
      title: verus ? 'Transparent' : 'Address',
      sub: shortAddress(address),
      address,
      crypto,
      known,
    };
  });
}

// The places that hold funds: "In N addresses" counts these, the sheet lists these.
export const fundedPlaces = places => places.filter(p => p.crypto.isGreaterThan(0));

// State of the coin's history from the per-sub-wallet lists and errors:
// 'error' when nothing loaded and a channel failed, 'loading' while a channel has neither,
// 'empty' when every list loaded and is empty, 'rows' when any row exists.
export function historyState(lists = [], errors = []) {
  if (lists.some(list => Array.isArray(list) && list.length > 0)) return 'rows';
  if (lists.some((list, i) => !Array.isArray(list) && errors[i])) return 'error';
  if (lists.some(list => !Array.isArray(list))) return 'loading';
  return 'empty';
}

// Funds still confirming (electrum, private): the sum of the sub-wallets' pending amounts.
export function pendingOf(subWallets = [], balances = {}) {
  return subWallets.reduce((sum, w) => {
    const pending = balances[w.id]?.pending;
    if (pending == null) return sum;
    const value = new BigNumber(pending);
    return value.isFinite() && value.isGreaterThan(0) ? sum.plus(value) : sum;
  }, new BigNumber(0));
}

// "Bridged from Ethereum": a Verus currency whose original lives on Ethereum: the vETH chain
// itself, or a currency of the vETH chain (USDC on Verus, DAI.vETH). Same scope as Verus Mobile
// bridgedOrigin.js. vethIds: the currency ids of the vETH chains (catalogue).
export function isBridgedFromEthereum(coin, vethIds) {
  if (!coin || coin.proto !== 'vrsc' || coin.mapped_to == null) return false;
  return vethIds.has(coin.currency_id ?? coin.id) || vethIds.has(coin.system_id);
}

// ---------- transactions ----------

// One row of the coin's list from one item of the ledger. Port of the old Overview
// renderTransactionItem (src/containers/Coin/Overview/Overview.js): same kinds and amounts.
// Returns {key, kind, title, amount (BigNumber, not signed), sign, timestamp, pending} and the
// fields of the detail sheet: {label, status, from, to, fee, feeTicker, memo, txid}.

// Addresses of one side of a transaction: a list (electrum), one address, or the vrpc "a & b".
const addressList = value =>
  (Array.isArray(value) ? value : typeof value === 'string' ? value.split(' & ') : []).filter(
    a => typeof a === 'string' && a.length > 0 && a !== 'unknown',
  );

// Some channels give the id as decimal bytes ("18,52,…"): the id is their hex form.
export function txidText(txid) {
  if (typeof txid !== 'string' || txid.length === 0) return null;
  const bytes = txid.split(',');
  if (bytes.length === 1) return txid;
  const numbers = bytes.map(Number);
  if (numbers.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return numbers.map(n => n.toString(16).padStart(2, '0')).join('');
}

// The line next to the amount in the detail sheet.
const LABELS = {received: 'You received', sent: 'You sent', interest: 'Interest', self: 'Network fee', unknown: 'Amount'};

// The start of an address, for the list title: the row has no room for both ends, and a title cut
// after its own "…" showed two ("i6iBcp……"). The detail sheet shows the address in full.
export const addressStart = address => (typeof address === 'string' && address.length > 7 ? `${address.slice(0, 6)}…` : address);

// The words of a status. 'block': in a block, and nobody can say here whether the coins arrived.
export const STATUS_TEXT = {pending: 'Pending', block: 'In a block', confirmed: 'Confirmed'};

export function parseTransaction(item, {gasTicker = 'ETH'} = {}) {
  let amount;
  let kind;
  let address = null;
  let tx = item;
  let from;
  let toList;
  if (Array.isArray(item)) {
    const [first, second] = item;
    amount = new BigNumber(first.amount).minus(second.amount);
    if (second.interest) amount = amount.plus(second.interest * -1);
    const to = (first.to ?? []).filter(a => a !== first.from?.[0]);
    from = addressList(first.from);
    toList = addressList(to);
    address = to.length > 1 ? `${addressStart(to[0])} + ${to.length - 1} more` : addressStart(to[0]);
    kind = 'sent';
    tx = {...first, type: 'sent'};
  } else {
    amount = item.amount != null && item.amount !== '??' ? new BigNumber(item.amount) : new BigNumber(0);
    if (item.type === 'received') kind = 'received';
    else if (item.type === 'sent') {
      kind = 'sent';
      address = item.address == null ? null : item.address.includes('@') ? item.address : addressStart(item.address);
    } else if (item.type === 'self') {
      if (item.amount !== '??' && amount.isLessThan(0)) {
        kind = 'interest';
        amount = amount.multipliedBy(-1);
      } else kind = 'self';
    } else kind = 'unknown';
  }
  if (!Array.isArray(item)) {
    // Electrum gives both sides; Ethereum gives the sender in `src`; the others give one address.
    const lists = Array.isArray(item.from) || Array.isArray(item.to);
    from = addressList(lists ? item.from : item.src);
    toList = addressList(lists && kind === 'sent' ? item.to : item.address);
  }
  const gasFees = tx.feeCurr != null && String(tx.feeCurr).toUpperCase() === gasTicker;
  let shown = amount;
  // A network-fee row shows the fee itself, in the fee's currency (ticker; null = the coin's own).
  // The old Overview subtracted the fee from itself here (electrum self-sends show 0).
  let ticker = null;
  const fee = tx.fee != null ? new BigNumber(tx.fee) : null;
  if (kind === 'self') {
    if (fee?.isFinite() && fee.isGreaterThan(0)) shown = fee;
    if (tx.feeCurr != null) ticker = String(tx.feeCurr);
  } else if (!gasFees && tx.fee && kind !== 'unknown') {
    if (fee.isFinite()) shown = amount.minus(fee).abs();
  }
  if (!shown.isFinite()) shown = new BigNumber(0);
  const title =
    kind === 'received'
      ? 'Received'
      : kind === 'sent'
        ? address
          ? `Sent to ${address}`
          : 'Sent'
        : kind === 'interest'
          ? 'Interest'
          : kind === 'self'
            ? 'Network fee'
            : 'Unknown transaction';
  const sign = kind === 'received' || kind === 'interest' ? '+' : kind === 'unknown' ? '' : '−';
  const timestamp = typeof tx.timestamp === 'number' ? tx.timestamp : tx.timestamp != null ? Number(tx.timestamp) : null;
  const pending = tx.confirmed === false || tx.status === 'pending';
  return {
    key: `${tx.txid ?? ''}:${kind}:${shown.toString()}`,
    kind,
    title,
    ticker,
    amount: shown.abs(),
    sign,
    timestamp: Number.isFinite(timestamp) ? timestamp : null,
    pending,
    label: LABELS[kind],
    // A key of STATUS_TEXT, or null (the channel does not say)
    status: pending ? 'pending' : tx.confirmed === true ? 'confirmed' : null,
    from,
    to: toList,
    // The fee next to the amount. A network-fee row shows its fee as the amount.
    fee: kind !== 'self' && kind !== 'unknown' && fee?.isFinite() && fee.isGreaterThan(0) ? fee : null,
    feeTicker: tx.feeCurr != null ? String(tx.feeCurr) : null,
    memo: typeof tx.memo === 'string' && tx.memo.trim().length > 0 ? tx.memo : null,
    txid: txidText(tx.txid),
    // A conversion or a transfer to another network (conversionRows.js).
    ...(tx.reserveTransfer && kind === 'sent' ? {transfer: true} : {}),
  };
}

// The coin's list: every sub-wallet's list, newest first, pending (no time) on top. Each
// sub-wallet keeps its own rows: a payment to two own addresses shows once per address, and a
// transfer between own addresses shows on both sides.
// places: the place (placesOf) of each list; a row carries its own as `place`.
export function coinTransactions(lists = [], options, places = []) {
  const rows = [];
  lists.forEach((list, source) => {
    if (!Array.isArray(list)) return;
    const seen = new Map();
    for (const item of list) {
      if (item == null) continue;
      const row = parseTransaction(item, options);
      const n = seen.get(row.key) ?? 0;
      seen.set(row.key, n + 1);
      rows.push({...row, key: `${source}:${row.key}:${n}`, place: places[source] ?? null});
    }
  });
  return rows.sort((a, b) => {
    if (a.timestamp == null && b.timestamp == null) return 0;
    if (a.timestamp == null) return -1;
    if (b.timestamp == null) return 1;
    return b.timestamp - a.timestamp;
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = n => String(n).padStart(2, '0');
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "Today, 10:42", "Yesterday", "Mon, 2 Nov" (this year), "2 Nov 2025" (other years). Unix seconds.
export function txTime(timestamp, now = new Date()) {
  if (timestamp == null) return null;
  const d = new Date(timestamp * 1000);
  if (Number.isNaN(d.getTime())) return null;
  if (sameDay(d, now)) return `Today, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  if (d.getFullYear() === now.getFullYear()) return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// "12 Dec 2026, 10:42": the full time, for the detail sheet. Unix seconds.
export function txDateTime(timestamp) {
  if (timestamp == null) return null;
  const d = new Date(timestamp * 1000);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// The two sides of the detail sheet. A side that the network does not give is the user's own place
// (the sub-wallet of the row): the sender of a payment out, the receiver of a payment in. `own`
// names that side ('from' | 'to' | null): it is a name, not an address.
// Verus lists the own address (the change) with the receivers of a payment: it is left out when
// another receiver exists.
export function txSides(tx) {
  const place = tx.place?.title ? [tx.place.title] : [];
  const out = tx.kind === 'sent' || tx.kind === 'self';
  const incoming = tx.kind === 'received' || tx.kind === 'interest';
  const from = tx.from ?? [];
  let to = tx.to ?? [];
  if (out && tx.place?.address) {
    const others = to.filter(a => a !== tx.place.address);
    if (others.length > 0) to = others;
  }
  if (from.length === 0 && out && place.length) return {from: place, to, own: 'from'};
  if (to.length === 0 && incoming && place.length) return {from, to: place, own: 'to'};
  return {from, to, own: null};
}

// The page of the transaction in the block explorer of its chain, or null when there is none.
// explorers: {id: base URL} (CoinData). systemId: the chain of a PBaaS currency that is not a root.
const EVM_EXPLORER = {homestead: 'ETH', matic: 'MATIC', 'matic-amoy': 'MATIC_AMOY'};
export function explorerUrl(coin, txid, explorers, systemId = null) {
  if (!coin || !txid) return null;
  const evm = coin.proto === 'eth' || coin.proto === 'erc20' ? explorers[EVM_EXPLORER[coin.network]] : null;
  const base = explorers[systemId ?? coin.id] ?? evm;
  return base ? `${base.replace(/\/$/, '')}/tx/${txid}` : null;
}

// ---------- chart ----------
// The wallet keeps no balance history (no ledger key, no API call for it). The chart shows sample
// bars only in the debug preview (moneyPreview.js); otherwise it is flat and has no scrub value.

export const CHART_RANGES = ['1D', '1W', '1M', '6M', '1Y'];
export const BAR_COUNT = 24;
export const BAR_MAX = 114;
const FLAT = 3;

export const flatSeries = () => ({values: null, heights: new Array(BAR_COUNT).fill(FLAT)});

// Sample shape of the mockup (1D), a seeded walk for the other ranges. Values end at `total`.
const H1D = [15, 5, 5, 5, 10, 21, 27, 32, 29, 48, 66, 85, 96, 107, 100, 95, 103, 98, 81, 75, 91, 81, 105, 114];
const seeded = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export function sampleSeries(range, total) {
  const end = Number(total) > 0 ? Number(total) : 0;
  if (range === '1D') {
    return {heights: [...H1D], values: H1D.map(h => (end * h) / H1D[BAR_COUNT - 1])};
  }
  const seeds = {'1W': 11, '1M': 23, '6M': 37, '1Y': 53};
  const vol = {'1W': 0.07, '1M': 0.1, '6M': 0.16, '1Y': 0.22};
  const r = seeded(seeds[range] ?? 11);
  const walk = [1];
  for (let i = 1; i < BAR_COUNT; i++) walk.push(Math.max(0.2, walk[i - 1] * (1 + (r() - 0.42) * (vol[range] ?? 0.1))));
  const last = walk[BAR_COUNT - 1];
  const min = Math.min(...walk);
  const max = Math.max(...walk);
  return {
    heights: walk.map(x => Math.round(5 + ((x - min) / (max - min || 1)) * (BAR_MAX - 5))),
    values: walk.map(x => (x / last) * end),
  };
}

// Label of a scrubbed bar: "Now" for the last one, else the time that bar stands for.
export function scrubLabel(range, index, now = new Date()) {
  if (index >= BAR_COUNT - 1) return 'Now';
  const back = BAR_COUNT - 1 - index;
  const hourMs = 3600 * 1000;
  const dayMs = 24 * hourMs;
  const step = {'1D': hourMs, '1W': 7 * hourMs, '1M': 1.25 * dayMs, '6M': 7.6 * dayMs, '1Y': 15.2 * dayMs}[range] ?? hourMs;
  const d = new Date(now.getTime() - back * step);
  const h = d.getHours();
  const hour = `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'AM' : 'PM'}`;
  if (range === '1D') return sameDay(d, now) ? `Today ${hour}` : `Yesterday ${hour}`;
  if (range === '1W') return `${DAYS[d.getDay()]} ${hour}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
