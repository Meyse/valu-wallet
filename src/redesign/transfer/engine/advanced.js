// The advanced form: every part of a transfer by hand (convert, before a launch, through a basket, to
// another network, receive as), and a burn. It ends in the same review and the same send as the pages.
// form: {address, amount, convertTo, via, exportTo, receiveAs, preconvert}. The currency fields take a
// currency name or its i-address.
import BigNumber from 'bignumber.js';
import {CONVERSION_DISABLED} from '../../../../env/index';
import {getCurrency} from '../../../utils/api/channels/verusid/callCreators';
import {addressIsBlocked, BLOCKED_ADDRESS_MESSAGE} from '../../../utils/addressBlocklist';
import {isCurrencyNotFoundError} from '../../../utils/api/errors/lookupErrors';
import {ADDRESS_TYPE, addressTypeOf} from './addressType';
import {amountDecimals, coinAmount, maximumAmount} from './amounts';
import {ownAddresses} from './assets';
import {channelSystem, currencyDisplay, currencyIdOf, isConversionChannel, isEthereumChannel, isPrivateChannel, rootVerusCoin, withLimit} from './core';
import {COPY, prepareProblem, problem, PROBLEM, TransferError} from './problems';
import {prepareReview} from './review';
import {buildRoute, definitionId, definitionName, estimateSource, loadPaths, ownNetworkSend, pathsOf, sendTarget} from './routes';

const LOOKUP_MS = 15000;
export const FIELD = Object.freeze({ADDRESS: 'address', AMOUNT: 'amount', CONVERT_TO: 'convertTo', VIA: 'via', EXPORT_TO: 'exportTo', RECEIVE_AS: 'receiveAs', FORM: 'form'});
export const emptyForm = () => ({address: '', amount: '', convertTo: '', via: '', exportTo: '', receiveAs: '', preconvert: false});

const text = value => String(value ?? '').trim();

// The fields that this source has. A conversion needs a Verus or an Ethereum address; "Receive as" is the
// currency that an Ethereum coin becomes on Verus.
export const advancedFields = source => {
  const converts = isConversionChannel(source.channel) && !CONVERSION_DISABLED;
  return {
    [FIELD.ADDRESS]: true,
    [FIELD.AMOUNT]: true,
    [FIELD.CONVERT_TO]: converts,
    [FIELD.VIA]: converts,
    [FIELD.EXPORT_TO]: isConversionChannel(source.channel),
    [FIELD.RECEIVE_AS]: isEthereumChannel(source.channel),
    preconvert: converts && !isEthereumChannel(source.channel),
    // Only a token can be burned; the network checks the rest.
    burn: canBurn(source),
  };
};
export const canBurn = ({coin, channel}) => coin.proto === 'vrsc' && Boolean(channelSystem(channel)) && currencyIdOf(coin) !== channelSystem(channel);

// "Self": the user's Verus addresses, and an Ethereum one (not before a launch).
export const advancedOwnAddresses = (state, {preconvert = false} = {}) => [
  ...ownAddresses(state, {addressType: ADDRESS_TYPE.VERUS}),
  ...(preconvert ? [] : ownAddresses(state, {addressType: ADDRESS_TYPE.ETHEREUM}).slice(0, 1)),
];

// The lists behind the currency fields: {convertTo, via, exportTo, receiveAs}, each [{id, name, ticker,
// logoId}]. convertTo has `preconvert`; via has `target` (the currency it converts to). Throws {problem}.
export const loadAdvancedOptions = async source => {
  const paths = pathsOf(await loadPaths(source)).map(([, p]) => p);
  const unique = list => [...new Map(list.map(o => [`${o.id}|${o.target ?? ''}`, o])).values()];
  const option = (definition, more) => ({id: definitionId(definition), currencyName: definitionName(definition), ...currencyDisplay(definitionId(definition), definitionName(definition)), ...more});
  const conversions = paths.filter(p => !p.mapping && definitionId(p.destination) !== currencyIdOf(source.coin));
  const goal = p => (p.ethdest && p.destination.mapto) || p.destination;
  return {
    [FIELD.CONVERT_TO]: unique(conversions.map(p => option(goal(p), {preconvert: Boolean(p.prelaunch)}))),
    [FIELD.VIA]: unique(conversions.filter(p => p.via).map(p => option(p.via, {target: definitionId(goal(p))}))),
    [FIELD.EXPORT_TO]: unique(paths.filter(p => p.exportto).map(p => option(p.exportto))),
    [FIELD.RECEIVE_AS]: unique(isEthereumChannel(source.channel) ? paths.filter(p => p.mapping).map(p => option(p.destination)) : []),
  };
};

