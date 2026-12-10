// Pure logic of the redesign Receive sheet. Ports of the Verus Mobile redesign receive flow
// (src/containers/Transfer on Meyse/Verus-Mobile, branch redesign): ReceiveAssetsList and
// ReceiveAssetDetails (cards, addresses, the address choice), getOpeningSubWallet (the default
// card), receiveInvoice.js and ReceivePaymentRequestFlow.js (amount check, request, share text).
// Nothing here logs: addresses and requests are sensitive.
import BigNumber from 'bignumber.js';
import {primitives} from 'verusid-ts-client';
import {fromBase58Check} from 'verus-typescript-primitives';
import {coinsList} from '../../utils/CoinData/CoinsList';
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {I_ADDRESS_VERSION, R_ADDRESS_VERSION} from '../../utils/constants/constants';
import {WALLET_APP_RECEIVE} from '../../utils/constants/apps';
import {API_GET_ADDRESSES} from '../../utils/constants/intervalConstants';
import {coinsToSats, isNumber} from '../../utils/math';
import VerusPayParser from '../../utils/verusPay';
import {isIdWallet, isPrivateWallet, shortAddress} from './moneyLogic';

// ---------- cards and addresses ----------

// The coin's sub-wallets ("cards") that can receive: same filter as Verus Mobile.
export const receiveCardsFor = (coinId, subWallets) =>
  ((subWallets && subWallets[coinId]) || []).filter(
    wallet => wallet.compatible_apps?.includes(WALLET_APP_RECEIVE) && wallet.api_channels?.[API_GET_ADDRESSES] != null,
  );

// The confirmed balance, as Verus Mobile getShownBalance.
const shownBalance = balance => {
  const value = BigNumber.isBigNumber(balance) ? balance : balance?.confirmed;
  if (value == null) return new BigNumber(0);
  const n = new BigNumber(value);
  return n.isFinite() ? n : new BigNumber(0);
};

// The card a coin opens on (Verus Mobile getOpeningSubWallet, without its saved-card and
// session-choice steps, which Valu does not have): a funded card, then the wallet's active card,
// then the first card. balances: {[cardId]: balance}.
export function defaultReceiveCard({cards = [], balances = {}, activeSubWallet = null}) {
  return (
    cards.find(card => shownBalance(balances[card.id]).isGreaterThan(0)) ||
    cards.find(card => card.id === activeSubWallet?.id) ||
    cards[0] ||
    null
  );
}

// The card's addresses from the account's keys, through the card's own address channel
// (Verus Mobile getExplicitAddressRecords): [{address, label}]. The first one is the default.
export function addressRecords(activeAccount, coinId, card) {
  if (!activeAccount || !coinId || !card) return [];
  const channel = card.api_channels?.[API_GET_ADDRESSES];
  const addresses = activeAccount.keys?.[coinId]?.[channel]?.addresses;
  if (!Array.isArray(addresses)) return [];
  return addresses
    .filter(address => typeof address === 'string' && address.length > 0)
    .map((address, index) => ({
      address,
      label: card.address_info?.[index]?.label || (index === 0 ? 'Address' : `Address ${index + 1}`),
    }));
}

// What the address control switches between (Verus Mobile renderAddressBox): the cards when the
// coin has more than one, else the addresses of the one card when it has more than one, else
// nothing (the address is plain text).
export function addressChoice(cards = [], records = []) {
  if (cards.length > 1) return 'card';
  if (records.length > 1) return 'address';
  return null;
}

// Width of one character of the 16 pt row title (semibold), for the one-line "Private" row.
const ROW_CHAR_WIDTH = 9;
// The row of a card in "Choose an address", on ONE line: an address card shows its short address,
// a VerusID its name (never the i-address), the private card "Private" and, when it fits in
// textWidth, its short z-address. A card without an address shows "Transparent".
export function cardRowText(card, address, textWidth = Infinity) {
  if (isPrivateWallet(card)) {
    const short = shortAddress(address);
    const both = short ? `Private · ${short}` : null;
    return both && both.length * ROW_CHAR_WIDTH <= textWidth ? both : 'Private';
  }
  if (isIdWallet(card)) return card.name;
  return shortAddress(address) ?? 'Transparent';
}

// The row of one address of a card, on one line: its short address; a label the card names itself
// (not the generic "Address", "Address 2") goes in front.
export function addressRowText(record) {
  const short = shortAddress(record?.address);
  const custom = record?.label && !/^Address( \d+)?$/.test(record.label) ? record.label : null;
  return [custom, short].filter(Boolean).join(' · ');
}

// The chain a Verus card receives on, as Verus Mobile names it: "Verus", "Verus Testnet", or the
// chain's ticker (a PBaaS chain). null when the card names no system.
export function chainName(card) {
  const system = card?.network;
  if (typeof system !== 'string' || !system) return null;
  if (system === coinsList.VRSC.system_id) return 'Verus';
  if (system === coinsList.VRSCTEST.system_id) return 'Verus Testnet';
  try {
    return coinsList[system]?.display_ticker ?? CoinDirectory.findCoinObj(system)?.display_ticker ?? null;
  } catch (_) {
    return null;
  }
}

