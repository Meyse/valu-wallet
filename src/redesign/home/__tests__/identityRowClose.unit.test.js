// The close of a Home row (home/IdentityRow.js): a control of its own after the row; the row fades,
// then folds up (the rows below move up). Reduce Motion: a plain fade, no fold (accessibility rule 11).
import React from 'react';
import {Animated} from 'react-native';
import {act, create} from 'react-test-renderer';

let mockReduce = false;
jest.mock('../../components/stackMotion', () => ({useReduceMotion: () => mockReduce}));
jest.mock('../../credentials/PassFan', () => () => null);

const IdentityRow = require('../IdentityRow').default;
const {CLOSE_FADE_MS, CLOSE_FOLD_MS} = require('../IdentityRow');

const READY = {state: 'ready', title: 'Your Valu ID is ready', line: 'bob.valuid@', fqn: 'bob.valuid@', close: 'dismiss'};
const MAKING = {state: 'registering', title: 'Making your Valu ID', line: 'Usually about 5 minutes.', fqn: 'bob.valuid@'};

const render = props => {
  let r;
  act(() => {
    r = create(<IdentityRow onPress={() => {}} testID="row" {...props} />);
  });
  return r;
};
const closeOf = r => r.root.findAll(n => n.props.testID === 'row-close' && typeof n.props.onPress === 'function')[0];

describe('IdentityRow close', () => {
  let timing;
  beforeEach(() => {
    mockReduce = false;
    timing = jest.spyOn(Animated, 'timing');
  });
  afterEach(() => timing.mockRestore());

  it('a row with close and onClose: the button, named for what it closes; no chevron', () => {
    const r = render({row: READY, onClose: () => {}});
    const close = closeOf(r);
    expect(close.props.accessibilityRole).toBe('button');
    expect(close.props.accessibilityLabel).toBe('Dismiss, Your Valu ID is ready');
    // The row itself stays one element that opens the sheet.
    const row = r.root.find(n => n.props.testID === 'row' && n.props.accessibilityRole === 'button');
    expect(row.props.accessibilityHint).toBe('Opens details');
  });

  it('no close on a row without it, or while busy', () => {
    expect(closeOf(render({row: MAKING, onClose: () => {}}))).toBeUndefined();
    expect(closeOf(render({row: READY}))).toBeUndefined();
    expect(closeOf(render({row: READY, onClose: () => {}, busy: true}))).toBeUndefined();
  });

  it('fade then fold, then onClose once; the row does not open meanwhile', async () => {
    const onClose = jest.fn();
    const onPress = jest.fn();
    const r = render({row: READY, onClose, onPress});
    await act(async () => closeOf(r).props.onPress());
    expect(timing.mock.calls.map(c => c[1].duration)).toEqual([CLOSE_FADE_MS, CLOSE_FOLD_MS]);
    const row = r.root.find(n => n.props.testID === 'row' && n.props.accessibilityRole === 'button');
    expect(row.props.onPress).toBeUndefined();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, CLOSE_FADE_MS + CLOSE_FOLD_MS + 200));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Reduce Motion: a plain fade, no fold', async () => {
    mockReduce = true;
    const onClose = jest.fn();
    const r = render({row: READY, onClose});
    await act(async () => closeOf(r).props.onPress());
    expect(timing.mock.calls.map(c => c[1].duration)).toEqual([CLOSE_FADE_MS]);
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, CLOSE_FADE_MS + 200));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
