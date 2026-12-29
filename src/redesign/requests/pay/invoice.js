// What an invoice says (VerusPayInvoiceDetails), as plain values, and what the network says about it.
// The checks are the ones of the old screens (validateVerusPayInvoiceDetails, already run for a
// GenericRequest; pay/link.js runs them for the older link).
import {DEST_ID, DEST_PKH, fromBase58Check, TransferDestination} from 'verus-typescript-primitives';
import {coinsList} from '../../../utils/CoinData/CoinsList';
import {CoinDirectory} from '../../../utils/CoinData/CoinDirectory';
import {getInfo} from '../../../utils/api/channels/vrpc/callCreators';
import {getCurrency, getIdentity} from '../../../utils/api/channels/verusid/callCreators';
import {addressIsBlocked} from '../../../utils/addressBlocklist';
import {selectAddressBlocklist} from '../../../selectors/settings';
import {I_ADDRESS_VERSION, R_ADDRESS_VERSION} from '../../../utils/constants/constants';
import {convertFqnToDisplayFormat} from '../../../utils/fullyqualifiedname';
import VrpcProvider from '../../../utils/vrpc/vrpcInterface';
import {PROBLEM, problemError} from '../problems';
import {amountText} from '../amounts';

const BLOCK_SECONDS = 60;

export const rootCoinOf = testnet => (testnet ? coinsList.VRSCTEST : coinsList.VRSC);

export const resultOf = response => {
  if (response?.error) throw new Error(response.error.message || 'The network request failed.');
  return response.result;
};

// The name of a currency that the app knows without the network, or null.
export const knownTicker = id => {
  try {
    return CoinDirectory.findCoinObj(id)?.display_ticker ?? null;
  } catch (e) {
    return null;
  }
};

export function viewOf(details) {
  const burn = details.isBurnChangePrice();
  // Not in the old flow either: it would send an ordinary conversion for a currency that has not started.
  if (details.isPreconvert()) throw problemError({kind: 'unsupported', title: 'Request not supported', text: 'Valu Wallet cannot pay for a currency that has not started yet. Nothing was sent.'});
  const anyAmount = details.acceptsAnyAmount();
  const anyDestination = details.acceptsAnyDestination();
  if (!anyAmount && !details.amount?.gtn(0)) throw problemError({title: 'Request not valid', text: 'This invoice asks for no amount. Nothing was sent.'});
  if (!anyDestination && !details.destination.isPKH() && !details.destination.isIAddr()) {
    throw problemError({kind: 'unsupported', title: 'Request not supported', text: 'Valu Wallet cannot pay to the kind of address in this invoice. Nothing was sent.'});
  }
  const testnet = details.isTestnet();
  const root = rootCoinOf(testnet).system_id;
  const accepted = details.acceptsNonVerusSystems() ? details.acceptedsystems || [] : [];
  const tag = details.isTagged() ? details.tag : null;
  return {
    burn,
    testnet,
    root,
    sats: anyAmount ? null : details.amount.toString(),
    currencyId: details.requestedcurrencyid,
    to: anyDestination ? null : details.destination.getAddressString(),
    converts: details.acceptsConversion() && !burn,
    // Parts of 1: 0.005 is 0.5 %.
    slippage: details.acceptsConversion() && details.maxestimatedslippage ? details.maxestimatedslippage.toNumber() / 100000000 : 0,
    // The networks where the invoice may be paid. exclusive: it says so (it converts, or it ends at a
    // block of its network); else a payment from another network is sent on to Verus.
    systems: [...(details.excludesVerusBlockchain() ? [] : [root]), ...accepted],
    expiryHeight: details.expires() ? details.expiryheight.toNumber() : null,
    tag: tag ? {address: tag.toXAddress(), name: tag.isFQN?.() ? tag.address : null} : null,
  };
}

const blocked = () => problemError({title: 'Blocked address', text: 'This address is on your list of blocked addresses. Valu Wallet stopped the request and sent nothing.', final: false});
export const assertNotBlocked = (addresses, state) => {
  const list = selectAddressBlocklist(state);
  if (addresses.some(a => a && addressIsBlocked(a, list))) throw blocked();
};

// A recipient as the user wrote it or the invoice has it: {address, name}. A name is looked up on the
// root network. Throws a plain error for the field.
export async function recipientOf(text, systemId) {
  const plain = message => Object.assign(new Error(message), {plain: true});
  const value = String(text ?? '').trim();
  if (value.endsWith('@')) {
    const response = await getIdentity(systemId, value);
    if (response?.error?.code === -32603) resultOf(response);
    if (response?.error || response.result?.status === 'revoked') throw plain('This VerusID was not found.');
    return {address: response.result.identity.identityaddress, name: convertFqnToDisplayFormat(response.result.fullyqualifiedname)};
  }
  destinationOf(value);
  return {address: value, name: null};
}

// The same destination as the old send form makes (ConvertOrCrossChainSendForm.js, selectAddress).
export function destinationOf(address) {
  let decoded;
  try {
    decoded = fromBase58Check(address);
  } catch (e) {
    decoded = null;
  }
  const type = decoded?.version === R_ADDRESS_VERSION ? DEST_PKH : decoded?.version === I_ADDRESS_VERSION ? DEST_ID : null;
  if (!type) throw Object.assign(new Error('Enter a VerusID (name@) or a Verus address.'), {plain: true});
  return new TransferDestination({destinationBytes: decoded.hash, type});
}

export async function chainHeight(systemId) {
  return resultOf(await getInfo(systemId)).longestchain;
}

// The height now, not an answer that the app kept (vrpcCachePolicy.js keeps one for a second).
export async function chainHeightNow(systemId) {
  return resultOf(await VrpcProvider.getVerusIdInterface(systemId).interface.getInfo()).longestchain;
}

export function assertInvoiceOpen(view, height) {
  if (view.expiryHeight != null && view.expiryHeight - height < 0) throw problemError(PROBLEM.expired);
}

// The currency that the invoice asks for, the block height, and the name of who is paid.
export async function invoiceFacts(view) {
  const [height, definition, identity] = await Promise.all([
    chainHeight(view.root),
    getCurrency(view.root, view.currencyId).then(resultOf),
    view.to && fromBase58Check(view.to).version === I_ADDRESS_VERSION ? getIdentity(view.root, view.to).then(resultOf) : null,
  ]);
  assertInvoiceOpen(view, height);
  return {
    height,
    definition,
    ticker: knownTicker(view.currencyId) ?? definition.fullyqualifiedname,
    toName: identity ? convertFqnToDisplayFormat(identity.fullyqualifiedname) : view.to,
    // About one block a minute.
    expires: view.expiryHeight == null ? null : Math.floor(Date.now() / 1000) + (view.expiryHeight - height) * BLOCK_SECONDS,
  };
}

// The amount as Home says it, without the network: "12.50 VRSC", or null.
export const askedText = view => {
  const ticker = knownTicker(view.currencyId);
  return view.sats && ticker ? `${amountText(view.sats)} ${ticker}` : null;
};
