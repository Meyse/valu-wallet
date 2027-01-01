// The balance around a send. The wallet reads its balances every few minutes, and a balance still holds the outputs that
// a transaction in no block yet has spent. So this file reads what an address can spend now, and reads the balances of
// the wallet again until a payment is in a block.
import BigNumber from 'bignumber.js';
import {ethers} from 'ethers';
import {expireCoinData} from '../../../actions/actionCreators';
import {conditionallyUpdateWallets, updateWalletData} from '../../../actions/actions/wallet/dispatchers/WalletUpdates';
import {getUnspentFormatted} from '../../../utils/api/channels/electrum/requests/getUnspent';
import {getAddressBalances, getAddressMempool} from '../../../utils/api/channels/vrpc/callCreators';
import {API_GET_BALANCES, API_GET_TRANSACTIONS, ELECTRUM, ERC20, ETH, VRPC} from '../../../utils/constants/intervalConstants';
import {satsToCoins} from '../../../utils/math';
import {spentByUnconfirmed} from '../../../utils/transactions/unconfirmedSpend';
import {getWeb3ProviderForNetwork} from '../../../utils/web3/provider';
import {transactionChannels as historyChannels} from '../../money/transactionChannels';
import {completeConvertedCoins} from './convertedCoin';
import {channelKind, channelSystem, currencyIdOf} from './core';
import {sessionIsOpen} from './session';

const resultOf = response => {
  if (response?.error || response?.result == null) throw new Error('No answer.');
  return response.result;
};

// {confirmed, amount}, exact text. confirmed: the balance in the blocks. amount: the part of it that no other
// transaction spends already. null for the private address: its balance says this itself. Throws without an answer.
export const loadSpendable = async (source, account) => {
  const {coin, channel, address} = source;
  const kind = channelKind(channel);
  if (kind === VRPC) {
    const systemId = channelSystem(channel);
    const id = currencyIdOf(coin);
    const [balance, pending] = (await Promise.all([getAddressBalances(systemId, [address]), getAddressMempool(systemId, [address], true, 1)])).map(resultOf);
    const confirmed = id === systemId ? satsToCoins(new BigNumber(balance.balance ?? NaN)) : new BigNumber(balance.currencybalance?.[id] ?? 0);
    const left = confirmed.minus(spentByUnconfirmed(pending, id, systemId));
    if (!left.isFinite()) throw new Error('No answer.');
    return {confirmed: confirmed.toFixed(), amount: BigNumber.maximum(0, left).toFixed()};
  }
  if (kind === ELECTRUM) {
    const {utxoList} = await getUnspentFormatted(coin, account).catch(e => {
      if (/^No (valid|confirmed) UTXO/i.test(String(e?.message))) return {utxoList: []};
      throw e;
    });
    return {confirmed: null, amount: satsToCoins(utxoList.reduce((sum, u) => sum.plus(u.amountSats), new BigNumber(0))).toFixed()};
  }
  if (kind === ETH || kind === ERC20) {
    const web3 = getWeb3ProviderForNetwork(coin.network);
    const wei =
      kind === ETH
        ? await web3.InfuraProvider.send('eth_getBalance', [address, 'pending'])
        : await web3.getContract(coin.currency_id, null, web3.InfuraProvider).balanceOf.staticCall(address, {blockTag: 'pending'});
    return {confirmed: null, amount: new BigNumber(ethers.formatUnits(wei, kind === ETH ? 18 : coin.decimals)).toFixed()};
  }
  return null;
};

// The source with only what it can spend now. waits: more is there, but a transaction that is not confirmed yet holds
// it; `held` is all of it. now: of loadSpendable, or null while it is not known.
export const withSpendable = (source, now) => {
  if (!source || !now || !new BigNumber(now.amount).isLessThan(source.balance)) return source;
  // The wallet can still hold a balance of before a payment that is in a block now: nothing waits then.
  const held = now.confirmed == null ? source.balance : BigNumber.minimum(source.balance, now.confirmed).toFixed();
  const waits = new BigNumber(held).isGreaterThan(now.amount);
  return {...source, balance: now.amount, held: waits ? held : now.amount, waits};
};

// The same while the wallet has another balance than at that read, and no newer answer is there. Only what unconfirmed
// payments held still counts: funds that came in can be spent, and a payment that is in a block now has left the
// balance already. before: the balance of the wallet at the read. null: nothing was held.
export const carrySpendable = (now, before, balance) => {
  if (!now || balance === before) return now;
  const base = new BigNumber(now.confirmed ?? before);
  const held = base.minus(now.amount);
  if (!held.isGreaterThan(0)) return null;
  const still = BigNumber.maximum(0, held.minus(BigNumber.maximum(0, base.minus(balance))));
  return {confirmed: new BigNumber(balance).toFixed(), amount: BigNumber.maximum(0, new BigNumber(balance).minus(still)).toFixed()};
};

// Reads the balance of these coins now, also when the wallet read it a moment ago, and with `history` their
// transactions. Never throws.
export const refreshCoins = ({coinIds, history = false, getState, dispatch}) => {
  try {
    const active = new Set((getState().coins?.activeCoinsForUser ?? []).map(c => c.id));
    const ids = [...coinIds].filter(id => active.has(id));
    ids.forEach(id => dispatch(expireCoinData(id, API_GET_BALANCES)));
    conditionallyUpdateWallets(getState(), dispatch, ids.map(chainTicker => ({chainTicker, updateId: API_GET_BALANCES}))).catch(() => {});
    if (!history) return;
    for (const id of ids) {
      dispatch(expireCoinData(id, API_GET_TRANSACTIONS));
      // The wallet's own refresh reads a history only for the coin page of the old UI (money/useMoneyData.js).
      const channels = historyChannels(getState(), id);
      if (channels.length) updateWalletData(getState(), dispatch, channels, id, API_GET_TRANSACTIONS).catch(() => {});
    }
  } catch (e) {
    // The next refresh of the wallet reads them.
  }
};

// After a send: at once, then until the payment and what it brings are in a block, most of all in the first minutes.
const READ_AFTER_S = [0, 15, 30, 60, 90, 120, 180, 240, 300, 420, 600];
let timers = [];
let followed = new Set();
export const stopFollowing = () => {
  timers.forEach(clearTimeout);
  timers = [];
  followed = new Set();
};
export const followSend = ({review, coin, session, getState, dispatch}) => {
  // Another send can still wait for its block: its coins stay in the round.
  const coinIds = new Set([...followed, coin.id, ...review.fees.map(f => f.coinId), ...(review.to.own && review.receive ? [review.receive.coinId] : [])]);
  stopFollowing();
  followed = coinIds;
  timers = READ_AFTER_S.map((seconds, i) =>
    setTimeout(() => {
      if (!sessionIsOpen(getState(), {...session, sessionScoped: true})) return stopFollowing();
      refreshCoins({coinIds, history: true, getState, dispatch});
      completeConvertedCoins({getState, dispatch});
      if (i === READ_AFTER_S.length - 1) followed = new Set();
      return undefined;
    }, seconds * 1000),
  );
};
