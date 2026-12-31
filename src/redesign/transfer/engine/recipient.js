// Who gets it: the check of a typed, pasted, saved or scanned recipient, and the codes that a scan reads.
import {address as btcAddress, networks as btcNetworks} from 'bitgo-utxo-lib';
import {primitives} from 'verusid-ts-client';
import {getIdentity} from '../../../utils/api/routers/getIdentity';
import {getIdentity as identityOnChain} from '../../../utils/api/channels/verusid/callCreators';
import {addressIsBlocked, BLOCKED_ADDRESS_MESSAGE} from '../../../utils/addressBlocklist';
import {isTestnetUser} from './session';
import QrScanner, {AMOUNT_UNREADABLE, ASSET_NOT_ACTIVE} from '../../../utils/QrScanner/QrScanner';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {isHiddenAsset} from '../../../utils/CoinData/hiddenAssets';
import {CALLBACK_HOST, INCOMPATIBLE_COIN} from '../../../utils/constants/constants';
import {currencyDisplay, currencyIdOf, isPrivateChannel, lookupCoin, networkOf, withLimit} from './core';
import {ADDRESS_TYPE, addressTypeOf, ethereumAddress, isIAddress, isIdentityName, isPrivateAddress, isPrivateIdentity, isPrivateRecipient, PRIVATE_SUFFIX, verusVersion} from './addressType';
import {problem, PROBLEM, TransferError} from './problems';

export const LOOKUP_TIMEOUT_MS = 15000;
const IDENTITY_NOT_FOUND_CODE = -5;

export const RECIPIENT = Object.freeze({
  EMPTY: 'empty',
  INVALID: 'invalid', // problem says why; the page cannot go on
  LOOKUP: 'lookup', // a VerusID: lookUpRecipient decides
  UNAVAILABLE: 'unavailable', // the lookup got no answer; Continue may try it again
  VALID: 'valid',
});

const COPY = {
  notFound: 'VerusID not found. Check the name and try again.',
  unavailable: 'Could not verify this VerusID. Try again.',
};
const invalid = (text, message, kind = PROBLEM.RECIPIENT) => ({state: RECIPIENT.INVALID, text, address: null, name: null, problem: problem(kind, message)});

// The transaction builder of a Bitcoin type is the judge of its addresses.
const isBitcoinAddress = (coin, value) => {
  const network = btcNetworks[String(coin?.id ?? '').toLowerCase()] ?? btcNetworks.default;
  try {
    return btcAddress.toOutputScript(value, network).length > 0;
  } catch (e) {
    return false;
  }
};

// The check that needs no network. context: {source, route, blocklist}.
// {state, text, address, name, problem}. address: the exact address that is paid, once it is known.
export const checkRecipient = (value, {source, route, blocklist = []}) => {
  const text = String(value ?? '').trim();
  if (!text) return {state: RECIPIENT.EMPTY, text, address: null, name: null, problem: null};
  if (addressIsBlocked(text, blocklist)) return invalid(text, BLOCKED_ADDRESS_MESSAGE, PROBLEM.BLOCKED);
  const isPrivate = isPrivateChannel(source.channel);
  const valid = address => ({state: RECIPIENT.VALID, text, address, name: null, problem: null});
  const lookup = {state: RECIPIENT.LOOKUP, text, address: null, name: null, problem: null};

  if (isPrivateRecipient(text)) {
    if (!isPrivate) return invalid(text, 'Only your private address can send to a private address.');
    return isPrivateAddress(text) ? valid(text) : lookup;
  }
  const ethereum = ethereumAddress(text);
  if (route.addressType === ADDRESS_TYPE.ETHEREUM) {
    if (!ethereum) return invalid(text, 'Enter a valid Ethereum address.');
    return addressIsBlocked(ethereum, blocklist) ? invalid(text, BLOCKED_ADDRESS_MESSAGE, PROBLEM.BLOCKED) : valid(ethereum);
  }
  if (route.addressType === ADDRESS_TYPE.GENERIC) {
    return isBitcoinAddress(source.coin, text) ? valid(text) : invalid(text, 'Enter an address supported by this network.');
  }
  if (isIdentityName(text)) return lookup;
  if (ethereum) return invalid(text, 'This is an Ethereum address. Enter a Verus address or VerusID.');
  if (verusVersion(text) == null) return invalid(text, 'Enter a valid Verus address or VerusID.');
  // An i-address is a VerusID: it can be revoked too.
  return isIAddress(text) ? lookup : valid(text);
};

