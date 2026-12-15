// The "Fan out" entry motion of the intro (passFanMotion.js). Device rounds 2026-12-15: the fan was
// already open in the first visible frame, because the motion ran while the screen was still in its
// transition in. Now: the first frame is the stack (motion on) or the fan (Reduce Motion), and the
// fan opens only after the card's opening transitionEnd.
import React from 'react';
import {act, create} from 'react-test-renderer';

// Reanimated at its boundary: an animation is a marker {animating: to} in the shared value; a style
// reads the values when it is read (as on the UI thread).
const mockSpring = jest.fn();
const mockCancel = jest.fn();
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    cancelAnimation: (...a) => mockCancel(...a),
    useSharedValue: v => require('react').useRef({value: v}).current,
    useAnimatedStyle: fn => new Proxy({}, {get: (_, key) => fn()[key]}),
    withSpring: (to, config) => {
      mockSpring(to, config);
      return {animating: to};
    },
    withDelay: (ms, animation) => ({...animation, delay: ms}),
  };
});
let mockReduce = false;
jest.mock('../../components/stackMotion', () => ({useReduceMotion: () => mockReduce}));

import {PASS_FAN_MOTION, usePassFanMotion} from '../passFanMotion';
import {FAN_ART, FAN_CARDS} from '../PassFan';

const KINDS = ['left', 'right', 'humanPass'];
const WIDTH = 300;

function fakeNavigation() {
  const listeners = new Map();
  return {
    addListener: jest.fn((type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    }),
    emit: (type, data) => listeners.get(type)?.forEach(fn => fn({data})),
  };
}

// A plain copy of each card's style, taken during the render (the frame React draws).
const snapshot = motion =>
  Object.fromEntries(KINDS.map(kind => [kind, JSON.parse(JSON.stringify({transform: motion.cardStyle(kind).transform}))]));

let frames;
let latest;
let tree;
function Probe({navigation}) {
  latest = usePassFanMotion({width: WIDTH, navigation});
  frames.push(snapshot(latest));
  return null;
}
const mount = navigation =>
  act(() => {
    tree = create(<Probe navigation={navigation} />);
  });

// The card centres in px: the back cards' offset to the HumanPass in the stack.
const k = WIDTH / FAN_ART.width;
const offset = kind => ({
  x: (FAN_CARDS.humanPass.x - FAN_CARDS[kind].x) * k,
  y: (FAN_CARDS.humanPass.y - FAN_CARDS[kind].y) * k,
});
const expectStack = frame => {
  ['left', 'right'].forEach(kind => {
    const [x, y, turn] = frame[kind].transform;
    expect(x.translateX).toBeCloseTo(offset(kind).x);
    expect(y.translateY).toBeCloseTo(offset(kind).y);
    expect(turn.rotate).toBe('0deg');
  });
  expect(frame.humanPass.transform[0].scale).toBeCloseTo(PASS_FAN_MOTION.from.humanPassScale);
};
const expectFan = frame => {
  ['left', 'right'].forEach(kind => {
    const [x, y, turn] = frame[kind].transform;
    expect(x.translateX).toBeCloseTo(0);
    expect(y.translateY).toBeCloseTo(0);
    expect(turn.rotate).toBe(`${FAN_CARDS[kind].rotate}deg`);
  });
  expect(frame.humanPass.transform[0].scale).toBeCloseTo(1);
};

beforeEach(() => {
  jest.clearAllMocks();
  frames = [];
  mockReduce = false;
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
});

describe('pass fan motion ("Fan out")', () => {
  it('motion on: the first frame is one stack (back cards on the HumanPass, not turned), with no opacity of its own', () => {
    mount(fakeNavigation());
    expectStack(frames[0]);
    KINDS.forEach(kind => expect(latest.cardStyle(kind).opacity).toBeUndefined());
  });

  it('Reduce Motion on: the first frame is the fan, and nothing moves', () => {
    mockReduce = true;
    const navigation = fakeNavigation();
    mount(navigation);
    expectFan(frames[0]);
    act(() => navigation.emit('transitionEnd', {closing: false}));
    expect(mockSpring).not.toHaveBeenCalled();
    expectFan(snapshot(latest));
  });

  it('waits for the end of the screen transition in, then opens once with the spring and the delays', () => {
    const navigation = fakeNavigation();
    mount(navigation);
    // The screen is still in its transition in: the stack stays.
    expect(mockSpring).not.toHaveBeenCalled();
    act(() => navigation.emit('transitionEnd', {closing: true}));
    expect(mockSpring).not.toHaveBeenCalled();
    expectStack(snapshot(latest));

    act(() => navigation.emit('transitionEnd', {closing: false}));
    expect(mockSpring).toHaveBeenCalledTimes(3);
    mockSpring.mock.calls.forEach(([to, config]) => {
      expect(to).toBe(1);
      expect(config).toEqual({damping: 15, stiffness: 190, mass: 1});
    });
    expect(PASS_FAN_MOTION.delay).toEqual({humanPass: 0, left: 80, right: 120});

    // Once: a later transitionEnd does not play it again.
    mockSpring.mockClear();
    act(() => navigation.emit('transitionEnd', {closing: false}));
    expect(mockSpring).not.toHaveBeenCalled();
  });

  it('without a navigation (outside a stack) it opens at once', () => {
    mount(undefined);
    expectStack(frames[0]);
    expect(mockSpring).toHaveBeenCalledTimes(3);
  });
});
