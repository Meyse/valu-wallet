// Facts that more than one request type shows.
import {AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';
import {withTimeLimit} from '../credentials/credentialRequests';
import {SEND_TIME_LIMIT_MS} from './delivery';
import {idKey} from './identity';
import {sentToLine, whenText} from './words';

// The end of a request (Unix seconds) when its sign-in detail names one, else null. The sheet checks it.
export const expiryOf = request => {
  const data = (request.details || []).find(d => d.getIAddressKey() === AUTHENTICATION_REQUEST_VDXF_KEY.vdxfid)?.data;
  return data?.hasExpiryTime?.() ? data.expiryTime.toNumber() : null;
};

// The address that the content of the answer is encrypted for, or null.
export const encryptedForOf = request => (request.hasEncryptResponseToAddress() ? request.encryptResponseToAddress.toAddressString() : null);

// Where the answer goes and when the request ends, as rows (InfoRow). what: the answer in a word or
// two, for a request that sends nothing ("Signatures").
// encrypted: what the answer holds is encrypted; the ID that signs is not, so the row says so.
// encryptedFor: the address of the requester that the content of the answer is encrypted for.
export const answerRows = ({destination, expires, encryptedFor = null, encrypted = !!encryptedFor, what}) => [
  {
    key: 'sent',
    icon: 'rowGlobe',
    tone: 'quiet',
    ...(destination?.kind === 'post' ? {label: 'Sent to', value: destination.host} : {label: what, value: sentToLine(destination)}),
    sub: encrypted ? 'The content is encrypted, your ID is not' : null,
  },
  encryptedFor ? {key: 'recipient', icon: 'lockSmall', tone: 'key', label: 'Content encrypted for', value: encryptedFor} : null,
  expires ? {key: 'expires', icon: 'rowClock', tone: 'quiet', label: 'Expires', value: whenText(expires)} : null,
].filter(Boolean);

// An approval that a type asks for by itself (an item to check, a spending key) is for one ID: with another
// ID the user approves again. In the choice as {[name]: the ID}.
export const approvedBy = (name, {choice, identity}) => !!identity && choice[name] === idKey(identity);
export const approval = (name, {identity}) => ({[name]: idKey(identity)});

// Runs work(guard), at most as long as a send: a network call with no end must not hold the sheet. guard is
// assertActive, and it throws after the limit, so a late result goes nowhere.
export async function inSendTime(assertActive, work, ms = SEND_TIME_LIMIT_MS) {
  // The clock too: a timer can fire late when the phone is busy (requests/delivery.js).
  const end = Date.now() + ms;
  let over = false;
  const tooLong = () => Object.assign(new Error('This took too long. Nothing was sent. Try again.'), {plain: true, code: 'SEND_TIMEOUT'});
  try {
    const guard = () => {
      if (over || Date.now() >= end) throw tooLong();
      assertActive();
    };
    const out = await withTimeLimit(work(guard), ms);
    guard();
    return out;
  } catch (e) {
    throw e?.code === 'TIMEOUT' ? tooLong() : e;
  } finally {
    over = true;
  }
}
