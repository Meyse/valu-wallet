// iOS: one fixed back button above a stack (SharedBack, DESIGN.md "Platform: iOS"). The screen in
// focus gives it its icon and action; a SharedBack inside another one draws no button of its own.
// The motion (glass materializes, icon fades) is checked on the simulator, frame by frame.
/* eslint-disable global-require */
function load() {
  jest.resetModules();
  require('react-native').Platform.OS = 'ios';
  jest.doMock('../GlassSurface', () => {
    const {View} = require('react-native');
    return {__esModule: true, GLASS_SUPPORTED: true, default: ({children, on}) => <View testID={on ? 'glass-on' : 'glass-off'}>{children}</View>};
  });
  jest.doMock('@react-navigation/stack', () => ({
    CardAnimationContext: require('react').createContext(undefined),
    GestureHandlerRefContext: require('react').createContext(null),
  }));
  jest.doMock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 62, bottom: 34, left: 0, right: 0})}));
  jest.doMock('react-native-reanimated', () => ({__esModule: true, default: {View: require('react-native').View}, useAnimatedKeyboard: () => ({height: {value: 0}}), useAnimatedStyle: () => ({})}));
  jest.doMock('../Icon', () => ({__esModule: true, default: () => null}));
  const React = require('react');
  const RN = require('react-native');
  const {act, create} = require('react-test-renderer');
  const Layout = require('../Layout');
  const gestures = require('react-native-gesture-handler/jest-utils');
  const {State} = require('react-native-gesture-handler');
  return {React, RN, act, create, gestures, State, ...Layout};
}

const glassOn = tree => tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'glass-on');

