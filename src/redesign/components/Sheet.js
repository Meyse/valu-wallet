// One component for every in-app sheet (DESIGN.md, Sheet and alert; Platform: Android). Each sheet is a
// system sheet that fits its content (components/systemSheet.js):
// iOS: UISheetPresentationController with the system grabber, Liquid Glass on iOS 26 and later
// (dark system style), the Valu colour #292929 on iOS 15.1 to 18.
// Android: the Material 3 bottom sheet (BottomSheetBehavior): 28 top corners, the system scrim, the
// drag handle drawn here.
// The system draws the dim, the slide, the drag down and the tap outside that close the sheet.
import React, {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {NavigationContext} from '@react-navigation/native';
import {BackHandler, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {colors, type} from '../theme/tokens';
import ValuButton from './ValuButton';
import {BackdropSourceContext} from './backdropSource';
import {ContextBridge, IOS, SheetStackView, useSheetHost} from './systemSheet';
import {holdNoWindowPan} from './windowPan';

// Kept for the screens that provide it; the system sheet needs no picture of the screen.
export {BackdropSourceContext};
// The title row of a sheet. The system sheet drags as a whole, so this is a plain row now.
export function SheetDragArea({children, style}) {
  return <View style={style}>{children}</View>;
}

let sheetCount = 0;

// visible: the sheet is open. onClose: a drag down, a tap outside, the handle (screen readers), the
// escape gesture (iOS) and Back (Android) call it.
// swipe: false while the sheet is in the middle of an action: then nothing but the sheet's own
// buttons closes it: no drag, no tap outside, no Back (Android: Back does nothing, and the screen of
// the sheet does not go back). A caller whose onClose can refuse to close passes swipe={false} for
// that time.
// grabber: kept for the callers; a sheet that can close by a drag always shows its handle.
// fit: the sheet is at most as high as the screen leaves room for; a child with flexShrink (a
// ScrollView, with nestedScrollEnabled on Android) shrinks and scrolls.
// cardStyle: padding and gap of the content.
// onDismiss: once the sheet is gone (the next sheet may open then; components/useAfterDismiss.js).
// onBack: Android Back, when it steps back inside the sheet instead of closing it (default onClose).
// eslint-disable-next-line no-unused-vars
export function SheetFrame({visible, onClose, onBack, onDismiss, grabber, swipe = true, fit = false, cardStyle, children, testID}) {
  const host = useSheetHost();
  const navigation = useContext(NavigationContext);
  const insets = useSafeAreaInsets();
  const {height: screenH} = useWindowDimensions();
  const [id] = useState(() => `valu-sheet-${++sheetCount}`);
  // Each presentation gets its own screen id.
  const [round, setRound] = useState(0);
  // The user closed the sheet (drag, tap outside); `visible` may still be true until the parent
  // handles onClose. The sheet opens again the next time `visible` turns true.
  const [gone, setGone] = useState(false);
  // Android: the height of the content, for the layer that blocks the tap outside.
  const [height, setHeight] = useState(0);
  // Presentations that a new one replaced (shown again): their end is no dismissal.
  const replaced = useRef(new Set());
  const dismissible = swipe !== false && !!onClose;
  const open = !!visible && !gone;
  const screenId = `${id}-${round}`;
  const latest = useRef({});
  latest.current = {onClose, onBack, onDismiss, dismissible, screenId};
  // Android: the presentation that the stack shows (it is on the screen or slides in).
  const shown = useRef(null);
  // Android: a touch ended on the sheet and its commit has not come yet. The touch can start an
  // action (Sign, Send) whose lock (swipe={false}) the caller sets in that commit; until then nothing
  // closes the sheet.
  const settling = useRef(false);
  const [, setTouches] = useState(0);
  useLayoutEffect(() => {
    settling.current = false;
  });
  // Android: an action runs, or may just have started.
  const locked = () => !IOS && (settling.current || !latest.current.dismissible);
  // Android: nothing but the sheet's own buttons may close it now: it is locked, or it is not on the
  // screen yet (a Back of the time before it came, for example during the action of the sheet
  // before it).
  const held = () => locked() || (!IOS && shown.current !== latest.current.screenId);

  useEffect(() => {
    if (visible) return;
    setGone(false);
    setRound(n => n + 1);
  }, [visible]);

  // Android Back: steps back inside the sheet or closes it, before the screen behind gets it.
  useEffect(() => {
    if (!open) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (held()) return true;
      const {onBack: back, onClose: close} = latest.current;
      (back ?? close)?.();
      return true;
    });
    return () => sub.remove();
  }, [open]);

  // Android: while the sheet is locked, its screen does not go back (Back that reaches the navigator, or
  // the system sheet of the screen closed by a drag). A reset (the wallet locks) still goes through.
  useEffect(() => {
    if (IOS || !open || !navigation?.addListener) return undefined;
    return navigation.addListener('beforeRemove', e => {
      const kind = e.data?.action?.type;
      if ((kind === 'GO_BACK' || kind === 'POP' || kind === 'POP_TO_TOP') && locked()) e.preventDefault();
    });
  }, [open, navigation]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android: the system sheet lifts itself above the keyboard; the window must not pan as well.
  useEffect(() => (open && !IOS ? holdNoWindowPan() : undefined), [open]);

  const close = () => !held() && latest.current.onClose?.();
  // The handle is the one "Close" element for screen readers (Max, 2026-12-09: no close button).
  // Android draws it; it has no touch handler, only the accessibility activation closes. iOS: the
  // system grabber.
  const handle = dismissible ? (
    <View
      style={styles.handleRow}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Close"
      accessibilityActions={[{name: 'activate'}]}
      onAccessibilityAction={e => e.nativeEvent.actionName === 'activate' && close()}
      testID="sheet-grabber">
      <View style={styles.handle} />
    </View>
  ) : (
    <View style={styles.handleRow} />
  );
  // Android, in the middle of an action: the content takes every touch that no button takes, so the
  // bottom sheet does not start a drag (react-native-screens has no Android option for this).
  const holdDrag =
    !IOS && !dismissible
      ? {onStartShouldSetResponder: () => true, onResponderTerminationRequest: () => false, onResponderGrant: () => true}
      : null;
  const content = (
    // collapsable={false}: a list inside the sheet must not become a direct child of the system
    // sheet; react-native-screens would take it for the sheet's own scroll view and resize it.
    <View
      collapsable={false}
      style={[IOS ? styles.bodyIos : {paddingBottom: Math.max(16, insets.bottom)}, fit && {maxHeight: screenH - insets.top - 16}]}
      onLayout={IOS ? undefined : e => setHeight(Math.round(e.nativeEvent.layout.height))}
      onTouchEndCapture={
        IOS
          ? undefined
          : () => {
              settling.current = true;
              setTouches(n => n + 1);
            }
      }
      {...holdDrag}
      testID={testID}>
      {IOS ? <View style={styles.grabberSpace} /> : handle}
      <View collapsable={false} style={[cardStyle, fit && styles.fitBody]}>
        {children}
      </View>
    </View>
  );
  // Show the sheet again, as a new presentation (the system took the current one off the screen).
  const presentAgain = () => {
    if (latest.current.screenId !== screenId || replaced.current.has(screenId)) return;
    replaced.current.add(screenId);
    setRound(n => n + 1);
  };
  const sheet = {
    screenId,
    dismissible,
    height,
    onShown: () => {
      shown.current = screenId;
    },
    onNativeDismiss: () => {
      // Android: a tap outside or a drag asks to close; the sheet is still up after a tap. A held
      // sheet stays. If a drag took it off the screen, onHidden shows it again.
      if (!IOS) {
        if (held()) return;
      } else if (!dismissible) {
        presentAgain();
        return;
      }
      setGone(true);
      latest.current.onClose?.();
    },
    // Android: a drag took the sheet off the screen (a drag that starts on a button gets past the
    // content). A held sheet comes back.
    onHidden: () => {
      if (held()) presentAgain();
    },
    // After the parent's own effects of the same commit (a hand-over that waits for this sheet).
    onGone: () => {
      if (replaced.current.delete(screenId)) return;
      setTimeout(() => latest.current.onDismiss?.(), 0);
    },
  };

  if (IOS) return <SheetStackView sheets={open ? [{...sheet, content}] : []} style={styles.inline} />;
  return (
    <ContextBridge>
      {wrap => (host ? <HostedSheet host={host} id={id} sheet={open ? {...sheet, content: wrap(content)} : null} /> : <SheetStackView sheets={open ? [{...sheet, content}] : []} style={StyleSheet.absoluteFill} />)}
    </ContextBridge>
  );
}

// Android: hands the sheet to SheetHost, which draws it over the window.
function HostedSheet({host, id, sheet}) {
  useEffect(() => {
    if (sheet) host.put(id, sheet);
    else host.drop(id);
  });
  useEffect(() => () => host.drop(id), [host, id]);
  return null;
}

// One question: icon (48 x 48 outline), title, body, then up to two buttons [{label, onPress, variant}].
// swipe: false while the sheet is in the middle of an action (see SheetFrame).
export default function Sheet({visible, onClose, onDismiss, icon, title, body, children, buttons = [], testID, grabber, swipe = true}) {
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} testID={testID} grabber={grabber} swipe={swipe} cardStyle={styles.question}>
      <View style={styles.top}>
        {icon ? <View style={styles.icon}>{icon}</View> : null}
        <View style={styles.texts}>
          <Text style={[type.titleCard, styles.title]} accessibilityRole="header">
            {title}
          </Text>
          {body ? <Text style={[type.body, styles.body]}>{body}</Text> : null}
        </View>
        {children}
      </View>
      {buttons.length > 0 ? (
        <View style={styles.buttons}>
          {buttons.map(b => (
            <ValuButton
              key={b.label}
              label={b.label}
              onPress={b.onPress}
              variant={b.variant ?? 'secondary'}
              testID={b.testID}
              loading={b.loading}
              disabled={b.disabled}
            />
          ))}
        </View>
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  // iOS: the stack of the system sheet is in place and takes no room.
  inline: {position: 'absolute', width: 0, height: 0},
  bodyIos: {paddingBottom: 4},
  // Room for the system grabber of iOS.
  grabberSpace: {height: 14},
  // Material 3 drag handle: 32 x 4 in a 36 high row.
  handleRow: {height: 36, alignItems: 'center', justifyContent: 'center'},
  handle: {width: 32, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF66'},
  // With `fit`, the content shrinks inside the sheet.
  fitBody: {flexShrink: 1},
  question: {padding: 24, gap: 48},
  top: {gap: 16},
  icon: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  texts: {gap: 16},
  title: {color: colors.text},
  body: {color: colors.text},
  buttons: {gap: 8},
});

export const isAndroid = !IOS;
