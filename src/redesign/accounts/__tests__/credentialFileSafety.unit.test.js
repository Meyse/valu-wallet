// Credential file safety (Codex leads A to I, 2026-12-12): the attestation file of all accounts
// under failed opens, stops, interrupted copies, account removal, password changes and the old
// screens. Real storage, dispatchers, cipher and store; the file system (as react-native-fs acts on
// Android and iOS), the Keychain and AsyncStorage are in-memory fakes at their boundary.
jest.setTimeout(180000);

import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import RNFS from 'react-native-fs';
import {ATTESTATION_DATA_STORAGE_INTERNAL_KEY} from '../../../../env/index';
import {
  P1,
  P2,
  fakeAccountLoader,
  hashOf,
  installMemoryFiles,
  passwordOfAccount,
  seedAccounts,
  seedOf,
  signInAs,
  store,
  storedUsers,
} from '../../../tests/helpers/accountFixtures';
import {
  clearCorruptedAttestationDataForUser,
  loadAttestationData,
  storeAttestationDataForUser,
} from '../../../utils/nativeStore/attestationDataStorage';
import {
  deleteUser,
  recoverPasswordMigration,
  resetPasswordForAllAccounts,
} from '../../../utils/asyncStore/authDataStorage';
import {
  initAttestationDataForUser,
  modifyAttestationDataForUser,
} from '../../../actions/actions/attestations/dispatchers/attestations';
import * as authBox from '../../../utils/auth/authBox';
import {addUser, resetPwd} from '../../../actions/actions/UserData';
import {decryptkey} from '../../../utils/seedCrypt';
import {PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, SecureStorage} from '../../../utils/keychain/secureStore';
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';
import {AttestationService} from '../../../containers/Services/ServiceComponents/AttestationService/AttestationService';
import {clearAccountLeftovers, switchAccount} from '../accountActions';
import {openRequests, rememberRequest, rememberShare, useSharedActivity} from '../../credentials/credentialRequests';

const TYPE = 'fixture_attestations';
const LIVE = `${RNFS.DocumentDirectoryPath}/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.txt`;
const TEMP = `${RNFS.DocumentDirectoryPath}/${ATTESTATION_DATA_STORAGE_INTERNAL_KEY}.tmp`;
const CREDENTIAL = {license: 'credential of Main wallet'};

const setOS = os => {
  require('react-native').Platform.OS = os;
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const contents = files => Object.fromEntries([...files.entries()]);
const restore = (files, saved) => {
  files.clear();
  for (const [path, text] of saved) files.set(path, text);
};

// Main wallet (open) holds a credential encrypted with its password; Daily holds an entry too.
const twoAccountsWithCredentials = async () => {
  await seedAccounts([
    {name: 'Main wallet', password: P1},
    {name: 'Daily', password: P1},
  ]);
  await signInAs('Main wallet', P1);
  const files = installMemoryFiles();
  await modifyAttestationDataForUser(CREDENTIAL, TYPE, hashOf('Main wallet'));
  await storeAttestationDataForUser({claim: 'of Daily'}, hashOf('Daily'));
  return files;
};

const credentialOfMain = async (password = P1) => {
  const value = decryptkey(password, (await loadAttestationData())[hashOf('Main wallet')][TYPE]);
  return value === false ? false : JSON.parse(value);
};
const entryOf = async name => (await loadAttestationData())[hashOf(name)];

afterEach(() => {
  setOS('ios');
  jest.restoreAllMocks();
});

describe('A: a failed open is never "no file"', () => {
  for (const os of ['android', 'ios']) {
    it(`${os}: while the live file cannot be opened, no save writes and every account keeps its data`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const before = contents(files);
      // Android: "too many open files" and other open failures are reported as ENOENT.
      files.failOpen.add(LIVE);

      await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();
      await expect(modifyAttestationDataForUser({more: 'x'}, TYPE, hashOf('Main wallet'))).rejects.toThrow();

      expect(contents(files)).toEqual(before);
      files.failOpen.clear();
      expect(await credentialOfMain()).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
    });
  }
});

