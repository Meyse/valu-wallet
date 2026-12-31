import BigNumber from "bignumber.js";
import store from "../../store";
import { coinExistsInWallet, findCurrencyByImportId, getCoinFromActiveCoins } from "../CoinData/CoinData";
import { FORMAT_UNKNOWN, INCOMPATIBLE_COIN, INCOMPLETE_VERUS_QR, PARSE_ERROR } from "../constants/constants";
import { isJson } from "../objectManip";
import { ProcessedPaymentRequest } from "./ProcessedQr";
import VerusPayParser from '../verusPay/index'
import { coinsList } from "../CoinData/CoinsList";
import { removeSpaces } from "../stringUtils";
import { CoinDirectory } from "../CoinData/CoinDirectory";
import { isHiddenAsset } from "../CoinData/hiddenAssets";
import { toLowerCaseCLocale } from "verus-typescript-primitives";

// The requested coin is known but not in this wallet: the error has {code, coinId, amount}.
export const ASSET_NOT_ACTIVE = 'ASSET_NOT_ACTIVE';
// The code names an amount that cannot be read exactly. It is refused: never paid with another amount.
export const AMOUNT_UNREADABLE = 'AMOUNT_UNREADABLE';
const unreadableAmount = () => Object.assign(new Error('The amount in this QR code cannot be read. Ask for a new code.'), {code: AMOUNT_UNREADABLE});

const PLAIN_NUMBER = /^(\d+\.?\d*|\.\d+)(e[+-]?\d{1,2})?$/i;
// The exact amount, or null when the code asks for none (empty or 0).
const readAmount = value => {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  // A number of JSON holds 15 digits for sure; more of them may be cut already.
  const cut = typeof value === 'number' && !Number.isSafeInteger(value) && Number(value.toPrecision(15)) !== value;
  if (cut || !PLAIN_NUMBER.test(text)) throw unreadableAmount();
  const amount = BigNumber(text);
  return amount.isZero() ? null : amount;
};
// The same for an amount in the smallest unit of the coin (satoshi, wei, token units).
const readUnits = (value, decimals) => {
  const units = readAmount(value);
  if (units == null) return null;
  if (!units.isInteger() || !Number.isInteger(decimals)) throw unreadableAmount();
  return units.shiftedBy(-decimals);
};

const JSON_STRINGS_AND_NUMBERS = /"(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*/g;
// JSON.parse rounds a bare number without a word: 1.000000000000000001 becomes 1. It is compared with its own text.
const refuseCutAmount = (raw, amount) => {
  if (typeof amount !== 'number') return;
  const texts = JSON.parse(raw.replace(JSON_STRINGS_AND_NUMBERS, part => (part.startsWith('"') ? part : `"${part}"`)));
  if (!BigNumber(texts.amount).isEqualTo(BigNumber(String(amount)))) throw unreadableAmount();
};

const AMOUNT_NAME = /amount|value|uint/i;
// A field that looks like an amount and is none of `known` is an amount that nobody reads here.
const refuseOtherAmounts = (names, known) => {
  if (names.some(name => AMOUNT_NAME.test(name) && !known.includes(name))) throw unreadableAmount();
};

// The fields of a payment link. The names are in lower case: a link in capitals gives a smaller QR code.
const readQuery = (query, known) => {
  const params = {};
  for (const pair of query.split('&')) {
    const at = pair.indexOf('=');
    const name = decodeURIComponent(at < 0 ? pair : pair.slice(0, at)).toLowerCase();
    if (!name) continue;
    if (name in params && (known.includes(name) || name === 'address')) throw unreadableAmount();
    params[name] = at < 0 ? '' : decodeURIComponent(pair.slice(at + 1));
  }
  refuseOtherAmounts(Object.keys(params), known);
  return params;
};
// "amount" counts in coins, `unitName` (EIP-681: "value", "uint256") in the smallest unit.
const amountOfQuery = (params, unitName, decimals) => {
  const coins = readAmount(params.amount);
  const units = unitName ? readUnits(params[unitName], decimals) : null;
  if (coins && units && !coins.isEqualTo(units)) throw unreadableAmount();
  return coins ?? units;
};

class QrScanner {
  constructor() {}

  processGenericPaymentRequest(raw) {
    if (isJson(raw)) {
      let resultParsed = JSON.parse(raw);
      const { coinTicker, amount, address, note } = resultParsed;

      refuseOtherAmounts(Object.keys(resultParsed), ['amount']);
      refuseCutAmount(raw, amount);
      if (resultParsed.verusQR) {
        return this.processVerusQr(
          {
            coinTicker,
            address,
            note,
            amount: readUnits(amount, 8),
          },
          raw
        );
      } else if (resultParsed.address && resultParsed.amount && resultParsed.coin) {
        //TODO: Handle other style QR codes here
        return this.processVerusQr(
          {
            coinTicker: resultParsed.coin,
            amount: readAmount(resultParsed.amount),
            address: resultParsed.address,
          },
          raw
        );
      } else {
        throw new Error(FORMAT_UNKNOWN);
      }
    } else if (typeof raw === "string") {
      let verusPay;
      let request;
      try {
        request = VerusPayParser.v0.readVerusPay(raw);
        const coinObj = findCurrencyByImportId(request);

        verusPay = {
          coinTicker: coinObj.id,
          address: request.destination,
          note: request.note,
          systemId: request.system_id
        };
      } catch (e) {
        // Try parsing different types of coin URIs
        let parsedURI = this.processPaymentRequestURI(raw);

        if (parsedURI != null) {
          return this.processVerusQr(parsedURI, raw);
        } else if (raw.length < 100) {
          // Assume QR is simply an address QR and return an address
          return new ProcessedPaymentRequest(raw, null, raw, null, null);
        } else {
          throw new Error(e.message);
        }
      }
      // It is a payment code: what is wrong with it (the coin is not active) goes to the caller.
      return this.processVerusQr({...verusPay, amount: readAmount(request.amount)}, raw);
    } else {
      throw new Error(FORMAT_UNKNOWN);
    }
  }

