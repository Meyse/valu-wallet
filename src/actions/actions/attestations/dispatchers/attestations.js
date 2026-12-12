import store from "../../../../store"
import { deleteAttestationDataForUser, loadAttestationDataForUser, storeAttestationDataForUser, clearCorruptedAttestationDataForUser, updateAttestationDataForUser } from "../../../../utils/nativeStore/attestationDataStorage"
import { requestPassword } from "../../../../utils/auth/authBox"
import { encryptkey, decryptkey } from "../../../../utils/seedCrypt"
import { setAttestationData } from "../creators/attestations"
import { captureSessionScope, sessionScopeIsCurrent } from "../../updates/sessionRequests"
import { ATTESTATIONS_PROVISIONED } from "../../../../utils/constants/attestations"

// The session of this account when a save starts. Its result reaches the store only while that
// session is still the open one: a save that ends after a switch, a lock or a password change
// never shows the data of a closed account (or an older session) in the store.
const scopeOf = accountHash => captureSessionScope(store.getState(), accountHash)
const dispatchIfCurrent = (scope, action) => {
  if (sessionScopeIsCurrent(store.getState(), scope)) store.dispatch(action)
}

export const saveEncryptedAttestationDataForUser = async (encryptedData = {}, accountHash) => {  
  const scope = scopeOf(accountHash)
  const attestationData = await storeAttestationDataForUser(encryptedData, accountHash)
  dispatchIfCurrent(scope, setAttestationData(encryptedData))
  return attestationData
}

export const clearEncryptedAttestationDataForUser = async (accountHash) => {  
  const scope = scopeOf(accountHash)
  const attestationData = await deleteAttestationDataForUser(accountHash)
  dispatchIfCurrent(scope, setAttestationData({}))
  return attestationData
}

// Encrypts one data type of the open account and writes it, all under the attestation file lock:
// the password is read there, so a password change (which holds the same lock until the new
// session password is in place) either re-encrypts this write or runs before it. When the account
// is not the open one at that moment, nothing is written. build(existingTypeData) returns the data.
// merge: build gets the existing data. When that data does not decrypt or parse, nothing is
// written: a merge must never replace stored data it could not read (code ATTESTATIONS_UNREADABLE).
// A replace (merge false) sets the whole type and does not need the old data.
// unreadableAsEmpty (never for the credentials, see rewriteAttestationTypeForUser): an unreadable
// value of this type counts as {} (decided inside the lock). sessionScope: the session the caller
// started in; nothing is written once another session (also of the same account) is open.
const writeAttestationType = async (accountHash, dataType, build, {merge = false, unreadableAsEmpty = false, sessionScope = null} = {}) => {
  const scope = sessionScope ?? scopeOf(accountHash)
  let result
  const entry = await updateAttestationDataForUser(accountHash, async current => {
    const now = store.getState().authentication
    if (now.activeAccount?.accountHash !== accountHash || now.signedIn !== true) {
      throw new Error('The account is not open')
    }
    if (sessionScope && !sessionScopeIsCurrent(store.getState(), sessionScope)) {
      throw new Error('The session changed')
    }
    const password = await requestPassword(captureSessionScope(store.getState(), accountHash))
    let existingTypeData = {}
    if (merge && current[dataType]) {
      let readable = false
      try {
        const decryptedExisting = decryptkey(password, current[dataType])
        if (decryptedExisting !== false) {
          const parsed = JSON.parse(decryptedExisting)
          if (parsed === null || typeof parsed === 'object') {
            existingTypeData = parsed || {}
            readable = true
          }
        }
      } catch (decryptError) {
        readable = false
      }
      if (!readable && unreadableAsEmpty) {
        existingTypeData = {}
      } else if (!readable) {
        // No parser text: it can quote the decrypted data.
        console.warn(`Existing ${dataType} data could not be read; nothing written`)
        throw Object.assign(new Error('The stored credentials could not be read, so nothing was saved'), {code: 'ATTESTATIONS_UNREADABLE'})
      }
    }
    result = build(existingTypeData)
    const jsonString = JSON.stringify(result)
    if (!jsonString || jsonString === 'undefined' || jsonString === 'null') {
      throw new Error('Failed to stringify attestation data or resulted in invalid JSON')
    }
    const sealed = await encryptkey(password, jsonString)
    // A session change while the encryption ran: still nothing written (sessionScope callers).
    if (sessionScope && !sessionScopeIsCurrent(store.getState(), sessionScope)) {
      throw new Error('The session changed')
    }
    return {...current, [dataType]: sealed}
  })
  // Stored for its account. A caller of a closed account (or an older session) is told, so it does
  // not go on with its result (for example into the deeplink state of the next account).
  if (!sessionScopeIsCurrent(store.getState(), scope)) throw new Error('The account changed')
  store.dispatch(setAttestationData(entry))
  return result
}

