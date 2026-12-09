// Backup review 2026-12-09: the first sheet of the backup flow opens only after the card's opening
// transitionEnd (closing false). No frame count and no timer opens it before that.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {useCardEntered} from '../useCardEntered';

function fakeNavigation() {
  const listeners = new Map();
  return {
    addListener: jest.fn((type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    }),
    emit: (type, data) => listeners.get(type)?.forEach(fn => fn({data})),
    count: type => listeners.get(type)?.size ?? 0,
  };
}

function mount(navigation) {
  const seen = {current: null};
  function Probe() {
    seen.current = useCardEntered(navigation);
    return null;
  }
  let root;
  act(() => {
    root = create(<Probe />);
  });
  return {seen, root};
}

describe('useCardEntered', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stays false through frames and timers until the opening transitionEnd', () => {
    const navigation = fakeNavigation();
    const {seen} = mount(navigation);
    act(() => {
      navigation.emit('transitionStart', {closing: false});
      jest.advanceTimersByTime(5000);
    });
    expect(seen.current).toBe(false);
    act(() => navigation.emit('transitionEnd', {closing: true}));
    expect(seen.current).toBe(false);
    act(() => navigation.emit('transitionEnd', {closing: false}));
    expect(seen.current).toBe(true);
  });

  it('a card without animation: transitionEnd with no transitionStart still opens it', () => {
    const navigation = fakeNavigation();
    const {seen} = mount(navigation);
    act(() => navigation.emit('transitionEnd', {closing: false}));
    expect(seen.current).toBe(true);
  });

  it('removes its listener on unmount', () => {
    const navigation = fakeNavigation();
    const {root} = mount(navigation);
    expect(navigation.count('transitionEnd')).toBe(1);
    act(() => root.unmount());
    expect(navigation.count('transitionEnd')).toBe(0);
  });
});
