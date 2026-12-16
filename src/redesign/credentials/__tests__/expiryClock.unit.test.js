// useExpiryClock: an open sheet or tab sees a card expire at its expiry time, and again when the app
// comes to the front (timers can run late in the background).
import React from 'react';
import {AppState} from 'react-native';
import {act, create} from 'react-test-renderer';
import {useExpiryClock} from '../useExpiryClock';

let seen;
function Probe({times}) {
  seen = useExpiryClock(times).getTime();
  return null;
}

describe('useExpiryClock', () => {
  let appListener;
  beforeEach(() => {
    jest.useFakeTimers({now: new Date('2026-12-15T12:00:00Z')});
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, cb) => {
      appListener = cb;
      return {remove: jest.fn()};
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('moves on just past the next expiry', () => {
    const start = Date.now();
    const expiry = start + 60000;
    let tree;
    act(() => {
      tree = create(<Probe times={[expiry, undefined, start - 1]} />);
    });
    expect(seen).toBe(start);
    act(() => jest.advanceTimersByTime(59999));
    expect(seen).toBe(start);
    act(() => jest.advanceTimersByTime(2));
    expect(seen).toBeGreaterThan(expiry);
    act(() => tree.unmount());
  });

  it('moves on when the app comes to the front', () => {
    let tree;
    act(() => {
      tree = create(<Probe times={[]} />);
    });
    const start = seen;
    jest.setSystemTime(start + 3600000);
    act(() => appListener('active'));
    expect(seen).toBe(start + 3600000);
    act(() => tree.unmount());
  });
});
