// Facts that more than one request type shows.
import {AUTHENTICATION_REQUEST_VDXF_KEY} from 'verus-typescript-primitives';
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
