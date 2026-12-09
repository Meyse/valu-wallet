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

  it('iOS: runs the step on onDismiss, not before', () => {
    const {api} = mount('ios');
    const step = jest.fn();
    api.current.after(step, 320);
    jest.advanceTimersByTime(320);
    expect(step).not.toHaveBeenCalled();
    api.current.onDismiss();
    expect(step).toHaveBeenCalledTimes(1);
    api.current.onDismiss();
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: a dismiss that never reports runs the step after the fallback', () => {
    const {api, DISMISS_FALLBACK_MS} = mount('ios');
    const step = jest.fn();
    api.current.after(step);
    jest.advanceTimersByTime(DISMISS_FALLBACK_MS);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it('iOS: cancel and unmount drop the step', () => {
    const {api, root, act} = mount('ios');
    const step = jest.fn();
    api.current.after(step);
    api.current.cancel();
    api.current.onDismiss();
    api.current.after(step);
    act(() => root.unmount());
    jest.runAllTimers();
    expect(step).not.toHaveBeenCalled();
  });

  it('Android: the wait of before, or at once', () => {
    const {api} = mount('android');
    const later = jest.fn();
    const now = jest.fn();
    api.current.after(later, 320);
    api.current.after(now);
    expect(now).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    // The second step replaces the first.
    expect(later).not.toHaveBeenCalled();
  });
});
