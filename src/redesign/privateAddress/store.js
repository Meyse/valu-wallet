// The ID updates of the private address step that went out, kept in the profile's encrypted file until the network has
// them (the rules of requests/newId/store.js). So a second tap, a second sheet or an app restart never sends another one.
//   {systemID, iAddress, address, txid, expiry, at}   expiry: the last block that can take the transaction.
// No key and no secret is in it.
import {readKeptCopy} from '../credentials/credentialRequests';
import {assertSession} from './keys';

export const PRIVATE_UPDATES_TYPE = 'valu_redesign_private_address';

const I_ADDRESS = /^i[1-9A-HJ-NP-Za-km-z]{33}$/;
const known = doc =>
  (Array.isArray(doc?.list) ? doc.list : []).filter(
    r => I_ADDRESS.test(r?.iAddress ?? '') && I_ADDRESS.test(r.systemID ?? '') && /^[0-9a-f]{64}$/.test(r.txid ?? '') && typeof r.address === 'string' && Number.isSafeInteger(r.expiry) && Number.isFinite(r.at),
  );
export const sameId = (a, b) => a.iAddress === b.iAddress && a.systemID === b.systemID;

// The updates on their way. Throws when the file cannot be read: then nothing may be sent.
export async function sentUpdates(scope) {
  const list = known(await readKeptCopy(scope, PRIVATE_UPDATES_TYPE));
  assertSession(scope);
  return list;
}

// Changes the list in one write under the file lock; change(list) gets what the file holds now and throws to refuse.
async function write(scope, change) {
  assertSession(scope);
  const {updateAttestationTypeForUser} = require('../../actions/actions/attestations/dispatchers/attestations');
  await updateAttestationTypeForUser(scope.accountHash, PRIVATE_UPDATES_TYPE, stored => ({v: 1, list: change(known(stored))}));
  assertSession(scope);
}

// Before the send: written down, or refused when this ID has one on its way (another sheet was first).
export const noteUpdate = (scope, record) =>
  write(scope, list => {
    if (list.some(r => sameId(r, record))) throw Object.assign(new Error('An update of this ID is on its way.'), {code: 'ON_ITS_WAY'});
    return [...list, {...record, at: Date.now()}];
  });
// It is over: the network has it, or it can never confirm.
export const dropUpdate = (scope, {txid}) => write(scope, list => list.filter(r => r.txid !== txid));