// The cards of one coin can sit on more than one chain (a PBaaS currency): the list then names the
// chain of each card, as Verus Mobile ("on vDEX").
export const cardsOnSeveralChains = cards => new Set(cards.map(c => c?.network ?? null)).size > 1;

// The friendly name of a VerusID card, or null.
export const verusIdName = card => (isIdWallet(card) ? card.name : null);

// ---------- amount ----------

// The amount field takes plain decimals only ("1e5" and "0x10" are numbers to isNumber).
export const MAX_AMOUNT_LENGTH = 18;
const PLAIN_AMOUNT = /^\d*[.,]?\d*$/;

export const normalizeAmount = value => (value == null ? '' : String(value).replace(/,/g, '.'));

// null when the amount can be requested, else the message Verus Mobile shows. decimals: the coin's
// smallest unit; a finer amount would round to another value in the request.
export function amountError(value, decimals = 8) {
  if (typeof value !== 'string' || !PLAIN_AMOUNT.test(value)) return 'Please enter a valid number.';
  const amount = normalizeAmount(value);
  if (!amount) return 'Enter an amount.';
  if (!isNumber(amount)) return 'Please enter a valid number.';
  if (Number(amount) <= 0) return 'Enter an amount greater than 0.';
  if ((amount.split('.')[1] ?? '').length > decimals) return `Use at most ${decimals} decimal places.`;
  return null;
}

// ---------- payment request ----------

export const DEFAULT_SLIPPAGE_PERCENT = '0.5';

// Verus currencies (not the private address) get a VerusPay invoice; every other coin the VerusPay
// v0 request.
export const usesVerusPayInvoice = (coin, card) => coin?.proto === 'vrsc' && card?.id !== 'PRIVATE_WALLET';

// The QR content of a request, as Verus Mobile builds it (receiveInvoice.js generateReceiveInvoice)
// with its defaults: the amount in the coin, conversions allowed, at most 0.5 % slippage, no note.
// Returns {qrString, invoice}. Throws an Error with a message for people (see requestErrorMessage).
export function buildPaymentRequest({coin, card, address, amount, allowConversion = true, maxSlippage = DEFAULT_SLIPPAGE_PERCENT}) {
  if (!coin || !card || !address) throw new Error('Missing Asset, Card, or address.');
  const cryptoAmount = normalizeAmount(amount);

  if (!usesVerusPayInvoice(coin, card)) {
    return {qrString: VerusPayParser.v0.writeVerusPayQR(coin, cryptoAmount, address, undefined), invoice: false};
  }

  const {hash, version} = fromBase58Check(address);
  const destinationType =
    version === I_ADDRESS_VERSION ? primitives.DEST_ID : version === R_ADDRESS_VERSION ? primitives.DEST_PKH : null;
  if (destinationType == null) throw new Error('Unsupported address format for this payment request.');

  const verusSystem = coin.testnet ? coinsList.VRSCTEST.currency_id : coinsList.VRSC.currency_id;
  const acceptedSystems = card.network && card.network !== verusSystem ? [card.network] : [];
  const acceptsConversion = allowConversion === true;
  const details = new primitives.VerusPayInvoiceDetails({
    amount: new primitives.BigNumber(coinsToSats(BigNumber(cryptoAmount)).toString(), 10),
    destination: new primitives.TransferDestination({type: destinationType, destinationBytes: hash}),
    requestedcurrencyid: coin.currency_id,
    acceptedsystems: acceptedSystems,
    maxestimatedslippage: acceptsConversion
      ? new primitives.BigNumber(coinsToSats(BigNumber(maxSlippage).dividedBy(100)).toString(), 10)
      : undefined,
  });
  details.setFlags({
    acceptsConversion,
    isTestnet: !!coin.testnet,
    acceptsNonVerusSystems: acceptedSystems.length > 0,
    acceptsAnyAmount: false,
  });
  // An unsigned GenericRequest with one invoice detail (not the old VerusPay v3 invoice link).
  const request = new primitives.GenericRequest({
    details: [new primitives.VerusPayInvoiceDetailsOrdinalVDXFObject({data: details})],
    flags: coin.testnet ? primitives.GenericRequest.FLAG_IS_TESTNET : primitives.GenericRequest.BASE_FLAGS,
  });
  return {qrString: request.toWalletDeeplinkUri(), invoice: true};
}

const PEOPLE_MESSAGES = ['Missing Asset, Card, or address.', 'Unsupported address format for this payment request.'];

// Only the messages written for people pass; anything else is replaced (Verus Mobile).
export function requestErrorMessage(error) {
  const message = error?.message;
  if (typeof message === 'string' && PEOPLE_MESSAGES.includes(message)) return message;
  return 'The payment request could not be created. Try again.';
}

// The text "Share" sends (Verus Mobile shareInvoice, without the note).
export const requestShareMessage = ({amount, ticker, qrString}) => `Please pay me ${amount} ${ticker} with ${qrString}`;

// ---------- layout ----------

// The QR tile (Figma 240) shrinks on a short window so the sheet keeps its buttons in view:
// 360 x 640 keeps 200.
export const qrTileSize = (windowHeight, contentWidth) =>
  Math.round(Math.max(168, Math.min(240, contentWidth, windowHeight - 440)));