// The places of the amount. The bridge counts in 8 at most, and an Ethereum coin with "Receive as" goes over it, also
// without "Export to".
const decimalsOf = (source, form) => {
  const isCrossChain = Boolean(text(form.exportTo)) || (isEthereumChannel(source.channel) && Boolean(text(form.receiveAs)));
  return amountDecimals({coin: source.coin, isConversion: Boolean(text(form.convertTo)), isCrossChain});
};
// MAX of the form: amounts.js maximumAmount. loading: what the source can spend is not known yet.
export const advancedMaximum = ({source, form, loading = false}) => {
  const {amount, disabled} = maximumAmount({coin: source.coin, balance: source.balance, exportFeeLoading: loading});
  const cut = new BigNumber(amount).decimalPlaces(decimalsOf(source, form), BigNumber.ROUND_DOWN);
  return {amount: cut.toFixed(), disabled: disabled || cut.isZero()};
};

// The problems that need no network, one for each field: {address: 'Enter…', amount: '…'}. {} is right.
export const checkAdvanced = ({source, form, blocklist = []}) => {
  const {coin} = source;
  const problems = {};
  const address = text(form.address);
  const type = addressTypeOf(address);
  if (!address) problems.address = 'Enter an address or VerusID.';
  else if (addressIsBlocked(address, blocklist)) problems.address = BLOCKED_ADDRESS_MESSAGE;
  else if (!type) problems.address = 'Enter a valid address or VerusID.';
  else if (type === ADDRESS_TYPE.PRIVATE && !isPrivateChannel(source.channel)) problems.address = 'This address type is not supported.';
  const isConversion = Boolean(text(form.convertTo));
  const decimals = decimalsOf(source, form);
  const amount = coinAmount({text: form.amount, decimals});
  const entered = new BigNumber(text(form.amount).replace(',', '.') || NaN);
  if (!entered.isFinite() || !entered.isGreaterThan(0)) problems.amount = 'Enter a valid amount.';
  else if (entered.decimalPlaces() > decimals) problems.amount = `Use no more than ${decimals} decimal places.`;
  else if (new BigNumber(source.balance).isZero()) problems.amount = `No ${coin.display_ticker} on this address.`;
  else if (source.waits && amount.isGreaterThan(source.balance) && amount.isLessThanOrEqualTo(source.held)) problems.amount = isConversion ? COPY.waitsToConvert : COPY.waits;
  else if (amount.isGreaterThan(source.balance)) problems.amount = `Not enough ${coin.display_ticker}. ${new BigNumber(source.balance).toFormat()} ${coin.display_ticker} available.${isPrivateChannel(source.channel) ? ' Private funds need 10 confirmations before they can be spent.' : ''}`;
  if (form.preconvert && !isConversion) problems.convertTo = 'Choose the currency that has not launched yet.';
  if (text(form.via) && !isConversion) problems.convertTo = problems.convertTo ?? 'Choose what to convert to through this basket.';
  if (isEthereumChannel(source.channel) && !isConversion && text(form.exportTo) && !text(form.receiveAs)) problems.receiveAs = 'Choose what to receive it as.';
  // The coin becomes another one only when it leaves Ethereum.
  if (isEthereumChannel(source.channel) && !isConversion && text(form.receiveAs) && type === ADDRESS_TYPE.ETHEREUM) problems.receiveAs = 'This payment stays on Ethereum. Clear this field, or enter a Verus address.';
  return problems;
};

const findCurrency = async (source, field, name) => {
  if (!text(name)) return null;
  const systemId = isEthereumChannel(source.channel) ? rootVerusCoin(source.coin.testnet).system_id : channelSystem(source.channel);
  let response;
  try {
    response = await withLimit(getCurrency(systemId, text(name)), LOOKUP_MS);
  } catch (e) {
    throw new TransferError(problem(PROBLEM.CONNECTION, COPY.connection, {field: FIELD.FORM}));
  }
  if (response.error) {
    throw new TransferError(
      isCurrencyNotFoundError(response.error)
        ? problem(PROBLEM.CURRENCY, `Currency “${text(name)}” was not found.`, {field, name: text(name)})
        : problem(PROBLEM.CONNECTION, COPY.connection, {field: FIELD.FORM}),
    );
  }
  return response.result;
};

