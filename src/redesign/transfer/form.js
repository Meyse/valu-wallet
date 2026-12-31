// What Send and Convert hold while the sheet is open, and what each choice keeps or clears. Pure.
// The page shows a coin, a network and a route that follow from these fields (TransferContext.js).
//
// The rule: a value stays while it still means the same, and only the user changes what a page shows.
//   the first page with the coin  the coin is held (holdSource): prices and balances do not change it any more
//   another address of the coin   keeps the entry; the network is asked again; a memo needs a private address
//   another coin                  clears amount, memo, network and the scanned request
//   another recipient             clears network, memo and the scanned request; a coin that cannot pay it is let
//                                 go, with its amount. A text that is no whole address yet is no other recipient
//   another target                clears amount and "To"
//   another side                  nothing: Send and Convert each have their own form
//   a new price, or none          nothing: an amount in money waits until there is a price (engine checkAmount)
//   a new quote or fee            nothing here; Review shows it and asks again
import {ADDRESS_TYPE, advancedFields, emptyForm, FIELD, isConversionChannel, isEthereumChannel, isPrivateChannel, isPrivateRecipient, isVerusChannel, MODE, wholeAddressType} from './engine';

// kept: the exact coin amount behind a money entry (engine/amounts.js). It ends with the first edit.
const EMPTY_AMOUNT = {text: '', fiat: false, kept: null};
// picked: the user chose this source. askedNetworkId: the network that a scanned request names, when it is not the
// coin's own. asScanned: nobody changed the scanned request.
export const emptySend = () => ({source: null, picked: false, networkId: null, recipient: '', memo: '', note: null, scanNotice: null, askedNetworkId: null, asScanned: false, ...EMPTY_AMOUNT});
export const emptyConvert = () => ({source: null, targetId: null, networkKey: null, to: null, ...EMPTY_AMOUNT});

// An entry in money as coins, without a price: the exact coin amount behind it, else nothing. The digits of the
// money never become coins.
export const withoutPrice = ({text, kept}) => ({text: kept?.text === text ? kept.amount : '', fiat: false, kept: null});

// entry: what opened the sheet (openTransfer.js).
export const startState = (entry = {}) => {
  const {address = '', amount, note, notice, networkId} = entry.request ?? {};
  // The note of a request to a private address is its memo: the user sees it there, and can change or clear it.
  const isMemo = isPrivateRecipient(address);
  return {
    mode: entry.mode ?? MODE.SEND,
    send: {
      ...emptySend(),
      recipient: address,
      text: amount ?? '',
      memo: isMemo ? note ?? '' : '',
      note: isMemo ? null : note ?? null,
      scanNotice: notice ?? null,
      askedNetworkId: networkId ?? null,
      asScanned: entry.request != null,
    },
    convert: emptyConvert(),
  };
};

const sameAddress = (a, b) => a != null && b != null && a.channel === b.channel && a.address === b.address;

// Can this source pay that address at all, on its own network or over a bridge? An address that is not
// complete says nothing yet: true.
export const canReach = (source, address) => {
  const type = wholeAddressType(address);
  if (!type) return true;
  if (type === ADDRESS_TYPE.PRIVATE) return isPrivateChannel(source.channel);
  if (type === ADDRESS_TYPE.GENERIC) return !isConversionChannel(source.channel) && !isPrivateChannel(source.channel);
  if (type === ADDRESS_TYPE.ETHEREUM) return isConversionChannel(source.channel);
  // Verus: also the private address (a public payment), and Ethereum over the bridge.
  return isVerusChannel(source.channel) || isPrivateChannel(source.channel) || isEthereumChannel(source.channel);
};

// Send or Convert: a page shows this coin and address now.
export const holdSource = (form, source) => (form.source || !source ? form : {...form, source});

