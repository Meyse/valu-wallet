// H02 (review 6): the JS synchronizer wrapper of react-native-verus is one object that changes its
// wallet alias. A stop of profile A that settles after profile B took the wrapper must not drop
// B's wrapper, or B's listeners leak. The wrapper code is real; the native module is mocked.
const mockListeners = [];
const mockStops = {};

jest.mock('react-native', () => ({
  NativeModules: {
    VerusLightClient: {
      stop: jest.fn(alias => new Promise(resolve => { mockStops[alias] = resolve; })),
    },
  },
  NativeEventEmitter: jest.fn().mockImplementation(() => ({
    addListener: (name, callback) => {
      const listener = {name, callback, removed: false};
      listener.remove = () => { listener.removed = true; };
      mockListeners.push(listener);
      return listener;
    },
  })),
}));

const {getSynchronizerInstance} = jest.requireActual('react-native-verus');

const emitBalance = alias =>
  mockListeners
    .filter(listener => listener.name === 'BalanceEvent' && !listener.removed)
    .forEach(listener => listener.callback({alias, saplingTotalZatoshi: '1'}));
const subscribe = (synchronizer, onBalanceChanged) =>
  synchronizer.subscribe({
    onBalanceChanged,
    onStatusChanged: () => {},
    onTransactionsChanged: () => {},
    onUpdate: () => {},
  });

it("a late stop of profile A keeps profile B's wrapper: one balance callback per event, B's stop removes them", async () => {
  const onBalanceA = jest.fn();
  const onBalanceB = jest.fn();

  subscribe(getSynchronizerInstance('account-a', 'VRSC'), onBalanceA);
  // Lock or switch: A's stop does not settle in time; B opens on the same wrapper.
  const stopA = getSynchronizerInstance('account-a', 'VRSC').stop();
  subscribe(getSynchronizerInstance('account-b', 'VRSC'), onBalanceB);

  mockStops['account-a']('STOPPED');
  await stopA;

  emitBalance('account-b');
  expect(onBalanceB).toHaveBeenCalledTimes(1);

  // B closes and opens again (a lock and an unlock of B).
  const stopB = getSynchronizerInstance('account-b', 'VRSC').stop();
  mockStops['account-b']('STOPPED');
  await stopB;
  emitBalance('account-b');
  expect(onBalanceB).toHaveBeenCalledTimes(1);

  subscribe(getSynchronizerInstance('account-b', 'VRSC'), onBalanceB);
  emitBalance('account-b');
  expect(onBalanceB).toHaveBeenCalledTimes(2);
  expect(onBalanceA).not.toHaveBeenCalled();
});
