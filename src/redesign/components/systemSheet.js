// The in-app sheet as a system sheet (DESIGN.md, Sheet and alert; Platform: Android). Sheet.js uses it.
// iOS: UISheetPresentationController that fits its content. iOS 26 and later: a clear background, so
// the system Liquid Glass shows (dark or light, as the phone is set).
// iOS 15.1 to 18: no glass exists, so the sheet gets the Valu sheet colour.
// Android: the Material 3 bottom sheet of react-native-screens (BottomSheetBehavior) that fits its
// content: 28 top corners and the system scrim. Sheet.js draws the drag handle.
// How: a react-native-screens ScreenStack with an empty root screen, and the sheet as a formSheet
// screen on top of it (no navigator, no route).
// iOS: the stack is in place, 0 x 0. iOS presents the sheet over the window (also over a full-height
// system sheet), and the content keeps the React contexts of the screen that opens it.
// Android: the sheet is drawn inside the bounds of its stack, so the stack must cover the window.
// SheetHost, at each redesigned root (the new Home, onboarding, the unlock screen), draws the stack
// over everything. The content gets the React contexts of the screen that opens it through a bridge
// (useContextBridge).
import React, {Component, createContext, use, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {ScreenStack, ScreenStackItem} from 'react-native-screens';
import {themedStyles} from '../theme/theme';


export const IOS = Platform.OS === 'ios';
const IOS_MAJOR = IOS ? parseInt(String(Platform.Version), 10) : 0;
// The version check is in app code: the same build runs on iOS 15.1 to 26.
export const HAS_GLASS = IOS && IOS_MAJOR >= 26;
// A sheet that fits its content needs iOS 16. iOS 15 gets the large detent: content is never cut.
const DETENTS = IOS && IOS_MAJOR < 16 ? [1.0] : 'fitToContents';
// A sheet that leaves reports that it is gone after this time at the latest, also when the system
// reports nothing.
const GONE_FALLBACK_MS = IOS ? 700 : 450;
const HIDDEN_HEADER = {hidden: true};

// The sheets that leave now, over all stacks. A new sheet waits until none leaves: iOS drops a sheet
// that is presented while another one is dismissed, and two sheets in one moment can leave a dim.
const gate = {leaving: 0, subs: new Set()};
const moveGate = n => {
  gate.leaving += n;
  gate.subs.forEach(fn => fn());
};
const subscribeGate = fn => {
  gate.subs.add(fn);
  return () => gate.subs.delete(fn);
};
const readGate = () => gate.leaving;

// The sheet stacks with a sheet that is open or slides out, over the whole app. iOS presents a new sheet on the top one
// that is there, whatever screen it belongs to, and takes both away when that one closes (react-native-screens,
// RNSScreenStack.mm, setModalViewControllers): the password sheet of the lock screen took the sheet of a request with it.
const up = new Set();
const upSubs = new Set();
const setUp = (stack, on) => {
  if (up.has(stack) === on) return;
  if (on) up.add(stack);
  else up.delete(stack);
  upSubs.forEach(fn => fn());
};
const subscribeUp = fn => {
  upSubs.add(fn);
  return () => upSubs.delete(fn);
};
// For a stack, and for a sheet that the app draws (Sheet.js, Android). Unmounted with a sheet on the screen: it still
// slides out.
export function useSheetUp(isUp) {
  const [stack] = useState(() => ({}));
  useEffect(() => setUp(stack, isUp), [stack, isUp]);
  useEffect(
    () => () => {
      if (up.has(stack)) setTimeout(() => setUp(stack, false), GONE_FALLBACK_MS);
    },
    [stack],
  );
}
// True while an in-app sheet is on the screen, also while it slides out.
export const anySheetUp = () => up.size > 0;
export const useAnySheetUp = () => useSyncExternalStore(subscribeUp, anySheetUp);

// sheets: the open sheets, bottom to top: [{screenId, dismissible, content, onNativeDismiss, onShown,
// onGone}].
// screenId: new for each presentation. dismissible: a drag down and a tap outside close it (iOS only:
// the Android system sheet cannot refuse a drag, so a sheet that must not close is drawn by the app
// there, components/drawnSheet.js). onNativeDismiss: the system closed it (drag, tap outside).
// onShown: the stack presents it (it starts to slide in). onGone: it is gone, after either close.
// The stack stays mounted from the first sheet until the last one is gone: on Android its empty root
// screen would take the touches of the screen behind, and the stack that presented a sheet must
// also dismiss it.
export function SheetStackView({sheets, style}) {
  // Sheets that left `sheets` and still slide out: {screenId, onGone}.
  // The ref is the record (the unmount cleanup reads it); the state only renders it.
  const [leaving, setLeaving] = useState([]);
  const leavingRef = useRef([]);
  // The sheets of the last commit, by screen id.
  const shown = useRef(new Map());
  // iOS: sheets the user closed. iOS reports that when the sheet is gone; Android reports the request.
  const nativeGone = useRef(new Set());
  // Sheets that are in the stack now (a sheet that waits is not).
  const presented = useRef(new Set());
  // iOS: sheets whose slide in has not ended. iOS reports the end of the slide in and of the slide out
  // with the same event; a sheet that leaves during its slide in gets both, the slide in first.
  const opening = useRef(new Set());
  const othersLeaving = useSyncExternalStore(subscribeGate, readGate);

  const ids = new Set(sheets.map(s => s.screenId));
  // A sheet that left in this render; the effect below records it. Until then the stack stays.
  const removing = [...shown.current.keys()].some(id => !ids.has(id));

  // Runs after each render on purpose. It cannot loop: it calls setLeaving only for a sheet that left,
  // and it removes that sheet from `shown` first.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const left = [];
    shown.current.forEach((sheet, id) => {
      if (ids.has(id)) return;
      shown.current.delete(id);
      presented.current.delete(id);
      const wasOpening = opening.current.delete(id);
      if (nativeGone.current.delete(id)) sheet.onGone?.();
      else left.push({screenId: id, onGone: sheet.onGone, wasOpening});
    });
    sheets.forEach(s => shown.current.set(s.screenId, s));
    if (left.length) {
      // The record first: the screen can unmount this stack before the state update renders.
      leavingRef.current = [...leavingRef.current, ...left];
      moveGate(left.length);
      setLeaving(leavingRef.current);
    }
  });

  // The leaving sheets are gone when the stack reports the end of its transition, or after the fallback.
  const finishLeaving = () => {
    const done = leavingRef.current;
    if (!done.length) return;
    leavingRef.current = [];
    setLeaving([]);
    moveGate(-done.length);
    done.forEach(s => s.onGone?.());
  };
  useEffect(() => {
    if (!leaving.length) return undefined;
    const slow = leaving.some(s => s.wasOpening);
    const timer = setTimeout(finishLeaving, slow ? 2 * GONE_FALLBACK_MS : GONE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [leaving.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const onFinishTransitioning = () => {
    opening.current.clear();
    const list = leavingRef.current;
    if (!list.length) return;
    // The end of the slide in of a sheet that already leaves: its slide out comes next.
    if (list.some(s => s.wasOpening)) {
      leavingRef.current = list.map(s => ({...s, wasOpening: false}));
      return;
    }
    finishLeaving();
  };
  useSheetUp(sheets.length > 0 || leaving.length > 0 || removing);
  // Unmounted while a sheet leaves (the screen closed): release the gate.
  useEffect(() => () => finishLeaving(), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (sheets.length === 0 && leaving.length === 0 && !removing) return null;
  const waiting = leaving.length > 0 || removing || othersLeaving > 0;
  const list = waiting ? sheets.filter(s => presented.current.has(s.screenId)) : sheets;
  return (
    <ActiveStack
      style={style}
      sheets={list}
      onPresent={sheet => {
        const id = sheet.screenId;
        if (IOS && !presented.current.has(id)) opening.current.add(id);
        if (!presented.current.has(id)) sheet.onShown?.();
        presented.current.add(id);
      }}
      onFinishTransitioning={onFinishTransitioning}
      onNativeDismiss={sheet => {
        if (IOS) nativeGone.current.add(sheet.screenId);
        sheet.onNativeDismiss?.();
      }}
    />
  );
}

// The sheets are added two frames after the stack: a screen that comes with the stack shows without
// the slide.
function ActiveStack({style, sheets, onPresent, onFinishTransitioning, onNativeDismiss}) {
  const styles = useStyles();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let second;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  const list = ready ? sheets : [];
  useEffect(() => list.forEach(sheet => onPresent(sheet)));
  return (
    <ScreenStack style={style} onFinishTransitioning={onFinishTransitioning}>
      <ScreenStackItem
        screenId="sheet-root"
        activityState={2}
        headerConfig={HIDDEN_HEADER}
        style={StyleSheet.absoluteFill}
        contentStyle={styles.clear}
      />
      {list.map(sheet => (
        <ScreenStackItem
          key={sheet.screenId}
          screenId={sheet.screenId}
          activityState={2}
          stackPresentation="formSheet"
          sheetAllowedDetents={DETENTS}
          sheetGrabberVisible={IOS && sheet.dismissible}
          sheetCornerRadius={IOS ? -1 : 28}
          sheetExpandsWhenScrolledToEdge={false}
          // Android 14 and older: without this, react-native-screens postpones the enter transition
          // until window insets reach the ScreenStack; the app is not edge-to-edge there, they never
          // come, and the sheet never shows. true skips the wait. Off from API 35 (edge-to-edge): there
          // the wait ends by itself, and true would let a sheet with the keyboard rise by one top inset.
          sheetShouldOverflowTopInset={!IOS && Platform.Version < 35}
          sheetElevation={24}
          // iOS: false keeps the sheet up against a drag down and a tap outside.
          // Android: the app handles Back (Sheet.js), as the native stack of React Navigation does.
          gestureEnabled={IOS ? sheet.dismissible : false}
          nativeBackButtonDismissalEnabled={false}
          headerConfig={HIDDEN_HEADER}
          style={StyleSheet.absoluteFill}
          contentStyle={styles.sheet}
          onDismissed={() => onNativeDismiss(sheet)}>
          {sheet.content}
        </ScreenStackItem>
      ))}
    </ScreenStack>
  );
}

// Android: the host of the sheets of every screen under it. It draws them over its whole area (the
// window at a redesigned root). iOS needs no host: the sheet is in place.
const SheetHostContext = createContext(null);
export const useSheetHost = () => useContext(SheetHostContext);
// Android: true while a sheet of the host is open or any sheet still slides out (the back gesture
// preview waits, predictiveBack.js).
const SheetsOpenContext = createContext(false);
export const useSheetsOpen = () => {
  const open = useContext(SheetsOpenContext);
  const leaving = useSyncExternalStore(subscribeGate, readGate);
  return open || leaving > 0;
};

export function SheetHost({children}) {
  const styles = useStyles();
  // id -> sheet, in the order the sheets opened.
  const [sheets, setSheets] = useState(() => new Map());
  const api = useMemo(
    () => ({
      put: (id, sheet) =>
        setSheets(map => {
          const next = new Map(map);
          next.set(id, sheet);
          return next;
        }),
      drop: id =>
        setSheets(map => {
          if (!map.has(id)) return map;
          const next = new Map(map);
          next.delete(id);
          return next;
        }),
    }),
    [],
  );
  if (IOS) return children;
  return (
    <SheetHostContext.Provider value={api}>
      <View style={styles.fill}>
        {/* While a sheet is open, screen readers reach only the sheet (the system hides the screen
            behind only inside its own stack). */}
        <View style={styles.fill} importantForAccessibility={sheets.size ? 'no-hide-descendants' : 'auto'}>
          <SheetsOpenContext.Provider value={sheets.size > 0}>{children}</SheetsOpenContext.Provider>
        </View>
        <SheetStackView sheets={[...sheets.values()]} style={StyleSheet.absoluteFill} />
      </View>
    </SheetHostContext.Provider>
  );
}

// Android: the React contexts between SheetHost and the screen that opens a sheet (navigation,
// accounts, onboarding, backup, layout) go with the sheet content. The context providers above the
// opener are read from React's fiber tree once; their values are read with `use`, so the content gets
// each new value.
const CONTEXT_PROVIDER = 10; // React fiber tag of a context provider (React 18 and 19).
class FiberProbe extends Component {
  render() {
    return this.props.children(this._reactInternals);
  }
}
function providedContexts(fiber) {
  const found = [];
  for (let node = fiber?.return; node; node = node.return) {
    if (node.tag !== CONTEXT_PROVIDER || !node.type) continue;
    // React 19: the provider type is the context. React 18: {_context}.
    const context = node.type._context ?? node.type;
    // Above the host the contexts are the same for the sheet.
    if (context === SheetHostContext) break;
    if (!found.includes(context)) found.push(context);
  }
  return found;
}
function ContextReader({fiber, children}) {
  const [contexts] = useState(() => providedContexts(fiber));
  const values = contexts.map(context => use(context));
  const wrap = content => contexts.reduce((inner, Context, i) => <Context.Provider value={values[i]}>{inner}</Context.Provider>, content);
  return children(wrap);
}
// children(wrap): wrap(content) puts the opener's contexts around the content.
export function ContextBridge({children}) {
  return <FiberProbe>{fiber => <ContextReader fiber={fiber}>{children}</ContextReader>}</FiberProbe>;
}

const useStyles = themedStyles(colors => ({
  fill: {flex: 1},
  clear: {backgroundColor: 'transparent'},
  sheet: {backgroundColor: HAS_GLASS ? 'transparent' : colors.sheet},
}));
