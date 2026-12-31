// Android: a sheet in the middle of an action (Sign, Send) stays until the action ends, and the
// result always shows (DESIGN.md, Sheet and alert; Platform: Android > Sheet). The flow is the one of
// Share Request: a confirm sheet whose Sign button locks it while the response is signed, then a
// result sheet. Both hold an action (`holdsAction`), so on Android they are drawn by the app
// (components/drawnSheet.js: an RN Modal), not system sheets.
// The parts at the system boundary are mocked: the Modal (React Native's jest mock: Back is its
// onRequestClose), Reanimated (no animation), and the pan gesture (the test calls its onUpdate and
// onEnd as the gesture handler would). What a real finger does can only be seen on a device.
/* eslint-disable global-require */
let mockNavigationArea = 0;
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: mockNavigationArea, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, {testID: 'sheet-stack'}, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const {View} = require('react-native');
  const anim = {duration: () => anim};
  return {
    __esModule: true,
    default: {View},
    FadeIn: anim,
    FadeOut: anim,
    SlideInDown: anim,
    SlideOutDown: anim,
    runOnJS: fn => fn,
    useSharedValue: value => React.useRef({value}).current,
    // Read when the test looks: the card's offset after the gesture handler moved it.
    useAnimatedStyle: fn => ({
      get transform() {
        return fn().transform;
      },
    }),
    withSpring: v => v,
    withTiming: v => v,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const {View} = require('react-native');
  const Pan = () => {
    const g = {handlers: {}};
    g.activeOffsetY = () => g;
    g.failOffsetX = () => g;
    g.onTouchesDown = fn => {
      g.handlers.touchesDown = fn;
      return g;
    };
    g.onUpdate = fn => {
      g.handlers.update = fn;
      return g;
    };
    g.onEnd = fn => {
      g.handlers.end = fn;
      return g;
    };
    return g;
  };
  return {
    Gesture: {Pan},
    GestureDetector: ({gesture, children}) => React.createElement(View, {testID: 'sheet-pan', gesture}, children),
    GestureHandlerRootView: View,
  };
});
// Android Back with no Modal open goes to the BackHandler handlers; the last one added gets it first.
const mockBack = [];
jest.mock('react-native/Libraries/Utilities/BackHandler', () => {
  const BackHandler = {
    addEventListener: (name, fn) => {
      mockBack.push(fn);
      return {remove: () => mockBack.splice(mockBack.indexOf(fn), 1)};
    },
    exitApp: () => {},
  };
  return {__esModule: true, default: BackHandler};
});

// Each test loads the modules again: the platform is read when the module loads.
function load(os) {
  jest.resetModules();
  mockBack.length = 0;
  require('react-native').Platform.OS = os;
  Object.defineProperty(require('react-native').Platform, 'Version', {value: 35, configurable: true}); // Android 15: system sheet (sheetKind.js)
  return {
    React: require('react'),
    renderer: require('react-test-renderer'),
    Sheet: require('../Sheet').default,
    NavigationContext: require('@react-navigation/native').NavigationContext,
  };
}

// The open drawn sheets (Modal windows), bottom to top.
const modals = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.onRequestClose === 'function' && n.props.visible);
const sheetOf = (tree, testID) => modals(tree).find(m => m.findAll(n => n.props.testID === testID).length > 0);
const systemSheets = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('screen-valu-sheet'));
// Back goes to the top Modal window; with none open, to the BackHandler handlers.
const pressBack = tree => {
  const open = modals(tree);
  if (open.length) {
    open[open.length - 1].props.onRequestClose();
    return true;
  }
  for (let i = mockBack.length - 1; i >= 0; i--) if (mockBack[i]()) return true;
  return false;
};
const tapScrim = (tree, testID) => sheetOf(tree, testID).findByProps({testID: 'sheet-scrim'}).props.onPress();
// A fast drag down on the sheet: the gesture handler sends updates, then the end.
const panOf = (tree, testID) => sheetOf(tree, testID).findAll(n => n.props.testID === 'sheet-pan' && n.props.gesture)[0].props.gesture;
// How far the card follows the finger now.
const cardOffset = (tree, testID) => {
  const card = sheetOf(tree, testID).findAll(n => n.props.testID === `${testID}-drawn`)[0];
  const moved = [card.props.style].flat(3).find(st => st && 'transform' in st);
  return moved.transform[0].translateY;
};
const dragDown = (tree, testID) => {
  const gesture = panOf(tree, testID);
  gesture.handlers.update({translationY: 200});
  gesture.handlers.end({translationY: 200, velocityY: 2000}, true);
};
const settle = renderer => {
  for (let i = 0; i < 6; i++) renderer.act(() => jest.advanceTimersByTime(500));
};

