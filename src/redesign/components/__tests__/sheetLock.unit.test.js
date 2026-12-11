// Android: a sheet in the middle of an action (Sign, Send) stays until the action ends, and the
// result always shows (DESIGN.md, Sheet and alert). The flow is the one of Share Request: a confirm
// sheet whose Sign button locks it while the response is signed, then a result sheet.
// The system part (react-native-screens) is mocked: each screen renders as a View with its props, so
// the test can send what the system sends: onDismissed (a tap outside, a drag) and
// onSheetDetentChanged (index -1: a drag took the sheet off the screen). Back is the Android
// hardwareBackPress. What the system sheet does with a fast drag can only be seen on a device.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, {testID: 'sheet-stack'}, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});
// Android Back: the handlers in order; the last one added gets Back first (as in React Native).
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
const pressBack = () => {
  for (let i = mockBack.length - 1; i >= 0; i--) if (mockBack[i]()) return true;
  return false;
};

// Each test loads the modules again: the platform is read when the module loads.
function load(os) {
  jest.resetModules();
  mockBack.length = 0;
  require('react-native').Platform.OS = os;
  return {
    React: require('react'),
    renderer: require('react-test-renderer'),
    Sheet: require('../Sheet').default,
    NavigationContext: require('@react-navigation/native').NavigationContext,
  };
}

const sheetScreens = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('screen-valu-sheet') && n.props.onDismissed);
const screenOf = (tree, testID) => sheetScreens(tree).find(s => s.findAll(n => n.props.testID === testID).length > 0);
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
      const e = {data: {action: {type}}, defaultPrevented: false, preventDefault() {
        this.defaultPrevented = true;
      }};
      this.listeners.forEach(fn => fn(e));
      return e.defaultPrevented;
    },
  };
  function Flow() {
    const [confirm, setConfirm] = React.useState(true);
    const [phase, setPhase] = React.useState('idle');
    const doSign = () => {
      setPhase('sending');
      new Promise(resolve => {
        sign.finish = resolve;
      }).then(() => {
        setConfirm(false);
        setPhase('done');
      });
    };
    return (
      <NavigationContext.Provider value={navigation}>
        <Sheet
          visible={confirm}
          onClose={() => phase !== 'sending' && setConfirm(false)}
          swipe={phase !== 'sending'}
          title="Sign response?"
          testID="confirm"
          buttons={[
            {label: 'Sign', variant: 'accent', onPress: doSign, loading: phase === 'sending', testID: 'sign'},
            {label: 'Cancel', onPress: () => setConfirm(false), disabled: phase === 'sending', testID: 'cancel'},
          ]}
        />
        <Sheet visible={phase === 'done'} onClose={navigation.goBack} title="Response signed" testID="done" buttons={[{label: 'Done', onPress: navigation.goBack}]} />
      </NavigationContext.Provider>
    );
  }
  return {Flow, sign, navigation};
}

// The tap on Sign: the touch ends on the sheet (React Native sends the touch end to the sheet's
// content and the press to the button in one event).
const tapSign = tree => {
  tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.onTouchEndCapture === 'function').forEach(n => n.props.onTouchEndCapture());
  tree.root.findAll(n => n.props.testID === 'sign' && typeof n.props.onPress === 'function')[0].props.onPress();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function finishSign(renderer, sign) {
  await renderer.act(async () => {
    sign.finish();
  });
}

