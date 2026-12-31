// What Send and Convert hold while the sheet is open, and what each choice keeps or clears. Pure.
// The page shows a coin, a network and a route that follow from these fields (TransferContext.js).
import {ADDRESS_TYPE, addressTypeOf, isConversionChannel, isEthereumChannel, isPrivateChannel, isVerusChannel, MODE} from './engine';

// kept: the exact coin amount behind a money entry (engine/amounts.js). It ends with the first edit.
const EMPTY_AMOUNT = {text: '', fiat: false, kept: null};
export const emptySend = () => ({source: null, networkId: null, recipient: '', label: null, memo: '', note: null, scanNotice: null, ...EMPTY_AMOUNT});
export const emptyConvert = () => ({source: null, targetId: null, networkKey: null, to: null, ...EMPTY_AMOUNT});

// The entry as the field shows it. Without a price money has no meaning: the exact coin amount behind the entry
// shows in its place, or nothing. The digits of the money never become coins.
export const shownEntry = ({text, fiat, kept}, rate) => {
  if (!fiat || rate != null) return {text, fiat, kept};
  return {text: kept?.text === text ? kept.amount : '', fiat: false, kept: null};
};

// entry: what opened the sheet (openTransfer.js).
export const startState = (entry = {}) => ({
  mode: entry.mode ?? MODE.SEND,
  send: {
    ...emptySend(),
    recipient: entry.request?.address ?? '',
    text: entry.request?.amount ?? '',
    note: entry.request?.note ?? null,
    scanNotice: entry.request?.notice ?? null,
  },
  convert: emptyConvert(),
});

const sameAddress = (a, b) => a != null && b != null && a.channel === b.channel && a.address === b.address;

// Can this source pay that address at all, on its own network or over a bridge? An address that is not
// complete says nothing yet: true.
export const canReach = (source, address) => {
  const type = addressTypeOf(address);
  if (!type) return true;
  if (type === ADDRESS_TYPE.PRIVATE) return isPrivateChannel(source.channel);
  if (type === ADDRESS_TYPE.GENERIC) return !isConversionChannel(source.channel) && !isPrivateChannel(source.channel);
  if (type === ADDRESS_TYPE.ETHEREUM) return isConversionChannel(source.channel);
  // Verus: also the private address (a public payment), and Ethereum over the bridge.
  return isVerusChannel(source.channel) || isPrivateChannel(source.channel) || isEthereumChannel(source.channel);
};

// Send. The same coin from another address keeps the entry. Another coin clears the amount, the memo and
// the network; the recipient stays when the new coin can reach it (it was chosen on the page before).
export const pickSendSource = (send, source) => {
  if (send.source?.coin.id === source.coin.id) return {...send, source, ...(sameAddress(send.source, source) ? null : {networkId: null}), memo: isPrivateChannel(source.channel) ? send.memo : ''};
  const keep = canReach(source, send.recipient);
  // The first choice after a scan that named no coin: the request keeps its amount and note.
  if (send.source == null) return {...send, source, networkId: null, ...(keep ? null : {recipient: '', label: null})};
  return {...emptySend(), source, ...(keep ? {recipient: send.recipient, label: send.label} : null)};
};
// Another recipient belongs to no scanned request any more: its note and its notice go with it.
export const setRecipient = (send, recipient, label = null) => (recipient === send.recipient && label === send.label ? send : {...send, recipient, label, networkId: null, note: null, scanNotice: null, memo: ''});
// Another network keeps the amount and the recipient.
export const pickSendNetwork = (send, networkId) => ({...send, networkId});

// Convert. The same coin from another address keeps everything; another coin starts again.
export const pickConvertSource = (convert, source) => (convert.source?.coin.id === source.coin.id ? {...convert, source} : {...emptyConvert(), source});
// A different target clears the amount and "To"; the first one keeps what was typed before it.
export const pickTarget = (convert, targetId, networkKey = null) => {
  if (convert.targetId === targetId) return {...convert, networkKey, to: convert.networkKey === networkKey ? convert.to : null};
  return {...convert, targetId, networkKey, to: null, ...(convert.targetId == null ? null : EMPTY_AMOUNT)};
};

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
  const type = addressTypeOf(recipient);
  return type === ADDRESS_TYPE.PRIVATE ? ADDRESS_TYPE.VERUS : type;
};
