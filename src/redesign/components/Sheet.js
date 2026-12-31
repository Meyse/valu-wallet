// One component for every in-app sheet (DESIGN.md, Sheet and alert; Platform: Android). Each sheet is a
// system sheet that fits its content (components/systemSheet.js):
// iOS: UISheetPresentationController with the system grabber, in the solid Valu sheet colour.
// Android: the Material 3 bottom sheet (BottomSheetBehavior): 28 top corners, the system scrim, the
// drag handle drawn here.
// The system draws the dim, the slide, the drag down and the tap outside that close the sheet.
// Android, a sheet that holds an action that must finish (`holdsAction`): the same Material 3 sheet,
// drawn by the app (components/drawnSheet.js), because the system sheet cannot refuse a drag.
// Android below API 35 (14 and older): every sheet is drawn that way, because the system sheet does
// not rise above the keyboard in a window that is not edge to edge (components/sheetKind.js).
// Keyboard: the system sheet (and the drawn sheet) rises above the keyboard. On a short phone, when
// the sheet and the keyboard do not fit on the screen, the content takes its tight form
// (SheetTightContext; Question below).
import React, {useCallback, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {NavigationContext} from '@react-navigation/native';
import {AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {HeaderRegisterContext, Text} from './Text';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {type} from '../theme/tokens';
import {SheetColors, themedStyles} from '../theme/theme';
import ValuButton, {BUTTON_HEIGHT, PairRow, TEXT_LINK_HEIGHT, TextLink, pairButton} from './ValuButton';
import {BackdropSourceContext} from './backdropSource';
import {ContextBridge, IOS, SheetStackView, useSheetHost, useSheetUp} from './systemSheet';
import {DrawnSheet, SheetScrollsContext, SheetTightContext, isTight} from './drawnSheet';
import {holdNoWindowPan} from './windowPan';
import {isDrawnSheet} from './sheetKind';
import {isShortScreen} from './shortScreen';
import {breakAtDots} from '../credentials/breakableId';

// Kept for the screens that provide it; the system sheet needs no picture of the screen.
export {BackdropSourceContext};
// true while the sheet and the keyboard do not fit on the screen: the content takes its tight form.
export {SheetTightContext};
// The title row of a sheet. The system sheet drags as a whole, so this is a plain row now.
export function SheetDragArea({children, style}) {
  return <View style={style}>{children}</View>;
}

// The scrolling body of a sheet (accessibility rule 6: large system text). A sheet is at most as
// high as the screen leaves room for (SheetFrame); when its content is taller, this part shrinks and
// scrolls, and what is outside it (the buttons of a question) stays on the screen. Scrolling is on
// only while the content does not fit, so a sheet that fits (every sheet at the default text size)
// drags and looks as before. Android: nestedScrollEnabled, inside the bottom sheet's drag.
// scrollRef: the ScrollView ref (scrollTo). indicator: false hides the scroll bar even when it scrolls.
// edge: while more of the content is below the edge, a line shows there (the content of a question, above its buttons).
// plain: outside the drawn sheet (iOS, system sheet) the ScrollView has only the props the caller
// passes in `rest` (the ScrollView it replaced on main); inside the drawn sheet it reports overflow.
export function SheetScroll({children, style, contentContainerStyle, testID, scrollRef, indicator = true, plain = false, edge = false, ...rest}) {
  const styles = useStyles();
  const [box, setBox] = useState(0);
  const [inner, setInner] = useState(0);
  const scrolls = inner > box + 1;
  const [offset, setOffset] = useState(0);
  const more = scrolls && offset + box < inner - 1;
  // Android drawn sheet: while the content scrolls, a drag on it scrolls instead of moving the sheet.
  const reportScrolls = useContext(SheetScrollsContext);
  useEffect(() => {
    reportScrolls?.(scrolls);
  }, [reportScrolls, scrolls]);
  useEffect(() => () => reportScrolls?.(false), [reportScrolls]);
  const own = plain && !reportScrolls;
  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.scroll, edge && styles.edge, edge && more && styles.edgeMore, style]}
      contentContainerStyle={contentContainerStyle}
      // Android: a ScrollView with scrolling off drops the hover of TalkBack's explore by touch
      // (ReactScrollView.dispatchGenericMotionEvent), so its content says nothing on a touch.
      scrollEnabled={own ? undefined : scrolls || !IOS}
      showsVerticalScrollIndicator={own ? undefined : indicator && scrolls}
      {...(edge ? {persistentScrollbar: scrolls, onScroll: e => setOffset(Math.round(e.nativeEvent.contentOffset.y)), scrollEventThrottle: 32} : null)}
      bounces={own ? undefined : false}
      nestedScrollEnabled
      keyboardShouldPersistTaps={own ? undefined : 'handled'}
      {...rest}
      onLayout={e => setBox(Math.round(e.nativeEvent.layout.height))}
      onContentSizeChange={(w, h) => setInner(Math.round(h))}
      testID={testID}>
      {children}
    </ScrollView>
  );
}