// Send. The recipient stays when the new coin can reach it (it was chosen on the page before).
export const pickSendSource = (send, source) => {
  if (send.source?.coin.id === source.coin.id) return {...send, source, picked: true, ...(sameAddress(send.source, source) ? null : {networkId: null}), memo: isPrivateChannel(source.channel) ? send.memo : ''};
  const keep = canReach(source, send.recipient);
  // The first choice after a scan that named no coin: the request keeps its amount and note.
  if (send.source == null) return {...send, source, picked: true, networkId: null, ...(keep ? null : {recipient: ''})};
  return {...emptySend(), source, picked: true, ...(keep ? {recipient: send.recipient} : null)};
};
// Before the user chose a coin or typed an amount, the coin follows the recipient. assets: the coins to choose from.
// pageCoin: the coin whose page opened the sheet. It is the one to go to, also when it cannot pay the recipient.
export const setRecipient = (send, recipient, {assets = [], pageCoin = null} = {}) => {
  if (recipient === send.recipient) return send;
  // The amount of a scanned request goes with it.
  const next = {...send, ...(send.asScanned ? EMPTY_AMOUNT : null), recipient, networkId: null, note: null, scanNotice: null, askedNetworkId: null, asScanned: false, memo: ''};
  const {source} = send;
  if (!source || (!send.picked && !next.text)) return {...next, source: null};
  if (canReach(source, recipient)) return next;
  const other = assets.find(a => a.id === source.coin.id)?.ready.find(s => canReach(s, recipient));
  if (other) return {...next, source: other, picked: false};
  return pageCoin === source.coin.id ? next : {...next, source: null, picked: false, ...EMPTY_AMOUNT};
};
// A request that a scan in "To" read: the same payment as one from the Scan tab (startState), so its coin, amount and
// network count too. assets has the coin of the request. An amount of before stays when the request names none.
export const takeRequest = (send, request, {assets = []} = {}) => {
  const {send: asked} = startState({request});
  const same = send.source?.coin.id === request.coinId;
  const stays = same && canReach(send.source, request.address);
  const source = stays ? send.source : assets.find(a => a.id === request.coinId)?.ready.find(s => canReach(s, request.address)) ?? null;
  const {text, fiat, kept} = send;
  return {...asked, source, picked: stays && send.picked, asScanned: asked.text !== '', ...(asked.text || !same ? null : {text, fiat, kept})};
};
// Another network keeps the amount and the recipient.
export const pickSendNetwork = (send, networkId) => ({...send, networkId});

// Convert. The same coin from another address keeps everything; another coin starts again.
export const pickConvertSource = (convert, source) => (convert.source?.coin.id === source.coin.id ? {...convert, source} : {...emptyConvert(), source});
// A different target clears the amount and "To"; the first one keeps what was typed before it.
export const pickTarget = (convert, targetId, networkKey = null) => {
  if (convert.targetId === targetId) return {...convert, networkKey, to: convert.networkKey === networkKey ? convert.to : null};
  return {...convert, targetId, networkKey, to: null, ...(convert.targetId == null ? null : EMPTY_AMOUNT)};
};

// The advanced form, {form, burn}, for another source: the same rule. A field that the new source does not have is
// empty, and a burn ends with a coin that cannot be burned.
export const moveAdvanced = ({form, burn}, from, to) => {
  const fields = advancedFields(to);
  if (from.coin.id !== to.coin.id) return {form: {...emptyForm(), address: canReach(to, form.address) ? form.address : ''}, burn: false};
  return {form: visibleFields(form, fields), burn: burn && fields.burn};
};
// Which optional fields show. "Receive as" is only for a transfer without a conversion.
export const isShown = (name, form, fields) => Boolean(fields[name]) && !(name === FIELD.RECEIVE_AS && form.convertTo.trim());
// What is prepared: only what the user can see.
export const visibleFields = (form, fields) => ({
  ...form,
  ...Object.fromEntries([FIELD.CONVERT_TO, FIELD.VIA, FIELD.EXPORT_TO, FIELD.RECEIVE_AS].filter(name => !isShown(name, form, fields)).map(name => [name, ''])),
  preconvert: form.preconvert && Boolean(fields.preconvert),
});

export const networkKeyOf = network => (network ? `${network.networkId}|${network.currencyId}` : null);
// The network that a send arrives on: the chosen one; else the coin's own when it takes the address; else
// the first that does (a scanned or typed address of another network); else the own one.
export const sendNetwork = (networks, {networkId, recipient}) => {
  const own = networks.find(n => n.sameNetwork) ?? networks[0] ?? null;
  const chosen = networks.find(n => n.networkId === networkId);
  if (chosen) return chosen;
  const type = typeForNetwork(recipient);
  if (!type || !own || own.routes.some(r => r.addressType === type)) return own;
  return networks.find(n => n.routes.some(r => r.addressType === type)) ?? own;
};
export const typeForNetwork = recipient => {
  const type = wholeAddressType(recipient);
  return type === ADDRESS_TYPE.PRIVATE ? ADDRESS_TYPE.VERUS : type;
};

// A saved address was changed or removed ('') in the address book: both forms follow it. Without one a conversion goes
// to the user.
export const moveRecipient = (state, before, after, options) => ({
  ...state,
  send: state.send.recipient.trim() === before.trim() ? setRecipient(state.send, after, options) : state.send,
  convert: state.convert.to?.text.trim() === before.trim() ? {...state.convert, to: after ? {text: after} : null} : state.convert,
});
