// The VerusIDs linked to the open account (VerusID service data), as [{iAddress, name, chainId}].
import {useCallback, useEffect, useState} from 'react';
import {useSelector} from 'react-redux';

export const flattenLinkedIds = linked =>
  Object.entries(linked || {}).flatMap(([chainId, ids]) =>
    Object.entries(ids || {}).map(([iAddress, name]) => ({iAddress, name: typeof name === 'string' ? name : iAddress, chainId})),
  );

const NOT_LOADED = {loaded: false, ids: []};
// Returns {loaded, ids, failed, again}. failed: they could not be read, so an empty `ids` says nothing; again() reads them
// once more. source: a change of it reads them again, and what was read for the one before is gone (a sheet has none: it
// keeps what it opened with).
export function useLinkedIdentities(source = null) {
  const signedIn = useSelector(state => state.authentication.signedIn);
  const [round, setRound] = useState(0);
  const again = useCallback(() => setRound(n => n + 1), []);
  const key = `${round}|${source}`;
  const [state, setState] = useState(NOT_LOADED);
  useEffect(() => {
    let alive = true;
    if (!signedIn) return undefined;
    (async () => {
      let ids = [];
      let failed = false;
      try {
        const {requestServiceStoredData} = require('../../utils/auth/authBox');
        const {VERUSID_SERVICE_ID} = require('../../utils/constants/services');
        const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
        ids = flattenLinkedIds(data?.linked_ids);
      } catch (e) {
        failed = true;
      }
      if (alive) setState({key, loaded: true, ids, failed, again});
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, key, again]);
  return state.key === key ? state : NOT_LOADED;
}