// Share Request in short: Sign locks the confirm sheet until the response is signed; then the
// confirm sheet closes and the result sheet opens. `navigation.goBack` closes the whole request.
function makeFlow({React, Sheet, NavigationContext}) {
  const sign = {};
  const navigation = {
    goBack: jest.fn(),
    listeners: [],
    addListener(name, fn) {
      if (name !== 'beforeRemove') return () => {};
      this.listeners.push(fn);
      return () => this.listeners.splice(this.listeners.indexOf(fn), 1);
    },
    // What the navigator does before it removes the screen: true if a listener prevents it.
    tryRemove(type) {
      const e = {
        data: {action: {type}},
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      };
      this.listeners.forEach(fn => fn(e));
      return e.defaultPrevented;
    },
  };
  function Flow() {
    const [confirm, setConfirm] = React.useState(true);
    const [phase, setPhase] = React.useState('idle');
    const doSign = () => {
      setPhase('sending');
      new Promise((resolve, reject) => {
        sign.finish = resolve;
        sign.fail = reject;
      }).then(
        () => {
          setConfirm(false);
          setPhase('done');
        },
        () => {
          setConfirm(false);
          setPhase('failed');
        },
      );
    };
    return (
      <NavigationContext.Provider value={navigation}>
        <Sheet
          visible={confirm}
          onClose={() => phase !== 'sending' && setConfirm(false)}
          swipe={phase !== 'sending'}
          holdsAction
          title="Sign response?"
          testID="confirm"
          buttons={[
            {label: 'Sign', variant: 'accent', onPress: doSign, loading: phase === 'sending', testID: 'sign'},
            {label: 'Cancel', onPress: () => setConfirm(false), disabled: phase === 'sending', testID: 'cancel'},
          ]}
        />
        <Sheet visible={phase === 'done'} onClose={navigation.goBack} holdsAction title="Response signed" testID="done" buttons={[{label: 'Done', onPress: navigation.goBack}]} />
      </NavigationContext.Provider>
    );
  }
  return {Flow, sign, navigation};
}

// The tap on Sign: the touch ends on the sheet (React Native sends the touch end to the sheet's
// content and the press to the button in one event).
const tapSign = tree => {
  sheetOf(tree, 'confirm')
    .findAll(n => typeof n.type === 'string' && typeof n.props.onTouchEndCapture === 'function')
    .forEach(n => n.props.onTouchEndCapture());
  tree.root.findAll(n => n.props.testID === 'sign' && typeof n.props.onPress === 'function')[0].props.onPress();
};

