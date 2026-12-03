// The unlock awaits the address blocklist fetch. A server that accepts the
// connection and never answers must end the fetch with an error, so the
// unlock goes on (the caller catches the error) instead of waiting forever.
// Jest replaces global fetch with a mock, so axios uses its Node build here:
// real sockets and axios's own timeout. On a phone the same option becomes
// the OkHttp call timeout (React Native NetworkingModule).
const net = require('net');

jest.mock('axios', () => jest.requireActual('axios/dist/node/axios.cjs'));

let server;
let sockets = [];
let port;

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

beforeAll(async () => {
  server = net.createServer(socket => {
    // Accept and hold the connection; never send a response.
    sockets.push(socket);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  global.__blocklistTestPort = port;
});

afterAll(async () => {
  sockets.forEach(socket => socket.destroy());
  await new Promise(resolve => server.close(resolve));
});

test('a blocklist server that never answers ends the fetch with an error', async () => {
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

  expect(sockets.length).toBe(1);
  // axios reports its own timeout with this code.
  expect(outcome).toBe('rejected: ECONNABORTED');
});
