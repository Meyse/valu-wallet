// The VerusIDs linked to the open account (VerusID service data), as [{iAddress, name, chainId}].
import {useEffect, useState} from 'react';
import {useSelector} from 'react-redux';

export const flattenLinkedIds = linked =>
  Object.entries(linked || {}).flatMap(([chainId, ids]) =>
    Object.entries(ids || {}).map(([iAddress, name]) => ({iAddress, name: typeof name === 'string' ? name : iAddress, chainId})),
  );

export function useLinkedIdentities() {
  const signedIn = useSelector(state => state.authentication.signedIn);
  const [state, setState] = useState({loaded: false, ids: []});
  useEffect(() => {
    let alive = true;
    if (!signedIn) return undefined;
    (async () => {
      let ids = [];
      try {
        const {requestServiceStoredData} = require('../../utils/auth/authBox');
        const {VERUSID_SERVICE_ID} = require('../../utils/constants/services');
        const data = await requestServiceStoredData(VERUSID_SERVICE_ID);
        ids = flattenLinkedIds(data?.linked_ids);
      } catch (e) {
        ids = [];
      }
      if (alive) setState({loaded: true, ids});
    })();
    return () => {
      alive = false;
    };
  }, [signedIn]);
  return state;
}
