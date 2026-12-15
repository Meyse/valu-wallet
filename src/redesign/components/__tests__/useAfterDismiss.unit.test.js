// Backup review 2026-12-09: the next sheet (or the navigation to the backup card) runs only once
// the sheet that closes is gone. iOS: from its onDismiss, with a fallback. Android: after the wait.
// What iOS does with two Modals at once can only be seen on a device.
/* eslint-disable global-require */
// Each test loads the modules again: IS_IOS is read when the module loads.
function mount(os) {
  jest.resetModules();
  const React = require('react');
  const {act, create} = require('react-test-renderer');
  require('react-native').Platform.OS = os;
  const {useAfterDismiss} = require('../useAfterDismiss');
  const {DISMISS_FALLBACK_MS} = require('../../accounts/modalHandover');
  const api = {current: null};
  function Probe() {
    api.current = useAfterDismiss();
    return null;
  }
  let root;
  act(() => {
    root = create(<Probe />);
  });
  return {api, root, act, DISMISS_FALLBACK_MS};
}

describe('useAfterDismiss', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('iOS: runs the step on the dismiss of its sheet, not before', () => {
    const {api} = mount('ios');
    const step = jest.fn();
    api.current.after('a', step, 320);
    jest.advanceTimersByTime(320);
    expect(step).not.toHaveBeenCalled();
    api.current.dismissed('a');
    expect(step).toHaveBeenCalledTimes(1);
    api.current.dismissed('a');
    jest.runAllTimers();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: the dismiss of another sheet does not run the step', () => {
    const {api} = mount('ios');
    const step = jest.fn();
    api.current.after('b', step);
    api.current.dismissed('a');
    expect(step).not.toHaveBeenCalled();
    api.current.dismissed('b');
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: a dismiss that never reports runs the step after the fallback', () => {
    const {api, DISMISS_FALLBACK_MS} = mount('ios');
    const step = jest.fn();
    api.current.after('a', step);
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS - 1);
    expect(step).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: a late dismiss after the fallback does not run the step of the next close', () => {
    const {api, DISMISS_FALLBACK_MS} = mount('ios');
    const openB = jest.fn();
    const afterB = jest.fn();
    // A closes; its fallback opens B.
    api.current.after('a', openB);
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS);
    expect(openB).toHaveBeenCalledTimes(1);
    // B closes at once, then A's late dismiss comes.
    api.current.after('b', afterB);
    api.current.dismissed('a');
    expect(afterB).not.toHaveBeenCalled();
    api.current.dismissed('b');
    expect(afterB).toHaveBeenCalledTimes(1);
  });

  it('iOS: a late dismiss of the same sheet does not run its next step early', () => {
    const {api, DISMISS_FALLBACK_MS} = mount('ios');
    const first = jest.fn();
    const second = jest.fn();
    api.current.after('a', first);
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS);
    expect(first).toHaveBeenCalledTimes(1);
    // A opened again and closes again; the late dismiss of the first close comes now.
    api.current.after('a', second);
    api.current.dismissed('a');
    expect(second).not.toHaveBeenCalled();
    api.current.dismissed('a');
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('iOS: the fallback of a replaced request does not run the new step', () => {
    const {api, DISMISS_FALLBACK_MS} = mount('ios');
    const old = jest.fn();
    const step = jest.fn();
    api.current.after('a', old);
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS - 10);
    api.current.after('b', step);
    jest.advanceTimersByTime(10);
    expect(old).not.toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS - 10);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: cancel and unmount drop the step', () => {
    const {api, root, act} = mount('ios');
    const step = jest.fn();
    api.current.after('a', step);
    api.current.cancel();
    api.current.dismissed('a');
    api.current.after('a', step);
    act(() => root.unmount());
    api.current.dismissed('a');
    jest.runAllTimers();
    expect(step).not.toHaveBeenCalled();
  });

  it('Android: runs the step after the wait, not before', () => {
    const {api} = mount('android');
    const step = jest.fn();
    api.current.after('a', step, 320);
    jest.advanceTimersByTime(319);
    expect(step).toHaveBeenCalledTimes(0);
    jest.advanceTimersByTime(1);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('Android: no wait runs at once, and a new step replaces the one that waits', () => {
    const {api} = mount('android');
    const later = jest.fn();
    const now = jest.fn();
    api.current.after('a', later, 320);
    api.current.after('b', now);
    expect(now).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    expect(later).not.toHaveBeenCalled();
  });

  // Identity check review (2026-12-15): the Sumsub screens must not open while the Home sheet still
  // slides out on Android either.
  it('Android, AFTER_DISMISS: runs the step on the dismiss of its sheet, not before', () => {
    const {api} = mount('android');
    const {AFTER_DISMISS} = require('../useAfterDismiss');
    const step = jest.fn();
    api.current.after('a', step, AFTER_DISMISS);
    expect(step).not.toHaveBeenCalled();
    api.current.dismissed('b');
    expect(step).not.toHaveBeenCalled();
    api.current.dismissed('a');
    expect(step).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('Android, AFTER_DISMISS: a dismiss that never reports runs the step after the fallback', () => {
    const {api} = mount('android');
    const {AFTER_DISMISS, ANDROID_DISMISS_FALLBACK_MS} = require('../useAfterDismiss');
    const step = jest.fn();
    api.current.after('a', step, AFTER_DISMISS);
    jest.advanceTimersByTime(ANDROID_DISMISS_FALLBACK_MS - 1);
    expect(step).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(step).toHaveBeenCalledTimes(1);
  });
});

