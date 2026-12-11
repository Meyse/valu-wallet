// The in-app sheet as a system sheet (DESIGN.md, Sheet and alert; Platform: Android). Sheet.js uses it.
// iOS: UISheetPresentationController that fits its content. iOS 26 and later: a clear background, so
// the system Liquid Glass shows (dark in the dark system style, components/darkSystemStyle.js).
// iOS 15.1 to 18: no glass exists, so the sheet gets the Valu colour #292929.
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
import React, {Component, createContext, use, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import {ScreenStack, ScreenStackItem} from 'react-native-screens';
import {colors} from '../theme/tokens';

export const IOS = Platform.OS === 'ios';
// The version check is in app code: the same build runs on iOS 15.1 to 26.
export const HAS_GLASS = IOS && parseInt(String(Platform.Version), 10) >= 26;
const SHEET_BACKGROUND = HAS_GLASS ? 'transparent' : colors.surface;
// A sheet that closes from the app (not by a drag) reports that it is gone after this time at the
// latest, also when the system reports nothing.
const GONE_FALLBACK_MS = IOS ? 700 : 450;
const HIDDEN_HEADER = {hidden: true};

// sheets: the open sheets, bottom to top: [{screenId, dismissible, content, onNativeDismiss, onGone}].
// screenId: new for each presentation. dismissible: a drag down and a tap outside close it (iOS; on
// Android a clear layer blocks them). onNativeDismiss: the user closed it (drag, tap outside); it is gone.
// onGone: it is gone after the app closed it (removed from `sheets`).
// The stack is mounted only while a sheet is open or leaves: on Android its empty root screen would
// take the touches of the screen behind.
export function SheetStackView({sheets, style}) {
  // Sheets that left `sheets` and still slide out: {screenId, onGone}.
  const [leaving, setLeaving] = useState([]);
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const shown = useRef(new Map());
  const nativeGone = useRef(new Set());
  // Sheets that are in the stack now (a sheet that waits is not).
  const presented = useRef(new Set());

  useEffect(() => {
    const ids = new Set(sheets.map(s => s.screenId));
    const left = [];
    shown.current.forEach((sheet, id) => {
      if (ids.has(id)) return;
      shown.current.delete(id);
      presented.current.delete(id);
      // Closed by the user: it is already gone.
      if (nativeGone.current.delete(id)) sheet.onGone?.();
      else left.push({screenId: id, onGone: sheet.onGone});
    });
    sheets.forEach(s => shown.current.set(s.screenId, s));
    if (left.length) setLeaving(list => [...list, ...left]);
  });

  // The leaving sheets are gone when the stack reports the end of its transition, or after the fallback.
  const finishLeaving = () => {
    const done = leavingRef.current;
    if (!done.length) return;
    leavingRef.current = [];
    setLeaving([]);
    done.forEach(s => s.onGone?.());
  };
  useEffect(() => {
    if (!leaving.length) return undefined;
    const timer = setTimeout(finishLeaving, GONE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [leaving.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (sheets.length === 0 && leaving.length === 0) return null;
  // A new sheet waits until the one before it is gone: two sheets in one moment can leave a dim.
  const waiting = leaving.length > 0;
  const list = waiting ? sheets.filter(s => presented.current.has(s.screenId)) : sheets;
  // Android: a sheet in the middle of an action must not close. RN Screens has no Android option to
  // turn off the drag and the tap outside, so a clear layer over the sheet and the scrim takes the
  // touches. (Sheet.js handles Back.)
  const top = list[list.length - 1];
  const locked = !IOS && !!top && !top.dismissible;
  return (
    <>
      <ActiveStack
        style={style}
        sheets={list}
        onPresent={id => presented.current.add(id)}
        onFinishTransitioning={() => waiting && finishLeaving()}
        onNativeDismiss={sheet => {
          nativeGone.current.add(sheet.screenId);
          sheet.onNativeDismiss?.();
        }}
      />
      {locked ? <View style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" testID="sheet-lock" /> : null}
    </>
  );
}

// The sheets are added two frames after the stack: a screen that comes with the stack shows without
// the slide.
function ActiveStack({style, sheets, onPresent, onFinishTransitioning, onNativeDismiss}) {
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
  useEffect(() => list.forEach(sheet => onPresent(sheet.screenId)));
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
          sheetAllowedDetents="fitToContents"
          sheetGrabberVisible={IOS && sheet.dismissible}
          sheetCornerRadius={IOS ? -1 : 28}
          sheetExpandsWhenScrolledToEdge={false}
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

export function SheetHost({children}) {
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
        {children}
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

const styles = StyleSheet.create({
  fill: {flex: 1},
  clear: {backgroundColor: 'transparent'},
  sheet: {backgroundColor: SHEET_BACKGROUND},
});
