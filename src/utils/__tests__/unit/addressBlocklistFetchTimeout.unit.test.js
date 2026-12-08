// The unlock awaits the address blocklist fetch. A server that never answers,
// or that answers without end, must end the fetch with an error, so the
// unlock goes on (the caller catches the error) instead of waiting forever.
// Jest replaces global fetch with a mock, so axios uses its Node build here:
// real sockets and axios's own timeout. On a phone the same option becomes
// the OkHttp call timeout (React Native NetworkingModule).
const net = require('net');

jest.mock('axios', () => jest.requireActual('axios/dist/node/axios.cjs'));

let servers = [];
let sockets = [];
let dripTimers = [];

jest.mock('../../constants/constants', () => {
  const actual = jest.requireActual('../../constants/constants');
  return {
    ...actual,
    get DEFAULT_ADDRESS_BLOCKLIST_WEBSERVER() {
      return `http://127.0.0.1:${global.__blocklistTestPort}/exclude.json`;
    },
    ADDRESS_BLOCKLIST_FETCH_TIMEOUT_MS: 300,
  };
});

const listen = onSocket =>
  new Promise(resolve => {
    const server = net.createServer(socket => {
      sockets.push(socket);
      socket.on('error', () => {});
      onSocket(socket);
    });
    servers.push(server);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

afterEach(async () => {
  dripTimers.forEach(clearInterval);
  sockets.forEach(socket => socket.destroy());
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  servers = [];
  sockets = [];
  dripTimers = [];
});

const fetchOutcome = async () => {
  const {
    getAddressBlocklistFromServer,
  } = require('../../api/channels/general/addressBlocklist/getAddressBlocklist');

  let waitTimer;
  const outcome = await Promise.race([
    getAddressBlocklistFromServer().then(
      () => 'resolved',
      error => `rejected: ${error && error.code}`,
    ),
    new Promise(resolve => {
      waitTimer = setTimeout(() => resolve('still waiting'), 3000);
    }),
  ]);
  clearTimeout(waitTimer);
  return outcome;
};

test('a blocklist server that never answers ends the fetch with an error', async () => {
  // Accept and hold the connection; never send a response.
  global.__blocklistTestPort = await listen(() => {});

  const outcome = await fetchOutcome();

  expect(sockets.length).toBe(1);
  // The silence limit (ECONNABORTED) and the total-time limit (ERR_CANCELED) end at the same
  // moment here; either one must end the fetch.
  expect(['rejected: ECONNABORTED', 'rejected: ERR_CANCELED']).toContain(outcome);
});

test('a blocklist server that sends a small piece again and again ends the fetch with an error', async () => {
  // Each piece arrives before the 300 ms silence limit, so only a limit on the
  // total time can end this fetch.
  global.__blocklistTestPort = await listen(socket => {
    socket.write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
    dripTimers.push(setInterval(() => socket.write('1\r\n \r\n'), 50));
  });

  const outcome = await fetchOutcome();

  expect(sockets.length).toBe(1);
  // axios reports a cancelled request with this code.
  expect(outcome).toBe('rejected: ERR_CANCELED');
});