// The whole check: a VerusID (a name, "name@:private", an i-address) is looked up on the network that
// the payment starts on. Resolves the same shape as checkRecipient, never LOOKUP. Never throws.
// name: the name to show, with "@".
export const lookUpRecipient = async (value, context) => {
  const checked = checkRecipient(value, context);
  if (checked.state !== RECIPIENT.LOOKUP) return checked;
  const {source, account = null, blocklist = []} = context;
  const {text} = checked;
  const wantsPrivate = isPrivateIdentity(text);
  const asked = wantsPrivate ? text.slice(0, -PRIVATE_SUFFIX.length) : text;
  const unavailable = {...checked, state: RECIPIENT.UNAVAILABLE, problem: problem(PROBLEM.CONNECTION, COPY.unavailable)};
  let response;
  try {
    response = await withLimit(
      isPrivateChannel(source.channel) ? identityOnChain(source.coin.system_id, asked) : getIdentity(source.coin, account, source.channel, asked),
      LOOKUP_TIMEOUT_MS,
    );
  } catch (e) {
    return unavailable;
  }
  const identity = response?.result?.identity;
  if (response?.error || !identity?.identityaddress) {
    if (response?.error?.code !== IDENTITY_NOT_FOUND_CODE) return unavailable;
    return invalid(text, isIdentityName(asked) ? COPY.notFound : 'This VerusID is not on this network. Check the address and try again.');
  }
  const name = isIdentityName(asked) ? asked : response.result.friendlyname || (response.result.fullyqualifiedname ? `${response.result.fullyqualifiedname.replace(/@$/, '')}@` : null);
  const shown = name ?? asked;
  if (response.result.status !== 'active') return invalid(text, `${shown} can’t receive funds right now.`);
  const address = wantsPrivate ? identity.privateaddress : identity.identityaddress;
  if (!address || (wantsPrivate && !isPrivateAddress(address))) return invalid(text, `${shown} has no private address.`);
  if (addressIsBlocked(address, blocklist)) return invalid(text, BLOCKED_ADDRESS_MESSAGE, PROBLEM.BLOCKED);
  return {state: RECIPIENT.VALID, text, address, name: wantsPrivate ? text : name, problem: null};
};

// ---------- saved addresses ----------

// The entries of the address book that this route can pay.
export const savedRecipients = (entries, context) =>
  (entries ?? []).filter(entry => {
    const {state} = checkRecipient(entry.address, context);
    return state === RECIPIENT.VALID || state === RECIPIENT.LOOKUP;
  });

export const isSaved = (entries, text) => {
  const value = String(text ?? '').trim().toLowerCase();
  return (entries ?? []).some(entry => String(entry.address ?? '').trim().toLowerCase() === value);
};

// ---------- memo ----------

// A memo travels inside a private output only: from the private address to a private address.
export const MEMO_MAX_BYTES = 512;
export const memoApplies = (channel, recipient) => isPrivateChannel(channel) && isPrivateRecipient(recipient);
export const checkMemo = memo => {
  const left = MEMO_MAX_BYTES - Buffer.byteLength(String(memo ?? ''), 'utf8');
  return {left, near: left <= 100, valid: left >= 0, message: left < 0 ? 'This memo is too long. Shorten it.' : null};
};

// ---------- scanned codes ----------

export const SCAN = Object.freeze({
  // {address, coinId, amount, note, notice, networkId}: a bare address has coinId null. networkId: the request
  // names a network that is not the coin's own (notice says so); the user chooses where it arrives.
  PAYMENT: 'payment',
  LINK: 'link', // a request of an app or an invoice: the request sheets open it ({url})
  ADD_COIN: 'add-coin', // {coinId, amount, message}: the coin is not in this wallet yet
  PROBLEM: 'problem', // {problem}
});
const UNUSABLE = 'It is not an address or a payment request.';
const UNSUPPORTED = 'This request asks for a currency this wallet does not support.';
const MAX_CODE_LENGTH = 5000;
const scanProblem = message => ({type: SCAN.PROBLEM, problem: problem(PROBLEM.RECIPIENT, message)});

const isRequestLink = raw => {
  try {
    if (primitives.GenericRequest.fromWalletDeeplinkUri(raw)) return true;
  } catch (e) {
    // Not one of the new links.
  }
  try {
    return new URL(raw).host === CALLBACK_HOST;
  } catch (e) {
    return false;
  }
};

