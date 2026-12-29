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

// Where the answer goes and when the request ends, as rows (InfoRow). what: the answer in a word or
// two, for a request that sends nothing ("Signatures").
export const answerRows = ({destination, expires, encrypted = false, what}) => [
  destination?.kind === 'post'
    ? {key: 'sent', icon: 'rowGlobe', tone: 'quiet', label: encrypted ? 'Sent encrypted to' : 'Sent to', value: destination.host}
    : {key: 'sent', icon: 'rowGlobe', tone: 'quiet', label: what, value: sentToLine(destination, {encrypted})},
  expires ? {key: 'expires', icon: 'rowClock', tone: 'quiet', label: 'Expires', value: whenText(expires)} : null,
].filter(Boolean);

// An approval that a type asks for by itself (an item to check, a spending key) is for one ID: with another
// ID the user approves again. In the choice as {[name]: the ID}.
export const approvedBy = (name, {choice, identity}) => !!identity && choice[name] === idKey(identity);
export const approval = (name, {identity}) => ({[name]: idKey(identity)});

// Runs work(guard), at most as long as a send: a network call with no end must not hold the sheet. guard is
// assertActive, and it throws after the limit, so a late result goes nowhere.
export async function inSendTime(assertActive, work, ms = SEND_TIME_LIMIT_MS) {
  let over = false;
  const tooLong = () => Object.assign(new Error('This took too long. Nothing was sent. Try again.'), {plain: true, code: 'SEND_TIMEOUT'});
  try {
    return await withTimeLimit(
      work(() => {
        if (over) throw tooLong();
        assertActive();
      }),
      ms,
    );
  } catch (e) {
    throw e?.code === 'TIMEOUT' ? tooLong() : e;
  } finally {
    over = true;
  }
}
