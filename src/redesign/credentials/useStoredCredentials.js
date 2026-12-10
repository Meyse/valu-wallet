// The accepted credentials and passes of the open account, decrypted from the attestation store
// (state.attestation holds the encrypted text). Read again whenever that text changes.
import {useEffect, useState} from 'react';
import {useSelector} from 'react-redux';
import {ATTESTATIONS_PROVISIONED} from '../../utils/constants/attestations';
import {listCredentials} from './credentialStore';

export function useStoredCredentials() {
  const encrypted = useSelector(state => state.attestation?.[ATTESTATIONS_PROVISIONED]);
  const signedIn = useSelector(state => state.authentication.signedIn);
  const [state, setState] = useState({loaded: false, items: [], error: false});
  useEffect(() => {
    let alive = true;
    if (!signedIn) return undefined;
    if (encrypted == null) {
      setState({loaded: true, items: [], error: false});
      return undefined;
    }
    (async () => {
      try {
        const {requestAttestationData} = require('../../utils/auth/authBox');
        const data = await requestAttestationData(ATTESTATIONS_PROVISIONED);
        if (alive) setState({loaded: true, items: listCredentials(data), error: false});
      } catch (e) {
        if (alive) setState({loaded: true, items: [], error: true});
      }
    })();
    return () => {
      alive = false;
    };
  }, [encrypted, signedIn]);
  return state;
}