const FIELD_OF = {
  [PROBLEM.RECIPIENT]: FIELD.ADDRESS,
  [PROBLEM.BLOCKED]: FIELD.ADDRESS,
  [PROBLEM.AMOUNT]: FIELD.AMOUNT,
  [PROBLEM.FUNDS]: FIELD.AMOUNT,
  [PROBLEM.FEE_FUNDS]: FIELD.AMOUNT,
};
const withField = value => (value.field ? value : {...value, field: FIELD_OF[value.kind] ?? FIELD.FORM});

// The review of the form. Resolves {review}, or {problems: {field: message}, problem}: `problem` is the
// first one, with its field. feeChoice, feeQuote: as prepareReview, for a plain send.
export const prepareAdvanced = async ({source, form, blocklist = [], feeChoice = null, feeQuote = null}, options) => {
  const found = checkAdvanced({source, form, blocklist});
  const fields = Object.keys(found);
  if (fields.length) return {problems: found, problem: problem(PROBLEM.PREPARE, found[fields[0]], {field: fields[0]})};
  try {
    const [convertTo, via, exportTo, receiveAs] = await Promise.all([
      findCurrency(source, FIELD.CONVERT_TO, form.convertTo),
      findCurrency(source, FIELD.VIA, form.via),
      findCurrency(source, FIELD.EXPORT_TO, form.exportTo),
      findCurrency(source, FIELD.RECEIVE_AS, form.receiveAs),
    ]);
    const ethereum = isEthereumChannel(source.channel);
    const toEthereum = addressTypeOf(form.address) === ADDRESS_TYPE.ETHEREUM;
    const isConversion = convertTo != null;
    const leaves = isConversion || exportTo != null || receiveAs != null;
    let {target, route} = ownNetworkSend(source);
    if (leaves) {
      route = buildRoute(source, {
        destination: receiveAs ?? convertTo ?? {currencyid: currencyIdOf(source.coin), fullyqualifiedname: source.coin.display_name},
        // Ethereum to Verus always leaves Ethereum; back to Ethereum it has no export of its own.
        exportto: exportTo ?? (ethereum && !toEthereum ? {currencyid: rootVerusCoin(source.coin.testnet).system_id} : undefined),
        via,
        prelaunch: form.preconvert === true,
        mapping: receiveAs != null && !isConversion,
        ...(ethereum && toEthereum ? {ethdest: true, bounceback: true} : {}),
      });
      target = isConversion
        ? {id: convertTo.currencyid, currencyId: convertTo.currencyid, currencyName: definitionName(convertTo), ...currencyDisplay(convertTo.currencyid, definitionName(convertTo)), isConversion: true, routes: [route]}
        : sendTarget(source);
    }
    const quoteSource = !isConversion ? null : ethereum ? estimateSource(source, await loadPaths(source).catch(() => null)) : estimateSource(source);
    // Never cut here: prepareReview refuses an amount with more places than the route can carry.
    const amount = new BigNumber(text(form.amount).replace(',', '.'));
    const result = await prepareReview({source, target, route, amount: amount.toFixed(), recipient: form.address, estimateSource: quoteSource, feeChoice, feeQuote}, options);
    if (result.review) return result;
    return failure(result.problem, form);
  } catch (e) {
    return failure(prepareProblem(e), form);
  }
};

const failure = (value, form) => {
  // A name that the preflight did not find belongs to the field that holds it.
  const field = value.name && [FIELD.CONVERT_TO, FIELD.VIA, FIELD.EXPORT_TO, FIELD.RECEIVE_AS].find(f => text(form[f]).toLowerCase() === value.name.toLowerCase());
  const placed = withField(field ? {...value, field} : value);
  return {problems: {[placed.field]: placed.message}, problem: placed};
};

// The review of a burn (a red confirm). The network asks for an output address; it gets nothing, so it is
// the user's own. {review} or {problem}.
export const prepareBurn = ({source, amount}, options) => prepareReview({source, ...ownNetworkSend(source), amount, recipient: source.address, burn: true}, options);