// The label of a filled button sits this far inside its box (50 high), and the label of a text
// button this far inside its touch area (44 pt / 48 dp high); both labels are type.button. Question uses them.
const LABEL_INSET = Math.round((BUTTON_HEIGHT - type.button.lineHeight) / 2);
const LINK_INSET = Math.round((TEXT_LINK_HEIGHT - type.button.lineHeight) / 2);

let sheetCount = 0;
// Android: the time from `open` to the end of the slide in of the sheet (system and drawn), after
// which the screen reader focus moves into the sheet.
const SHEET_FOCUS_MS = 600;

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
// fit: the content brings its own scroll: a child with flexShrink (a ScrollView, with
// nestedScrollEnabled on Android) shrinks and scrolls. Without fit the content is inside a
// SheetScroll. Either way the sheet is at most as high as the screen leaves room for (with the keyboard
// open in the tight form: the room above the keyboard), so its content can always be reached.
// ownScroll: (Sheet's question) the content places its own SheetScroll, so its buttons stay outside.
// cardStyle: padding and gap of the content.
// onDismiss: once the sheet is gone (the next sheet may open then; components/useAfterDismiss.js).
// onBack: Android Back, when it steps back inside the sheet instead of closing it (default onClose).
// tightCardStyle: added to cardStyle while the content has its tight form (keyboard open, short phone).
// aboveKeyboard: with `fit`, and the keyboard open, the content is at most as high as the room above it, also at the
// default text size (a sheet with text fields and pinned buttons). Android: the system sheet rises by what is left under
// the status bar less the navigation area, so that area is part of the limit, or the end stays behind the keyboard.
// eslint-disable-next-line no-unused-vars
// title: the name of a sheet that shows no title (Backup "Choose a way"): a header for screen
// readers only, the first element of the sheet. Not with `fit` (iOS: see grabberSpace below).
const SHEET_MIN_CONTENT = 72;
export function SheetFrame({visible, onClose, onBack, onDismiss, grabber, swipe = true, holdsAction = false, fit = false, aboveKeyboard = false, ownScroll = false, cardStyle, tightCardStyle, title, children, testID}) {
  const styles = useStyles();
  // Android below API 35 (not edge to edge): every sheet is drawn, the system sheet would not rise
  // above the keyboard there (sheetKind.js).
  const drawn = isDrawnSheet({ios: IOS, holdsAction, apiLevel: Platform.Version});
  const host = useSheetHost();
  const navigation = useContext(NavigationContext);
  const insets = useSafeAreaInsets();
  const {height: screenH, fontScale} = useWindowDimensions();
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
  // A sheet that the app draws is on the screen until it is gone (a system sheet: SheetStackView).
  const [drawnUp, setDrawnUp] = useState(false);
  if (drawn && open && !drawnUp) setDrawnUp(true);
  useSheetUp(drawn && (open || drawnUp));
  const latest = useRef({});
  latest.current = {onClose, onBack, onDismiss, dismissible, screenId, drawn, largeText: fontScale > 1 || aboveKeyboard};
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
  if (__DEV__ && !drawn && !IOS && swipe === false) {
    console.warn('Sheet: swipe={false} on Android needs a drawn sheet (holdsAction, or API below 35): the system sheet cannot refuse a drag.');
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
        // Larger text: the limit above (room above the keyboard) grows back, as the tight form does.
        if (IOS || !(tightNow.current || latest.current.largeText)) setKeyboard(0);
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
  // Screen readers (TalkBack round, 2026-12-14). Android: when the sheet opens, the focus moves into
  // it: to its visible title (the first header Text inside it, components/Text.js), else to the
  // `title` header, else to its first
  // element (the handle, "Close"). The scrim of the system sheet is no element (patch of
  // react-native-screens, DimmingView). iOS moves the VoiceOver focus into a presented sheet itself.
  const titleRef = useRef(null);
  const registerTitle = useCallback((node, on) => {
    if (on && !titleRef.current) titleRef.current = node;
    else if (!on && titleRef.current === node) titleRef.current = null;
  }, []);
  const srTitleRef = useRef(null);
  const handleRef = useRef(null);
  useEffect(() => {
    if (IOS || !open) return undefined;
    let timer;
    // The system sheet comes some frames after `open` (systemSheet.js, ActiveStack): a slow phone
    // may not have the content yet; then try again, at most three times.
    const tryFocus = left => {
      timer = setTimeout(() => {
        const node = titleRef.current ?? srTitleRef.current ?? handleRef.current;
        if (node) AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
        else if (left > 1) tryFocus(left - 1);
      }, SHEET_FOCUS_MS);
    };
    tryFocus(3);
    return () => clearTimeout(timer);
  }, [open, screenId]);
  // The header for screen readers only, 1 high, above the handle (the handle row is 1 lower, so the
  // handle stays at its place within half a point). Android orders the elements by place: the
  // header is first because it ends where the handle row starts.
  const srTitle = title ? (
    <View ref={srTitleRef} style={styles.srTitle} accessible accessibilityRole="header" accessibilityLabel={title} testID="sheet-title" />
  ) : null;
  // The handle is the one "Close" element for screen readers (Max, 2026-12-09: no close button).
  // Android draws it; a tap (or the accessibility activation) closes (QA 3: a tap did nothing). iOS: the
  // system grabber.
  const handle = dismissible ? (
    <Pressable
      ref={handleRef}
      style={[styles.handleRow, title && styles.handleRowAfterTitle]}
      accessible
      accessibilityRole="button"
      accessibilityLabel="Close"
      onPress={close}
      hitSlop={{top: 7, bottom: 7}}
      testID="sheet-grabber">
      <View style={styles.handle} />
    </Pressable>
  ) : (
    <View style={[styles.handleRow, title && styles.handleRowAfterTitle]} />
  );
  // The highest the content may be: the room under the status bar (the limit `fit` had), and in the
  // tight form the room above the keyboard that the tight form was made for. With a larger system
  // text size also the room above the keyboard (the content scrolls there). A sheet at the default
  // text size outside the tight form is lower than this, so the limit changes nothing for it.
  const limitFor = (tightForm, keyboardHeight) => {
    const room = tightForm ? screenH - insets.top - 8 : screenH - insets.top - (!IOS && aboveKeyboard && keyboardHeight > 0 ? Math.max(16, insets.bottom) : 16);
    // The floor (was 120) is less than the handle row and one line of content: a small phone at
    // maximum display size and 200 % text has less than 120 left above the keyboard, and a content
    // higher than that room went behind the keyboard. The content scrolls inside what is left.
    return Math.max(SHEET_MIN_CONTENT, room - (tightForm || fontScale > 1 || aboveKeyboard ? keyboardHeight : 0));
  };
  const renderContent = (tightForm, limit = limitFor(tightForm, keyboard), bottom = insets.bottom) => (
    // collapsable={false}: a list inside the sheet must not become a direct child of the system
    // sheet; react-native-screens would take it for the sheet's own scroll view and resize it.
    <View
      collapsable={false}
      style={[IOS ? styles.bodyIos : {paddingBottom: Math.max(16, bottom)}, {maxHeight: limit}]}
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
      {/* iOS: react-native-screens takes the first ScrollView on the first-subview path of a form sheet for
          the sheet's own scroll and sets its frame to the frame of the sheet, which drops its offset in
          its parent (the padding of a question, the space of the grabber). This empty view is a real
          view (collapsable={false}), so the path ends here and a SheetScroll keeps its place. A `fit`
          sheet that brings its own ScrollView keeps the behaviour it always had. */}
      {IOS ? <View collapsable={fit} style={[styles.grabberSpace, title && styles.grabberSpaceAfterTitle]} /> : srTitle}
      {IOS ? srTitle : handle}
      <SheetColors>
      <HeaderRegisterContext.Provider value={registerTitle}>
        {fit || ownScroll ? (
          <View collapsable={false} style={[cardStyle, tightForm && tightCardStyle, styles.fitBody]}>
            <SheetTightContext.Provider value={tightForm}>{children}</SheetTightContext.Provider>
          </View>
        ) : (
          <SheetScroll contentContainerStyle={[cardStyle, tightForm && tightCardStyle]}>
            <SheetTightContext.Provider value={tightForm}>{children}</SheetTightContext.Provider>
          </SheetScroll>
        )}
      </HeaderRegisterContext.Provider>
      </SheetColors>
    </View>
  );
  if (drawn) {
    return (
      <DrawnSheet
        open={open}
        free={dismissible}
        fit={fit}
        render={(tightForm, keyboardHeight, bottom) => renderContent(tightForm, limitFor(tightForm, keyboardHeight), bottom)}
        testID={testID}
        onBack={back}
        onScrim={close}
        onDragClose={() => {
          if (held()) return false;
          setGone(true);
          latest.current.onClose?.();
          return true;
        }}
        onGone={() => {
          setDrawnUp(false);
          latest.current.onDismiss?.();
        }}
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

// One question: icon (48 x 48 outline), title, body, then up to two buttons [{label, onPress, variant}]
// (variant: a ValuButton variant, or 'text' for a text button).
// A button with no variant: the dark second button in a pair, the blue button when it is alone (in a
// sheet the confirm button is blue, alone or in a pair; Max, 2026-12-15, the sheet exception to
// DESIGN.md "one filled button per view").
// The question content. Tight (keyboard open on a short phone): no icon, no body text, less space,
// and the two buttons in one row (the confirm button on the right), so the title, the field and
// both buttons stay on the screen, also with an error line under the field. The user read the body
// before the keyboard opened; it comes back when the keyboard closes.
// art (instead of icon): a larger picture with its own size (the identity check pass cards).
// Bottom spacing (device rounds, 2026-12-15): the last text of every question ends the same
// distance above the sheet's end: the label of a filled button sits LABEL_INSET inside its box, so a
// sheet with no button ends its content LABEL_INSET lower than the card padding alone (it ended near
// the home bar / gesture bar). A sheet whose only button is a text button places it as a filled
// button: the label's top where the filled button's top would be (48 under the content), and its
// end as a filled button's label (it sat far below the body text: 48 plus the touch area's inset).
// dense (Sheet `facts`, on a short screen): the mark is small and beside the title, the title has the size of a page title,
// and there is less space, so the facts of a payment or of a change show without a scroll.
function Question({icon, art, title, body, children, buttons, dense}) {
  const styles = useStyles();
  const tight = useContext(SheetTightContext);
  const mark = icon && !tight;
  const pair = buttons.length === 2;
  const ButtonsBox = pair ? PairRow : View;
  const textOnly = buttons.length > 0 && buttons.every(b => b.variant === 'text');
  return (
    <>
      <SheetScroll edge contentContainerStyle={[styles.top, dense && styles.topDense, buttons.length === 0 && !tight && styles.topEnd]}>
        {art && !tight ? art : mark && !dense ? <View style={styles.icon}>{icon}</View> : null}
        <View style={[styles.texts, dense && styles.topDense]}>
          <View style={dense && styles.titleRow}>
            {mark && dense ? React.cloneElement(icon, {size: DENSE_MARK}) : null}
            <Text style={[dense ? type.titlePage : type.titleCard, styles.title, dense && styles.titleDense]} accessibilityRole="header" accessibilityLabel={title}>
              {breakAtDots(title)}
            </Text>
          </View>
          {body && !tight ? <Text style={[type.body, styles.body]}>{body}</Text> : null}
        </View>
        {children}
      </SheetScroll>
      {buttons.length > 0 ? (
        <ButtonsBox
          style={[styles.buttons, textOnly && !tight && styles.buttonsText]}
          {...(pair && tight ? {fixed: styles.buttonsTight} : null)}>
          {buttons.map(b =>
            // variant 'text': a quiet text button (DESIGN.md, Text button), not filled.
            b.variant === 'text' ? (
              <TextLink key={b.label} label={b.label} onPress={b.onPress} testID={b.testID} style={pair ? (tight ? styles.buttonTight : pairButton) : undefined} />
            ) : (
              <ValuButton
                key={b.label}
                icon={b.icon}
                label={b.label}
                onPress={b.onPress}
                variant={b.variant ?? (pair ? 'subtle' : 'accent')}
                testID={b.testID}
                loading={b.loading}
                disabled={b.disabled}
                style={pair ? (tight ? styles.buttonTight : pairButton) : undefined}
              />
            ),
          )}
        </ButtonsBox>
      ) : null}
    </>
  );
}

// swipe: false while the sheet is in the middle of an action; holdsAction: see SheetFrame.
// facts: the user decides on what the sheet shows (an amount, a fee, who controls an ID): on a short screen (360 x 640,
// iPhone SE) it takes the dense form.
const DENSE_MARK = 32;
export default function Sheet({visible, onClose, onDismiss, icon, art, title, body, children, buttons = [], testID, grabber, swipe = true, holdsAction = false, facts = false}) {
  const styles = useStyles();
  const {height} = useWindowDimensions();
  const dense = facts && isShortScreen(height);
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} testID={testID} grabber={grabber} swipe={swipe} holdsAction={holdsAction} ownScroll cardStyle={dense ? styles.questionDense : styles.question} tightCardStyle={styles.questionTight}>
      <Question icon={icon} art={art} title={title} body={body} buttons={buttons} dense={dense}>
        {children}
      </Question>
    </SheetFrame>
  );
}

const useStyles = themedStyles(colors => ({
  // iOS: the stack of the system sheet is in place and takes no room.
  inline: {position: 'absolute', width: 0, height: 0},
  bodyIos: {paddingBottom: 4},
  // Room for the system grabber of iOS.
  grabberSpace: {height: 14},
  // With the header for screen readers (1 high) under it: the content stays at its place.
  grabberSpaceAfterTitle: {height: 13},
  srTitle: {height: 1, alignSelf: 'stretch'},
  // Material 3 drag handle: 32 x 4 in a 36 high row.
  handleRow: {height: 36, alignItems: 'center', justifyContent: 'center'},
  handleRowAfterTitle: {height: 35},
  handle: {width: 32, height: 4, borderRadius: 2, backgroundColor: colors.sheetHandle},
  // The content shrinks inside the sheet when it is higher than the room (then it scrolls).
  fitBody: {flexShrink: 1},
  scroll: {flexGrow: 0, flexShrink: 1},
  // The place of the line is always there, so nothing moves when it shows.
  edge: {borderBottomWidth: 1, borderBottomColor: 'transparent'},
  edgeMore: {borderBottomColor: colors.borderField},
  question: {padding: 24, gap: 48},
  questionDense: {paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16, gap: 24},
  questionTight: {paddingTop: 16, paddingBottom: 16, gap: 16},
  buttonsTight: {flexDirection: 'row-reverse'},
  buttonTight: {flex: 1},
  top: {gap: 16},
  icon: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  texts: {gap: 16},
  topDense: {gap: 12},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 12},
  titleDense: {flex: 1},
  title: {color: colors.text},
  body: {color: colors.text},
  buttons: {gap: 8},
  topEnd: {paddingBottom: LABEL_INSET},
  buttonsText: {marginTop: -LINK_INSET, paddingBottom: LABEL_INSET - LINK_INSET},
}));

export const isAndroid = !IOS;
