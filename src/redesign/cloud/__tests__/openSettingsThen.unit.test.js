import {AppState, Linking} from 'react-native';
import {openSettingsThen} from '../openSettingsThen';

// The app state listener is the system boundary: the test plays the states iOS sends.
let listeners = [];
beforeEach(() => {
  listeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, fn) => {
    listeners.push(fn);
    return {remove: () => (listeners = listeners.filter(l => l !== fn))};
  });
});
afterEach(() => jest.restoreAllMocks());

const emit = state => listeners.slice().forEach(fn => fn(state));
const flush = () => new Promise(resolve => setImmediate(resolve));

test('the next sheet waits until the app is back from Settings', async () => {
  jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  const then = jest.fn();
  openSettingsThen(then);
  await flush();
  emit('inactive');
  emit('background');
  expect(then).not.toHaveBeenCalled();
  emit('active');
  expect(then).toHaveBeenCalledTimes(1);
  emit('background');
  emit('active');
  expect(then).toHaveBeenCalledTimes(1);
});

test('the next sheet shows at once when Settings does not open', async () => {
  jest.spyOn(Linking, 'openSettings').mockRejectedValue(new Error('no settings'));
  const then = jest.fn();
  openSettingsThen(then);
  await flush();
  expect(then).toHaveBeenCalledTimes(1);
  emit('active');
  expect(then).toHaveBeenCalledTimes(1);
});
