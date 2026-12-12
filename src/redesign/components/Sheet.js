// One component for every in-app sheet (DESIGN.md, Sheet and alert; Platform: Android). Each sheet is a
// system sheet that fits its content (components/systemSheet.js):
// iOS: UISheetPresentationController with the system grabber, Liquid Glass on iOS 26 and later
// (dark system style), the Valu colour #292929 on iOS 15.1 to 18.
// Android: the Material 3 bottom sheet (BottomSheetBehavior): 28 top corners, the system scrim, the
// drag handle drawn here.
// The system draws the dim, the slide, the drag down and the tap outside that close the sheet.
// Android, a sheet that holds an action that must finish (`holdsAction`): the same Material 3 sheet,
// drawn by the app (components/drawnSheet.js), because the system sheet cannot refuse a drag.
// Keyboard: the system sheet (and the drawn sheet) rises above the keyboard. On a short phone, when
// the sheet and the keyboard do not fit on the screen, the content takes its tight form
// (SheetTightContext; Question below).
import React, {useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {NavigationContext} from '@react-navigation/native';
import {BackHandler, Keyboard, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {colors, type} from '../theme/tokens';
import ValuButton from './ValuButton';
import {BackdropSourceContext} from './backdropSource';
import {ContextBridge, IOS, SheetStackView, useSheetHost} from './systemSheet';
import {DrawnSheet, SheetTightContext, isTight} from './drawnSheet';
import {holdNoWindowPan} from './windowPan';

// Kept for the screens that provide it; the system sheet needs no picture of the screen.
export {BackdropSourceContext};
// true while the sheet and the keyboard do not fit on the screen: the content takes its tight form.
export {SheetTightContext};
// The title row of a sheet. The system sheet drags as a whole, so this is a plain row now.
export function SheetDragArea({children, style}) {
  return <View style={style}>{children}</View>;
}

let sheetCount = 0;
// Android: the keyboard slides down in 0.34 s at most (system default) after keyboardDidHide.
const KEYBOARD_LEAVE_MS = 450;

// visible: the sheet is open. onClose: a drag down, a tap outside, the handle (screen readers), the
// escape gesture (iOS) and Back (Android) call it.
// swipe: false while the sheet is in the middle of an action: then nothing but the sheet's own
// buttons closes it: no drag, no tap outside, no Back (Android: Back does nothing, and the screen of
// the sheet does not go back). A caller whose onClose can refuse to close passes swipe={false} for
// that time, and on Android must also pass holdsAction.
// holdsAction: the sheet holds an action that must finish (Sign, a password check), or shows its
// result. Android: the sheet is drawn by the app from open to close (drawnSheet.js), as the system
// sheet's drag is native and hides it during the action. The look is the same. iOS: no change.
// grabber: kept for the callers; a sheet that can close by a drag always shows its handle.
// fit: the sheet is at most as high as the screen leaves room for; a child with flexShrink (a
// ScrollView, with nestedScrollEnabled on Android) shrinks and scrolls.
// cardStyle: padding and gap of the content.
// onDismiss: once the sheet is gone (the next sheet may open then; components/useAfterDismiss.js).
// onBack: Android Back, when it steps back inside the sheet instead of closing it (default onClose).
// tightCardStyle: added to cardStyle while the content has its tight form (keyboard open, short phone).
// eslint-disable-next-line no-unused-vars
export function SheetFrame({visible, onClose, onBack, onDismiss, grabber, swipe = true, holdsAction = false, fit = false, cardStyle, tightCardStyle, children, testID}) {
  const drawn = !IOS && holdsAction;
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
  // iOS: presentations that a new one replaced (shown again): their end is no dismissal.
  const replaced = useRef(new Set());
  const dismissible = swipe !== false && !!onClose;
  const open = !!visible && !gone;
  const screenId = `${id}-${round}`;
  const latest = useRef({});
  latest.current = {onClose, onBack, onDismiss, dismissible, screenId, drawn};
  // Android system sheet: the presentation that the stack shows (it is on the screen or slides in).
  const shown = useRef(null);
  // Android drawn sheet: a touch ended on the sheet and its commit has not come yet. The touch can
  // start an action (Sign, Send) whose lock (swipe={false}) the caller sets in that commit; until
  // then nothing closes the sheet.
  const settling = useRef(false);
  const [, setTouches] = useState(0);
  useLayoutEffect(() => {
    settling.current = false;
  });
  // Android drawn sheet: an action runs, or may just have started.
  const locked = () => latest.current.drawn && (settling.current || !latest.current.dismissible);
  // Android: nothing but the sheet's own buttons may close it now: it is locked, or (system sheet) it
  // is not on the screen yet (a Back of the time before it came, during the slide out of the sheet
  // before it).
  const held = () => !IOS && (latest.current.drawn ? locked() : shown.current !== latest.current.screenId);
  if (__DEV__ && !IOS && !holdsAction && swipe === false) {
    console.warn('Sheet: swipe={false} on Android needs holdsAction (the system sheet cannot refuse a drag).');
  }

  // Android: the keyboard is open (keyboardDidShow came, keyboardDidHide not yet). Keyboard.isVisible()
  // does not tell: the old UI's keyboard listener (activateKeyboardListener) removes all listeners of
  // these events, also the ones React Native keeps it with, so it is always false (device log, drawn
  // password sheet: one Back closed the keyboard and the sheet).
  const keyboardUp = useRef(false);
  const back = () => {
    // Android Back with the keyboard open closes the keyboard only. (Device log: a Back key can go to
    // the drawn sheet's Modal while the keyboard is open, not to the keyboard; keyboardDidHide comes
    // only after Keyboard.dismiss() here.)
    if (!IOS && keyboardUp.current) {
      Keyboard.dismiss();
      return;
    }
    if (held()) return;
    const {onBack: stepBack, onClose: closeSheet} = latest.current;
    (stepBack ?? closeSheet)?.();
  };

  useEffect(() => {
    if (visible) return;
    setGone(false);
    setRound(n => n + 1);
  }, [visible]);

  // System sheet: the system lifts it above the keyboard. A short phone (iPhone SE, 360 x 640): the
  // sheet and the keyboard are higher than the screen, and the system would cut the content (the
  // buttons go behind the keyboard). The content then takes its tight form. The height of the
  // normal form decides, so the form does not switch back and forth. (The drawn sheet does the same
  // in drawnSheet.js, where it also places itself above the keyboard.)
  // Android: the tight form stays until the keyboard has left. keyboardDidHide comes while the
  // keyboard still slides down, and the system sheet is still raised by it then: react-native-screens
  // cuts a sheet that grows at that moment to the room above that raised place, and it stays that
  // short (device, small phone: Cancel off the screen after the keyboard closed).
  const [keyboard, setKeyboard] = useState(0);
  const tightNow = useRef(false);
  useEffect(() => {
    // A closed sheet does not hear the keyboard: it opens again in its normal form.
    if (!open || drawn) {
      setKeyboard(0);
      return undefined;
    }
    let later = null;
    const subs = [
      Keyboard.addListener(IOS ? 'keyboardWillShow' : 'keyboardDidShow', e => {
        clearTimeout(later);
        setKeyboard(e.endCoordinates?.height ?? 0);
      }),
      Keyboard.addListener(IOS ? 'keyboardWillHide' : 'keyboardDidHide', () => {
        clearTimeout(later);
        if (IOS || !tightNow.current) setKeyboard(0);
        else later = setTimeout(() => setKeyboard(0), KEYBOARD_LEAVE_MS);
      }),
    ];
    return () => {
      clearTimeout(later);
      subs.forEach(sub => sub.remove());
    };
  }, [open, drawn]);
  useEffect(() => {
    if (IOS || !open) return undefined;
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => {
        keyboardUp.current = true;
      }),
      Keyboard.addListener('keyboardDidHide', () => {
        keyboardUp.current = false;
      }),
    ];
    return () => {
      keyboardUp.current = false;
      subs.forEach(sub => sub.remove());
    };
  }, [open]);
  const fullHeight = useRef(0);
  const tight = isTight({keyboard, fit, full: fullHeight.current, room: screenH - insets.top - 8});
  tightNow.current = tight;

  // Android Back (system sheet; the drawn sheet gets Back from its Modal): steps back inside the
  // sheet or closes it, before the screen behind gets it.
  useEffect(() => {
    if (!open || drawn) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  }, [open, drawn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android drawn sheet: while it is locked, its screen does not go back (a GO_BACK from elsewhere;
  // the Modal takes Back and every touch). A reset (the wallet locks) still goes through.
  useEffect(() => {
    if (!drawn || !open || !navigation?.addListener) return undefined;
    return navigation.addListener('beforeRemove', e => {
      const kind = e.data?.action?.type;
      if ((kind === 'GO_BACK' || kind === 'POP' || kind === 'POP_TO_TOP') && locked()) e.preventDefault();
    });
  }, [open, navigation, drawn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Android: the system sheet lifts itself above the keyboard; the window must not pan as well.
  useEffect(() => (open && !IOS && !drawn ? holdNoWindowPan() : undefined), [open, drawn]);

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
  const renderContent = tightForm => (
    // collapsable={false}: a list inside the sheet must not become a direct child of the system
    // sheet; react-native-screens would take it for the sheet's own scroll view and resize it.
    <View
      collapsable={false}
      style={[IOS ? styles.bodyIos : {paddingBottom: Math.max(16, insets.bottom)}, fit && {maxHeight: screenH - insets.top - 16}]}
      onTouchEndCapture={
        drawn
          ? () => {
              settling.current = true;
              setTouches(n => n + 1);
            }
          : undefined
      }
      onLayout={
        drawn
          ? undefined
          : e => {
              if (!tight) fullHeight.current = e.nativeEvent.layout.height;
            }
      }
      testID={testID}>
      {IOS ? <View style={styles.grabberSpace} /> : handle}
      <View collapsable={false} style={[cardStyle, tightForm && tightCardStyle, fit && styles.fitBody]}>
        <SheetTightContext.Provider value={tightForm}>{children}</SheetTightContext.Provider>
      </View>
    </View>
  );
  if (drawn) {
    return (
      <DrawnSheet
        open={open}
        free={dismissible}
        fit={fit}
        render={renderContent}
        testID={testID}
        onBack={back}
        onScrim={close}
        onDragClose={() => {
          if (held()) return false;
          setGone(true);
          latest.current.onClose?.();
          return true;
        }}
        onGone={() => latest.current.onDismiss?.()}
      />
    );
  }

  // iOS: show the sheet again, as a new presentation (the system took the current one off the screen).
  const presentAgain = () => {
    if (latest.current.screenId !== screenId || replaced.current.has(screenId)) return;
    replaced.current.add(screenId);
    setRound(n => n + 1);
  };
  const sheet = {
    screenId,
    dismissible,
    onShown: () => {
      shown.current = screenId;
    },
    // A drag or a tap outside closed the sheet. iOS: a sheet that must not close comes back.
    onNativeDismiss: () => {
      if (IOS && !dismissible) {
        presentAgain();
        return;
      }
      setGone(true);
      latest.current.onClose?.();
    },
    // After the parent's own effects of the same commit (a hand-over that waits for this sheet).
    onGone: () => {
      if (replaced.current.delete(screenId)) return;
      setTimeout(() => latest.current.onDismiss?.(), 0);
    },
  };

  const content = renderContent(tight);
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
// The question content. Tight (keyboard open on a short phone): no icon, no body text, less space,
// and the two buttons in one row (the confirm button on the right), so the title, the field and
// both buttons stay on the screen, also with an error line under the field. The user read the body
// before the keyboard opened; it comes back when the keyboard closes.
function Question({icon, title, body, children, buttons}) {
  const tight = useContext(SheetTightContext);
  return (
    <>
      <View style={styles.top}>
        {icon && !tight ? <View style={styles.icon}>{icon}</View> : null}
        <View style={styles.texts}>
          <Text style={[type.titleCard, styles.title]} accessibilityRole="header">
            {title}
          </Text>
          {body && !tight ? <Text style={[type.body, styles.body]}>{body}</Text> : null}
        </View>
        {children}
      </View>
      {buttons.length > 0 ? (
        <View style={[styles.buttons, tight && buttons.length === 2 && styles.buttonsTight]}>
          {buttons.map(b => (
            <ValuButton
              key={b.label}
              label={b.label}
              onPress={b.onPress}
              variant={b.variant ?? 'secondary'}
              testID={b.testID}
              loading={b.loading}
              disabled={b.disabled}
              style={tight && buttons.length === 2 ? styles.buttonTight : undefined}
            />
          ))}
        </View>
      ) : null}
    </>
  );
}

// swipe: false while the sheet is in the middle of an action; holdsAction: see SheetFrame.
export default function Sheet({visible, onClose, onDismiss, icon, title, body, children, buttons = [], testID, grabber, swipe = true, holdsAction = false}) {
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} testID={testID} grabber={grabber} swipe={swipe} holdsAction={holdsAction} cardStyle={styles.question} tightCardStyle={styles.questionTight}>
      <Question icon={icon} title={title} body={body} buttons={buttons}>
        {children}
      </Question>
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
  questionTight: {paddingTop: 16, paddingBottom: 16, gap: 16},
  buttonsTight: {flexDirection: 'row-reverse'},
  buttonTight: {flex: 1},
  top: {gap: 16},
  icon: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  texts: {gap: 16},
  title: {color: colors.text},
  body: {color: colors.text},
  buttons: {gap: 8},
});

export const isAndroid = !IOS;