describe('B: durable write order', () => {
  it('android: a save replaces the live file with one rename of a checked temporary file, never removes it first', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();
    files.ops.length = 0;
    files.moves.length = 0;

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    const ops = files.ops.map(([op, path]) => `${op} ${path === LIVE ? 'live' : path === TEMP ? 'temp' : path}`);
    expect(ops).not.toContain('unlink live');
    const written = ops.indexOf('writeFile temp');
    const checked = ops.indexOf('readFile temp', written);
    const renamed = ops.indexOf('rename live');
    expect(written).toBeGreaterThan(-1);
    expect(checked).toBeGreaterThan(written);
    expect(renamed).toBeGreaterThan(checked);
    expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});
    expect(files.has(TEMP)).toBe(false);
    // Round 2, decision 1: the temporary file is written with the synced write of the patch.
    expect(files.writes.length).toBeGreaterThan(0);
    for (const [path, options] of files.writes) {
      expect(path).toBe(TEMP);
      expect(options).toEqual({encoding: 'utf8', sync: true});
    }
    // Round 3: the rename is the synced move of the patch (rename only, then the directory sync).
    expect(files.moves).toEqual([[TEMP, LIVE, {sync: true}]]);
    expect(ops.filter(op => op.startsWith('syncDir'))).toEqual([`syncDir ${RNFS.DocumentDirectoryPath}`]);
    expect(ops[renamed + 1]).toBe(`syncDir ${RNFS.DocumentDirectoryPath}`);
  });

  // The app stops at each step of a save in turn (nothing runs after the stop), then starts again.
  // 'round 2 app': the save of the previous app version (its move copies when the rename fails);
  // this version reads what a stop of it left, then saves.
  for (const variant of ['android', 'android round 2 app, rename fails (copy)', 'ios']) {
    it(`${variant}: a stop at any step of a save keeps every account, and the next save too`, async () => {
      setOS(variant.startsWith('android') ? 'android' : 'ios');
      const files = await twoAccountsWithCredentials();
      files.renameFails = variant.includes('copy');
      files.ignoreSync = variant.includes('copy');
      const saved = new Map(files);
      const oldAll = await loadAttestationData();
      files.ops.length = 0;
      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));
      const newAll = await loadAttestationData();
      const steps = files.ops.length;
      expect(steps).toBeGreaterThan(3);

      for (let k = 0; k < steps; k++) {
        restore(files, saved);
        let count = 0;
        let stopped = false;
        files.step = async () => {
          if (stopped || count++ === k) {
            stopped = true;
            throw new Error('app stopped');
          }
        };
        await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily')).catch(() => {});
        files.step = null;
        files.renameFails = false;
        files.ignoreSync = false;

        const all = await loadAttestationData();
        expect([JSON.stringify(oldAll), JSON.stringify(newAll)]).toContain(JSON.stringify(all));
        await storeAttestationDataForUser({claim: 'later of Daily'}, hashOf('Daily'));
        expect(await credentialOfMain()).toEqual(CREDENTIAL);
        expect(await entryOf('Daily')).toEqual({claim: 'later of Daily'});
        files.renameFails = variant.includes('copy');
        files.ignoreSync = variant.includes('copy');
      }
    });
  }
});

// Since round 3 the credential writer never copies (a failed rename rejects): an interrupted copy
// is what the round 2 app version can leave behind on the phone.
describe('C: an interrupted Android copy (round 2 app version)', () => {
  for (const cut of ['copyHalf', 'copyDone']) {
    it(`reads the complete temporary file, and the next save keeps it (stop at ${cut})`, async () => {
      setOS('android');
      const files = await twoAccountsWithCredentials();
      files.renameFails = true;
      files.ignoreSync = true;
      files.step = async op => {
        if (op === cut) throw new Error('app stopped');
      };
      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily')).catch(() => {});
      files.step = null;
      files.renameFails = false;
      files.ignoreSync = false;
      // The live file is empty or cut; the temporary file is complete.
      expect(files.get(LIVE).length).toBeLessThan(files.get(TEMP).length);

      expect(await credentialOfMain()).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});
      // The read put the complete copy in place: an older app version (live file only) reads it.
      expect(files.has(TEMP)).toBe(false);
      expect(JSON.parse(files.get(LIVE))[hashOf('Daily')]).toEqual({claim: 'new of Daily'});
      await modifyAttestationDataForUser({more: 'kept'}, TYPE, hashOf('Main wallet'));

      expect(await credentialOfMain()).toEqual({...CREDENTIAL, more: 'kept'});
      expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});
    });
  }
});