describe('Android: Sign locks the confirm sheet until the result shows', () => {
  const cases = [
    ['Back', (tree, navigation) => expect(pressBack()).toBe(true)],
    ['a tap outside (the system asks to close, the sheet stays up)', tree => screenOf(tree, 'confirm').props.onDismissed()],
    [
      'Back that reaches the navigator, or the drag that closes the screen sheet',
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
        const {React, renderer} = mods;
        const {Flow, sign, navigation} = makeFlow(mods);
        let tree;
        renderer.act(() => {
          tree = renderer.create(<Flow />);
        });
        settle(renderer);
        const first = screenOf(tree, 'confirm').props.testID;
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
        // The confirm sheet is still up, as the same presentation, and busy.
        expect(screenOf(tree, 'confirm')?.props.testID).toBe(first);
        expect(navigation.goBack).not.toHaveBeenCalled();
        await finishSign(renderer, sign);
        settle(renderer);
        expect(screenOf(tree, 'confirm')).toBeUndefined();
        expect(screenOf(tree, 'done')).toBeDefined();
        expect(navigation.goBack).not.toHaveBeenCalled();
      });
    }
  }

  it('a drag that takes the confirm sheet off the screen: it comes back; the result shows', async () => {
    const mods = load('android');
    const {React, renderer} = mods;
    const {Flow, sign, navigation} = makeFlow(mods);
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Flow />);
    });
    settle(renderer);
    const first = screenOf(tree, 'confirm').props.testID;
    renderer.act(() => tapSign(tree));
    // The system: the sheet is hidden (index -1), then it asks to close it.
    renderer.act(() => {
      screenOf(tree, 'confirm').props.onSheetDetentChanged({nativeEvent: {index: -1, isStable: true}});
      screenOf(tree, 'confirm').props.onDismissed();
    });
    settle(renderer);
    expect(screenOf(tree, 'confirm')).toBeDefined();
    expect(screenOf(tree, 'confirm').props.testID).not.toBe(first);
    await finishSign(renderer, sign);
    settle(renderer);
    expect(screenOf(tree, 'done')).toBeDefined();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('a Back of the time before the result is on the screen does not close the result', async () => {
    const mods = load('android');
    const {React, renderer} = mods;
    const {Flow, sign, navigation} = makeFlow(mods);
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Flow />);
    });
    settle(renderer);
    renderer.act(() => tapSign(tree));
    await finishSign(renderer, sign);
    // The result waits until the confirm sheet is gone; Back now (pressed during the action, or in
    // that time) does not close it.
    renderer.act(() => {
      expect(pressBack()).toBe(true);
    });
    settle(renderer);
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(screenOf(tree, 'done')).toBeDefined();
    // On the screen, Back closes it as before.
    renderer.act(() => pressBack());
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });

  it('a reset (the wallet locks) still removes the screen during the action', () => {
    const mods = load('android');
    const {React, renderer} = mods;
    const {Flow, navigation} = makeFlow(mods);
    let tree;
    renderer.act(() => {
      tree = renderer.create(<Flow />);
    });
    settle(renderer);
    renderer.act(() => tapSign(tree));
    expect(navigation.tryRemove('RESET')).toBe(false);
  });
});

describe('Android: with no action running, the confirm sheet closes as before', () => {
  const closes = [
    ['Back', () => pressBack()],
    ['a tap outside', tree => screenOf(tree, 'confirm').props.onDismissed()],
    ['a drag', tree => {
      screenOf(tree, 'confirm').props.onSheetDetentChanged({nativeEvent: {index: -1, isStable: true}});
      screenOf(tree, 'confirm').props.onDismissed();
    }],
    ['the handle (screen readers)', tree => tree.root.findByProps({testID: 'sheet-grabber'}).props.onAccessibilityAction({nativeEvent: {actionName: 'activate'}})],
    ['Cancel', tree => tree.root.findAll(n => n.props.testID === 'cancel' && typeof n.props.onPress === 'function')[0].props.onPress()],
  ];
  for (const [what, act] of closes) {
    it(what, () => {
      const mods = load('android');
      const {React, renderer} = mods;
      const {Flow, navigation} = makeFlow(mods);
      let tree;
      renderer.act(() => {
        tree = renderer.create(<Flow />);
      });
      settle(renderer);
      renderer.act(() => act(tree));
      settle(renderer);
      expect(screenOf(tree, 'confirm')).toBeUndefined();
      expect(navigation.tryRemove('GO_BACK')).toBe(false);
    });
  }
});