  processVerusQr(verusQR, raw) {
    const coinTicker = verusQR.coinTicker;
    const address = verusQR.address;
    const amount = verusQR.hasOwnProperty("amount") ? verusQR.amount : null;
    const note = verusQR.note;
    const systemId = verusQR.systemId;
    const state = store.getState();

    if (coinTicker != null && address != null) {
      // A hidden currency (Polygon) cannot be activated: say it is not supported.
      if (CoinDirectory.coinExistsInDirectory(coinTicker) && isHiddenAsset(CoinDirectory.findCoinObj(coinTicker))) {
        throw new Error('This request asks for a currency this wallet does not support.');
      }
      if (CoinDirectory.coinExistsInDirectory(coinTicker)) {
        let requestedCoin = getCoinFromActiveCoins(coinTicker, state.coins.activeCoinsForUser);

        if (requestedCoin) {
          return new ProcessedPaymentRequest(
            raw,
            requestedCoin,
            address,
            amount == null || amount.isLessThanOrEqualTo(0) ? null : amount,
            note,
            systemId
          );
        } else {
          const notActive = new Error(
            `This invoice is requesting funds in ${coinTicker}. Activate ${coinTicker} and re-scan to continue.`
          );
          notActive.code = ASSET_NOT_ACTIVE;
          notActive.coinId = coinTicker;
          notActive.amount = amount == null || !amount.isGreaterThan(0) ? null : amount.toFixed();
          throw notActive;
        }
      } else {
        //TODO: Handle adding coin that doesn't exist yet in wallet here
        throw new Error(INCOMPLETE_VERUS_QR);
      }
    } else {
      throw new Error(INCOMPLETE_VERUS_QR);
    }
  }

  // "coin:address?amount=1", and EIP-681 for Ethereum: "ethereum:address@chain?value=wei" and
  // "ethereum:token@chain/transfer?address=recipient&uint256=units". null: no payment link.
  processPaymentRequestURI = (uri) => {
    if (!/^\w{1,30}:\w{1,100}/.test(uri)) return null;
    // A label can hold ":" and "?" too: only the first of each has a meaning.
    const colon = uri.indexOf(':');
    const question = uri.indexOf('?', colon);
    const coinName = uri.slice(0, colon);
    const path = question < 0 ? uri.slice(colon + 1) : uri.slice(colon + 1, question);
    const query = question < 0 ? '' : uri.slice(question + 1);

    try {
      const coins = Object.values(coinsList);
      let coinObj = coins.find(
        coin =>
          toLowerCaseCLocale(removeSpaces(coin.display_name)) === toLowerCaseCLocale(coinName) ||
          coin.alt_names.some(name => name === toLowerCaseCLocale(coinName)),
      );
      if (!coinObj) throw new Error(INCOMPATIBLE_COIN);

      if (coinObj.id !== 'ETH') {
        return {coinTicker: coinObj.id, address: path, amount: amountOfQuery(readQuery(query, ['amount']))};
      }

      const [, target, chain, call] = path.match(/^(?:pay-)?([^@/]+)(?:@(\d+))?(?:\/(.*))?$/) ?? [];
      if (!target || (call && call !== 'transfer')) throw new Error(PARSE_ERROR);
      // Another chain can have the same addresses.
      if (chain && Number(chain) !== 1) throw new Error(INCOMPATIBLE_COIN);
      if (!call) {
        return {coinTicker: coinObj.id, address: target, amount: amountOfQuery(readQuery(query, ['amount', 'value']), 'value', coinObj.decimals)};
      }

      // Only a token of Ethereum has a contract: ETH and other coins are listed with the zero address.
      coinObj = coins.find(coin => coin.proto === 'erc20' && coin.system_id === '.eth' && coin.currency_id?.toLowerCase() === target.toLowerCase());
      if (!coinObj) throw new Error(INCOMPATIBLE_COIN);
      const params = readQuery(query, ['amount', 'uint256', 'value']);
      // "value" is ETH that goes along with the token: only none can be paid.
      if (readAmount(params.value)) throw unreadableAmount();
      if (!params.address) throw new Error(PARSE_ERROR);
      return {coinTicker: coinObj.id, address: params.address, amount: amountOfQuery(params, 'uint256', coinObj.decimals)};
    } catch (e) {
      if (e.message === INCOMPATIBLE_COIN || e.code === AMOUNT_UNREADABLE) throw e;
      throw new Error(PARSE_ERROR);
    }
  };
}

export default new QrScanner()