export const modifyAttestationDataForUser = async (data = {}, dataType, accountHash) => {
  try {
    if (!accountHash) {
      throw new Error('Account hash is required');
    }
    
    if (!dataType) {
      throw new Error('Data type is required');
    }
    
    // Validate data before stringifying
    if (data === null || data === undefined) {
      throw new Error('Data cannot be null or undefined');
    }
    
    // Merge new data with existing data (new data takes precedence for duplicate keys)
    return await writeAttestationType(accountHash, dataType, existingTypeData => ({ ...existingTypeData, ...data }), { merge: true })
  } catch (error) {
    console.error('Error in modifyAttestationDataForUser:', error.message);
    throw Object.assign(new Error(`Failed to modify attestation data: ${error.message}`), {code: error.code});
  }
}

// Rewrites one data type of the open account that is NOT the credentials (ATTESTATIONS_PROVISIONED
// is refused): change(existing) returns the new data. Written as the credentials are (same file
// lock, session password, cipher and file write); every other type of the entry, the credentials
// among them, is kept as it is stored. When the stored value of this type does not open, change
// gets {} and the type is replaced (display data such as the redesign's issuer names).
// sessionScope (captureSessionScope): nothing is written once another session is open.
export const rewriteAttestationTypeForUser = async (dataType, accountHash, change, {sessionScope = null} = {}) => {
  if (!accountHash) throw new Error('Account hash is required')
  if (!dataType || dataType === ATTESTATIONS_PROVISIONED) throw new Error('Not for the stored credentials')
  return writeAttestationType(accountHash, dataType, existing => change(existing), { merge: true, unreadableAsEmpty: true, sessionScope })
}

export const replaceAttestationDataForUser = async (data = {}, dataType, accountHash) => {
  try {
    if (!accountHash) {
      throw new Error('Account hash is required');
    }
    
    if (!dataType) {
      throw new Error('Data type is required');
    }
    
    // Validate data before stringifying
    if (data === null || data === undefined) {
      throw new Error('Data cannot be null or undefined');
    }
    
    // Add timestamps to attestations that don't have them
    const dataWithTimestamps = {};
    Object.keys(data).forEach(key => {
      const attestation = data[key];
      if (attestation && typeof attestation === 'object') {
        // Check if attestation already has any timestamp field
        const hasTimestamp = attestation.date || 
                            attestation.timestamp || 
                            attestation.created_at || 
                            attestation.createdAt ||
                            attestation.dateReceived;
        
        if (!hasTimestamp) {
          // Add a timestamp with current date
          dataWithTimestamps[key] = {
            ...attestation,
            dateReceived: new Date().toISOString(),
            timestamp: Math.floor(Date.now() / 1000) // Unix timestamp
          };
        } else {
          dataWithTimestamps[key] = attestation;
        }
      } else {
        dataWithTimestamps[key] = attestation;
      }
    });
    
    // Replace the entire data for this dataType (no merging)
    return await writeAttestationType(accountHash, dataType, () => dataWithTimestamps)
  } catch (error) {
    console.error('Error in replaceAttestationDataForUser:', error.message);
    throw new Error(`Failed to replace attestation data: ${error.message}`);
  }
}

export const initAttestationDataForUser = async (accountHash) => {
  try {
    const attestationData = await loadAttestationDataForUser(accountHash)
    store.dispatch(setAttestationData(attestationData))
    return attestationData
  } catch (error) {
    console.error('Failed to initialize attestation data, attempting to clear corrupted data:', error.message);
    const cleared = await clearCorruptedAttestationDataForUser(accountHash);
    if (cleared) {
      const defaultData = { attestations_provisioned: null };
      store.dispatch(setAttestationData(defaultData))
      return defaultData;
    } else {
      throw error;
    }
  }
}

export const clearCorruptedAttestationData = async (accountHash) => {
  const result = await clearCorruptedAttestationDataForUser(accountHash);
  if (result) {
    store.dispatch(setAttestationData({}));
  }
  return result;
}