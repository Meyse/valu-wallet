// The Google Drive store with the real react-native-cloud-storage client. Mocked only at the
// boundary: the ValuDriveAuth native module and fetch (a small in-memory Drive app data folder).
import {NativeModules} from 'react-native';

jest.mock('react-native-randombytes', () => ({
  randomBytes: (length, cb) => cb(null, require('crypto').randomBytes(length)),
}));

const BACKUP = 'valu-backup-0123456789abcdef0123456789abcdef.json';

// ValuDriveAuth. second: what the module does with a call while one is open.
//   'refuse'  the module of f62738b0: rejects it with UNAVAILABLE "A request is already open"
//   'replace' the module now: the new call replaces the old one, which is rejected
function fakeAuth({second}) {
  const requests = [];
  let open = null;
  const fail = code => Object.assign(new Error(code), {code});
  const auth = {
    isAvailable: jest.fn(async () => true),
    getToken: jest.fn(() => {
      if (open && second === 'refuse') return Promise.reject(fail('UNAVAILABLE'));
      if (open) open.reject(fail('UNAVAILABLE'));
      const request = {};
      const promise = new Promise((resolve, reject) => {
        request.resolve = v => {
          if (open === request) open = null;
          resolve(v);
        };
        request.reject = e => {
          if (open === request) open = null;
          reject(e);
        };
      });
      open = request;
      requests.push(request);
      return promise;
    }),
  };
  return {
    auth,
    answer: token => open.resolve(token),
    refuse: code => open.reject(fail(code)),
  };
}

// The app data folder: name -> text. Every request must carry `Bearer <token>`.
function fakeDrive(files = {}) {
  const byId = new Map(Object.entries(files).map(([name, text], i) => [`id${i}`, {name, text}]));
  const seen = [];
  let status = null;
  const reply = (code, body) => ({
    ok: code < 300,
    status: code,
    headers: {get: () => null},
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => body,
  });
  global.fetch = jest.fn(async (url, options = {}) => {
    seen.push(options.headers?.Authorization);
    if (status) {
      const code = status;
      status = null;
      return reply(code, {error: {message: 'no'}});
    }
    const u = new URL(url);
    const id = u.pathname.split('/files/')[1];
    if (!id && (options.method ?? 'GET') === 'GET') {
      const name = /name = '([^']+)'/.exec(u.searchParams.get('q') ?? '')?.[1];
      const list = [...byId].filter(([, f]) => !name || f.name === name);
      return reply(200, {files: list.map(([fid, f]) => ({id: fid, name: f.name, mimeType: 'text/plain', parents: ['appDataFolder']}))});
    }
    if (id && u.searchParams.get('alt') === 'media') return reply(200, byId.get(id).text);
    if (!id && options.method === 'POST') {
      const fid = `id${byId.size}`;
      const name = /"name":"([^"]+)"/.exec(options.body)[1];
      byId.set(fid, {name, text: options.body.split('\r\n\r\n')[2].split('\r\n--')[0]});
      return reply(200, {id: fid});
    }
    if (id && options.method === 'PATCH') {
      byId.get(id).text = options.body;
      return reply(200, {id});
    }
    return reply(400, {error: {message: 'unexpected'}});
  });
  return {seen, failNext: code => (status = code)};
}

// A fresh app: the module state (the one token request) starts empty.
function load(auth) {
  NativeModules.ValuDriveAuth = auth;
  let mods;
  jest.isolateModules(() => {
    mods = {
      ...require('../../cloudBackup/stores/libraryStore'),
      ...require('../../cloudBackup/cloudBackup'),
      ...require('../../cloudBackup/cloudErrors'),
      ...require('../../../redesign/cloud/useCloudStore'),
    };
  });
  return mods;
}

const flush = () => new Promise(resolve => setImmediate(resolve));

afterEach(() => {
  jest.useRealTimers();
  delete NativeModules.ValuDriveAuth;
  delete global.fetch;
});