describe('D: account removal and a new account with the same name', () => {
  it('ios: the cleanup of a removed account removes its entry also while a save of another account moves the file', async () => {
    setOS('ios');
    const files = await twoAccountsWithCredentials();
    // Daily was removed; Main wallet saves. The cleanup reads while the save is between the
    // removal of the live file and the end of the move.
    let cleanup = null;
    let moved;
    const movedPromise = new Promise(resolve => (moved = resolve));
    files.step = async (op, path) => {
      if (op === 'moveFile' && cleanup == null) {
        const mark = files.ops.length;
        cleanup = clearAccountLeftovers(hashOf('Daily'));
        for (let i = 0; i < 30 && !files.ops.slice(mark).some(([o, p]) => o === 'readFile' && p === LIVE); i++) {
          await delay(10);
        }
      } else if (op === 'readFile' && path === TEMP && cleanup != null) {
        await Promise.race([movedPromise, delay(300)]);
      }
    };
    files.after = async op => {
      if (op === 'moveFile') moved();
    };

    await modifyAttestationDataForUser({more: 'saved'}, TYPE, hashOf('Main wallet'));
    await cleanup;
    files.step = null;
    files.after = null;

    expect(await entryOf('Daily')).toBeUndefined();
    expect(await credentialOfMain()).toEqual({...CREDENTIAL, more: 'saved'});
  });

  it('old screens: a new account never gets the entry left under its name; a taken name changes nothing', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    installMemoryFiles();
    await modifyAttestationDataForUser(CREDENTIAL, TYPE, hashOf('Main wallet'));
    await storeAttestationDataForUser({claim: 'of the removed Bob'}, hashOf('Bob'));

    await addUser('Bob', {electrum: seedOf('Bob')}, P1, await storedUsers());
    expect(await entryOf('Bob')).toBeUndefined();

    await expect(addUser('Main wallet', {electrum: seedOf('Main wallet')}, P1, await storedUsers())).rejects.toThrow();
    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });

  it('old screens: a new account never gets the identity check memory left under its name', async () => {
    const identity = require('../../state/identityState');
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    installMemoryFiles();
    // A removed Bob pressed Verify now and hid his rejected check (stored under his name's hash).
    await identity.markIdentityStarted(hashOf('Bob'));
    await identity.dismissIdentityCard(hashOf('Bob'), 'rejected');
    await identity.markIdentityStarted(hashOf('Main wallet'));

    await addUser('Bob', {electrum: seedOf('Bob')}, P1, await storedUsers());
    expect(await identity.readIdentityStarted(hashOf('Bob'))).toBe(false);
    expect(await identity.readIdentityDismissed(hashOf('Bob'))).toEqual([]);
    // A taken name changes nothing.
    await expect(addUser('Main wallet', {electrum: seedOf('Main wallet')}, P1, await storedUsers())).rejects.toThrow();
    expect(await identity.readIdentityStarted(hashOf('Main wallet'))).toBe(true);
  });

  it('old screens: when the entry cannot be removed, the account is not made', async () => {
    await seedAccounts([{name: 'Main wallet', password: P1}]);
    await signInAs('Main wallet', P1);
    const files = installMemoryFiles();
    await storeAttestationDataForUser({claim: 'of the removed Bob'}, hashOf('Bob'));
    files.failOpen.add(LIVE);

    await expect(addUser('Bob', {electrum: seedOf('Bob')}, P1, await storedUsers())).rejects.toThrow();
    expect((await storedUsers()).map(u => u.id)).toEqual(['Main wallet']);
  });
});

describe('E: recovery of a stopped password change', () => {
  it('a save between the read and the write of the recovery never leaves credentials the restored password cannot open', async () => {
    setOS('ios');
    const files = await twoAccountsWithCredentials();
    const set = SecureStorage.setItem.bind(SecureStorage);
    let prepared = null;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key === PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY && prepared == null) prepared = value;
      return set(key, value);
    });
    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeTruthy();
    jest.restoreAllMocks();
    // The app stopped after the attestation file was written, before the committed marker.
    await SecureStorage.setItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, prepared);

    // A save of Daily has read the file; the recovery runs before it writes.
    let recovery = null;
    files.after = async (op, path) => {
      if (op === 'readFile' && path === LIVE && recovery == null) {
        recovery = recoverPasswordMigration();
        await Promise.race([recovery, delay(500)]);
      }
    };
    await Promise.allSettled([storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))]);
    files.after = null;
    // The save refuses before it reads while the journal is pending: the recovery then runs alone.
    await Promise.allSettled([recovery ?? recoverPasswordMigration()]);

    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });
});

describe('F: the old password change screen', () => {
  it('re-encrypts the credentials of the account: the new password opens them', async () => {
    await twoAccountsWithCredentials();

    expect(await resetPwd(hashOf('Main wallet'), P2, P1)).toBeTruthy();

    expect(await passwordOfAccount('Main wallet')).toBe(P2);
    expect(await credentialOfMain(P2)).toEqual(CREDENTIAL);
    expect(JSON.parse(decryptkey(P2, store.getState().attestation[TYPE]))).toEqual(CREDENTIAL);
    // The other account keeps its own entry.
    expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
  });
});

describe('G: reset and repair helpers', () => {
  it('the repair helper never writes over a file it cannot parse', async () => {
    const files = await twoAccountsWithCredentials();
    files.set(LIVE, files.get(LIVE).slice(0, 20));
    const before = contents(files);

    // Round 2: a damaged file with no complete copy reads as empty: no entry to remove, no write.
    await expect(clearCorruptedAttestationDataForUser(hashOf('Main wallet'))).resolves.toBe(true);

    expect(contents(files)).toEqual(before);
  });
});

