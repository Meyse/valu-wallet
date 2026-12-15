// The in-app sheet is a system sheet (components/systemSheet.js). The system part (react-native-screens)
// is mocked: each screen renders as a View with its props, so the test sees which sheet the stack shows.
// Android: the app draws the handle; it is the "Close" element for screen readers (no touch handler).
// iOS draws its own grabber. What the system sheet looks like can only be seen on a device.
/* eslint-disable global-require */
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: ({children}) => children, useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('react-native-screens', () => {
  const React = require('react');
  const {View} = require('react-native');
  return {
    ScreenStack: ({children}) => React.createElement(View, {testID: 'sheet-stack'}, children),
    ScreenStackItem: ({children, screenId, ...props}) => React.createElement(View, {...props, testID: `screen-${screenId}`}, children),
  };
});

// The drawn sheet (Android, holdsAction) needs these; this file tests the system sheet.
jest.mock('react-native-reanimated', () => ({__esModule: true, default: {View: require('react-native').View}}));
jest.mock('react-native-gesture-handler', () => ({}));

// Each test loads the modules again: the platform is read when the module loads.
function load(os) {
  jest.resetModules();
  require('react-native').Platform.OS = os;
  Object.defineProperty(require('react-native').Platform, 'Version', {value: 35, configurable: true}); // Android 15: system sheet (sheetKind.js)
  return {
    React: require('react'),
    Text: require('react-native').Text,
    renderer: require('react-test-renderer'),
    SheetFrame: require('../Sheet').SheetFrame,
  };
}

const sheetScreens = tree => tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('screen-valu-sheet') && n.props.onDismissed);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('Android: closes through the accessibility activation of the handle', () => {
  const {React, Text, renderer, SheetFrame} = load('android');
  const onClose = jest.fn();
  let tree;
  renderer.act(() => {
    tree = renderer.create(
      <SheetFrame visible grabber onClose={onClose}>
        <Text>Body</Text>
      </SheetFrame>,
    );
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  const grabber = tree.root.findByProps({testID: 'sheet-grabber'});
  expect(grabber.props.accessibilityLabel).toBe('Close');
  expect(grabber.props.onPress).toBeUndefined();
  renderer.act(() => grabber.props.onAccessibilityAction({nativeEvent: {actionName: 'activate'}}));
  expect(onClose).toHaveBeenCalledTimes(1);
});

// A sheet in the middle of an action on Android: see sheetLock.unit.test.js (it is drawn by the app,
// `holdsAction`; the system sheet cannot refuse a drag).

it('Android: the window does not pan for the keyboard while a sheet is open (the sheet lifts itself)', () => {
  const {React, Text, renderer, SheetFrame} = load('android');
  const setAdjustNothing = jest.fn();
  require('react-native').NativeModules.VerusSecureWindow = {setAdjustNothing};
  const render = visible => (
    <SheetFrame visible={visible} onClose={jest.fn()}>
      <Text>Amount</Text>
    </SheetFrame>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(true));
  });
  expect(setAdjustNothing.mock.calls).toEqual([[true]]);
  renderer.act(() => tree.update(render(false)));
  expect(setAdjustNothing.mock.calls).toEqual([[true], [false]]);
});

it('iOS: the system sheet keeps its gestures off in the middle of an action, and on when it can close', () => {
  const {React, Text, renderer, SheetFrame} = load('ios');
  const render = swipe => (
    <SheetFrame visible swipe={swipe} onClose={jest.fn()}>
      <Text>Body</Text>
    </SheetFrame>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(false));
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)[0].props.gestureEnabled).toBe(false);
  expect(sheetScreens(tree)[0].props.sheetGrabberVisible).toBe(false);
  renderer.act(() => tree.update(render(true)));
  expect(sheetScreens(tree)[0].props.gestureEnabled).toBe(true);
  expect(sheetScreens(tree)[0].props.sheetGrabberVisible).toBe(true);
});

it('the user closes a sheet: onClose and onDismiss run; it opens again only the next time it is shown', () => {
  const {React, Text, renderer, SheetFrame} = load('ios');
  const onClose = jest.fn();
  const onDismiss = jest.fn();
  const render = visible => (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss}>
      <Text>Body</Text>
    </SheetFrame>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(true));
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  const first = sheetScreens(tree)[0].props.testID;
  // A drag down: the system dismissed the sheet.
  renderer.act(() => sheetScreens(tree)[0].props.onDismissed());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sheetScreens(tree)).toHaveLength(0);
  renderer.act(() => jest.advanceTimersByTime(10));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  // The parent did not close it yet: it stays closed.
  renderer.act(() => jest.advanceTimersByTime(1000));
  expect(sheetScreens(tree)).toHaveLength(0);
  // Closed and shown again: a new presentation.
  renderer.act(() => tree.update(render(false)));
  renderer.act(() => tree.update(render(true)));
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)).toHaveLength(1);
  expect(sheetScreens(tree)[0].props.testID).not.toBe(first);
});

it('one sheet closes and the next opens in the same moment: the next waits until the first is gone', () => {
  const {React, Text, renderer, SheetFrame} = load('ios');
  const render = step => (
    <>
      <SheetFrame visible={step === 'confirm'} onClose={jest.fn()}>
        <Text>Confirm</Text>
      </SheetFrame>
      <SheetFrame visible={step === 'done'} onClose={jest.fn()}>
        <Text>Done</Text>
      </SheetFrame>
    </>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render('confirm'));
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)).toHaveLength(1);
  renderer.act(() => tree.update(render('done')));
  renderer.act(() => jest.advanceTimersByTime(100));
  // The first stack is still mounted (it dismisses its sheet); the second sheet is not presented yet.
  expect(tree.root.findAll(n => typeof n.type === 'string' && n.props?.testID === 'sheet-stack')).toHaveLength(2);
  expect(sheetScreens(tree)).toHaveLength(0);
  // The first sheet is gone (fallback): the second one is presented.
  renderer.act(() => jest.advanceTimersByTime(1000));
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)).toHaveLength(1);
  expect(tree.root.findAll(n => typeof n.type === 'string' && n.props?.testID === 'sheet-stack')).toHaveLength(1);
});