function start(mods) {
  const {React, renderer} = mods;
  const flow = makeFlow(mods);
  const {Flow} = flow;
  let tree;
  renderer.act(() => {
    tree = renderer.create(<Flow />);
  });
  settle(renderer);
  return {...flow, tree};
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('Android: Sign locks the confirm sheet until the result shows', () => {
  const cases = [
    ['Back', tree => expect(pressBack(tree)).toBe(true)],
    ['a tap on the scrim', tree => tapScrim(tree, 'confirm')],
    ['a fast drag down on the sheet', tree => dragDown(tree, 'confirm')],
    [
      'a removal of the screen from elsewhere (GO_BACK, POP)',
      (tree, navigation) => {
        expect(navigation.tryRemove('GO_BACK')).toBe(true);
        expect(navigation.tryRemove('POP')).toBe(true);
      },
    ],
  ];
  for (const [what, act] of cases) {
    for (const when of ['in the same event as the tap (before the lock is set)', 'after the lock is set']) {
      it(`${what}, ${when}: nothing closes, and the result shows`, async () => {
        const mods = load('android');
        const {renderer} = mods;
        const {tree, sign, navigation} = start(mods);
        // Drawn by the app, not a system sheet.
        expect(systemSheets(tree)).toHaveLength(0);
        const first = sheetOf(tree, 'confirm');
        expect(first).toBeDefined();
        if (when.startsWith('in the same')) {
          renderer.act(() => {
            tapSign(tree);
            act(tree, navigation);
          });
        } else {
          renderer.act(() => tapSign(tree));
          renderer.act(() => act(tree, navigation));
        }
        settle(renderer);
        // The confirm sheet is still up, busy, with no handle.
        expect(sheetOf(tree, 'confirm')).toBeDefined();
        expect(sheetOf(tree, 'confirm').findAllByProps({testID: 'sheet-grabber'})).toHaveLength(0);
        expect(navigation.goBack).not.toHaveBeenCalled();
        await renderer.act(async () => sign.finish());
        settle(renderer);
        expect(sheetOf(tree, 'confirm')).toBeUndefined();
        expect(sheetOf(tree, 'done')).toBeDefined();
        expect(navigation.goBack).not.toHaveBeenCalled();
      });
    }
  }

  it('during the action the card does not follow a drag', () => {
    const mods = load('android');
    const {renderer} = mods;
    const {tree} = start(mods);
    panOf(tree, 'confirm').handlers.update({translationY: 120});
    expect(cardOffset(tree, 'confirm')).toBe(120);
    panOf(tree, 'confirm').handlers.end({translationY: 20, velocityY: 0}, true);
    renderer.act(() => tapSign(tree));
    panOf(tree, 'confirm').handlers.update({translationY: 200});
    expect(cardOffset(tree, 'confirm')).toBe(0);
  });

  it('Back during the action does not close the result; on the result, Back closes it', async () => {
    const mods = load('android');
    const {renderer} = mods;
    const {tree, sign, navigation} = start(mods);
    renderer.act(() => tapSign(tree));
    renderer.act(() => pressBack(tree));
    await renderer.act(async () => sign.finish());
    settle(renderer);
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(sheetOf(tree, 'done')).toBeDefined();
    renderer.act(() => pressBack(tree));
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('the action ends with an error: the lock opens and the user can close the sheet', async () => {
    const mods = load('android');
    const {React, renderer, Sheet} = mods;
    const sign = {};
    const onClose = jest.fn();
    function Flow() {
      const [busy, setBusy] = React.useState(false);
      const submit = () => {
        setBusy(true);
        new Promise((resolve, reject) => {
          sign.fail = reject;
        }).catch(() => setBusy(false));
      };
      return (
        <Sheet
          visible
          onClose={() => !busy && onClose()}
          swipe={!busy}
          holdsAction
          title="Enter the password"
          testID="password"
          buttons={[{label: 'Open profile', onPress: submit, loading: busy, testID: 'open'}]}
        />
      );
    }
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Flow />);
    });
    renderer.act(() => tree.root.findAll(n => n.props.testID === 'open' && typeof n.props.onPress === 'function')[0].props.onPress());
    renderer.act(() => pressBack(tree));
    expect(onClose).not.toHaveBeenCalled();
    await renderer.act(async () => sign.fail(new Error('wrong')));
    renderer.act(() => pressBack(tree));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a reset (the wallet locks) still removes the screen during the action', () => {
    const mods = load('android');
    const {renderer} = mods;
    const {tree, navigation} = start(mods);
    renderer.act(() => tapSign(tree));
    expect(navigation.tryRemove('RESET')).toBe(false);
  });
});

describe('Android: with no action running, the confirm sheet closes as before', () => {
  const closes = [
    ['Back', tree => pressBack(tree)],
    ['a tap on the scrim', tree => tapScrim(tree, 'confirm')],
    ['a drag down', tree => dragDown(tree, 'confirm')],
    ['the handle (Close)', tree => sheetOf(tree, 'confirm').findByProps({testID: 'sheet-grabber'}).props.onPress()],
    ['Cancel', tree => tree.root.findAll(n => n.props.testID === 'cancel' && typeof n.props.onPress === 'function')[0].props.onPress()],
  ];
  for (const [what, act] of closes) {
    it(what, () => {
      const mods = load('android');
      const {renderer} = mods;
      const {tree, navigation} = start(mods);
      renderer.act(() => act(tree));
      settle(renderer);
      expect(sheetOf(tree, 'confirm')).toBeUndefined();
      expect(navigation.tryRemove('GO_BACK')).toBe(false);
    });
  }

  it('a drag that the system cancels does not close it', () => {
    const mods = load('android');
    const {renderer} = mods;
    const {tree} = start(mods);
    renderer.act(() => {
      panOf(tree, 'confirm').handlers.update({translationY: 200});
      panOf(tree, 'confirm').handlers.end({translationY: 200, velocityY: 2000}, false);
    });
    expect(sheetOf(tree, 'confirm')).toBeDefined();
  });
});