describe('H: old credential list', () => {
  it('a delete from a list opened before another credential was accepted keeps that credential', async () => {
    await twoAccountsWithCredentials();
    await modifyAttestationDataForUser({one: {name: 'first', timestamp: 1}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
    const screen = new AttestationService({
      navigation: {setOptions: () => {}},
      dispatch: () => {},
      activeAccount: store.getState().authentication.activeAccount,
    });
    screen.setState = update => Object.assign(screen.state, update);
    await screen.getAttestations();
    screen.getAttestations = jest.fn();
    expect(Object.keys(screen.state.attestations)).toEqual(['one']);

    // Accepted while the list is open.
    await modifyAttestationDataForUser({two: {name: 'second', timestamp: 2}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
    screen.showDeleteModal(screen.state.attestations.one);
    await screen.deleteAttestation();

    const stored = JSON.parse(
      decryptkey(P1, (await entryOf('Main wallet'))[ATTESTATIONS_PROVISIONED]),
    );
    expect(stored).toEqual({two: {name: 'second', timestamp: 2}});
    expect(screen.state.attestations).toEqual(stored);
    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });
});

describe('I: Home activity after an account switch', () => {
  it('the Shared rows and open requests of the closed account are gone', async () => {
    await seedAccounts([
      {name: 'Alice QA', password: P1},
      {name: 'Bob QA', password: P1},
    ]);
    await signInAs('Alice QA', P1);
    let shared = null;
    const Probe = () => {
      shared = useSharedActivity();
      return null;
    };
    let renderer;
    await act(async () => {
      renderer = TestRenderer.create(<Probe />);
    });
    await act(async () => {
      rememberRequest('00aa', {kind: 'share', title: 'Request of Alice'});
      rememberShare('00bb00bb00bb00bb00bb', 'Valu Login');
    });
    expect(shared).toHaveLength(1);

    await act(async () => {
      await switchAccount(hashOf('Bob QA'), {
        deps: {initializeAccountData: fakeAccountLoader(), clearActiveAccountLifecycles: jest.fn(async () => {})},
      });
    });

    expect(store.getState().authentication.activeAccount.accountHash).toBe(hashOf('Bob QA'));
    expect(openRequests()).toEqual([]);
    expect(shared).toEqual([]);
    act(() => renderer.unmount());
  });
});

// Codex review of 13032620.
describe('Review round 1', () => {
  // Captures the prepared journal of a password change of all accounts (P1 to P2) that succeeds,
  // then puts it back: as when the app stopped after the attestation file write, before the commit.
  const stoppedPasswordChange = async () => {
    const set = SecureStorage.setItem.bind(SecureStorage);
    let prepared = null;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key === PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY && prepared == null) prepared = value;
      return set(key, value);
    });
    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeTruthy();
    jest.restoreAllMocks();
    await SecureStorage.setItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, prepared);
  };

  for (const os of ['android', 'ios']) {
    it(`${os}: a live file that seemed absent in the read of a save and is back for its write stops the save`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const before = contents(files);
      files.hidden.add(LIVE);
      files.step = async (op, path) => {
        if (op === 'readFile' && path === TEMP) files.hidden.clear();
      };

      await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();
      files.step = null;

      expect(contents(files)).toEqual(before);
      expect(await credentialOfMain()).toEqual(CREDENTIAL);
    });
  }

  it('no save while a password change journal is pending; its recovery erases no acknowledged save', async () => {
    await twoAccountsWithCredentials();
    await stoppedPasswordChange();

    await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toMatchObject({
      code: 'ATTESTATION_PASSWORD_CHANGE_PENDING',
    });
    await recoverPasswordMigration();
    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});
    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });

  // The save refuses while the journal is pending, so the removal mostly runs after it; the removal
  // holds the attestation lock for its recovery (authDataStorage deleteUser).
  it('an account removal that recovers a stopped password change leaves credentials the restored password opens', async () => {
    const files = await twoAccountsWithCredentials();
    await stoppedPasswordChange();
    let removal = null;
    files.after = async (op, path) => {
      if (op === 'readFile' && path === LIVE && removal == null) {
        removal = deleteUser(hashOf('Daily'));
        await Promise.race([removal, delay(500)]);
      }
    };
    await Promise.allSettled([storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))]);
    files.after = null;
    await Promise.allSettled([removal ?? deleteUser(hashOf('Daily'))]);

    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });

  it('a temporary file left beside a complete live file never brings back the entry of a removed account', async () => {
    const files = await twoAccountsWithCredentials();
    // A first save for Bob stopped after its temporary file was written.
    const staged = {...JSON.parse(files.get(LIVE)), [hashOf('Bob')]: {claim: 'of the removed Bob'}};
    files.set(TEMP, JSON.stringify(staged));

    await clearAccountLeftovers(hashOf('Bob'), 'Bob');

    expect(files.has(TEMP)).toBe(false);
    // No copy with the entry of Bob is left: a damaged live file now reads as empty.
    files.set(LIVE, '');
    expect(await loadAttestationData()).toEqual({});
  });

  it('old list: the timestamp refresh keeps a credential accepted between its read and its write', async () => {
    await twoAccountsWithCredentials();
    await modifyAttestationDataForUser({one: {name: 'undated'}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
    const read = authBox.requestAttestationData;
    jest.spyOn(authBox, 'requestAttestationData').mockImplementationOnce(async type => {
      const value = await read(type);
      await modifyAttestationDataForUser({two: {name: 'second', timestamp: 2}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
      return value;
    });
    const screen = new AttestationService({
      navigation: {setOptions: () => {}},
      dispatch: () => {},
      activeAccount: store.getState().authentication.activeAccount,
    });
    screen.setState = update => Object.assign(screen.state, update);

    await screen.getAttestations();

    const stored = JSON.parse(decryptkey(P1, (await entryOf('Main wallet'))[ATTESTATIONS_PROVISIONED]));
    expect(Object.keys(stored).sort()).toEqual(['one', 'two']);
    expect(stored.one.timestamp).toEqual(expect.any(Number));
  });

  it('an attestation load that ends after a switch puts nothing in the store of the next account', async () => {
    const files = await twoAccountsWithCredentials();
    let release;
    const gate = new Promise(resolve => (release = resolve));
    files.step = async (op, path) => {
      if (op === 'readFile' && path === LIVE) await gate;
    };
    const load = initAttestationDataForUser(hashOf('Main wallet'));
    await delay(20);
    await signInAs('Daily', P1);
    const daily = store.getState().attestation;
    release();
    await load;
    files.step = null;

    expect(store.getState().attestation).toBe(daily);
    expect(store.getState().attestation[TYPE]).toBeUndefined();
  });
});

// Codex review of d158d1c7.
describe('Review round 2', () => {
  it('a live file missing for one lookup never lets a read put a different temporary file over it', async () => {
    const files = await twoAccountsWithCredentials();
    const live = files.get(LIVE);
    files.set(TEMP, JSON.stringify({other: 'staged'}));
    files.hidden.add(LIVE);
    files.step = async (op, path) => {
      if (op === 'readFile' && path === TEMP) files.hidden.clear();
    };
    await loadAttestationData().catch(() => {});
    files.step = null;

    expect(files.get(LIVE)).toBe(live);
    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });

  it('an unreadable temporary file beside a complete live file hides nothing, and a stopped password change still recovers', async () => {
    const files = await twoAccountsWithCredentials();
    files.set(TEMP, 'staged');
    files.failOpen.add(TEMP);

    expect(await credentialOfMain()).toEqual(CREDENTIAL);
    files.failOpen.clear();
    files.delete(TEMP);
    const set = SecureStorage.setItem.bind(SecureStorage);
    let prepared = null;
    jest.spyOn(SecureStorage, 'setItem').mockImplementation(async (key, value) => {
      if (key === PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY && prepared == null) prepared = value;
      return set(key, value);
    });
    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeTruthy();
    jest.restoreAllMocks();
    await SecureStorage.setItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY, prepared);
    // This time the first read of the temporary file fails (a write that cannot check its own
    // temporary file refuses, so the fault is a passing one).
    files.set(TEMP, 'staged');
    let failed = false;
    files.step = async (op, path) => {
      if (op === 'readFile' && path === TEMP && !failed) {
        failed = true;
        throw Object.assign(new Error('I/O error'), {code: 'EIO'});
      }
    };

    await recoverPasswordMigration();
    files.step = null;

    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });

  it('a failed dispatch at account load never removes the stored entry', async () => {
    await twoAccountsWithCredentials();
    jest.spyOn(store, 'dispatch').mockImplementationOnce(() => {
      throw new Error('dispatch failed');
    });

    await expect(initAttestationDataForUser(hashOf('Main wallet'))).rejects.toThrow('dispatch failed');

    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });

  it('an attestation load of an account load that a lock ended puts nothing in the store', async () => {
    await twoAccountsWithCredentials();
    const {captureSessionScope} = require('../../../actions/actions/updates/sessionRequests');
    const {signOut} = require('../../../actions/actionCreators');
    const loadScope = captureSessionScope(store.getState(), hashOf('Main wallet'));
    // The lock: a new epoch, the account still in the store until the sign-out completes.
    store.dispatch(signOut());
    const locked = store.getState().attestation;

    await initAttestationDataForUser(hashOf('Main wallet'), loadScope);

    expect(store.getState().attestation).toBe(locked);
  });

  it('old list: the timestamp refresh keeps a change made to the same credential since its read', async () => {
    await twoAccountsWithCredentials();
    await modifyAttestationDataForUser({one: {name: 'undated'}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
    const read = authBox.requestAttestationData;
    jest.spyOn(authBox, 'requestAttestationData').mockImplementationOnce(async type => {
      const value = await read(type);
      await modifyAttestationDataForUser({one: {name: 'undated', note: 'amended'}}, ATTESTATIONS_PROVISIONED, hashOf('Main wallet'));
      return value;
    });
    const screen = new AttestationService({
      navigation: {setOptions: () => {}},
      dispatch: () => {},
      activeAccount: store.getState().authentication.activeAccount,
    });
    screen.setState = update => Object.assign(screen.state, update);

    await screen.getAttestations();

    const stored = JSON.parse(decryptkey(P1, (await entryOf('Main wallet'))[ATTESTATIONS_PROVISIONED]));
    expect(stored.one).toEqual(expect.objectContaining({note: 'amended', timestamp: expect.any(Number)}));
  });
});

// Round 2, decision 2 (owner, 2026-12-12): a damaged file with no complete copy counts as empty;
// the next save moves the damaged files aside (never deletes them) and writes a new file.
describe('Round 2: damaged file with no complete copy', () => {
  const damagedCopies = (files, extension) =>
    [...files.keys()].filter(path => path.startsWith(`${extension === 'txt' ? LIVE : TEMP}.damaged-`)).sort();
  const CUT = '{"abc":{"fixture_attestations":"U2Fsd';

  for (const os of ['android', 'ios']) {
    it(`${os} (a): live file missing and a cut temporary file (an interrupted first write): empty, the next save writes a new file`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      files.delete(LIVE);
      files.set(TEMP, CUT);

      expect(await loadAttestationData()).toEqual({});
      expect(contents(files)[TEMP]).toBe(CUT);
      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

      expect(JSON.parse(files.get(LIVE))).toEqual({[hashOf('Daily')]: {claim: 'new of Daily'}});
      expect(files.has(TEMP)).toBe(false);
      const aside = damagedCopies(files, 'tmp');
      expect(aside).toHaveLength(1);
      expect(files.get(aside[0])).toBe(CUT);
      expect(damagedCopies(files, 'txt')).toEqual([]);
    });

    for (const live of ['', 'cut']) {
      it(`${os} (b): ${live === '' ? 'an empty' : 'a cut'} live file and no temporary file: empty, the next save writes a new file`, async () => {
        setOS(os);
        const files = await twoAccountsWithCredentials();
        const damaged = live === '' ? '' : files.get(LIVE).slice(0, 30);
        files.set(LIVE, damaged);

        expect(await loadAttestationData()).toEqual({});
        await modifyAttestationDataForUser({fresh: 'yes'}, TYPE, hashOf('Main wallet'));

        expect(await credentialOfMain()).toEqual({fresh: 'yes'});
        expect(await entryOf('Daily')).toBeUndefined();
        const aside = damagedCopies(files, 'txt');
        expect(aside).toHaveLength(1);
        expect(files.get(aside[0])).toBe(damaged);
      });
    }

    it(`${os} (b): a damaged live file and a damaged temporary file: both moved aside, the next save writes a new file`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const damagedLive = files.get(LIVE).slice(0, 25);
      files.set(LIVE, damagedLive);
      files.set(TEMP, '[]');

      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

      expect(JSON.parse(files.get(LIVE))).toEqual({[hashOf('Daily')]: {claim: 'new of Daily'}});
      expect(files.has(TEMP)).toBe(false);
      expect(damagedCopies(files, 'txt').map(path => files.get(path))).toEqual([damagedLive]);
      expect(damagedCopies(files, 'tmp').map(path => files.get(path))).toEqual(['[]']);
    });
  }

  it('a password change with only a damaged file goes on and leaves the damaged file as it is', async () => {
    const files = await twoAccountsWithCredentials();
    files.set(LIVE, '');

    expect(await resetPwd(hashOf('Main wallet'), P2, P1)).toBeTruthy();

    expect(await passwordOfAccount('Main wallet')).toBe(P2);
    expect(contents(files)).toEqual({[LIVE]: ''});
  });

  for (const os of ['android', 'ios']) {
    it(`${os}: a complete copy still wins: nothing counts as empty and nothing is moved aside`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const complete = files.get(LIVE);

      // A cut live file beside a complete temporary file (an interrupted copy).
      files.set(LIVE, complete.slice(0, 10));
      files.set(TEMP, complete);
      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));
      expect(await credentialOfMain()).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});

      // A complete live file beside a cut temporary file (a save that stopped).
      files.set(TEMP, CUT);
      await storeAttestationDataForUser({claim: 'later of Daily'}, hashOf('Daily'));
      expect(await credentialOfMain()).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'later of Daily'});

      expect(damagedCopies(files, 'txt')).toEqual([]);
      expect(damagedCopies(files, 'tmp')).toEqual([]);
    });

    it(`${os}: a file that cannot be read still stops every save: unreadable is not damaged`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const complete = files.get(LIVE);
      const cases = [
        // The live file cannot be opened, no temporary file.
        {[LIVE]: complete, failOpen: [LIVE]},
        // A damaged live file and a temporary file that cannot be opened.
        {[LIVE]: '', [TEMP]: complete, failOpen: [TEMP]},
        // No live file and a temporary file that cannot be opened.
        {[TEMP]: complete, failOpen: [TEMP]},
        // A damaged temporary file and a live file that cannot be opened.
        {[LIVE]: complete, [TEMP]: CUT, failOpen: [LIVE]},
      ];
      for (const {failOpen, ...state} of cases) {
        restore(files, Object.entries(state));
        failOpen.forEach(path => files.failOpen.add(path));

        await expect(loadAttestationData()).rejects.toMatchObject({code: 'ATTESTATION_READ_ERROR'});
        await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();
        await expect(modifyAttestationDataForUser({more: 'x'}, TYPE, hashOf('Main wallet'))).rejects.toThrow();

        expect(contents(files)).toEqual(state);
        files.failOpen.clear();
      }
    });
  }

  it('the damaged files are moved, never deleted: their bytes stay beside the new file', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();
    const damaged = files.get(LIVE).slice(0, 40);
    files.set(LIVE, damaged);
    files.ops.length = 0;

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    expect(files.ops.filter(([op]) => op === 'unlink')).toEqual([]);
    const [aside] = damagedCopies(files, 'txt');
    expect(aside).toMatch(/\.txt\.damaged-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/);
    expect(files.get(aside)).toBe(damaged);
    // The move happened before the new file was written.
    const ops = files.ops.map(([op, path]) => `${op} ${path}`);
    expect(ops.indexOf(`moveFile ${LIVE}`)).toBeLessThan(ops.indexOf(`writeFile ${TEMP}`));
  });

  it('a move aside that fails stops the save: the damaged file stays where it was', async () => {
    setOS('ios');
    const files = await twoAccountsWithCredentials();
    files.set(LIVE, '');
    files.step = async (op, path) => {
      if (op === 'moveFile' && path === LIVE) throw new Error('move failed');
    };

    await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();
    files.step = null;

    expect(contents(files)).toEqual({[LIVE]: ''});
  });

  for (const os of ['android', 'ios']) {
    it(`${os}: at most the 3 newest damaged copies of each name are kept`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      let now = Date.parse('2026-12-12T22:00:00.000Z');
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      for (let i = 1; i <= 5; i++) {
        now += 60000;
        files.set(LIVE, `damaged live ${i}`);
        files.set(TEMP, `damaged temp ${i}`);
        await storeAttestationDataForUser({claim: `save ${i}`}, hashOf('Daily'));
      }

      expect(damagedCopies(files, 'txt').map(path => files.get(path))).toEqual([
        'damaged live 3',
        'damaged live 4',
        'damaged live 5',
      ]);
      expect(damagedCopies(files, 'tmp').map(path => files.get(path))).toEqual([
        'damaged temp 3',
        'damaged temp 4',
        'damaged temp 5',
      ]);
      expect(JSON.parse(files.get(LIVE))).toEqual({[hashOf('Daily')]: {claim: 'save 5'}});
    });
  }
});