describe('SharedBack', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // The fixed button: the one enabled Pressable. A finger is driven through the responder
  // handlers of its view, as React Native delivers them, so Pressability calls the callbacks.
  function setup() {
    const lib = load();
    const {act} = lib;
    const fixed = tree =>
      tree.root.findAll(
        n => typeof n.type !== 'string' && n.props.onPressIn && n.props.onPress && n.props.accessibilityRole === 'button' && !n.props.disabled,
        {deep: false},
      );
    const view = tree => fixed(tree)[0].findAll(n => typeof n.type === 'string' && n.props.onResponderGrant)[0];
    // The button is 44 wide at x 100 to 144, y 100 to 144.
    const at = (x, fingers = 1) => ({
      persist() {},
      currentTarget: {measure: done => done(0, 0, 44, 44, 100, 100)},
      nativeEvent: {touches: fingers ? [{pageX: x, pageY: 120}] : [], changedTouches: [{pageX: x, pageY: 120}]},
    });
    // The touch starts on the button and the button becomes the responder.
    const start = v => {
      v.props.onTouchStart?.(at(120));
      v.props.onResponderGrant(at(120));
    };
    const release = v => v.props.onResponderRelease(at(120, 0));
    const down = tree => act(() => start(view(tree)));
    const move = (tree, x) => act(() => view(tree).props.onResponderMove(at(x)));
    const up = tree => act(() => release(view(tree)));
    const tap = tree => {
      down(tree);
      up(tree);
    };
    // One navigation per screen; `nav.current` is the screen in focus in the navigation state.
    const navs = {};
    const nav = {current: null, of: key => (navs[key] ??= {isFocused: () => nav.current === key, addListener: () => () => {}})};
    return {...lib, fixed, view, start, release, down, move, up, tap, nav};
  }

  it('a nested SharedBack gives its screen to the outer button once it is visible', () => {
    const {act, create, SharedBack, BackButton, fixed, tap} = setup();
    const onBack = jest.fn();
    let tree;
    const render = visible => (
      <SharedBack>
        <SharedBack visible={visible}>
          <BackButton onPress={onBack} label="Back" />
        </SharedBack>
      </SharedBack>
    );
    act(() => {
      tree = create(render(false));
    });
    act(() => jest.runAllTimers());
    expect(glassOn(tree)).toHaveLength(0);
    act(() => tree.update(render(true)));
    act(() => jest.runAllTimers());
    expect(glassOn(tree)).toHaveLength(1);
    expect(fixed(tree)).toHaveLength(1);
    tap(tree);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('a release after the next screen took the button runs no action', () => {
    // Onboarding Scan QR: Close is held, the scan opens Name Profile, then the finger goes up.
    const {act, create, SharedBack, BackButton, down, up, tap} = setup();
    const closeScan = jest.fn();
    const backFromName = jest.fn();
    let tree;
    act(() => {
      tree = create(
        <SharedBack>
          <BackButton key="scan" onPress={closeScan} icon="close" label="Close" />
        </SharedBack>,
      );
    });
    down(tree);
    act(() =>
      tree.update(
        <SharedBack>
          <BackButton key="name" onPress={backFromName} label="Back" />
        </SharedBack>,
      ),
    );
    act(() => jest.runAllTimers());
    up(tree);
    expect(closeScan).not.toHaveBeenCalled();
    expect(backFromName).not.toHaveBeenCalled();
    // A new tap on Name Profile goes back.
    tap(tree);
    expect(backFromName).toHaveBeenCalledTimes(1);
  });

  it('a second press during the transition does nothing', () => {
    const {act, create, SharedBack, BackButton, tap, nav, PRESS_LOCK_MS} = setup();
    const {NavigationContext} = require('@react-navigation/native');
    const onBackB = jest.fn();
    let tree;
    const screen = (key, onPress) => (
      <SharedBack>
        <NavigationContext.Provider key={key} value={nav.of(key)}>
          <BackButton onPress={onPress} label="Back" />
        </NavigationContext.Provider>
      </SharedBack>
    );
    // Back on screen A goes to screen B: B takes the button while the cards move.
    const goBack = () => {
      nav.current = 'b';
      tree.update(screen('b', onBackB));
    };
    nav.current = 'a';
    act(() => {
      tree = create(screen('a', goBack));
    });
    tap(tree);
    tap(tree);
    expect(onBackB).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(PRESS_LOCK_MS));
    tap(tree);
    expect(onBackB).toHaveBeenCalledTimes(1);
  });

  it('a finger that leaves the button and comes back runs no action of a screen that came meanwhile', () => {
    // Onboarding Scan QR: Close is held, the finger slides off, the scan opens Name Profile, the
    // finger slides back onto the button and goes up. React Native calls onPressIn again at the
    // return; the touch still belongs to the scanner, which no longer has the button.
    const {act, create, SharedBack, BackButton, down, move, up, tap} = setup();
    const closeScan = jest.fn();
    const backFromName = jest.fn();
    let tree;
    act(() => {
      tree = create(
        <SharedBack>
          <BackButton key="scan" onPress={closeScan} icon="close" label="Close" />
        </SharedBack>,
      );
    });
    down(tree);
    move(tree, 300);
    act(() =>
      tree.update(
        <SharedBack>
          <BackButton key="name" onPress={backFromName} label="Back" />
        </SharedBack>,
      ),
    );
    move(tree, 120);
    up(tree);
    expect(closeScan).not.toHaveBeenCalled();
    expect(backFromName).not.toHaveBeenCalled();
    // A new touch on Name Profile goes back.
    tap(tree);
    expect(backFromName).toHaveBeenCalledTimes(1);
  });

  it('a press that stays on its screen locks nothing (Backup words: previous page, then Verify)', () => {
    // Last words page: Back shows the page before, Next words, Continue opens Verify, then Back on
    // Verify, all within PRESS_LOCK_MS of the first tap.
    const {act, create, SharedBack, BackButton, tap, nav} = setup();
    const {NavigationContext} = require('@react-navigation/native');
    const previousPage = jest.fn();
    const backFromVerify = jest.fn();
    const screen = (key, onPress) => (
      <SharedBack>
        <NavigationContext.Provider key={key} value={nav.of(key)}>
          <BackButton onPress={onPress} label="Back" />
        </NavigationContext.Provider>
      </SharedBack>
    );
    let tree;
    nav.current = 'words';
    act(() => {
      tree = create(screen('words', previousPage));
    });
    tap(tree);
    expect(previousPage).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(100));
    nav.current = 'verify';
    act(() => tree.update(screen('verify', backFromVerify)));
    act(() => jest.advanceTimersByTime(300));
    tap(tree);
    expect(backFromVerify).toHaveBeenCalledTimes(1);
  });

  it('the lock of a press does not hold a screen that another control opened after it', () => {
    // Back on A shows B; during the move a button on B opens C; Back on C runs.
    const {act, create, SharedBack, BackButton, tap, nav} = setup();
    const {NavigationContext} = require('@react-navigation/native');
    const backFromB = jest.fn();
    const backFromC = jest.fn();
    const screen = (key, onPress) => (
      <SharedBack>
        <NavigationContext.Provider key={key} value={nav.of(key)}>
          <BackButton onPress={onPress} label="Back" />
        </NavigationContext.Provider>
      </SharedBack>
    );
    let tree;
    nav.current = 'a';
    act(() => {
      tree = create(
        screen('a', () => {
          nav.current = 'b';
        }),
      );
    });
    tap(tree);
    act(() => tree.update(screen('b', backFromB)));
    tap(tree);
    expect(backFromB).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(100));
    nav.current = 'c';
    act(() => tree.update(screen('c', backFromC)));
    tap(tree);
    expect(backFromC).toHaveBeenCalledTimes(1);
  });

  it('a second press before the screen has handled the first one does nothing', () => {
    // The JS thread is busy with the transition: both taps arrive before the screen loses focus in
    // React. The navigation state already says that the screen is gone.
    const {act, create, SharedBack, BackButton, view, start, release} = setup();
    const {NavigationContext} = require('@react-navigation/native');
    let focused = true;
    const navigation = {isFocused: () => focused, addListener: () => () => {}};
    const goBack = jest.fn(() => {
      focused = false;
    });
    let tree;
    act(() => {
      tree = create(
        <NavigationContext.Provider value={navigation}>
          <SharedBack>
            <BackButton onPress={goBack} label="Back" />
          </SharedBack>
        </NavigationContext.Provider>,
      );
    });
    // No act() between the taps: React does not run in between.
    const v = view(tree);
    start(v);
    release(v);
    start(v);
    release(v);
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('two fast presses that stay on the screen both run (Backup words: previous page)', () => {
    const {act, create, SharedBack, BackButton, tap} = setup();
    const previousPage = jest.fn();
    let tree;
    act(() => {
      tree = create(
        <SharedBack>
          <BackButton onPress={previousPage} label="Back" />
        </SharedBack>,
      );
    });
    tap(tree);
    act(() => jest.advanceTimersByTime(100));
    tap(tree);
    expect(previousPage).toHaveBeenCalledTimes(2);
  });

  // The Home stack is a screen of the sheet stack: a system sheet (a credential over Activity) takes
  // the focus from the whole stack, and gives it back only after its close slide has ended.
  function sheetSetup() {
    const lib = setup();
    const {NavigationContext} = require('@react-navigation/native');
    const state = {sheet: false, screen: 'activity'};
    const makeNav = isFocused => {
      const on = {focus: new Set(), blur: new Set()};
      return {
        isFocused,
        addListener: (name, fn) => {
          on[name]?.add(fn);
          return () => on[name]?.delete(fn);
        },
        emit: name => [...on[name]].forEach(fn => fn()),
      };
    };
    const stack = makeNav(() => !state.sheet);
    const activity = makeNav(() => !state.sheet && state.screen === 'activity');
    const {SharedBack, BackButton} = lib;
    const onBack = jest.fn();
    let tree;
    lib.act(() => {
      tree = lib.create(
        <NavigationContext.Provider value={stack}>
          <SharedBack>
            <NavigationContext.Provider value={activity}>
              <BackButton onPress={onBack} label="Back" />
            </NavigationContext.Provider>
          </SharedBack>
        </NavigationContext.Provider>,
      );
    });
    lib.act(() => jest.runAllTimers());
    const go = (next, ...events) => {
      lib.act(() => {
        Object.assign(state, next);
        events.forEach(([nav, name]) => nav.emit(name));
      });
      // The release of the button, then the icon and the glass that go.
      lib.act(() => jest.runAllTimers());
      lib.act(() => jest.runAllTimers());
    };
    return {...lib, tree, go, stack, activity, onBack};
  }

  it('the button stays under a system sheet over the whole stack, and is there while the sheet closes', () => {
    const {tree, go, stack, activity, tap, onBack} = sheetSetup();
    go({sheet: true}, [activity, 'blur'], [stack, 'blur']);
    expect(glassOn(tree)).toHaveLength(1);
    // Under the sheet it runs nothing.
    tap(tree);
    expect(onBack).not.toHaveBeenCalled();
    go({sheet: false}, [stack, 'focus'], [activity, 'focus']);
    expect(glassOn(tree)).toHaveLength(1);
    tap(tree);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('the button goes when its own stack moves to a screen with no back button, also under a sheet', () => {
    const plain = sheetSetup();
    plain.go({screen: 'tabs'}, [plain.activity, 'blur']);
    expect(glassOn(plain.tree)).toHaveLength(0);
    const covered = sheetSetup();
    covered.go({sheet: true}, [covered.activity, 'blur'], [covered.stack, 'blur']);
    covered.go({screen: 'tabs'});
    covered.go({sheet: false}, [covered.stack, 'focus']);
    expect(glassOn(covered.tree)).toHaveLength(0);
  });

  it('VoiceOver and UI tests find Back in the screen, not the fixed button', () => {
    const {RN, act, create, SharedBack, BackButton} = setup();
    const onBack = jest.fn();
    let tree;
    act(() => {
      tree = create(
        <SharedBack>
          <RN.Text>Before</RN.Text>
          <BackButton onPress={onBack} label="Back" testID="screen-back" />
          <RN.Text>Content</RN.Text>
        </SharedBack>,
      );
    });
    // Hidden: the view or a parent has accessibilityElementsHidden.
    const hidden = n => !!n && (n.props.accessibilityElementsHidden === true || hidden(n.parent));
    const place = tree.root.findAll(
      n => typeof n.type === 'string' && n.props.accessibilityLabel === 'Back' && n.props.accessible && !hidden(n),
    );
    expect(place).toHaveLength(1);
    expect(place[0].props.testID).toBe('screen-back');
    // In the screen's order: after "Before", before "Content".
    const order = tree.root
      .findAll(n => typeof n.type === 'string' && !hidden(n) && (n.props.accessible || typeof n.props.children === 'string'))
      .map(n => n.props.accessibilityLabel ?? n.props.children);
    expect(order.filter(x => ['Before', 'Back', 'Content'].includes(x))).toEqual(['Before', 'Back', 'Content']);
    const glass = tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'glass-on');
    expect(glass).toHaveLength(1);
    expect(hidden(glass[0])).toBe(true);
    act(() => place[0].props.onAccessibilityTap());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('with Liquid Glass, the button starts no opacity animation for the plain circle', () => {
    const {RN, act, create, SharedBack, BackButton} = setup();
    const timing = jest.spyOn(RN.Animated, 'timing');
    let tree;
    const render = withBack => <SharedBack>{withBack ? <BackButton onPress={() => {}} label="Back" /> : null}</SharedBack>;
    act(() => {
      tree = create(render(false));
    });
    act(() => tree.update(render(true)));
    act(() => jest.runAllTimers());
    act(() => tree.update(render(false)));
    act(() => jest.runAllTimers());
    // The disc of the plain circle fades in 250 ms and out in 280 ms (Layout.js DISC_IN_MS, DISC_OUT_MS).
    const disc = timing.mock.calls.filter(([, config]) => config.duration === 250 || config.duration === 280);
    expect(timing).toHaveBeenCalled();
    expect(disc).toEqual([]);
  });

  it('an unmount with the button on leaves no timer', () => {
    const {act, create, SharedBack, BackButton} = setup();
    let tree;
    act(() => {
      tree = create(
        <SharedBack>
          <BackButton onPress={() => {}} label="Back" />
        </SharedBack>,
      );
    });
    act(() => jest.runAllTimers());
    const setTimer = jest.spyOn(global, 'setTimeout');
    act(() => tree.unmount());
    expect(setTimer).not.toHaveBeenCalled();
  });
  // A drag that starts on the fixed button goes to the swipe of the screen's card (the stack's own
  // PanGestureHandler, found through GestureHandlerRefContext), as a drag from the button in Settings.
  // at: the card's gesture value (0: open and at rest; the width: still sliding in).
  function card({enabled = true, horizontal = true, at = 0} = {}) {
    const {Animated} = require('react-native');
    const value = new Animated.Value(at);
    const onHandlerStateChange = jest.fn();
    const props = {
      enabled,
      activeOffsetX: horizontal ? 5 : undefined,
      activeOffsetY: horizontal ? undefined : 5,
      // As the stack makes it on iOS: with the native driver, an AnimatedEvent object.
      onGestureEvent: Animated.event([{nativeEvent: horizontal ? {translationX: value} : {translationY: value}}], {
        useNativeDriver: true,
      }),
      onHandlerStateChange,
    };
    return {ref: {current: {props}}, value, states: () => onHandlerStateChange.mock.calls.map(([e]) => e.nativeEvent)};
  }
  // The pan of the fixed button, driven step by step (fireGestureHandler sends a whole drag at once).
  function pan(gestures) {
    const h = () => gestures.getByGestureTestId('fixed-back-swipe').handlers;
    const e = (translationX, velocityX = 0) => ({translationX, translationY: 0, velocityX, velocityY: 0});
    return {
      start: x => h().onStart(e(x)),
      move: x => h().onUpdate(e(x)),
      end: (x, v, success = true) => {
        h().onEnd(e(x, v), success);
        h().onFinalize(e(x, v), success);
      },
    };
  }
  const fullDrag = [
    {state: 2 /* BEGAN */, translationX: 0},
    {state: 4 /* ACTIVE */, translationX: 6},
    {state: 4, translationX: 120},
    {state: 5 /* END */, translationX: 200, velocityX: 300},
  ];
  const glassInteractive = tree => tree.root.findAll(n => n.props.testID === 'glass-on')[0].parent.props.interactive;
  function screens(nav) {
    const {NavigationContext} = require('@react-navigation/native');
    const {GestureHandlerRefContext} = require('@react-navigation/stack');
    return (key, c, onPress) => (
      <SharedBackOf>
        <NavigationContext.Provider key={key} value={nav.of(key)}>
          <GestureHandlerRefContext.Provider value={c.ref}>
            <BackButtonOf onPress={onPress} label="Back" />
          </GestureHandlerRefContext.Provider>
        </NavigationContext.Provider>
      </SharedBackOf>
    );
  }
  let SharedBackOf;
  let BackButtonOf;
  function dragSetup() {
    const lib = setup();
    SharedBackOf = lib.SharedBack;
    BackButtonOf = lib.BackButton;
    return {...lib, screen: screens(lib.nav), drag: pan(lib.gestures)};
  }

  it('a drag on the button moves the screen with the swipe of its card and runs no Back', () => {
    const {act, create, gestures, State, down, up, nav, screen} = dragSetup();
    const onBack = jest.fn();
    const security = card();
    nav.current = 'security';
    let tree;
    act(() => {
      tree = create(screen('security', security, onBack));
    });
    act(() => jest.runAllTimers());
    down(tree);
    act(() => gestures.fireGestureHandler(gestures.getByGestureTestId('fixed-back-swipe'), fullDrag));
    // The responder release that follows: a regression that runs Back on it fails here.
    up(tree);
    // The card followed the finger.
    expect(security.value.__getValue()).toBe(120);
    const states = security.states();
    expect(states.map(e => e.state)).toEqual([State.ACTIVE, State.END]);
    expect(states[1]).toMatchObject({translationX: 200, velocityX: 300});
    expect(onBack).not.toHaveBeenCalled();
  });

  it('the glass is not interactive while the card moves with the finger', () => {
    const {act, create, down, nav, screen, drag} = dragSetup();
    const security = card();
    nav.current = 'security';
    let tree;
    act(() => {
      tree = create(screen('security', security, () => {}));
    });
    act(() => jest.runAllTimers());
    down(tree);
    act(() => drag.start(6));
    // iOS ends its press state, as Settings does when the drag takes over.
    expect(glassInteractive(tree)).toBe(false);
    act(() => drag.move(80));
    act(() => drag.end(80, 0));
    expect(glassInteractive(tree)).toBe(true);
  });

  it('a screen that loses the button during the drag: its card goes back, the rest does nothing', () => {
    // Onboarding Scan QR: a drag starts on Close, the scan opens Name Profile, the finger goes on and up.
    const {act, create, State, down, up, nav, screen, drag} = dragSetup();
    const scan = card();
    const name = card();
    const closeScan = jest.fn();
    const backFromName = jest.fn();
    nav.current = 'scan';
    let tree;
    act(() => {
      tree = create(screen('scan', scan, closeScan));
    });
    down(tree);
    act(() => drag.start(6));
    act(() => drag.move(60));
    expect(scan.value.__getValue()).toBe(60);
    nav.current = 'name';
    act(() => tree.update(screen('name', name, backFromName)));
    act(() => drag.move(120));
    act(() => drag.end(200, 300));
    up(tree);
    // Spring back (the stack's CANCELLED), no pop; Name Profile's card is not touched.
    expect(scan.states().map(e => e.state)).toEqual([State.ACTIVE, State.CANCELLED]);
    expect(scan.value.__getValue()).toBe(60);
    expect(name.states()).toEqual([]);
    expect(closeScan).not.toHaveBeenCalled();
    expect(backFromName).not.toHaveBeenCalled();
  });

  it('a screen that loses focus before the release: its card goes back', () => {
    const {act, create, State, down, nav, screen, drag} = dragSetup();
    const scan = card();
    nav.current = 'scan';
    let tree;
    act(() => {
      tree = create(screen('scan', scan, () => {}));
    });
    down(tree);
    act(() => drag.start(6));
    act(() => drag.move(160));
    nav.current = 'name';
    act(() => drag.end(200, 300));
    expect(scan.states().map(e => e.state)).toEqual([State.ACTIVE, State.CANCELLED]);
  });

  it('a second finger on the button takes nothing from the screen the first one started on', () => {
    // A finger rests on the scanner's X, a scan opens Name Profile, a second finger lands and drags.
    const {act, create, down, up, view, nav, screen, drag} = dragSetup();
    const scan = card();
    const name = card();
    const backFromName = jest.fn();
    nav.current = 'scan';
    let tree;
    act(() => {
      tree = create(screen('scan', scan, () => {}));
    });
    down(tree);
    nav.current = 'name';
    act(() => tree.update(screen('name', name, backFromName)));
    act(() => jest.runAllTimers());
    const two = {nativeEvent: {touches: [{pageX: 120, pageY: 120}, {pageX: 122, pageY: 120}]}};
    act(() => view(tree).props.onTouchStart(two));
    act(() => drag.start(6));
    act(() => drag.move(250));
    act(() => drag.end(300, 1000));
    up(tree);
    expect(name.states()).toEqual([]);
    expect(scan.states()).toEqual([]);
    expect(backFromName).not.toHaveBeenCalled();
  });

  it('a drag obeys the lock of a press, and a completed swipe locks the next screen as a press does', () => {
    // Back on Change password, then a drag on the button as Security comes: nothing moves.
    const {act, create, State, down, up, tap, nav, screen, drag, PRESS_LOCK_MS} = dragSetup();
    const password = card();
    const security = card();
    const settings = card();
    const backFromSecurity = jest.fn();
    const backFromSettings = jest.fn();
    nav.current = 'password';
    let tree;
    act(() => {
      tree = create(
        screen('password', password, () => {
          nav.current = 'security';
        }),
      );
    });
    tap(tree);
    act(() => tree.update(screen('security', security, backFromSecurity)));
    const swipe = () => {
      down(tree);
      act(() => drag.start(6));
      act(() => drag.move(120));
      act(() => drag.end(200, 300));
      up(tree);
    };
    swipe();
    expect(security.states()).toEqual([]);
    expect(security.value.__getValue()).toBe(0);
    // After the lock, a swipe pops Security; Settings, uncovered, is locked as after a press.
    act(() => jest.advanceTimersByTime(PRESS_LOCK_MS));
    swipe();
    expect(security.states().map(e => e.state)).toEqual([State.ACTIVE, State.END]);
    nav.current = 'settings';
    act(() => tree.update(screen('settings', settings, backFromSettings)));
    tap(tree);
    swipe();
    expect(backFromSettings).not.toHaveBeenCalled();
    expect(settings.states()).toEqual([]);
    act(() => jest.advanceTimersByTime(PRESS_LOCK_MS));
    tap(tree);
    expect(backFromSettings).toHaveBeenCalledTimes(1);
    expect(backFromSecurity).not.toHaveBeenCalled();
  });

  it('a card whose swipe comes on after the screen took the button: the drag moves it', () => {
    // Manage profiles after Add profile closed: the stack gives the card its swipe back in a later
    // render, which does not render the fixed button again.
    const {act, create, gestures, State, down, nav, screen} = dragSetup();
    const manage = card({enabled: false});
    nav.current = 'manage';
    let tree;
    act(() => {
      tree = create(screen('manage', manage, () => {}));
    });
    act(() => jest.runAllTimers());
    manage.ref.current = {props: {...manage.ref.current.props, enabled: true}};
    down(tree);
    act(() => gestures.fireGestureHandler(gestures.getByGestureTestId('fixed-back-swipe'), fullDrag));
    expect(manage.states().map(e => e.state)).toEqual([State.ACTIVE, State.END]);
  });

  it('a card that cannot swipe now: a drag on the button moves nothing and runs no Back', () => {
    // Swipe off (Add account), a modal that moves down, a card still sliding in.
    const {act, create, gestures, down, up, nav, screen} = dragSetup();
    nav.current = 'add';
    for (const c of [card({enabled: false}), card({horizontal: false}), card({at: 390})]) {
      const onBack = jest.fn();
      let tree;
      act(() => {
        tree = create(screen('add', c, onBack));
      });
      // The pan gets its config (on with the button) after a flush.
      act(() => jest.runAllTimers());
      down(tree);
      act(() => gestures.fireGestureHandler(gestures.getByGestureTestId('fixed-back-swipe'), fullDrag));
      up(tree);
      expect(c.states()).toEqual([]);
      expect(onBack).not.toHaveBeenCalled();
      act(() => tree.unmount());
    }
  });

  it('a screen in a flow moves only its own card, never the flow', () => {
    // Backup in the Home stack: the first screen (its card has no swipe), Saving (swipe off), a
    // screen whose card ref is empty, a card whose gesture value has the wrong shape.
    const {act, create, gestures, down, up, nav, SharedBack, BackButton} = dragSetup();
    const {GestureHandlerRefContext} = require('@react-navigation/stack');
    const odd = {
      ref: {
        current: {
          props: {
            enabled: true,
            activeOffsetX: 5,
            onGestureEvent: {_argMapping: [{nativeEvent: {translationX: {setValue: true, __getValue: () => 0}}}]},
            onHandlerStateChange: jest.fn(),
          },
        },
      },
    };
    nav.current = 'verify';
    for (const inner of [card({enabled: false}), {ref: {current: null}}, {ref: null}, odd]) {
      const flow = card();
      let tree;
      act(() => {
        tree = create(
          <SharedBack>
            <GestureHandlerRefContext.Provider value={flow.ref}>
              <SharedBack>
                <GestureHandlerRefContext.Provider value={inner.ref}>
                  <BackButton onPress={() => {}} label="Back" />
                </GestureHandlerRefContext.Provider>
              </SharedBack>
            </GestureHandlerRefContext.Provider>
          </SharedBack>,
        );
      });
      act(() => jest.runAllTimers());
      down(tree);
      act(() => gestures.fireGestureHandler(gestures.getByGestureTestId('fixed-back-swipe'), fullDrag));
      up(tree);
      expect(flow.states()).toEqual([]);
      expect(flow.value.__getValue()).toBe(0);
      expect(odd.ref.current.props.onHandlerStateChange).not.toHaveBeenCalled();
      act(() => tree.unmount());
    }
  });
});
