var RNFS = require('react-native-fs');
import { ATTESTATION_DATA_STORAGE_INTERNAL_KEY } from '../../../env/index'

// Add a simple mutex to prevent concurrent file operations
let isWriting = false;
const writeQueue = [];

const processWriteQueue = async () => {
  if (isWriting || writeQueue.length === 0) return;
  
  isWriting = true;
  const { data, resolve, reject } = writeQueue.shift();
  
  try {
    const jsonString = JSON.stringify(data);
    
    // Write to a temporary file first, then rename to avoid corruption
    const tempFilePath = RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.tmp`;
    const finalFilePath = RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`;
    
    await RNFS.writeFile(tempFilePath, jsonString, 'utf8');
    
    // Atomic move operation - this prevents corruption from incomplete writes
    try {
      // On iOS, we need to remove the target file first if it exists
      try {
        await RNFS.unlink(finalFilePath);
      } catch (unlinkError) {
        // File might not exist, that's okay - only warn on actual errors
        if (unlinkError.code && unlinkError.code !== 'ENOENT') {
          console.warn('Warning: Could not remove existing file:', unlinkError.message);
        }
      }
      
      await RNFS.moveFile(tempFilePath, finalFilePath);
    } catch (moveError) {
      // If move fails, clean up temp file
      try {
        await RNFS.unlink(tempFilePath);
      } catch (cleanupError) {
        console.warn('Failed to clean up temp file:', cleanupError);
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

export const loadAttestationData = () => {
  return new Promise((resolve, reject) => {
    Promise.resolve()
      .then(() => RNFS.readFile(RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`, "utf8"))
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
          resolve({});
        } else {
          reject(err);
        }
      });
  })
};

export const clearAllAttestationData = () => {
  return new Promise((resolve, reject) => {
    RNFS.unlink(RNFS.DocumentDirectoryPath + `/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`)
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