// Codex review of b75e8d2e / 2f27d528.
describe('Round 2 review', () => {
  const damagedCopies = (files, extension) =>
    [...files.keys()].filter(path => path.startsWith(`${extension === 'txt' ? LIVE : TEMP}.damaged-`)).sort();

  it('a password change never acts on a temporary file read while the live file seemed absent', async () => {
    const files = await twoAccountsWithCredentials();
    const live = files.get(LIVE);
    // A temporary file with the entry of Main wallet only (a save that stopped), beside the live file.
    const mainOnly = {[hashOf('Main wallet')]: JSON.parse(live)[hashOf('Main wallet')]};
    files.set(TEMP, JSON.stringify(mainOnly));
    files.hidden.add(LIVE);
    files.step = async (op, path) => {
      if (op === 'readFile' && path === TEMP) files.hidden.clear();
    };

    await expect(resetPwd(hashOf('Main wallet'), P2, P1)).rejects.toThrow();
    files.step = null;

    expect(files.get(LIVE)).toBe(live);
    expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });

  for (const os of ['android', 'ios']) {
    it(`${os}: a live file that is not UTF-8 is damaged, not unreadable: a complete temporary file wins`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      const complete = files.get(LIVE);
      files.set(TEMP, complete);
      files.undecodable.add(LIVE);

      expect(await credentialOfMain()).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
      expect(damagedCopies(files, 'txt')).toEqual([]);
    });

    it(`${os}: a live file that is not UTF-8 and no copy: empty, and its bytes are moved aside`, async () => {
      setOS(os);
      const files = await twoAccountsWithCredentials();
      files.set(LIVE, 'bytes that are not UTF-8');
      files.undecodable.add(LIVE);

      expect(await loadAttestationData()).toEqual({});
      await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

      expect(damagedCopies(files, 'txt').map(path => files.get(path))).toEqual(['bytes that are not UTF-8']);
      files.undecodable.clear();
      expect(JSON.parse(files.get(LIVE))).toEqual({[hashOf('Daily')]: {claim: 'new of Daily'}});
    });
  }

  it('a damaged temporary file whose text is "unreadable temporary file" is moved aside like any other', async () => {
    const files = await twoAccountsWithCredentials();
    files.set(LIVE, '');
    files.set(TEMP, 'unreadable temporary file');

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    expect(damagedCopies(files, 'tmp').map(path => files.get(path))).toEqual(['unreadable temporary file']);
  });

  it('a clock set back never removes the copy just moved aside; other files are never removed', async () => {
    const files = await twoAccountsWithCredentials();
    const DIR = String(RNFS.DocumentDirectoryPath);
    for (const day of ['20', '21', '22']) files.set(`${LIVE}.damaged-2026-12-${day}T10-00-00-000Z`, `future ${day}`);
    files.set(`${LIVE}.damaged-notes`, 'kept by hand');
    jest.spyOn(Date, 'now').mockImplementation(() => Date.parse('2026-12-12T22:00:00.000Z'));
    files.set(LIVE, 'damaged now');

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    const copies = damagedCopies(files, 'txt').map(path => files.get(path));
    expect(copies).toContain('damaged now');
    expect(copies).toContain('kept by hand');
    expect(copies.filter(text => text.startsWith('future'))).toHaveLength(2);
    expect(DIR.length).toBeGreaterThan(0);
  });
});