describe('Google Drive store: one token request at a time', () => {
  it('the first request of a flow waits for the open account screen, and later requests reuse the token', async () => {
    const google = fakeAuth({second: 'refuse'});
    const drive = fakeDrive({[BACKUP]: 'sealed'});
    const {driveStore} = load(google.auth);
    const store = driveStore();

    const listed = store.list();
    await flush();
    // The account screen is open: one request, not one per caller.
    expect(google.auth.getToken).toHaveBeenCalledTimes(1);
    google.answer('token-1');
    await expect(listed).resolves.toEqual([BACKUP]);

    await store.write(BACKUP, 'sealed again');
    await expect(store.read(BACKUP)).resolves.toBe('sealed again');
    // A second flow (a new store object) in the same app session reuses it too.
    await expect(driveStore().list()).resolves.toEqual([BACKUP]);
    expect(google.auth.getToken).toHaveBeenCalledTimes(1);
    expect(new Set(drive.seen)).toEqual(new Set(['Bearer token-1']));
  });

  it('a refusal reaches every caller, and the next try opens a new request', async () => {
    const google = fakeAuth({second: 'refuse'});
    fakeDrive({[BACKUP]: 'sealed'});
    const {driveStore} = load(google.auth);
    const store = driveStore();

    const listed = store.list();
    const written = store.write(BACKUP, 'new');
    await flush();
    google.refuse('UNAVAILABLE');
    await expect(listed).rejects.toMatchObject({code: 'CLOUD_UNREACHABLE'});
    await expect(written).rejects.toMatchObject({code: 'CLOUD_UNREACHABLE'});
    expect(google.auth.getToken).toHaveBeenCalledTimes(1);

    const again = store.list();
    await flush();
    expect(google.auth.getToken).toHaveBeenCalledTimes(2);
    google.answer('token-2');
    await expect(again).resolves.toEqual([BACKUP]);
  });

  it('a token request that never ends fails the attempt within the time limit, and the retry asks again', async () => {
    jest.useFakeTimers({doNotFake: ['setImmediate']});
    const google = fakeAuth({second: 'replace'});
    fakeDrive({[BACKUP]: 'sealed'});
    const {driveStore} = load(google.auth);
    const store = driveStore();

    const first = store.write(BACKUP, 'new');
    const outcome = first.then(() => 'saved', e => e.code);
    await flush();
    await jest.advanceTimersByTimeAsync(120000);
    await expect(outcome).resolves.toBe('CLOUD_UNREACHABLE');

    const retry = store.write(BACKUP, 'new');
    await flush();
    expect(google.auth.getToken).toHaveBeenCalledTimes(2);
    google.answer('token-3');
    await expect(retry).resolves.toBeUndefined();
  });

  it('a token Drive no longer takes (401) is dropped: the next try asks Google again', async () => {
    const google = fakeAuth({second: 'refuse'});
    const drive = fakeDrive({[BACKUP]: 'sealed'});
    const {driveStore} = load(google.auth);
    const store = driveStore();

    const first = store.list();
    await flush();
    google.answer('old');
    await first;
    drive.failNext(401);
    await expect(store.list()).rejects.toMatchObject({code: 'CLOUD_UNREACHABLE'});

    const again = store.list();
    await flush();
    expect(google.auth.getToken).toHaveBeenCalledTimes(2);
    google.answer('new');
    await expect(again).resolves.toEqual([BACKUP]);
  });
});

describe('restore errors from Google Drive', () => {
  const restoreKind = async ({files, google: act, driveFails}) => {
    const google = fakeAuth({second: 'refuse'});
    const drive = fakeDrive(files);
    if (driveFails) drive.failNext(driveFails);
    const {driveStore, findLatestCloudBackup, cloudErrorKind} = load(google.auth);
    const found = findLatestCloudBackup(driveStore()).catch(e => e);
    await flush();
    act(google);
    return cloudErrorKind(await found);
  };

  it('a closed account screen is a cancel; only a Drive that answered with no backup is "no backup"', async () => {
    await expect(restoreKind({files: {}, google: g => g.refuse('CANCELLED')})).resolves.toBe('cancelled');
    await expect(restoreKind({files: {}, google: g => g.refuse('UNAVAILABLE')})).resolves.toBe('unreachable');
    await expect(restoreKind({files: {}, google: g => g.answer('t')})).resolves.toBe('no-backup');
    // A list that failed (HTTP 404 reads as "file not found" in the library) gave no answer.
    await expect(restoreKind({files: {}, google: g => g.answer('t'), driveFails: 404})).resolves.toBe('unreachable');
  });

  it('the "not reached" sheet does not say the backup was not found', () => {
    const {cloudCopy} = load(fakeAuth({second: 'refuse'}).auth);
    for (const kind of ['gdrive', 'icloud']) {
      const copy = cloudCopy(kind);
      expect(copy.unreachableTitle).not.toMatch(/not found/i);
      expect(copy.unreachableBody).toMatch(/could not reach/);
    }
  });
});
