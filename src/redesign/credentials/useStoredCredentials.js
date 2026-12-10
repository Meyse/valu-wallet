// The accepted credentials and passes of the open account, decrypted from the attestation store
// (state.attestation holds the encrypted text). Read again whenever that text changes.
import {useCallback, useEffect, useMemo, useState} from 'react';
import {useSelector} from 'react-redux';
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {listCredentials} from './credentialStore';

export function useStoredCredentials() {
  const encrypted = useSelector(state => state.attestation?.[ATTESTATIONS_PROVISIONED]);
  const signedIn = useSelector(state => state.authentication.signedIn);
  // `source`: the encrypted text the state was read from.
  const [state, setState] = useState({loaded: false, items: [], error: false, source: undefined});
  // Raised by retry(): the same store text is read again (after a read that failed).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!signedIn) return undefined;
    if (encrypted == null) {
      setState({loaded: true, items: [], error: false, source: encrypted});
      return undefined;
    }
    (async () => {
      try {
        const {requestAttestationData} = require('../../utils/auth/authBox');
        const data = await requestAttestationData(ATTESTATIONS_PROVISIONED);
        if (alive) setState({loaded: true, items: listCredentials(data), error: false, source: encrypted});
      } catch (e) {
        if (alive) setState({loaded: true, items: [], error: true, source: encrypted});
      }
    })();
    return () => {
      alive = false;
    };
  }, [encrypted, signedIn, attempt]);
  // `current`: the state is of the encrypted text in the store now (false while a new text decrypts).
  const current = state.source === encrypted;
  // retry: reads the store again; `loaded` is false until that read ends.
  const retry = useCallback(() => {
    setState(s => ({...s, loaded: false}));
    setAttempt(a => a + 1);
  }, []);
  return useMemo(() => ({...state, current, retry}), [state, current, retry]);
}