it('a screen that closes its sheet and leaves in the same moment does not block the next sheet', () => {
  const {React, Text, renderer, SheetFrame} = load('ios');
  const onDismiss = jest.fn();
  // The screen removes itself in its own effect, right after it closed its sheet.
  function Screen({open}) {
    const [mounted, setMounted] = React.useState(true);
    React.useEffect(() => {
      if (!open) setMounted(false);
    }, [open]);
    if (!mounted) return null;
    return (
      <SheetFrame visible={open} onClose={jest.fn()} onDismiss={onDismiss}>
        <Text>First</Text>
      </SheetFrame>
    );
  }
  const render = (open, next) => (
    <>
      <Screen open={open} />
      <SheetFrame visible={next} onClose={jest.fn()}>
        <Text>Next</Text>
      </SheetFrame>
    </>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(true, false));
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)).toHaveLength(1);
  renderer.act(() => tree.update(render(false, false)));
  renderer.act(() => jest.advanceTimersByTime(10));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  renderer.act(() => tree.update(render(false, true)));
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.advanceTimersByTime(1000));
  expect(sheetScreens(tree)).toHaveLength(1);
});

it('the app closes a sheet: onDismiss reports once it is gone, not before', () => {
  const {React, Text, renderer, SheetFrame} = load('ios');
  const onDismiss = jest.fn();
  const render = visible => (
    <SheetFrame visible={visible} onClose={jest.fn()} onDismiss={onDismiss}>
      <Text>Body</Text>
    </SheetFrame>
  );
  let tree;
  renderer.act(() => {
    tree = renderer.create(render(true));
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  // iOS reports the end of each transition with the same event: first the slide in.
  const transitionEnds = () => renderer.act(() => tree.root.findByProps({testID: 'sheet-stack'}).parent.props.onFinishTransitioning());
  transitionEnds();
  renderer.act(() => tree.update(render(false)));
  expect(sheetScreens(tree)).toHaveLength(0);
  expect(onDismiss).not.toHaveBeenCalled();
  // The end of the dismissal.
  transitionEnds();
  renderer.act(() => jest.advanceTimersByTime(10));
  expect(onDismiss).toHaveBeenCalledTimes(1);

  // Closed again during its slide in: the end of the slide in does not count as gone.
  renderer.act(() => tree.update(render(true)));
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  expect(sheetScreens(tree)).toHaveLength(1);
  renderer.act(() => tree.update(render(false)));
  transitionEnds();
  renderer.act(() => jest.advanceTimersByTime(10));
  expect(onDismiss).toHaveBeenCalledTimes(1);
  transitionEnds();
  renderer.act(() => jest.advanceTimersByTime(10));
  expect(onDismiss).toHaveBeenCalledTimes(2);
});

// TalkBack round, 2026-12-14: a sheet with no visible title gets a header for screen readers, the
// first element of the sheet; when the sheet opens, the screen reader focus moves to it.
it('Android: a sheet title is a header before the handle and takes the focus when the sheet opens', () => {
  const {React, Text, renderer, SheetFrame} = load('android');
  const {AccessibilityInfo} = require('react-native');
  const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  let tree;
  renderer.act(() => {
    tree = renderer.create(
      <SheetFrame visible grabber title="Choose a way" onClose={jest.fn()}>
        <Text>Body</Text>
      </SheetFrame>,
      {createNodeMock: element => ({testID: element.props.testID})},
    );
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.advanceTimersByTime(1000));
  const marks = tree.root.findAll(n => typeof n.type === 'string' && ['sheet-title', 'sheet-grabber'].includes(n.props.testID));
  expect(marks.map(n => n.props.testID)).toEqual(['sheet-title', 'sheet-grabber']);
  expect(marks[0].props).toMatchObject({accessible: true, accessibilityRole: 'header', accessibilityLabel: 'Choose a way'});
  // The node is compared by its test ID only: a printed React instance has cycles.
  const last = focus.mock.calls[focus.mock.calls.length - 1] ?? [];
  expect(last[1]).toBe('focus');
  expect(String(last[0]?.testID ?? last[0]?.props?.testID)).toBe('sheet-title');
  focus.mockRestore();
});

it('Android: a visible header text in the sheet takes the focus when the sheet opens', () => {
  const {React, renderer, SheetFrame} = load('android');
  const {AccessibilityInfo} = require('react-native');
  const {Text: SheetText} = require('../Text');
  const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  renderer.act(() => {
    renderer.create(
      <SheetFrame visible grabber onClose={jest.fn()}>
        <SheetText accessibilityRole="header" testID="own-title">
          Select profile
        </SheetText>
      </SheetFrame>,
      {createNodeMock: element => ({testID: element.props.testID})},
    );
  });
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.runOnlyPendingTimers());
  renderer.act(() => jest.advanceTimersByTime(2000));
  const last = focus.mock.calls[focus.mock.calls.length - 1] ?? [];
  expect(last[1]).toBe('focus');
  expect(String(last[0]?.testID ?? last[0]?.props?.testID)).toBe('own-title');
  focus.mockRestore();
});
