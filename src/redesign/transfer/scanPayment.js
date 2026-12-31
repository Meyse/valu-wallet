// The Scan tab: what a code that is no request link asks for. A payment gives the entry of openTransfer.js; anything
// else gives {title, message}, and {addCoinId, action} for a coin that is not in the wallet yet.
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {addWalletCoin, MODE, openSession, readCode, SCAN, transferAssets} from './engine';

const problem = (title, message, more) => ({title, message, ...more});

export const readPayment = (raw, state) => {
  const code = readCode(String(raw ?? '').trim(), state);
  if (code.type === SCAN.ADD_COIN) {
    const {display_name: name} = CoinDirectory.findCoinObj(code.coinId);
    return problem(`Add ${name}?`, code.message, {addCoinId: code.coinId, action: `Add ${name}`, raw});
  }
  if (code.type !== SCAN.PAYMENT) return problem('Can’t use this QR code', code.problem?.message ?? 'It is not an address or a payment request.');
  const {address, coinId, amount, note, notice, networkId} = code;
  const ready = transferAssets(state, {scan: {address, coinId}}).assets.filter(a => a.ready.length);
  if (!ready.length) {
    return coinId
      ? problem(`No ${CoinDirectory.findCoinObj(coinId).display_ticker} to send`, `This request asks for ${CoinDirectory.findCoinObj(coinId).display_ticker}. You have none that you can send now.`)
      : problem('No coin for this address', 'This address is for coins you don’t hold.');
  }
  return {entry: {mode: MODE.SEND, request: {address, coinId, amount, note, notice, networkId, oneCoin: ready.length === 1}}};
};

// Adds the coin that a request asks for. False when it failed.
export const addScannedCoin = async (coinId, store) => {
  try {
    const session = openSession(store.getState());
    return session != null && (await addWalletCoin({found: CoinDirectory.findCoinObj(coinId), session, getState: store.getState, dispatch: store.dispatch}));
  } catch (e) {
    return false;
  }
};
