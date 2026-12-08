// QA 2026-12-08, D2: the switch closed "Select account" and opened "Opening" (then the password
// sheet) in one step. iOS drops a Modal presented while another one is leaving; the app then
// ignored every tap. The hand-over shows one Modal at a time: the next only after the one before
// reported its dismiss. What iOS does with two Modals at once can only be seen on a device.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {DISMISS_FALLBACK_MS, INITIAL_HANDOVER, handover, isIdle, isShown, useModalHandover} from '../modalHandover';

const run = (events, state = INITIAL_HANDOVER) => events.reduce(handover, state);
const want = key => ({type: 'want', key});
const dismissed = key => ({type: 'dismissed', key});

describe('handover (reducer)', () => {
  it('shows the first wanted Modal at once', () => {
    const s = run([want('select')]);
    expect(isShown(s, 'select')).toBe(true);
  });

  it('select -> opening: select leaves first, opening shows only after its dismiss', () => {
    let s = run([want('select'), want('opening')]);
    expect(isShown(s, 'select')).toBe(false);
    expect(isShown(s, 'opening')).toBe(false);
    s = handover(s, dismissed('select'));
    expect(isShown(s, 'opening')).toBe(true);
  });

  it('opening -> password -> opening (another password): each waits for the one before', () => {
    let s = run([want('select'), want('opening'), dismissed('select'), want('password')]);
    expect(isShown(s, 'password')).toBe(false);
    s = handover(s, dismissed('opening'));
    expect(isShown(s, 'password')).toBe(true);
    s = handover(s, want('opening'));
    expect(isShown(s, 'opening')).toBe(false);
    s = handover(s, dismissed('password'));
    expect(isShown(s, 'opening')).toBe(true);
  });

  it('a want that changes while a Modal leaves: only the last one shows', () => {
    let s = run([want('opening'), want(null), want('already')]);
    expect(s.closing).toBe(true);
    s = handover(s, dismissed('opening'));
    expect(isShown(s, 'already')).toBe(true);
  });

  it('a dismiss of another Modal, or of one that is not leaving, changes nothing', () => {
    const s = run([want('remove')]);
    expect(handover(s, dismissed('remove'))).toBe(s);
    const leaving = handover(s, want('opening'));
    expect(handover(leaving, dismissed('select'))).toBe(leaving);
  });

  it('closing all: idle after the dismiss', () => {
    let s = run([want('add'), want(null)]);
    expect(isIdle(s)).toBe(false);
    s = handover(s, dismissed('add'));
    expect(isIdle(s)).toBe(true);
  });
});

describe('useModalHandover (rendered)', () => {
  const KEYS = ['select', 'opening', 'password', 'add'];
  const mount = () => {
    const api = {current: null};
    const commits = [];
    function Probe({wanted}) {
      const h = useModalHandover(wanted);
      api.current = h;
      commits.push(KEYS.filter(k => h.visible(k)));
      return null;
    }
    let renderer;
    act(() => {
      renderer = create(<Probe wanted={null} />);
    });
    return {
      api,
      commits,
      set: wanted => act(() => renderer.update(<Probe wanted={wanted} />)),
      unmount: () => act(() => renderer.unmount()),
    };
  };

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('never shows two Modals in one render, and hides the old one in the render that changes', () => {
    const m = mount();
    m.set('select');
    expect(m.commits[m.commits.length - 1]).toEqual(['select']);
    m.set('opening');
    // Same render: select is hidden, opening waits.
    expect(m.commits[m.commits.length - 1]).toEqual([]);
    act(() => m.api.current.onDismiss('select'));
    expect(m.commits[m.commits.length - 1]).toEqual(['opening']);
    m.set('password');
    expect(m.commits[m.commits.length - 1]).toEqual([]);
    act(() => m.api.current.onDismiss('opening'));
    expect(m.commits[m.commits.length - 1]).toEqual(['password']);
    expect(m.commits.every(visible => visible.length <= 1)).toBe(true);
    m.unmount();
  });

  it('moves on after the fallback when no dismiss comes', () => {
    const m = mount();
    m.set('select');
    m.set('opening');
    expect(m.api.current.visible('opening')).toBe(false);
    act(() => jest.advanceTimersByTime(DISMISS_FALLBACK_MS));
    expect(m.api.current.visible('opening')).toBe(true);
    m.unmount();
  });

  it('afterIdle: the navigation of Add account runs once the sheet is gone', () => {
    const m = mount();
    m.set('add');
    const go = jest.fn();
    act(() => m.api.current.afterIdle(go));
    expect(go).not.toHaveBeenCalled();
    m.set(null);
    expect(go).not.toHaveBeenCalled();
    act(() => m.api.current.onDismiss('add'));
    expect(go).toHaveBeenCalledTimes(1);
    m.unmount();
  });

  it('afterIdle with no Modal shown runs at once', () => {
    const m = mount();
    const go = jest.fn();
    act(() => m.api.current.afterIdle(go));
    expect(go).toHaveBeenCalledTimes(1);
    m.unmount();
  });
});