// Open question 1 of round 3 (Android test, round 3b): while the content of a drawn sheet scrolls (large
// text), a drag that starts on the content scrolls it; the handle row still drags the sheet.
describe('Android drawn sheet: a drag on content that scrolls belongs to the scroll', () => {
  const touch = (tree, y) => {
    const manager = {fail: jest.fn()};
    panOf(tree, 'confirm').handlers.touchesDown({allTouches: [{x: 100, y}]}, manager);
    return manager.fail.mock.calls.length > 0;
  };
  it('drags from anywhere while the content fits; only from the handle row while it scrolls', () => {
    const mods = load('android');
    const {renderer} = mods;
    const {tree} = start(mods);
    expect(touch(tree, 200)).toBe(false);
    const scroll = sheetOf(tree, 'confirm').findAll(n => typeof n.props.onContentSizeChange === 'function' && typeof n.props.onLayout === 'function')[0];
    renderer.act(() => {
      scroll.props.onLayout({nativeEvent: {layout: {height: 300}}});
      scroll.props.onContentSizeChange(300, 900);
    });
    expect(touch(tree, 200)).toBe(true);
    expect(touch(tree, 20)).toBe(false);
    renderer.act(() => scroll.props.onContentSizeChange(300, 280));
    expect(touch(tree, 200)).toBe(false);
  });
});

// The keyboard events at the system boundary. Keyboard.isVisible() stays false, as in the app: the old
// UI's keyboard listener (activateKeyboardListener) removes the listeners React Native keeps it with.
const mockKeyboard = () => {
  const {Keyboard} = require('react-native');
  const subs = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
    (subs[name] = subs[name] || []).push(fn);
    const sub = {
      removed: false,
      remove: () => {
        sub.removed = true;
        subs[name].splice(subs[name].indexOf(fn), 1);
      },
    };
    return sub;
  });
  jest.spyOn(Keyboard, 'isVisible').mockImplementation(() => false);
  const emit = (name, e) => [...(subs[name] || [])].forEach(fn => fn(e));
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  return {emit, dismiss};
};

it('Android: a closed sheet opens again without the rise of a keyboard that hid after it closed', () => {
  const mods = load('android');
  const {React, renderer, Sheet} = mods;
  const {emit} = mockKeyboard();
  const {Keyboard} = require('react-native');
  const render = visible => <Sheet visible={visible} onClose={jest.fn()} holdsAction title="Enter the password" testID="password" />;
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(true));
  });
  renderer.act(() => emit('keyboardDidShow', {endCoordinates: {height: 300}}));
  expect(cardOffset(tree, 'password')).toBe(-300);
  renderer.act(() => tree.update(render(false)));
  // No sheet listens to the keyboard any more.
  expect(Keyboard.addListener.mock.results.every(r => r.value.removed)).toBe(true);
  renderer.act(() => tree.update(render(true)));
  expect(cardOffset(tree, 'password')).toBe(0);
});

it('Android: a sheet that holds no action stays a system sheet', () => {
  const mods = load('android');
  const {React, renderer, Sheet} = mods;
  let tree;
  renderer.act(() => {
    tree = renderer.create(<Sheet visible onClose={jest.fn()} grabber title="Select profile" testID="select" />);
  });
  settle(renderer);
  expect(modals(tree)).toHaveLength(0);
  expect(systemSheets(tree).length).toBeGreaterThan(0);
});

it('iOS: a sheet that holds an action stays the system sheet', () => {
  const mods = load('ios');
  const {renderer} = mods;
  const {tree} = start(mods);
  expect(modals(tree)).toHaveLength(0);
  expect(systemSheets(tree).length).toBeGreaterThan(0);
});

