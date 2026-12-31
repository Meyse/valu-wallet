// A currency before its launch: when it starts, what it needs, and what the review says about it.
// Port of Verus Mobile (redesign, utils/preconversion/launchFacts.js).
import BigNumber from 'bignumber.js';
import {getInfo} from '../../../utils/api/channels/vrpc/requests/getInfo';
import {getAddressDeltas, getAddressMempool, getTransaction} from '../../../utils/api/channels/vrpc/callCreators';
import {getCurrency} from '../../../utils/api/channels/verusid/callCreators';
import {RESERVE_TRANSFER_DESTINATION} from 'verus-typescript-primitives';
import {vrpcChain} from '../../logic/assetPresentation';
import {currencyDisplay} from './core';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// Verus chains aim at one block a minute.
const SECONDS_PER_BLOCK = 60;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const count = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
// Coarse on purpose: block times vary.
export const launchCountdown = seconds => {
  const s = Math.max(0, Number(seconds) || 0);
  if (s < HOUR) return `in ${count(Math.max(1, Math.round(s / MINUTE)), 'minute')}`;
  if (s < 2 * DAY) return `in ${count(Math.round(s / HOUR), 'hour')}`;
  if (s < 60 * DAY) return `in ${count(Math.round(s / DAY), 'day')}`;
  if (s < 2 * 365 * DAY) return `in about ${count(Math.round(s / (30.44 * DAY)), 'month')}`;
  return `in about ${count(Math.round(s / (365.25 * DAY)), 'year')}`;
};
const dateText = date => `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;

// definition: route.launchDefinition. height: the block height of the chain that launches it, or null.
// {name, startBlock, launched, countdown, date, dateText, minimums, maximums, accepted, initialSupply}
// minimums, maximums: [{currencyId, amount, ticker}]. An unknown height leaves the time fields null.
export const launchFacts = (definition, {height = null, secondsPerBlock = SECONDS_PER_BLOCK, now = Date.now()} = {}) => {
  if (!definition) return null;
  const startBlock = Number(definition.startblock);
  const timed = Number.isFinite(startBlock) && startBlock > 0 && height != null && Number.isFinite(Number(height));
  const blocksLeft = timed ? Math.max(0, startBlock - Number(height)) : null;
  const seconds = blocksLeft == null ? null : blocksLeft * (secondsPerBlock || SECONDS_PER_BLOCK);
  const date = seconds == null ? null : new Date(now + seconds * 1000);
  const currencies = Array.isArray(definition.currencies) ? definition.currencies : [];
  const amounts = values =>
    (Array.isArray(values) ? values : [])
      .map((value, i) => ({currencyId: currencies[i], amount: new BigNumber(value)}))
      .filter(a => a.currencyId && a.amount.isFinite() && a.amount.isGreaterThan(0))
      .map(a => ({currencyId: a.currencyId, amount: a.amount.toFixed(), ticker: currencyDisplay(a.currencyId, definition.currencynames?.[a.currencyId]).ticker}));
  const supply = new BigNumber(definition.initialsupply ?? NaN);
  return {
    currencyId: definition.currencyid,
    name: definition.fullyqualifiedname || definition.name || definition.currencyid,
    startBlock: Number.isFinite(startBlock) ? startBlock : null,
    launched: blocksLeft === 0,
    countdown: seconds == null ? null : launchCountdown(seconds),
    date,
    dateText: date ? dateText(date) : null,
    minimums: amounts(definition.minpreconversion),
    maximums: amounts(definition.maxpreconversion),
    // The currencies that it takes before the launch, the chain's own first.
    accepted: [...currencies].sort((a, b) => (b === definition.systemid) - (a === definition.systemid)),
    initialSupply: supply.isFinite() && supply.isGreaterThan(0) ? supply.toFixed() : null,
  };
};

// "Launches in 3 days", for the list of coins.
export const launchLine = facts => (facts?.countdown ? `Launches ${facts.countdown}` : facts?.startBlock ? `Launches at block ${facts.startBlock}` : 'Before launch');
// "At launch, 2 Jan 2027", for "Arrives".
export const arrivesAtLaunch = facts => (facts?.dateText ? `At launch, ${facts.dateText}` : 'At launch');

// The block height of a Verus chain, or null when it cannot be read.
export const chainHeight = async systemId => {
  try {
    const height = Number((await getInfo(systemId))?.result?.longestchain);
    return Number.isSafeInteger(height) && height > 0 ? height : null;
  } catch (e) {
    return null;
  }
};

// The launch of a coin for its own page: the facts, and what is collected so far. null when the coin
// has launched already or is not a launched currency. Throws when the network gives no answer.
// collected: [{currencyId, amount, ticker}].
export const loadLaunch = async coin => {
  if (coin?.proto !== 'vrsc' || !coin.system_id || !coin.currency_id || coin.currency_id === coin.system_id) return null;
  // The system of a coin that comes from Ethereum is vETH, which is no chain: the chain that it runs on answers.
  const systemId = vrpcChain(coin.system_id, coin.testnet)?.system_id ?? coin.system_id;
  const [response, height] = await Promise.all([getCurrency(systemId, coin.currency_id), chainHeight(systemId)]);
  if (response.error || height == null) throw new Error('The launch could not be loaded.');
  const definition = response.result;
  const facts = launchFacts(definition, {height, secondsPerBlock: coin.seconds_per_block});
  // A coin that came over a bridge (DAI.vETH) starts at block 0: it never had a launch.
  if (!facts.startBlock || facts.launched) return null;
  const reserves = definition.bestcurrencystate?.reservecurrencies ?? [];
  return {
    ...facts,
    collected: reserves
      .filter(r => new BigNumber(r.reserves).isGreaterThan(0))
      .map(r => ({currencyId: r.currencyid, amount: new BigNumber(r.reserves).toFixed(), ticker: currencyDisplay(r.currencyid, definition.currencynames?.[r.currencyid]).ticker})),
  };
};

const MAX_READ = 50;
// The user's own conversions that wait for the launch, from the chain (so also after a restore), the
// newest first: [{txid, currencyId, amount, ticker, pending, timestamp}]. addresses: the user's
// addresses on that chain. Throws when the network gives no answer.
export const ownPreconversions = async ({systemId, currencyId, addresses}) => {
  const own = [...new Set((addresses ?? []).filter(Boolean))];
  if (!own.length) return [];
  const [deltas, mempool] = await Promise.all([getAddressDeltas(systemId, own, false, 1), getAddressMempool(systemId, own, false, 1).catch(() => null)]);
  if (deltas.error) throw new Error('Your conversions could not be loaded.');
  const transferAddress = RESERVE_TRANSFER_DESTINATION.getAddressString();
  const pays = delta => (delta?.sent?.outputs ?? []).some(o => [].concat(o?.addresses ?? []).includes(transferAddress));
  const seen = new Map();
  for (const d of (mempool?.result ?? []).filter(pays)) seen.set(d.txid, {txid: d.txid, pending: true, timestamp: d.timestamp ?? null});
  for (const d of (deltas.result ?? []).filter(pays)) seen.set(d.txid, {txid: d.txid, pending: false, timestamp: d.blocktime ?? d.timestamp ?? null});
  const newest = [...seen.values()].sort((a, b) => b.pending - a.pending || Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0)).slice(0, MAX_READ);
  const found = await Promise.all(
    newest.map(async entry => {
      const response = await getTransaction(systemId, entry.txid, 1);
      if (response.error) throw new Error('Your conversions could not be loaded.');
      return (response.result?.vout ?? []).flatMap(output => {
        const transfer = output?.scriptPubKey?.reservetransfer;
        // The new coin, and a refund, go to `destination`: it must be the user's.
        if (!transfer?.preconvert || transfer.refund || transfer.destinationcurrencyid !== currencyId || !own.includes(transfer.destination?.address)) return [];
        return Object.entries(transfer.currencyvalues ?? {})
          .filter(([, amount]) => new BigNumber(amount).isGreaterThan(0))
          .map(([id, amount]) => ({...entry, currencyId: id, amount: new BigNumber(amount).toFixed(), ticker: currencyDisplay(id).ticker}));
      });
    }),
  );
  return found.flat();
};