// What a scanned text asks for. state: the redux state (which coins the wallet has).
export const readCode = (raw, state) => {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_CODE_LENGTH) return scanProblem('Could not read this QR code.');
  if (isRequestLink(raw)) return {type: SCAN.LINK, url: raw};
  let request;
  try {
    request = QrScanner.processGenericPaymentRequest(raw);
  } catch (e) {
    if (e?.code === ASSET_NOT_ACTIVE) return addCoin(e, state);
    if (e?.code === AMOUNT_UNREADABLE) return scanProblem(e.message);
    return scanProblem([INCOMPATIBLE_COIN, UNSUPPORTED].includes(e?.message) ? UNSUPPORTED : UNUSABLE);
  }
  const address = String(request.address ?? '').trim();
  if (request.coinObj == null) {
    return addressTypeOf(address) ? {type: SCAN.PAYMENT, address, coinId: null, amount: null, note: null, notice: null, networkId: null} : scanProblem(UNUSABLE);
  }
  if (!request.coinObj.apps?.wallet) return scanProblem(`This wallet can’t send ${request.coinObj.display_ticker}.`);
  const amount = request.amount?.isGreaterThan?.(0) ? request.amount.toFixed() : null;
  const notice = networkNotice(request.coinObj, request.system);
  return {
    type: SCAN.PAYMENT,
    address,
    coinId: request.coinObj.id,
    amount,
    note: request.note || null,
    notice,
    networkId: notice ? request.system : null,
  };
};

const addCoin = (error, state) => {
  let coin = null;
  try {
    coin = CoinDirectory.findCoinObj(error.coinId);
  } catch (e) {
    return scanProblem(UNUSABLE);
  }
  if (isHiddenAsset(coin)) return scanProblem(UNSUPPORTED);
  // Never a mainnet coin in a test wallet, or the other way round.
  if (Boolean(coin.testnet) !== isTestnetUser(state)) {
    return scanProblem(coin.testnet ? 'This request is for a test network. Your open wallet is not.' : 'This request is for the main network. Your open wallet is a test wallet.');
  }
  const asks = `${error.amount ? `${error.amount} ` : ''}${coin.display_ticker}`;
  return {type: SCAN.ADD_COIN, coinId: coin.id, amount: error.amount ?? null, message: `This request asks for ${asks}. ${coin.display_name} is not in your wallet yet.`};
};

// A request can name a network that is not the coin's own: the review says so.
const networkNotice = (coin, system) => {
  if (!system || coin.proto !== 'vrsc' || system === coin.system_id) return null;
  let name = 'another network';
  try {
    name = CoinDirectory.findCoinObj(system).display_name;
  } catch (e) {
    // The wallet does not know that network.
  }
  return `This request is for ${coin.display_ticker} on ${name}. Check the network before you send.`;
};

// A scan in a field for a recipient. {text}, with {request} when the code asks for more than an address (its
// readCode), or {problem}.
//   source   Send with a coin that is chosen: a request for another coin is refused
//   target   a conversion: only a request for the coin and the network that it gives, and for no exact amount
// Send takes over the whole request (form.js takeRequest), so that no part of it is lost without a word.
export const recipientFromCode = (raw, {source = null, target = null, state}) => {
  const refuse = message => ({problem: problem(PROBLEM.RECIPIENT, message)});
  const code = readCode(raw, state);
  if (code.type === SCAN.PROBLEM) return {problem: code.problem};
  if (code.type !== SCAN.PAYMENT) return refuse(code.type === SCAN.ADD_COIN ? code.message : 'This QR code is not a supported payment destination.');
  if (!code.coinId) return {text: code.address};
  const asked = CoinDirectory.findCoinObj(code.coinId);
  const ticker = asked.display_ticker;
  if (source && asked.id !== source.coin.id) return refuse(`This request is for ${ticker}, not ${source.coin.display_ticker}.`);
  if (target) {
    const network = code.networkId ? {id: code.networkId, name: currencyDisplay(code.networkId, 'another network').name} : networkOf({coin: asked, channel: asked.proto});
    // A coin of Ethereum is the one that a Verus currency becomes there.
    const gives = target.networkId === '.eth' ? [target.currencyId, lookupCoin(target.currencyId)?.mapped_to] : [target.currencyId];
    const sameCoin = gives.filter(Boolean).some(id => (lookupCoin(id)?.id ?? id) === asked.id || String(id).toLowerCase() === String(currencyIdOf(asked)).toLowerCase());
    if (!sameCoin || network.id !== target.networkId) return refuse(`This request is for ${ticker} on ${network.name}. This conversion gives ${target.ticker} on ${target.networkName}.`);
    if (code.amount) return refuse(`This request asks for exactly ${code.amount} ${ticker}. A conversion gives an estimated amount, so pay this request with Send.`);
  }
  return {text: code.address, request: code};
};

export const assertNotBlocked = (address, blocklist) => {
  if (addressIsBlocked(address, blocklist)) throw new TransferError(problem(PROBLEM.BLOCKED, BLOCKED_ADDRESS_MESSAGE));
};