// The keyboard rules of the sheet (DESIGN.md, Sheet and alert): they apply to the drawn sheet and to
// the system sheet. Device log (drawn password sheet, both phones): Back reached the Modal while the
// keyboard was open, before any keyboardDidHide; the sheet closed, and the keyboard with it.
describe.each(['drawn', 'system'])('Android, %s sheet: Back with the keyboard open', kind => {
  it('closes the keyboard only; the next Back closes the sheet', () => {
    const mods = load('android');
    const {React, renderer, Sheet} = mods;
    const {emit, dismiss} = mockKeyboard();
    const onClose = jest.fn();
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Sheet visible onClose={onClose} holdsAction={kind === 'drawn'} title="Enter the password" testID="password" />);
    });
    settle(renderer);
    renderer.act(() => emit('keyboardDidShow', {endCoordinates: {height: 300}}));
    renderer.act(() => {
      pressBack(tree);
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    // keyboardDidHide comes after the keyboard was dismissed.
    renderer.act(() => emit('keyboardDidHide'));
    renderer.act(() => jest.advanceTimersByTime(1000));
    renderer.act(() => {
      pressBack(tree);
    });
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('with no keyboard, Back closes the sheet at once', () => {
    const mods = load('android');
    const {React, renderer, Sheet} = mods;
    const {emit, dismiss} = mockKeyboard();
    const onClose = jest.fn();
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Sheet visible onClose={onClose} holdsAction={kind === 'drawn'} title="Enter the password" testID="password" />);
    });
    settle(renderer);
    // A keyboard that closed before (its own Back, Done) does not hold the next Back, also right after.
    renderer.act(() => emit('keyboardDidShow', {endCoordinates: {height: 300}}));
    renderer.act(() => emit('keyboardDidHide'));
    renderer.act(() => {
      pressBack(tree);
    });
    expect(dismiss).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// A short phone: the question sheet (normal form 900 high) and the keyboard (500) are higher than the
// screen (the jest window is 1334 high, no insets). The values come from DESIGN.md: no icon, no body,
// the two buttons in one row.
const question = (React, Sheet, holdsAction) => (
  <Sheet
    visible
    onClose={jest.fn()}
    holdsAction={holdsAction}
    icon={<React.Fragment />}
    title="Enter the password"
    body="The old wallet asks for its password."
    testID="password"
    buttons={[
      {label: 'Unlock', variant: 'accent', onPress: jest.fn()},
      {label: 'Cancel', onPress: jest.fn()},
    ]}
  />
);
const bodyShown = tree => tree.root.findAll(n => typeof n.type === 'string' && n.props.children === 'The old wallet asks for its password.').length > 0;
// The tight row: two equal buttons that never wrap. Since 2026-12-15 an Android pair is also a row
// when the sheet is not tight (ValuButton pairRow); that row wraps, so it is not counted here.
const buttonRow = tree =>
  tree.root.findAll(n => typeof n.type === 'string' && [n.props.style].flat(3).some(st => st && st.flexDirection === 'row-reverse' && !st.flexWrap)).length > 0;
const keyboardListeners = () => {
  const {Keyboard} = require('react-native');
  // listeners[name](e) calls every listener of that event, as the emitter does.
  const subs = {};
  const listeners = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
    subs[name] = [...(subs[name] || []), fn];
    listeners[name] = e => subs[name].forEach(f => f(e));
    return {remove: () => (subs[name] = subs[name].filter(f => f !== fn))};
  });
  return listeners;
};
const layout = (node, height) => node.props.onLayout({nativeEvent: {layout: {x: 0, y: 0, width: 400, height}}});