// Codex re-review of c5a3b0a0.
describe('Round 2 re-review', () => {
  for (const temp of [null, 'cut']) {
    it(`a password change never skips credentials of a live file that seemed absent for one lookup (temporary file: ${temp ?? 'none'})`, async () => {
      const files = await twoAccountsWithCredentials();
      const live = files.get(LIVE);
      if (temp) files.set(TEMP, '{"cut');
      // The live file reads as absent once (exists() agrees), then is back.
      files.hidden.add(LIVE);
      files.step = async (op, path) => {
        if (op === 'readFile' && path === TEMP) files.hidden.clear();
      };

      await expect(resetPwd(hashOf('Main wallet'), P2, P1)).rejects.toThrow();
      files.step = null;
      files.hidden.clear();

      expect(files.get(LIVE)).toBe(live);
      expect(await passwordOfAccount('Main wallet')).toBe(P1);
      expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
    });
  }
});

// Round 3: on Android a rename that is not followed by a sync of its directory can be rolled back
// by a power loss (files.powerLoss). The credential writer moves with {sync: true}.
describe('Round 3: the rename of a save survives a power loss', () => {
  it('android: an acknowledged save survives a power loss right after it', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));
    files.powerLoss();

    expect(await entryOf('Daily')).toEqual({claim: 'new of Daily'});
    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });

  it('android: a power loss right after a password change, then a restart: the new password opens the credentials', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();

    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeTruthy();
    files.powerLoss();
    // Restart: the startup recovery, then the account loads its credentials.
    await recoverPasswordMigration();

    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    expect(await passwordOfAccount('Main wallet')).toBe(P2);
    expect(await credentialOfMain(P2)).toEqual(CREDENTIAL);
    expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
  });

  it('android: a failed synced move (no copy) stops the save; the live file stays as it was', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();
    const live = files.get(LIVE);
    files.renameFails = true;
    files.ops.length = 0;

    await expect(storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'))).rejects.toThrow();

    expect(files.ops.map(([op]) => op).filter(op => op.startsWith('copy'))).toEqual([]);
    expect(files.get(LIVE)).toBe(live);
    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    files.renameFails = false;
    expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
    await storeAttestationDataForUser({claim: 'later of Daily'}, hashOf('Daily'));
    expect(await entryOf('Daily')).toEqual({claim: 'later of Daily'});
    expect(await credentialOfMain()).toEqual(CREDENTIAL);
  });

  it('android: a password change whose synced move fails changes nothing; a power loss and restart keep the old password', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();
    const live = files.get(LIVE);
    files.renameFails = true;

    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeFalsy();

    // The rollback could not write the file either (the rename still fails): the live file is the
    // old one, and the prepared journal stays for the startup recovery.
    expect(files.get(LIVE)).toBe(live);
    expect(JSON.parse(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).phase).toBe('prepared');
    files.renameFails = false;
    files.powerLoss();
    await recoverPasswordMigration();

    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
    expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
  });

  it('android: one failed synced move in a password change rolls back at once; a power loss keeps the old password', async () => {
    setOS('android');
    const files = await twoAccountsWithCredentials();
    let failures = 0;
    files.step = async op => {
      if (op === 'rename' && failures++ === 0) throw new Error('rename failed: EIO (I/O error)');
    };

    expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeFalsy();
    files.step = null;
    expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
    files.powerLoss();
    await recoverPasswordMigration();

    expect(await passwordOfAccount('Main wallet')).toBe(P1);
    expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
  });

  // The directory sync fails after the rename: the new file is live but not durable, and the save
  // rejects. Once: the rollback writes the old file back, synced. Always: the prepared journal stays.
  for (const failures of ['once', 'always']) {
    it(`android: a directory sync that fails ${failures} in a password change: after a power loss and restart the old password opens everything`, async () => {
      setOS('android');
      const files = await twoAccountsWithCredentials();
      let count = 0;
      files.step = async op => {
        if (op === 'syncDir' && (failures === 'always' || count++ === 0)) throw new Error('fsync failed: EIO (I/O error)');
      };

      expect(await resetPasswordForAllAccounts(hashOf('Main wallet'), P2, P1)).toBeFalsy();
      files.step = null;
      const journal = await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY);
      if (failures === 'once') expect(journal).toBeNull();
      else expect(JSON.parse(journal).phase).toBe('prepared');
      files.powerLoss();
      await recoverPasswordMigration();

      expect(await SecureStorage.getItem(PASSWORD_MIGRATION_STORAGE_INTERNAL_KEY)).toBeNull();
      expect(await passwordOfAccount('Main wallet')).toBe(P1);
      expect(await credentialOfMain(P1)).toEqual(CREDENTIAL);
      expect(await entryOf('Daily')).toEqual({claim: 'of Daily'});
    });
  }

  it('ios: the move takes no options (the patch is Android only)', async () => {
    setOS('ios');
    const files = await twoAccountsWithCredentials();
    files.moves.length = 0;

    await storeAttestationDataForUser({claim: 'new of Daily'}, hashOf('Daily'));

    expect(files.moves).toEqual([[TEMP, LIVE, undefined]]);
  });
});
