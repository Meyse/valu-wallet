// Bytes that hash to their id never change, so one session-wide store serves
// every channel. Oldest entries leave first.
const MAX_VERIFIED_PARENTS = 500;
const verifiedParents = new Map();

/**
 * Return the authenticated parent of each id, keyed by id. `fetchVerified`
 * receives only the ids not yet seen this session and must resolve to their
 * hash-verified transactions in the same order.
 */
export const getVerifiedParents = async (systemId, txids, fetchVerified) => {
  const parents = new Map();
  const missing = [];

  for (const txid of new Set(txids)) {
    const cached = verifiedParents.get(`${systemId}:${txid}`);
    if (cached) parents.set(txid, cached);
    else missing.push(txid);
  }

  const fetched = missing.length ? await fetchVerified(missing) : [];
  missing.forEach((txid, index) => {
    if (verifiedParents.size >= MAX_VERIFIED_PARENTS) {
      verifiedParents.delete(verifiedParents.keys().next().value);
    }
    verifiedParents.set(`${systemId}:${txid}`, fetched[index]);
    parents.set(txid, fetched[index]);
  });

  return parents;
};

export const clearVerifiedParents = () => verifiedParents.clear();