it('Android drawn sheet: a question that does not fit above the keyboard takes its tight form, placed above the keyboard by layout', () => {
  const mods = load('android');
  const {React, renderer, Sheet} = mods;
  const listeners = keyboardListeners();
  let tree;
  renderer.act(() => {
    tree = renderer.create(question(React, Sheet, true));
  });
  const wrap = () => sheetOf(tree, 'password').findAll(n => typeof n.type === 'string' && typeof n.props.onLayout === 'function')[0];
  const wrapBottom = () => Object.assign({}, ...[wrap().props.style].flat(3).filter(Boolean)).bottom;
  renderer.act(() => layout(wrap(), 900));
  renderer.act(() => listeners.keyboardDidShow({endCoordinates: {height: 500}}));
  renderer.act(() => layout(wrap(), 400));
  expect(bodyShown(tree)).toBe(false);
  expect(buttonRow(tree)).toBe(true);
  expect(wrapBottom()).toBe(500);
  expect(cardOffset(tree, 'password')).toBe(0);
  renderer.act(() => listeners.keyboardDidHide());
  expect(bodyShown(tree)).toBe(true);
  expect(buttonRow(tree)).toBe(false);
  expect(wrapBottom()).toBe(0);
});

it.each(['ios', 'android'])('%s system sheet: a question that does not fit above the keyboard takes its tight form', os => {
  const mods = load(os);
  const {React, renderer, Sheet} = mods;
  const listeners = keyboardListeners();
  const [show, hide] = os === 'ios' ? ['keyboardWillShow', 'keyboardWillHide'] : ['keyboardDidShow', 'keyboardDidHide'];
  let tree;
  renderer.act(() => {
    tree = renderer.create(question(React, Sheet, false));
  });
  settle(renderer);
  const content = tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'password' && typeof n.props.onLayout === 'function')[0];
  renderer.act(() => layout(content, 900));
  renderer.act(() => listeners[show]({endCoordinates: {height: 300}}));
  expect(bodyShown(tree)).toBe(true);
  renderer.act(() => listeners[hide]());
  renderer.act(() => listeners[show]({endCoordinates: {height: 500}}));
  expect(bodyShown(tree)).toBe(false);
  expect(buttonRow(tree)).toBe(true);
  renderer.act(() => listeners[hide]());
  if (os === 'android') {
    // keyboardDidHide comes while the keyboard still slides down and raises the system sheet: a
    // sheet that grows then stays cut (react-native-screens). The tight form waits until it is gone.
    expect(bodyShown(tree)).toBe(false);
    renderer.act(() => jest.advanceTimersByTime(450));
  }
  expect(bodyShown(tree)).toBe(true);
});

it.each([[true, 640 - 16 - 341], [false, 640 - 16]])('Android: a sheet with fields (aboveKeyboard %s) is at most %s high next to the keyboard', (aboveKeyboard, most) => {
  const mods = load('android');
  const {React, renderer} = mods;
  const {SheetFrame} = require('../Sheet');
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width: 360, height: 640, scale: 2, fontScale: 1});
  const listeners = keyboardListeners();
  let tree;
  renderer.act(() => {
    tree = renderer.create(React.createElement(SheetFrame, {visible: true, fit: true, aboveKeyboard, onClose: () => {}, testID: 'fields'}));
  });
  settle(renderer);
  renderer.act(() => listeners.keyboardDidShow({endCoordinates: {height: 341}}));
  const content = tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'fields')[0];
  expect(Object.assign({}, ...[content.props.style].flat(3)).maxHeight).toBe(most);
});

// react-native-screens lifts the sheet by the room left under the status bar less the navigation area: a sheet that
// leaves less than that area free keeps its end (Save, Cancel) behind the keyboard.
it.each([[24, 640 - 24 - 275], [48, 640 - 48 - 275]])('Android: a sheet with fields leaves the navigation area (%s) free above it with the keyboard open', (area, most) => {
  const mods = load('android');
  const {React, renderer} = mods;
  const {SheetFrame} = require('../Sheet');
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({width: 360, height: 640, scale: 2, fontScale: 1});
  const listeners = keyboardListeners();
  mockNavigationArea = area;
  try {
    let tree;
    renderer.act(() => {
      tree = renderer.create(React.createElement(SheetFrame, {visible: true, fit: true, aboveKeyboard: true, onClose: () => {}, testID: 'fields'}));
    });
    settle(renderer);
    const limit = () => Object.assign({}, ...[tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'fields')[0].props.style].flat(3)).maxHeight;
    expect(limit()).toBe(640 - 16);
    renderer.act(() => listeners.keyboardDidShow({endCoordinates: {height: 275}}));
    expect(limit()).toBe(most);
  } finally {
    mockNavigationArea = 0;
  }
});
