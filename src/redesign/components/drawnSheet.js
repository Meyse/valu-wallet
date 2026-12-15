// Android: the Material 3 modal bottom sheet drawn by the app, for a sheet that holds an action that
// must finish (Sheet.js, `holdsAction`; DESIGN.md, Platform: Android > Sheet). The system bottom sheet
// (react-native-screens) cannot refuse a drag: its drag is in native code and hides the sheet during
// the action. This sheet is an RN Modal (its own window over the whole app, also over a full-height
// system sheet), so nothing behind it gets a touch, and the app decides every close.
// The look is the one of the system sheet: bottom edge, full width up to 640, 28 top corners, fill
// #292929 under the navigation area, black scrim at 30 % (the dim of react-native-screens).
// Sheet.js gives the content (handle row, padding) and decides each close; this file draws the chrome.
import React, {createContext, useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Keyboard, Modal, Pressable, StyleSheet, View, useWindowDimensions} from 'react-native';
import {SafeAreaProvider, useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {FadeIn, FadeOut, SlideInDown, SlideOutDown, runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming} from 'react-native-reanimated';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import {colors} from '../theme/tokens';

const MAX_WIDTH = 640;
const RADIUS = 28;
const SCRIM = '#0000004D';

// true while the sheet and the keyboard do not fit on the screen (a short phone, 360 x 640): the
// content takes its tight form (Sheet.js, Question). Sheet.js gives it to the content.
export const SheetTightContext = createContext(false);
// The scrolling body of the sheet (Sheet.js, SheetScroll) reports here whether its content is taller
// than its room (it scrolls). Then a vertical drag that starts below the handle row scrolls the
// content and does not move the sheet; the handle row still drags it. A sheet that fits (every sheet
// at the default text size) drags from anywhere, as before.
export const SheetScrollsContext = createContext(null);
// The handle row at the top of the content (Sheet.js, styles.handleRow).
const HANDLE_ROW = 36;
// keyboard: its height (0: closed). full: the measured height of the sheet in its normal form (0:
// not measured yet). room: the height from the bottom edge to 8 below the status bar. The height of
// the normal form decides, so the form does not switch back and forth.
export const isTight = ({keyboard, fit, full, room}) => !fit && keyboard > 0 && full > 0 && full + keyboard > room;

// The room at the bottom of the sheet, in dp. bar: the bottom safe-area inset measured INSIDE the
// Modal window (ModalInsets): the Modal draws behind the navigation bar, so only its own inset is
// the real bar (the activity's is 0 above a three-button bar below API 35). keyboard: the height
// RN reports (the keyboard top up to the bar, so already without the bar). padding: the bottom
// margin (at least 16, the bar when taller). lift: how far the sheet rises. padding + lift is the
// distance from the screen bottom to the lowest edge of the content: for a keyboard whose top is K
// above the screen bottom (reported K - bar) it is K in gesture and in three-button mode.
export const sheetSpace = ({bar, keyboard}) => ({padding: Math.max(16, bar), lift: keyboard});

// Reads the insets of the Modal window (its own SafeAreaProvider) for the sheet.
function ModalInsets({children}) {
  return children(useSafeAreaInsets());
}

// open: the sheet is on the screen. free: a drag may move the sheet (not during an action). A touch
// that ends on the sheet stops the drag until the next commit: the touch can start the action, and
// its lock comes with that commit (Sheet.js forces one). onBack: Back. onScrim: a tap on the scrim.
// onDragClose: a drag down far or fast enough; it returns false when the sheet stays (it then
// springs back). onGone: the sheet left. render: (tight, keyboard height) => the sheet's content, with
// its handle row (Sheet.js limits its height by both).
export function DrawnSheet({open, free, onBack, onScrim, onDragClose, onGone, fit, render, testID}) {
  const insets = useSafeAreaInsets();
  const {width: screenW, height: screenH} = useWindowDimensions();
  const drag = useSharedValue(0);
  const lift = useSharedValue(0);
  const [height, setHeight] = useState(0);
  const [keyboard, setKeyboard] = useState(0);
  const canDrag = useSharedValue(free);
  const scrolls = useSharedValue(false);
  const reportScrolls = useCallback(value => {
    scrolls.value = value;
  }, [scrolls]);
  useLayoutEffect(() => {
    canDrag.value = free;
  });

  // The drag is set back for each presentation.
  useEffect(() => {
    if (open) drag.value = 0;
  }, [open, drag]);

  // onGone after the sheet left (the Modal window is gone in the same frame).
  const wasOpen = useRef(false);
  const goneRef = useRef(onGone);
  goneRef.current = onGone;
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      const timer = setTimeout(() => goneRef.current?.(), 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  // The Modal window is edge to edge and does not resize or pan for the keyboard: the sheet rises by
  // the reported height (already without the navigation area, which the sheet has as padding), and
  // never under the status bar.
  useEffect(() => {
    // A closed sheet does not hear the keyboard: it opens again without a rise.
    if (!open) {
      setKeyboard(0);
      return undefined;
    }
    const subs = [
      Keyboard.addListener('keyboardDidShow', e => setKeyboard(e.endCoordinates?.height ?? 0)),
      Keyboard.addListener('keyboardDidHide', () => setKeyboard(0)),
    ];
    return () => subs.forEach(sub => sub.remove());
  }, [open]);
  const room = screenH - insets.top - 8;
  const fullHeight = useRef(0);
  const tight = isTight({keyboard, fit, full: fullHeight.current, room});
  // The limit uses the height of the form that is on screen now. Right after a switch of form the
  // measured height is still that of the other form: then there is no limit until the new layout.
  const measuredTight = useRef(false);
  const measured = height > 0 && measuredTight.current === tight;
  const rise = measured ? Math.min(keyboard, Math.max(0, room - height)) : keyboard;
  // The tight form does not rise by the animated value. Its place is part of the layout (`bottom`
  // of the sheet), so the form and the place change in the same frame, both ways. With an animated
  // or a later move, the tight form was behind the keyboard for some frames when the keyboard
  // opened, and the normal form was under the status bar for some frames when it closed.
  const placed = tight ? rise : 0;
  const wasTight = useRef(false);
  useEffect(() => {
    const still = tight || wasTight.current;
    wasTight.current = tight;
    lift.value = still ? 0 : withTiming(rise, {duration: 180});
  }, [rise, tight, lift]);

  const springBack = () => {
    drag.value = withSpring(0, {damping: 20, stiffness: 260});
  };
  const release = () => {
    if (onDragClose() === false) springBack();
  };
  // Down follows the finger; the sheet does not move up. Far enough or fast enough closes.
  const pan = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .failOffsetX([-24, 24])
    // The content scrolls: a touch below the handle row belongs to the scroll.
    .onTouchesDown((e, manager) => {
      const touch = e.allTouches[0];
      if (scrolls.value && touch && touch.y > HANDLE_ROW) manager.fail();
    })
    .onUpdate(e => {
      drag.value = canDrag.value && e.translationY > 0 ? e.translationY : 0;
    })
    // success is false when the system cancelled the drag: the sheet springs back.
    .onEnd((e, success) => {
      if (success !== false && canDrag.value && (e.translationY > 80 || e.velocityY > 800)) runOnJS(release)();
      else drag.value = withSpring(0, {damping: 20, stiffness: 260});
    });
  const moved = useAnimatedStyle(() => ({transform: [{translateY: drag.value - lift.value}]}));
  const maxH = fit ? screenH - insets.top - 16 : undefined;

  return (
    <Modal visible={open} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onBack}>
      {open ? (
        <SafeAreaProvider style={StyleSheet.absoluteFill}>
        <ModalInsets>
        {modal => (
        <GestureHandlerRootView style={StyleSheet.absoluteFill}>
          <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={[StyleSheet.absoluteFill, styles.scrim]}>
            {/* Hidden from accessibility: the handle or a sheet button is the one "Close". Not
                focusable either (a Pressable is focusable by default on Android). */}
            <Pressable style={StyleSheet.absoluteFill} onPress={onScrim} accessible={false} focusable={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="sheet-scrim" />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.duration(320)}
            exiting={SlideOutDown.duration(220)}
            style={[styles.wrap, {width: Math.min(MAX_WIDTH, screenW), bottom: placed}, fit && {maxHeight: maxH}]}
            onLayout={e => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (!tight) fullHeight.current = h;
              measuredTight.current = tight;
              setHeight(h);
            }}>
            <GestureDetector gesture={pan}>
              <Animated.View
                style={[styles.card, moved, fit && {maxHeight: maxH}]}
                onTouchEndCapture={() => {
                  canDrag.value = false;
                }}
                testID={testID ? `${testID}-drawn` : undefined}>
                <SheetScrollsContext.Provider value={reportScrolls}>{render(tight, keyboard, sheetSpace({bar: modal.bottom, keyboard}).padding)}</SheetScrollsContext.Provider>
                {/* The sheet colour goes on below the sheet to the bottom edge. keyboardDidShow comes
                    when the keyboard starts to slide up (and keyboardDidHide after it is gone), so the
                    raised sheet waits above the keyboard for a moment: the gap shows the sheet, not
                    the screen behind. The keyboard covers it; with no keyboard it is off the screen. */}
                <View style={[styles.below, {height: screenH}]} pointerEvents="none" importantForAccessibility="no-hide-descendants" />
              </Animated.View>
            </GestureDetector>
          </Animated.View>
        </GestureHandlerRootView>
        )}
        </ModalInsets>
        </SafeAreaProvider>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {backgroundColor: SCRIM},
  wrap: {position: 'absolute', bottom: 0, alignSelf: 'center'},
  card: {backgroundColor: colors.surface, borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS, elevation: 24},
  below: {position: 'absolute', left: 0, right: 0, top: '100%', backgroundColor: colors.surface},
});
