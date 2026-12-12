var RNFS = require('react-native-fs');
import { ATTESTATION_DATA_STORAGE_INTERNAL_KEY } from '../../../env/index'

// Add a simple mutex to prevent concurrent file operations
let isWriting = false;
const writeQueue = [];

const isJsonObjectText = text => {
  try {
    const parsed = typeof text === 'string' && text.trim() !== '' ? JSON.parse(text.trim()) : null;
    return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch (e) {
    return false;
  }
};

// Android moves by copying when the rename fails; a stop during that copy leaves an empty or cut-off
// live file next to the complete temporary one. Such a live file is the start of the temporary file
// (empty, or its bytes a prefix of it), and then the temporary file is the data. A live file that is
// a valid JSON object, or damaged in any other way, always wins (and a damaged one stops writes).
const temporaryContinuesLive = (live, temporary) =>
  typeof live === 'string' &&
  !isJsonObjectText(live) &&
  isJsonObjectText(temporary) &&
  (live.trim() === '' || temporary.startsWith(live));

const restoreTemporaryAttestationFile = async (tempFilePath, finalFilePath) => {
  let live = null;
  try {
    live = await RNFS.readFile(finalFilePath, 'utf8');
    if (isJsonObjectText(live)) return;
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
  let temporary;
  try {
    temporary = await RNFS.readFile(tempFilePath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return;
    throw err;
  }
  if (live === null ? !isJsonObjectText(temporary) : !temporaryContinuesLive(live, temporary)) return;
  if (live !== null) await RNFS.unlink(finalFilePath);
  await RNFS.moveFile(tempFilePath, finalFilePath);
};

const processWriteQueue = async () => {
  if (isWriting || writeQueue.length === 0) return;
  
  isWriting = true;
  const { data, resolve, reject } = writeQueue.shift();
  
  try {
    const jsonString = JSON.stringify(data);
    
    // Write to a temporary file first, then rename to avoid corruption
    const tempFilePath = RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.tmp`;
    const finalFilePath = RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`;
    
    // A stop after an earlier write removed the live file leaves the only complete copy under the
    // temporary name: put it back in place first, so this write never overwrites the only copy.
    await restoreTemporaryAttestationFile(tempFilePath, finalFilePath);
    await RNFS.writeFile(tempFilePath, jsonString, 'utf8');
    
    // Atomic move operation - this prevents corruption from incomplete writes
    // From the removal of the live file to the end of the move, the complete new file exists only
    // under the temporary name: loadAttestationData reads it then (also after an app stop).
    // liveRemoved: no live file now (removed here, or there was none).
    let liveRemoved = false;
    try {
      // On iOS, we need to remove the target file first if it exists
      try {
        await RNFS.unlink(finalFilePath);
        liveRemoved = true;
      } catch (unlinkError) {
        // File might not exist, that's okay - only warn on actual errors
        if (unlinkError?.code === 'ENOENT') liveRemoved = true;
        if (unlinkError.code && unlinkError.code !== 'ENOENT') {
          console.warn('Warning: Could not remove existing file:', unlinkError.message);
        }
      }
      
      await RNFS.moveFile(tempFilePath, finalFilePath);
    } catch (moveError) {
      // If move fails, clean up temp file, unless it is the only copy now (the live file is gone).
      if (!liveRemoved) {
        try {
          await RNFS.unlink(tempFilePath);
        } catch (cleanupError) {
          console.warn('Failed to clean up temp file:', cleanupError?.message);
        }
      }
      throw moveError;
    }
    
    resolve(data);
  } catch (error) {
    reject(new Error(`Failed to store attestation data: ${error.message}`));
  } finally {
    isWriting = false;
    // Process next item in queue
    setImmediate(processWriteQueue);
  }
};

// One lock for every read-modify-write of the attestation file (per-account saves and deletes, and
// the password journal, which holds it from its copy of the file to its commit). Without it, a save
// for one account that ran between a read and a write of another operation would be lost.
let attestationLock = Promise.resolve();
export const withAttestationLock = operation => {
  const run = attestationLock.then(operation, operation);
  attestationLock = run.catch(() => {});
  return run;
};

// A file that is there but is not a JSON object.
export const ATTESTATION_PARSE_ERROR = 'ATTESTATION_PARSE_ERROR';

export const storeAttestationData = (data) => {
  if (typeof data !== 'object') throw new Error(`Attestation data store function expected object, received ${typeof data}`)

  return new Promise((resolve, reject) => {
    // Add to write queue to prevent concurrent writes
    writeQueue.push({ data, resolve, reject });
    processWriteQueue();
  });
};

const attestationFilePath = extension =>
  RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.${extension}`;

// No live file: a write that stopped (app stop, failed move) after it removed the live file leaves
// the complete new file under the temporary name. Read it, so that no save starts from an empty
// file and writes over it; the next save moves it into place. A temporary file that is not a JSON
// object is the rest of a first write that stopped: no file then.
// The temporary file as text, or null when there is none.
const readTemporaryText = async () => {
  try {
    return await RNFS.readFile(attestationFilePath('tmp'), 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
};

// orNull: give null instead of {} when there is no complete temporary file.
const readTemporaryAttestationFile = async (orNull = false) => {
  let res;
  try {
    res = await RNFS.readFile(attestationFilePath('tmp'), 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return orNull ? null : {};
    throw err;
  }
  try {
    const parsed = typeof res === 'string' && res.trim() !== '' ? JSON.parse(res.trim()) : null;
    if (parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (parseError) {}
  return orNull ? null : {};
};

export const loadAttestationData = () => {
  return new Promise((resolve, reject) => {
    Promise.resolve()
      .then(() => RNFS.readFile(attestationFilePath('txt'), "utf8"))
      // An empty or cut-off live file that is the start of the complete temporary file (a move by
      // copy that stopped): the temporary file is the data (restoreTemporaryAttestationFile puts
      // it in place at the next write).
      .then(async res => {
        if (isJsonObjectText(res)) return res;
        const temporary = await readTemporaryText();
        return temporaryContinuesLive(res, temporary) ? temporary : res;
      })
      .then(res => {
        if (!res || res.trim() === '') {
          resolve({});
        } else {
          try {
            // Try to detect obviously corrupted data
            const trimmedRes = res.trim();
            if (!trimmedRes.startsWith('{') || !trimmedRes.endsWith('}')) {
              throw new Error('Data does not appear to be valid JSON object');
            }
            
            const _res = JSON.parse(trimmedRes);
            
            // Validate that it's an object
            if (typeof _res !== 'object' || _res === null || Array.isArray(_res)) {
              throw new Error('Parsed data is not a valid object');
            }
            
            resolve(_res);
          } catch (parseError) {
            // No file content and no parser text in the log: the file holds account data.
            console.error('Failed to parse attestation data JSON.');
            const error = new Error('Failed to parse attestation data');
            error.code = ATTESTATION_PARSE_ERROR;
            reject(error);
          }
        }
      })
      .catch(err => {
        if (err.code === 'ENOENT') {
          readTemporaryAttestationFile().then(resolve, reject);
        } else {
          reject(err);
        }
      });
  })
};

export const clearAllAttestationData = () => {
  return new Promise((resolve, reject) => {
    // The temporary copy first: it must not come back as the file after the live file is gone.
    RNFS.unlink(attestationFilePath('tmp'))
      .catch(err => {
        if (err?.code !== 'ENOENT') throw err;
      })
      .then(() => RNFS.unlink(attestationFilePath('txt')))
      .then(() => {
        resolve();
      })
      .catch(err => reject(err));
  })
};

export const storeAttestationDataForUser = (data, accountHash) =>
  withAttestationLock(async () => {
    let allAttestationData = { ...(await loadAttestationData()) }
    allAttestationData[accountHash] = data
    return (await storeAttestationData(allAttestationData))[accountHash]
  })

// Reads, changes and writes the entry of one account under the file lock. update(entry) returns
// the new entry (entry: the stored one, or the default). A file that cannot be read stops it, and
// nothing is written. Returns the stored entry.
export const updateAttestationDataForUser = (accountHash, update) =>
  withAttestationLock(async () => {
    const allAttestationData = { ...(await loadAttestationData()) }
    const current = allAttestationData[accountHash] == null
      ? { attestations_provisioned: null }
      : allAttestationData[accountHash]
    allAttestationData[accountHash] = await update(current)
    return (await storeAttestationData(allAttestationData))[accountHash]
  })

export const deleteAttestationDataForUser = (accountHash) =>
  withAttestationLock(async () => {
    let allAttestationData = { ...(await loadAttestationData()) }
    delete allAttestationData[accountHash]
    await storeAttestationData(allAttestationData)
    return undefined // Return undefined since the data was deleted
  })

export const loadAttestationDataForUser = async (accountHash) => {
  try {
    const allAttestationData = await loadAttestationData()

    if (allAttestationData[accountHash] == null)
      return {
        attestations_provisioned: null
      };
    else return allAttestationData[accountHash];
  } catch (error) {
    console.error('Failed to load attestation data for user, returning default:', error.message);
    return {
      attestations_provisioned: null
    };
  }
};

export const clearCorruptedAttestationDataForUser = async (accountHash) => {
  try {
    let allAttestationData = { ...(await loadAttestationData()) }
    delete allAttestationData[accountHash]
    await storeAttestationData(allAttestationData)
    console.log(`Cleared corrupted attestation data for user: ${accountHash}`);
    return true;
  } catch (error) {
    console.error('Failed to clear corrupted attestation data:', error.message);
    
    // If we can't clear just the user's data, try to recreate the entire file
    try {
      console.warn('Attempting to recreate attestation data file...');
      await storeAttestationData({});
      console.log('Successfully recreated empty attestation data file');
      return true;
    } catch (recreateError) {
      console.error('Failed to recreate attestation data file:', recreateError.message);
      return false;
    }
  }
};
