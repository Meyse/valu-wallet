// Shared layout parts of the redesigned onboarding (Paper p-2-0; Android Brand p-3-0).
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {NavigationContext} from '@react-navigation/native';
import {CardAnimationContext, GestureHandlerRefContext} from '@react-navigation/stack';
import {Gesture, GestureDetector, State} from 'react-native-gesture-handler';
import {AccessibilityInfo, ActivityIndicator, Animated, Keyboard, Platform, Pressable, ScrollView, View, useWindowDimensions} from 'react-native';
import {actionsBottomPad, linkBottomGap} from './shortScreen';
import {Text, TextInput, useStacked} from './Text';
import {FIELD_EDGE, FIELD_LABEL_ROOM_MIN, REVEAL_MARGIN, fieldInView, footerInContentAtRest, isCramped, revealScrollTo, revealTarget} from './revealTarget';
import {BUTTON_HEIGHT} from './ValuButton';
import {ActionsLinkContext} from './bottomActions';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Reanimated, {useAnimatedKeyboard, useAnimatedStyle, useSharedValue} from 'react-native-reanimated';
import {radius, type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import GlassSurface, {GLASS_SUPPORTED} from './GlassSurface';
import Icon from './Icon';
import ValuLogo from './ValuLogo';
import {pressedStyle, rippleClip, useRipples} from './press';
import {holdNoWindowPan} from './windowPan';

const IS_ANDROID = Platform.OS === 'android';
// iOS: 44 pt glass circle (R03 to R13). Android: a Material 3 icon button, a plain icon in a
// 48 dp touch area with a round ripple and no circle (DESIGN.md, Platform: Android).
export const BACK_SIZE = IS_ANDROID ? 48 : 44;
// Android: the soft round fill is 40 dp. The touch area is 4 dp wider on each side (hitSlop), so the
// circle's left edge is the left edge of the button's place.
const BACK_CIRCLE = 40;
// Android: the circle's left edge is at one fixed place on every screen (Android 17 keeps the button
// fixed; the content below keeps its own edge). The 48 dp touch area starts 4 dp further left.
export const BACK_LEFT_ANDROID = 20;
const SIDE = IS_ANDROID ? 16 : 20;

// Top of the back-button row: 8 below the status bar, as in Paper (T62 under a 54 bar, T44 under 36).
export const useTopBarTop = () => {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top, IS_ANDROID ? 24 : 20) + 8;
};

// Content column: 330 wide and centred (Paper L36 on 402, L41 on 412), 36 side gutter on small phones.
export const useColumnWidth = () => {
  const {width} = useWindowDimensions();
  return Math.min(330, width - 72);
};

// Space under the bottom button: Paper puts it 32 above the screen edge on iPhones with a home
// indicator (T792 + 50 on 874) and 46 above it on Android (T819 + 50 on 915).
export const useBottomGap = () => {
  const insets = useSafeAreaInsets();
  if (IS_ANDROID) return insets.bottom + 16;
  return insets.bottom > 0 ? 32 : 16;
};

// Space under a text button that ends a pinned group of actions (Max, 2026-12-17, iPhone check of
// "Do it later"). The filled button alone keeps bottomGap - 8. On an iPhone with a home indicator
// that put the 44-high text button 24 above the screen edge, so its label touched the home indicator
// zone (34). There the text button now ends 4 above that zone, as the second button of the system
// setup screens does. Android and an iPhone with a home button do not change: the group is already
// above the system bar.
export const useLinkBottomGap = () => {
  const insets = useSafeAreaInsets();
  const bottomGap = useBottomGap();
  return IS_ANDROID ? bottomGap - 8 : linkBottomGap(insets.bottom, bottomGap);
};

// One bottom action area for the steps (StepScreen actions, DenseScreen footer; Max, 2026-12-17 and
// 2026-12-18). A filled button alone ends at useBottomGap, the Paper spot. A group that ends with a
// text button ends at useLinkBottomGap, so its filled button sits one row higher. The area knows its
// text button by itself: a TextLink inside it counts itself (bottomActions.js).
// pad: the space under the group; register: the value of ActionsLinkContext around the group.
export function useBottomActions() {
  const bottomGap = useBottomGap();
  const linkGap = useLinkBottomGap();
  const [links, setLinks] = useState(0);
  const register = useCallback(() => {
    setLinks(n => n + 1);
    return () => setLinks(n => n - 1);
  }, []);
  return {pad: actionsBottomPad({link: links > 0, bottomGap, linkGap}), register};
}

// Onboarding screens cross-fade. The fade is on the content, not on the card: once a card has been
// faded, Liquid Glass on it no longer renders (seen on iOS 26.5). The onboarding navigator turns it on.
// The old content is gone in the first 40 % of the move; the new content comes in after 30 %, so
// the two are never readable at the same time.
export const ContentFadeContext = createContext(false);

export function FadeView({style, children, pointerEvents}) {
  const enabled = useContext(ContentFadeContext);
  const card = useContext(CardAnimationContext);
  const current = card?.current?.progress;
  const next = card?.next?.progress;
  const opacity = useMemo(() => {
    if (!enabled || !current) return null;
    const incoming = current.interpolate({inputRange: [0.3, 1], outputRange: [0, 1], extrapolate: 'clamp'});
    if (!next) return incoming;
    return Animated.multiply(
      incoming,
      next.interpolate({inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: 'clamp'}),
    );
  }, [enabled, current, next]);
  if (!opacity) {
    return (
      <View style={style} pointerEvents={pointerEvents}>
        {children}
      </View>
    );
  }
  return (
    <Animated.View style={[style, {opacity}]} pointerEvents={pointerEvents}>
      {children}
    </Animated.View>
  );
}

// iOS: the round glass icon button (back, close, the Home scan button). The icon is inside the
// glass and the glass is interactive, so iOS plays its own press effect (DESIGN.md, Platform: iOS).
// Below iOS 26 there is no glass: the plain circle dims on a press.
export function GlassIconButton({onPress, onPressIn, icon, label, testID, disabled}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={onPressIn}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      testID={testID}
      style={({pressed}) => [styles.backHit, pressed && !GLASS_SUPPORTED && {opacity: 0.7}]}>
      <GlassSurface style={styles.back}>{icon ? <Icon name={icon} /> : null}</GlassSurface>
    </Pressable>
  );
}

// iOS: ONE glass back button for a whole stack, above the cards (DESIGN.md, Platform: iOS). It
// never moves: the screens slide under it, as in the iOS 26 navigation bar. The BackButton of the
// screen in focus gives it the icon, the label and the action, and keeps its place in the screen's
// top bar empty. Used around the Home stack (HomeShell), Onboarding and Backup.
// - From a screen with no back button: the glass materializes in place (UIKit), the icon fades in.
// - To a screen with no back button: the icon fades out, then the glass dematerializes in place.
// - Between two screens with a back button: nothing moves; a new icon (back to close) cross-fades.
// - Swipe back: the button shows the icon of the screen under the finger until the stack pops
//   (16 ms after the release); a cancelled swipe changes nothing.
// - Under a system sheet over the whole stack (a credential over Activity): the button stays. The
//   screen gets its focus back only after the close slide of the sheet, so a button that had gone
//   would come in about a second late, on a page that is already in view.
// A glass view on a card cannot do this: a faded card stops its glass, a removed glass fades out
// slowly over the next screen, and a glass that moves with the card is a second button during
// the move (iOS 26.5). Each press closes the keyboard while the finger is down: closing it costs
// the UI thread a few frames, and during the move that shows as a stop.
// A SharedBack inside another one (Backup and Add account in the Home stack) draws no button: its
// screens give theirs to the outer one, while `visible`.
// The button runs only the action of the screen that had it when the touch started: a scan that
// opens the next screen while Close is held does not make the release go back, also when the finger
// slides off the button and back (React Native calls onPressIn again at the return).
// VoiceOver and UI tests find the empty place in the screen's top bar, not the fixed button: the
// place is the accessible button, in the screen's own order (before the content, as before), and
// a tap on it lands on the fixed button above it.
const SharedBackContext = createContext(null);
const SharedBackShownContext = createContext(false);

// iOS 26 Settings, measured at 60 fps (2026-12-12): from a screen with no back button the disc is
// full after 200 to 370 ms and the chevron is in after 300 to 450 ms; back to such a screen the
// chevron is gone after 70 to 120 ms and the disc after about 370 ms.
const DISC_IN_MS = 250;
const ICON_IN_DELAY_MS = 80;
const ICON_IN_MS = 260;
const ICON_OUT_MS = 90;
const DISC_OUT_MS = 280;
// The next screen claims the button in the same pass of effects as the blur of the last one, or
// soon after: the button waits this long before it goes.
const RELEASE_MS = 32;
// A press that starts a transition (its screen loses focus) locks the screen it moved to until the
// transition has nearly ended: a fast second tap does not go back two screens. A press that stays
// on the screen (Backup words: the previous page) locks nothing, and a screen that another control
// opens after that (or a button that empties) ends the lock.
export const PRESS_LOCK_MS = 450;
const NO_LOCK = {from: null, to: null, until: 0};

export function SharedBack({visible = true, children}) {
  const outer = useContext(SharedBackContext);
  if (IS_ANDROID) return children;
  if (outer) {
    return (
      <NestedBack outer={outer} visible={visible}>
        {children}
      </NestedBack>
    );
  }
  return <FixedBack visible={visible}>{children}</FixedBack>;
}

function NestedBack({outer, visible, children}) {
  const claim = useRef(null);
  const shown = useRef(visible);
  const outerShown = useContext(SharedBackShownContext);
  const api = useMemo(
    () => ({
      set: (id, next) => {
        claim.current = {id, next};
        if (shown.current) outer.set(id, next);
      },
      clear: id => {
        if (claim.current?.id !== id) return;
        claim.current = null;
        outer.clear(id);
      },
      press: id => shown.current && outer.press(id),
      covered: outer.covered,
    }),
    [outer],
  );
  useEffect(() => {
    shown.current = visible;
    const c = claim.current;
    if (!c) return;
    if (visible) outer.set(c.id, c.next);
    else outer.clear(c.id);
  }, [visible, outer]);
  return (
    <SharedBackContext.Provider value={api}>
      <SharedBackShownContext.Provider value={outerShown && visible}>{children}</SharedBackShownContext.Provider>
    </SharedBackContext.Provider>
  );
}

function FixedBack({visible, children}) {
  const top = useTopBarTop();
  // The screen that holds this whole stack (iOS Home: RedesignMain in the sheet stack).
  const stackScreen = useContext(NavigationContext);
  const [entry, setEntry] = useState(null);
  const owner = useRef(null);
  const latest = useRef(null);
  const release = useRef(null);
  const mounted = useRef(true);
  // The screen that had the button when the touch started.
  const touchOwner = useRef(null);
  // The last press that moved: its screen, the screen it moved to (the next to claim the button)
  // and the end of its lock.
  const lock = useRef(NO_LOCK);
  const api = useMemo(() => {
    // Screen `id` still has the button and still has focus. The focus comes from the navigation
    // state, which changes at once: a second tap that comes before React has handled the first one
    // (the JS thread is busy with the transition) does nothing.
    const holds = id => id != null && owner.current === id && !!latest.current?.focused();
    // An earlier press (or swipe) moved to this screen: wait for the end of its transition.
    const locked = id => Date.now() < lock.current.until && lock.current.to === id;
    return {
      set: (id, next) => {
        const l = lock.current;
        if (id !== l.from && Date.now() < l.until) {
          if (l.to === null) lock.current = {...l, to: id};
          else if (l.to !== id) lock.current = NO_LOCK;
        }
        clearTimeout(release.current);
        owner.current = id;
        latest.current = next;
        setEntry(next);
      },
      clear: id => {
        if (owner.current !== id) return;
        owner.current = null;
        latest.current = null;
        clearTimeout(release.current);
        // The screens unmount after the stack: no timer then.
        if (!mounted.current) return;
        release.current = setTimeout(() => {
          if (owner.current !== null) return;
          setEntry(null);
          lock.current = NO_LOCK;
        }, RELEASE_MS);
      },
      // Runs the action of screen `id` if it holds the button and is not locked.
      press: id => {
        if (!holds(id) || locked(id)) return;
        const l = lock.current;
        lock.current = {from: id, to: null, until: Date.now() + PRESS_LOCK_MS};
        latest.current.press();
        // The press stayed on its screen: no lock.
        if (holds(id)) lock.current = l;
      },
      // A drag on the button, under the same rules as a press: the swipe of the card of screen
      // `id`, or null (the drag does nothing).
      drag: id => (holds(id) && !locked(id) ? cardSwipe(latest.current.card) : null),
      holds,
      // The whole stack lost the focus, not one of its screens to another.
      covered: () => !!stackScreen && !stackScreen.isFocused(),
      // A completed swipe locks the screen it uncovers, as a press that moved does. If the stack
      // springs the card back instead, the lock holds nothing (its screen is `from`).
      swiped: id => {
        lock.current = {from: id, to: null, until: Date.now() + PRESS_LOCK_MS};
      },
    };
  }, [stackScreen]);
  // The stack moved to another screen while it was covered: the kept button goes.
  useEffect(
    () =>
      stackScreen?.addListener('focus', () => {
        if (owner.current && !latest.current.focused()) api.clear(owner.current);
      }),
    [stackScreen, api],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(release.current);
    };
  }, []);
  // Once per touch, when it starts: onPressIn comes again when the finger returns onto the button.
  // A second finger that lands while another is down takes nothing from the first one's screen:
  // that touch runs no action.
  const touchStart = useCallback(e => {
    touchOwner.current = e?.nativeEvent?.touches?.length > 1 ? null : owner.current;
  }, []);
  const press = useCallback(() => api.press(touchOwner.current), [api]);
  // A drag belongs to the screen that had the button at the touch start. The touch is the drag's
  // from its start: its release runs no Back (iOS cancels the press then too).
  const drag = useMemo(
    () => ({
      start: () => {
        const id = touchOwner.current;
        touchOwner.current = null;
        const swipe = api.drag(id);
        return swipe && {...swipe, id};
      },
      holds: api.holds,
      swiped: api.swiped,
    }),
    [api],
  );
  return (
    <SharedBackContext.Provider value={api}>
      <SharedBackShownContext.Provider value={visible}>{children}</SharedBackShownContext.Provider>
      <FixedBackButton
        entry={visible ? entry : null}
        top={top}
        onTouchStart={touchStart}
        onPress={press}
        drag={drag}
      />
    </SharedBackContext.Provider>
  );
}

// The card swipe of the stack (its PanGestureHandler) gets only the touches that start on the card.
// The fixed button is above the cards, so a drag that starts on it would move nothing. As in
// Settings, the drag moves the screen: the button passes its pan to the card's own handler, which
// decides as for an edge swipe (the same distance and speed to complete, the same spring back).
// Only the screen's own card, read when the drag starts: its swipe must be on then (not
// gestureEnabled: false, not the first screen of a stack), it must move from left to right and it
// must be at rest (no transition of its own runs). Anything else, the drag does nothing. A flow in
// the Home stack (Backup) is never moved as a whole: on its first screen the drag does nothing.
// The card handler's callback and its gesture value are not a public API of
// @react-navigation/stack: cardSwipe returns null when they are not there or not of the expected
// shape (stackSwipe.unit.test.js checks them on the installed version).
export function cardSwipe(card) {
  const props = card?.current?.props;
  // activeOffsetX 5: a card that the stack moves from left to right, not a modal that moves down.
  if (props?.enabled !== true || !(props.activeOffsetX > 0)) return null;
  const value = props.onGestureEvent?._argMapping?.[0]?.nativeEvent?.translationX;
  const onState = props.onHandlerStateChange;
  if (typeof value?.setValue !== 'function' || typeof value.__getValue !== 'function') return null;
  if (typeof onState !== 'function' || !(Math.abs(value.__getValue()) < 1)) return null;
  return {value, onState};
}

function useButtonSwipe(drag, enabled, onDrag) {
  const swipe = useRef(null);
  return useMemo(() => {
    // Ends the drag on the card: END lets the stack decide as after an edge swipe, CANCELLED springs
    // the card back. Later events of the touch do nothing.
    const finish = (state, e) => {
      const s = swipe.current;
      swipe.current = null;
      if (!s) return;
      onDrag(false);
      s.onState({
        nativeEvent: {
          state,
          translationX: e.translationX,
          translationY: e.translationY,
          velocityX: e.velocityX,
          velocityY: e.velocityY,
        },
      });
    };
    // The screen of the drag lost the button or its focus (a scan opened the next screen): its card
    // goes back.
    const holds = e => {
      if (swipe.current && !drag.holds(swipe.current.id)) finish(State.CANCELLED, e);
      return swipe.current;
    };
    // The activation of the stack's card pan (gestureActivationCriteria, left to right): a touch
    // that ends before 5 points to the right is a tap.
    return Gesture.Pan()
      .withTestId('fixed-back-swipe')
      .enabled(enabled)
      .runOnJS(true)
      .activeOffsetX(5)
      .failOffsetY([-20, 20])
      // One finger: a second one fails the pan before it starts.
      .maxPointers(1)
      .onStart(e => {
        swipe.current = drag.start();
        if (!swipe.current) return;
        onDrag(true);
        swipe.current.onState({nativeEvent: {state: State.ACTIVE, translationX: e.translationX, translationY: e.translationY}});
      })
      .onUpdate(e => holds(e)?.value.setValue(e.translationX))
      .onEnd((e, success) => {
        const s = holds(e);
        if (s && success) drag.swiped(s.id);
        finish(success ? State.END : State.CANCELLED, e);
      })
      .onFinalize(e => finish(State.CANCELLED, e));
  }, [drag, enabled, onDrag]);
}

function FixedBackButton({entry, top, onTouchStart, onPress, drag}) {
  const styles = useStyles();
  const on = !!entry;
  // While the card moves with the finger, the glass is not interactive: iOS ends its press state, as
  // Settings does when the drag takes over. It is interactive again at the release, before the
  // stack pops (16 ms later) and so before the glass can go.
  const [dragged, setDragged] = useState(false);
  // On while the button is: whether the card can swipe is read when a drag starts.
  const pan = useButtonSwipe(drag, on, setDragged);
  // While it goes, the button keeps the icon and the label it had.
  const last = useRef(entry);
  if (entry) last.current = entry;
  const shown = last.current;
  const [glass, setGlass] = useState(on);
  const [icon, setIcon] = useState(shown?.icon);
  const iconOpacity = useRef(new Animated.Value(on ? 1 : 0)).current;
  // Below iOS 26 the disc is a plain circle: it can fade.
  const disc = useRef(new Animated.Value(on ? 1 : 0)).current;
  const glassRef = useRef(glass);
  glassRef.current = glass;
  const nextIcon = shown?.icon;
  useEffect(() => {
    let timer;
    const fade = (value, toValue, duration, delay = 0) =>
      Animated.timing(value, {toValue, duration, delay, useNativeDriver: true});
    if (on && !glassRef.current) {
      setIcon(nextIcon);
      setGlass(true);
      if (!GLASS_SUPPORTED) fade(disc, 1, DISC_IN_MS).start();
      fade(iconOpacity, 1, ICON_IN_MS, ICON_IN_DELAY_MS).start();
    } else if (on) {
      if (nextIcon === icon) {
        fade(iconOpacity, 1, ICON_IN_MS).start();
      } else {
        fade(iconOpacity, 0, ICON_OUT_MS).start(({finished}) => {
          if (!finished) return;
          setIcon(nextIcon);
          fade(iconOpacity, 1, ICON_IN_MS).start();
        });
      }
    } else if (glassRef.current) {
      fade(iconOpacity, 0, ICON_OUT_MS).start();
      timer = setTimeout(() => {
        setGlass(false);
        if (!GLASS_SUPPORTED) fade(disc, 0, DISC_OUT_MS).start();
      }, ICON_OUT_MS);
    }
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, nextIcon]);
  // Hidden from VoiceOver: the screen's empty place is the accessible button (BackButton).
  return (
    <Animated.View
      pointerEvents={on ? 'box-none' : 'none'}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.sharedGlass, {top}, !GLASS_SUPPORTED && {opacity: disc}]}>
      <GestureDetector gesture={pan}>
        <Pressable
          onPress={onPress}
          onPressIn={Keyboard.dismiss}
          onTouchStart={onTouchStart}
          disabled={!on}
          accessibilityRole="button"
          accessibilityLabel={shown?.label}
          hitSlop={4}
          style={({pressed}) => [styles.backHit, pressed && !GLASS_SUPPORTED && {opacity: 0.7}]}>
          <GlassSurface
            style={styles.back}
            on={glass}
            interactive={!dragged}
            duration={glass ? DISC_IN_MS : DISC_OUT_MS}>
            {icon ? (
              <Animated.View style={{opacity: iconOpacity}}>
                <Icon name={icon} />
              </Animated.View>
            ) : null}
          </GlassSurface>
        </Pressable>
      </GestureDetector>
    </Animated.View>
  );
}

// The close button of an iOS system sheet: iOS moves the whole sheet as one layer and the glass
// renders while it slides, so the glass shows from the first frame of the open. At the close the
// plain circle stands in at once: with the glass kept during the close, the Scan QR sheet (live
// camera behind the glass) started to close almost 1 s late on an iPhone (2026-12-12).
function useSheetGlass(navigation, sheet) {
  const [rest, setRest] = useState(true);
  useEffect(() => {
    if (!navigation || !sheet) return undefined;
    let timer;
    const settle = () => {
      clearTimeout(timer);
      setRest(true);
    };
    const move = () => {
      clearTimeout(timer);
      setRest(false);
    };
    const offs = [
      navigation.addListener('transitionStart', e => e.data?.closing && move()),
      navigation.addListener('transitionEnd', e => (e.data?.closing ? move() : settle())),
      navigation.addListener('gestureStart', move),
      navigation.addListener('gestureCancel', settle),
      navigation.addListener('blur', move),
      // A sheet uncovered by another one gets no transition event of its own.
      navigation.addListener('focus', () => {
        clearTimeout(timer);
        timer = setTimeout(settle, 550);
      }),
    ];
    return () => {
      clearTimeout(timer);
      offs.forEach(off => off());
    };
  }, [navigation, sheet]);
  return rest || !sheet;
}

// Opens the keyboard once the screen has arrived. Focus during the move loads the keyboard while
// the card and the glow animate, and on iOS that blocks the UI thread (measured: 0.4 to 1.1 s on
// the simulator), so the move stops and then jumps.
export function useFocusOnArrival(focus) {
  const navigation = useContext(NavigationContext);
  const latest = useRef(focus);
  latest.current = focus;
  useEffect(() => {
    if (!navigation) return undefined;
    let alive = true;
    const off = navigation.addListener('transitionEnd', e => {
      if (!e.data?.closing) requestAnimationFrame(() => alive && latest.current());
    });
    return () => {
      alive = false;
      off();
    };
  }, [navigation]);
}

// The back (or close) button of a screen. iOS: in a stack with a SharedBack, the screen gives the
// shared button its icon and action and keeps an empty place for it. systemSheet: the close button
// of an iOS system sheet (a formSheet screen); it keeps its own glass (useSheetGlass). Android: a
// Material 3 icon button with the ripple, on the screen.
export function BackButton({onPress, icon = 'back', label = 'Back', testID = 'redesign-back', systemSheet = false}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const navigation = useContext(NavigationContext);
  const sharedBack = useContext(SharedBackContext);
  const sharedShown = useContext(SharedBackShownContext);
  const card = useContext(GestureHandlerRefContext);
  const shared = !systemSheet && sharedBack;
  const glass = useSheetGlass(navigation, systemSheet);
  const press = useRef(onPress);
  press.current = onPress;
  // The shared button shows this screen's icon and runs its action while the screen has focus.
  useEffect(() => {
    if (!shared) return undefined;
    const id = press;
    const focused = () => !navigation || navigation.isFocused();
    const claim = () => shared.set(id, {icon, label, testID, focused, card, press: () => press.current?.()});
    if (!navigation || navigation.isFocused()) claim();
    const offs = navigation
      ? [navigation.addListener('focus', claim), navigation.addListener('blur', () => shared.covered() || shared.clear(id))]
      : [];
    return () => {
      offs.forEach(off => off());
      shared.clear(id);
    };
  }, [shared, navigation, icon, label, testID, card]);
  // The test ID moves with the card: a UI test that taps it by its place taps after the move ends.
  if (shared) {
    return (
      <View
        style={styles.backHit}
        accessible={sharedShown}
        accessibilityElementsHidden={!sharedShown}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={sharedShown ? testID : undefined}
        onAccessibilityTap={() => shared.press(press)}
      />
    );
  }
  if (!IS_ANDROID && glass) {
    return <GlassIconButton onPress={onPress} onPressIn={Keyboard.dismiss} icon={icon} label={label} testID={testID} />;
  }
  const glyph = <Icon name={IS_ANDROID && icon === 'back' ? 'backAndroid' : icon} />;
  if (IS_ANDROID) {
    // ONE pressable: the 48 x 48 dp touch and TalkBack target, the only clickable, focusable node.
    // The 40 dp circle inside it is a plain View. The -4 margins keep the circle on the content edge
    // and the row at 40 dp. The ripple is borderless with radius 20 and drawn as the foreground of the
    // pressable, centred on the circle: round, over the fill, and never outside the circle.
    return (
      <Pressable
        onPress={onPress}
        onPressIn={Keyboard.dismiss}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={testID}
        android_ripple={{...RIPPLE, borderless: true, radius: BACK_CIRCLE / 2}}
        style={styles.backTouchAndroid}>
        <FadeView style={styles.backAndroid}>{glyph}</FadeView>
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      onPressIn={Keyboard.dismiss}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      testID={testID}
      android_ripple={{...RIPPLE, borderless: true, radius: BACK_CIRCLE / 2}}
      style={({pressed}) => [styles.backHit, pressed && {opacity: 0.7}]}>
      <FadeView style={[styles.back, styles.backPlain]}>{glyph}</FadeView>
    </Pressable>
  );
}

export function ProgressBar({done, total, style}) {
  const styles = useStyles();
  const pct = `${Math.round((done / total) * 10000) / 100}%`;
  return (
    <View
      style={[styles.track, style]}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${done} of ${total}`}
      accessibilityValue={{min: 0, max: total, now: done}}>
      <View style={[styles.fill, {width: pct}]} />
    </View>
  );
}

// The "Scan QR" pill (R03, R03e): fill #00000052, 44 high.
export function PillButton({icon, label, onPress, testID}) {
  const colors = useColors();
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  return (
    <Pressable
      hitSlop={2}
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      android_ripple={RIPPLE}
      style={({pressed}) => [rippleClip, styles.pill, pressedStyle(pressed, {opacity: 0.8})]}>
      {icon ? <Icon name={icon} /> : null}
      <Text style={[type.bodyStrong, {color: colors.text}]}>{label}</Text>
    </Pressable>
  );
}

// A text action at the right of the top bar ("Reorder" / "Done" on Manage accounts), in the form of
// each platform. iOS: the iOS 26 bar button with a title, a capsule of interactive Liquid Glass
// (DESIGN.md, Platform: iOS; below iOS 26 a plain capsule that dims on a press). Android: a Material 3
// text button in the top app bar, no fill, a ripple inside its 48 dp touch area (Platform: Android).
export function HeaderButton({label, onPress, testID, disabled = false}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const text = (
    // a11y-reason: the label sits in the fixed-height top bar (44 pt / 48 dp, it cannot grow); it
    // stops at 150 %, as the Android tab bar labels. A disabled button (an inactive control, WCAG
    // 1.4.3 exception) is dimmed to 40 %.
    <Text style={[type.bodyStrong, styles.headerLabel, disabled && styles.headerLabelOff]} numberOfLines={1} maxFontSizeMultiplier={1.5}>
      {label}
    </Text>
  );
  if (IS_ANDROID) {
    return (
      <Pressable
        onPress={disabled ? undefined : onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{disabled}}
        testID={testID}
        android_ripple={disabled ? undefined : RIPPLE}
        style={[rippleClip, styles.headerAndroid]}>
        {text}
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{disabled}}
      hitSlop={4}
      testID={testID}
      style={({pressed}) => [pressed && !disabled && !GLASS_SUPPORTED && {opacity: 0.7}]}>
      <GlassSurface style={styles.headerIos} interactive={!disabled}>{text}</GlassSurface>
    </Pressable>
  );
}

// iOS: the confirm action of a full-height system sheet, at the right of its top row ("Accept",
// "Continue"; decision of 2026-12-15, as the confirm button of an iOS 26 sheet such as New Contact).
// A capsule of interactive Liquid Glass with the accent tint; below iOS 26, and while the sheet
// moves (useSheetGlass), a plain capsule in the accent fill. Disabled: no tint and a dimmed label;
// an opacity on the glass would stop the glass. Loading: the spinner takes the place of the label
// and the capsule keeps its width (the spinner gets the measured width of the label).
export function SheetConfirmButton({label, onPress, disabled = false, loading = false, testID, onLayout}) {
  const colors = useColors();
  const styles = useStyles();
  const navigation = useContext(NavigationContext);
  const glass = useSheetGlass(navigation, true) && GLASS_SUPPORTED;
  const off = disabled || loading;
  // The spinner takes the measured width of the label.
  const [labelWidth, setLabelWidth] = useState(0);
  const content = loading ? (
    <View style={{minWidth: labelWidth}}>
      <ActivityIndicator color={disabled ? colors.text : colors.textOnAccent} />
    </View>
  ) : (
    // a11y-reason: the label sits in the fixed-height top row (44 pt); it stops at 150 %. A disabled
    // button (an inactive control, WCAG 1.4.3 exception) has the secondary text colour.
    <Text
      style={[type.bodyStrong, styles.confirmLabel, disabled && styles.confirmLabelOff]}
      numberOfLines={1}
      maxFontSizeMultiplier={1.5}
      onLayout={e => setLabelWidth(e.nativeEvent.layout.width)}>
      {label}
    </Text>
  );
  return (
    <Pressable
      onPress={onPress}
      onPressIn={Keyboard.dismiss}
      disabled={off}
      onLayout={onLayout}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{disabled: off, busy: loading}}
      hitSlop={4}
      testID={testID}
      style={({pressed}) => [pressed && !glass && {opacity: 0.7}]}>
      {glass ? (
        <GlassSurface style={styles.headerIos} tint={disabled ? undefined : colors.accentFill} interactive={!off}>
          {content}
        </GlassSurface>
      ) : (
        <View style={[styles.headerIos, {backgroundColor: disabled ? colors.fillGlass : colors.accentFill}]}>{content}</View>
      )}
    </Pressable>
  );
}

// A round icon button at the right of the top row of a full-height sheet or page ("More options"; transfer/): the
// form of the close button at its left. iOS: interactive Liquid Glass, a plain circle before iOS 26 and while the
// sheet moves. Android: the 40 dp circle of the back button in a 48 dp touch area. children: the icon, 24.
export function TopIconButton({label, onPress, testID, children}) {
  const {RIPPLE} = useRipples();
  const styles = useStyles();
  const navigation = useContext(NavigationContext);
  const glass = useSheetGlass(navigation, true) && GLASS_SUPPORTED;
  if (IS_ANDROID) {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID} android_ripple={{...RIPPLE, borderless: true, radius: BACK_CIRCLE / 2}} style={styles.backTouchAndroid}>
        <View style={styles.backAndroid}>{children}</View>
      </Pressable>
    );
  }
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} testID={testID} style={({pressed}) => [styles.backHit, pressed && !glass && {opacity: 0.7}]}>
      {glass ? <GlassSurface style={styles.back}>{children}</GlassSurface> : <View style={[styles.back, styles.backPlain]}>{children}</View>}
    </Pressable>
  );
}

// Back button + thin progress bar (+ an optional pill at the right).
// Android: the circle of the back button is at BACK_LEFT_ANDROID on every screen. iOS: unchanged.
// Screen reader order (TalkBack, 2026-12-14): the screens draw the top bar after their content, so it
// stays on top. Android does not read in tree order: it sorts the children of each view by place
// (top, then left; on a tie the larger view first). The content (full screen, at 0, 0) came first
// and Back was the last stop. The frame below starts 1 dp left of the screen edge, at the top: it
// sorts before any sibling that starts at the edge, so Back and the actions are the first stops. The
// frame draws nothing and takes no touch (box-none); the bar is at the same place as before.
export function TopBar(props) {
  const styles = useStyles();
  const top = useTopBarTop();
  return (
    <View style={[styles.topBarFrame, {height: top + BACK_SIZE}]} pointerEvents="box-none" collapsable={false} testID="top-bar-frame">
      <TopBarRow {...props} top={top} />
    </View>
  );
}

function TopBarRow({onBack, progress, right, backIcon, backLabel, backTestID, top}) {
  const styles = useStyles();
  const barLeft = IS_ANDROID ? BACK_LEFT_ANDROID : SIDE;
  const {width} = useWindowDimensions();
  // Paper: bar from x 80; iOS ends 80 from the right edge (W242 on 402), Android 16 (W316 on 412).
  // With the Scan QR pill the bar stops 36 before the pill (W176 on 402).
  const rightGap = right ? SIDE + 110 + 36 : IS_ANDROID ? 16 : 80;
  const barWidth = Math.max(40, width - 80 - rightGap);
  return (
    <View style={[styles.topBar, {top, left: barLeft + FRAME_OUT, right: SIDE}]} pointerEvents="box-none">
      {onBack ? (
        <BackButton onPress={onBack} icon={backIcon} label={backLabel} testID={backTestID} />
      ) : (
        <View style={{width: IS_ANDROID ? BACK_CIRCLE : BACK_SIZE}} />
      )}
      {progress ? (
        <FadeView style={{position: 'absolute', left: 80 - barLeft, width: barWidth}}>
          <ProgressBar done={progress[0]} total={progress[1]} />
        </FadeView>
      ) : null}
      {right ? <FadeView style={styles.right}>{right}</FadeView> : null}
    </View>
  );
}

// Dense step (R03, R03e, R04 to R13): top bar, scrolling content column, bottom button.
// iOS: the button rides on the keyboard by a transform, frame by frame on the UI thread.
// KeyboardAvoidingView does not animate its padding on the New Architecture: the button was covered
// by the rising keyboard and then jumped above it. A height animated per frame was uneven (layout
// each frame). The scroll area ends above the keyboard once it starts to rise (one layout change).
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardWillShow', e => setHeight(e.endCoordinates.height)),
      Keyboard.addListener('keyboardWillHide', () => setHeight(0)),
    ];
    return () => subs.forEach(sub => sub.remove());
  }, []);
  return height;
}

// Paper: with the keyboard open, the button sits 12 above the keyboard.
const KEYBOARD_GAP = 12;
// Paper: the title sits 8 below the top of the scroll area when the keyboard is open.
const TITLE_TOP = 8;
const CONTENT_TOP = 32;
// The space above the pinned footer (styles.footer paddingTop).
const FOOTER_TOP = 12;

// Scrolls the focused field into view above the button (a screen calls it when a field gets focus
// while the keyboard is open). Both DenseScreen versions give it.
const RevealFocusedContext = createContext(null);
// Scrolls a view (an error that appears under a field) into view above the button or the keyboard,
// when its end is out of view. Both DenseScreen versions give it; ErrorText uses it.
const RevealViewContext = createContext(null);
// The iOS DenseScreen's ref for StepBlock (the step's own content, without the next steps of StepList).
const BlockEndContext = createContext(null);

// Large text with the keyboard open (iOS, and Android since its QA of mockup v2): the button ends
// the scrolling content. The next steps (a list nobody reads while typing) leave, so the button follows the fields at once (iOS QA: on a
// 375 x 667 phone the button sat a whole screen below the field, behind the keyboard).
const InlineFooterContext = createContext(false);
// Room under a revealed view.
const VIEW_MARGIN = 16;

// For a field inside a DenseScreen: call the returned function from onFocus. A short wait lets the
// focus settle; a field that gets focus with the keyboard closed is shown by the keyboard move.
// extra: more room under the field, for something that belongs to it (the strength meter).
// tailRoom (Android, large text, button in the content; revealTarget): how much of the field's
// bottom stays in view at least. iOS ignores it.
export function useRevealOnFocus(extra = 0, tailRoom = undefined) {
  const reveal = useContext(RevealFocusedContext);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return useCallback(() => {
    clearTimeout(timer.current);
    if (reveal) timer.current = setTimeout(() => reveal(extra, tailRoom), 100);
  }, [reveal, extra, tailRoom]);
}

// pinFooter with the keyboard closed (footerInContentAtRest; Max, 2026-12-18): true when what must
// show on arrival does not fit above the pinned footer; the footer then ends the scrolling content
// until the keyboard opens. restEnd (DenseScreen prop): returns the view whose end must show (the
// first field, under the heading); content: the scrolling column; pad: the space under the pinned
// footer at rest (useBottomActions). The heights are taken with the keyboard closed: onRoot (the
// whole screen), onFooter (the footer's own group, pinned or in the content: so a smaller text size
// brings it back). The pinned footer adds its gaps: FOOTER_TOP above, pad under.
function useFooterInContentAtRest({pinFooter, restEnd, keyboardOpen, content, pad}) {
  const enabled = !!pinFooter && typeof restEnd === 'function';
  const [inContent, setInContent] = useState(false);
  const now = useRef(false);
  now.current = inContent;
  const open = useRef(keyboardOpen);
  open.current = keyboardOpen;
  const sizes = useRef({root: 0, footer: 0});
  const scrollTop = useTopBarTop() + BACK_SIZE + 8;
  const check = useCallback(() => {
    if (!enabled || open.current || !content.current) return;
    const node = restEnd();
    const {root, footer: group} = sizes.current;
    if (!node || !(root > 0) || !(group > 0)) return;
    node.measureLayout(
      content.current,
      (x, y, w, h) => {
        if (open.current) return;
        const footer = FOOTER_TOP + group + pad;
        const next = footerInContentAtRest({end: CONTENT_TOP + y + h + FIELD_EDGE, area: root - scrollTop, footer});
        if (next !== now.current) setInContent(next);
      },
      () => {},
    );
  }, [enabled, restEnd, content, scrollTop, pad]);
  // The keyboard closes: the field may have grown while it was open (a long key on several lines),
  // with no new screen or footer size to ask again.
  useEffect(() => {
    if (keyboardOpen || !enabled) return undefined;
    const frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [keyboardOpen, enabled, check]);
  const measure = key => e => {
    if (open.current) return;
    sizes.current[key] = e.nativeEvent.layout.height;
    check();
  };
  return {inContent: enabled && inContent && !keyboardOpen, check, onRoot: measure('root'), onFooter: measure('footer')};
}

function DenseScreenIos({topBar, children, footer, scrollRef, keyboardBar = null, keepHeading = false, pinFooter = false, restEnd, scrollBar = false}) {
  const styles = useStyles();
  const top = useTopBarTop();
  const column = useColumnWidth();
  // The footer is the step's bottom action area (useBottomActions); with the keyboard open it rides
  // KEYBOARD_GAP above the keyboard (and above the keyboard bar, when the screen has one).
  const {pad: bottomGap, register: countLink} = useBottomActions();
  const keyboard = useAnimatedKeyboard();
  const keyboardHeight = useKeyboardHeight();
  const bar = useKeyboardBarHeight(keyboardBar, keyboardHeight > 0);
  const lift = h => (h > 0 ? Math.max(0, h + bar.height + KEYBOARD_GAP - bottomGap) : 0);
  const ownScroll = useRef(null);
  const content = useRef(null);
  const title = useRef(null);
  const size = useRef({full: 0, content: 0});
  const marginNow = useRef(0);
  const setScroll = node => {
    ownScroll.current = node;
    if (typeof scrollRef === 'function') scrollRef(node);
    else if (scrollRef) scrollRef.current = node;
  };
  // Large system text with the keyboard open: the button is the end of the scrolling content, not a
  // bar on the keyboard, so the fields keep the room (a large button left a window of a few lines).
  const stacked = useStacked();
  const inline = stacked && keyboardHeight > 0 && !!footer && !pinFooter;
  // pinFooter, keyboard closed: the footer ends the content when the heading and the first field do
  // not fit above it (useFooterInContentAtRest).
  const rest = useFooterInContentAtRest({pinFooter, restEnd, keyboardOpen: keyboardHeight > 0, content, pad: bottomGap});
  const footerInContent = inline || (!!footer && rest.inContent);
  const margin = inline ? keyboardHeight + bar.height : lift(keyboardHeight);
  marginNow.current = margin;
  const inlineNow = useRef(false);
  inlineNow.current = inline;
  const blockEnd = useRef(null); // StepBlock (BlockEndContext)
  const offset = useRef(0); // current scroll position
  const goal = useRef(0); // last position this screen scrolled to while the keyboard is open
  const extraRoom = useRef(0); // the focused field's extra room (useRevealOnFocus)
  // Scrolls so the focused field shows in full above the button, and never higher than `base`.
  const fit = useCallback(base => {
    const visible = size.current.full - marginNow.current;
    const max = Math.max(0, size.current.content - visible);
    const go = y => {
      const to = Math.min(max, Math.max(0, y));
      goal.current = to;
      if (Math.abs(to - offset.current) > 1) ownScroll.current?.scrollTo({y: to, animated: true});
    };
    const input = TextInput.State.currentlyFocusedInput?.();
    if (!input || !content.current) return go(base);
    // keepHeading: only as far as the focused field needs, never to bring it to the top, so the
    // heading stays where it is (the phrase and key screens, long forms of one kind of field). The
    // field's own top stays in view: a hint under it that does not fit gives way (largest text).
    if (keepHeading) {
      return input.measureLayout(
        content.current,
        (x, y, w, h) => {
          const need = CONTENT_TOP + y + h + REVEAL_MARGIN + extraRoom.current - visible;
          const to = Math.min(need, CONTENT_TOP + y - FIELD_LABEL_ROOM_MIN);
          go(fieldInView({to: Math.max(base, to), fieldTop: CONTENT_TOP + y, fieldHeight: h, visible}));
        },
        () => go(base),
      );
    }
    const toField = end =>
      input.measureLayout(
        content.current,
        (x, y, w, h) => go(Math.max(base, revealTarget({fieldTop: CONTENT_TOP + y, fieldHeight: h, extra: extraRoom.current, visible, end}))),
        () => go(base),
      );
    // The end to show: the step's block (StepBlock: not the next steps of StepList under it), or with the button
    // in the content, all of it.
    const block = marginNow.current > 0 && !inlineNow.current ? blockEnd.current : null;
    if (!block) return toField(max);
    block.measureLayout(
      content.current,
      (x, y, w, h) => toField(Math.min(max, CONTENT_TOP + y + h + VIEW_MARGIN - visible)),
      () => toField(max),
    );
  }, [keepHeading]);
  // A field gets focus while the keyboard is open: show it, without moving the title back down.
  const reveal = useCallback(
    extra => {
      if (extra !== undefined) extraRoom.current = extra;
      if (marginNow.current > 0) fit(Math.max(offset.current, goal.current));
    },
    [fit],
  );
  const revealView = useCallback(node => {
    requestAnimationFrame(() => {
      if (!node || !content.current) return;
      node.measureLayout(
        content.current,
        (x, y, w, h) => {
          const visible = size.current.full - marginNow.current;
          const bottom = CONTENT_TOP + y + h + VIEW_MARGIN;
          if (visible > 0 && bottom > offset.current + visible) {
            goal.current = bottom - visible;
            ownScroll.current?.scrollTo({y: bottom - visible, animated: true});
          }
        },
        () => {},
      );
    });
  }, []);
  // Keyboard opens: scroll the title to the top, as far as the content can scroll, and further
  // only when the focused field would sit under the button. After the scroll area has its smaller
  // size: a scroll while the content still fits does nothing.
  useEffect(() => {
    if (!margin) {
      goal.current = 0;
      return undefined;
    }
    let alive = true;
    requestAnimationFrame(() => {
      if (!alive || !content.current) return;
      if (!title.current || keepHeading) return fit(offset.current);
      title.current.measureLayout(
        content.current,
        (x, y) => fit(y + CONTENT_TOP - TITLE_TOP),
        () => fit(offset.current),
      );
    });
    return () => {
      alive = false;
    };
  }, [margin, fit, keepHeading]);
  const barShared = bar.shared;
  const ride = useAnimatedStyle(() => {
    const h = keyboard.height.value;
    return {transform: [{translateY: -(h > 0 ? Math.max(0, h + barShared.value + KEYBOARD_GAP - bottomGap) : 0)}]};
  });
  // The keyboard bar sits on the keyboard's top edge and moves with it, frame by frame.
  const barRide = useAnimatedStyle(() => {
    const h = keyboard.height.value;
    return {opacity: h > 0 ? 1 : 0, transform: [{translateY: -h}]};
  });
  return (
    <View style={styles.flex} onLayout={rest.onRoot}>
      <FadeView style={styles.flex}>
        <ScrollView
          ref={setScroll}
          // overflow hidden: the scrolled title is cut at the scroll area's top edge, never drawn up beside the back button (iOS QA, SE).
          style={[styles.flex, {marginTop: top + BACK_SIZE + 8, marginBottom: margin, overflow: 'hidden'}]}
          contentInsetAdjustmentBehavior="never"
          // Continue in the content at rest: under it the space of the bottom action area.
          contentContainerStyle={{paddingTop: CONTENT_TOP, paddingBottom: rest.inContent ? bottomGap : 24, alignItems: 'center'}}
          onLayout={e => {
            size.current.full = e.nativeEvent.layout.height + marginNow.current;
            // keepHeading: the scroll for the field can come before the scroll area has its smaller
            // size, and iOS then cuts it to the old end (no scroll at all: iOS check of 2026-12-18,
            // largest text, key screen tapped with the keyboard closed). Fit again once it has.
            if (keepHeading && marginNow.current > 0) requestAnimationFrame(() => fit(Math.max(offset.current, goal.current)));
          }}
          onContentSizeChange={(w, h) => {
            size.current.content = h;
            rest.check();
          }}
          scrollEventThrottle={16}
          onScroll={e => {
            offset.current = e.nativeEvent.contentOffset.y;
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          // Large system text: the scroll bar shows that more content is below (Android test, round 3b).
          showsVerticalScrollIndicator={stacked || scrollBar}>
          <View ref={content} style={{width: column}}>
            <TitleAnchorContext.Provider value={title}>
              <RevealViewContext.Provider value={revealView}>
                <RevealFocusedContext.Provider value={reveal}>
                  <BlockEndContext.Provider value={blockEnd}>
                    <InlineFooterContext.Provider value={inline}>{children}</InlineFooterContext.Provider>
                  </BlockEndContext.Provider>
                </RevealFocusedContext.Provider>
              </RevealViewContext.Provider>
            </TitleAnchorContext.Provider>
            {footerInContent ? (
              <View style={styles.inlineFooter} onLayout={rest.onFooter}>
                <ActionsLinkContext.Provider value={countLink}>
                  <InlineFooterContext.Provider value={inline}>{footer}</InlineFooterContext.Provider>
                </ActionsLinkContext.Provider>
              </View>
            ) : null}
          </View>
        </ScrollView>
        {footer && !footerInContent ? (
          <Reanimated.View style={[styles.footer, {paddingBottom: bottomGap}, ride]}>
            <View style={{width: column}} onLayout={rest.onFooter}>
              <ActionsLinkContext.Provider value={countLink}>{footer}</ActionsLinkContext.Provider>
            </View>
          </Reanimated.View>
        ) : null}
        {bar.shown ? (
          <Reanimated.View style={[styles.keyboardBarIos, barRide]} onLayout={bar.onLayout}>
            {keyboardBar}
          </Reanimated.View>
        ) : null}
      </FadeView>
      {topBar}
    </View>
  );
}

// keyboardBar (optional): a bar on the top edge of the keyboard while it is open (the word
// suggestions of the phrase screen), as the iOS input accessory bar and the Android suggestion strip.
// The button then sits KEYBOARD_GAP above the bar. The screen passes null when no field needs it.
// iOS: the bar's measured height, both for layout (state) and for the frame-by-frame ride (shared).
function useKeyboardBarHeight(keyboardBar, keyboardOpen) {
  const shown = !!keyboardBar && keyboardOpen;
  const [measured, setMeasured] = useState(0);
  const shared = useSharedValue(0);
  const height = shown ? measured : 0;
  useEffect(() => {
    shared.value = height;
  }, [height, shared]);
  const onLayout = useCallback(e => setMeasured(Math.ceil(e.nativeEvent.layout.height)), []);
  return {shown, height, shared, onLayout};
}

// DenseScreen props for the import screens (Max, iOS device check of 2026-12-17):
// keepHeading: the screen opens with its heading (icon, title, body) in view and the keyboard never
//   scrolls it away: iOS scrolls only as far as the focused field needs, not "title to the top".
// pinFooter: at large system text too the footer stays on the keyboard (above the keyboard bar)
//   instead of ending the scrolling content. For a screen whose content is long (24 word slots, one
//   per row at large text): the end of it is a whole screen away.
// restEnd (with pinFooter): a function that returns the first field. With the keyboard closed the
//   footer is pinned only while the heading and that field show above it; else (short phone, large
//   text) it ends the scrolling content until the keyboard opens (Max, 2026-12-18).
// scrollBar: the scroll bar always shows (it shows at large system text anyway), for a page whose
//   content may be longer than the room and has no field to tell it (the backup words).
export function DenseScreen(props) {
  if (!IS_ANDROID) return <DenseScreenIos {...props} />;
  return <DenseScreenAndroid {...props} />;
}

// The keyboard height React Native reports (0: closed): the keyboard above the navigation bar
// (imeInsets.bottom - systemBars.bottom), sent again when it changes while open.
function useAndroidKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', e => setHeight(Math.max(0, e.endCoordinates?.height ?? 0))),
      Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
    ];
    return () => subs.forEach(sub => sub.remove());
  }, []);
  return height;
}

// Android: the window does not pan for the keyboard while a dense screen has navigation focus
// (windowPan.js). Also for an old screen that opens over a dense screen that stays mounted (a deep
// link), the manifest keeps adjustPan.
function useNoWindowPan() {
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    let stop = null;
    const hold = () => {
      if (!stop) stop = holdNoWindowPan();
    };
    const release = () => {
      stop?.();
      stop = null;
    };
    if (!navigation) {
      hold();
      return release;
    }
    if (navigation.isFocused()) hold();
    const subs = [navigation.addListener('focus', hold), navigation.addListener('blur', release)];
    return () => {
      subs.forEach(unsubscribe => unsubscribe());
      release();
    };
  }, [navigation]);
}

function DenseScreenAndroid({topBar, children, footer, scrollRef, keyboardBar = null, pinFooter = false, restEnd, scrollBar = false}) {
  const styles = useStyles();
  useNoWindowPan();
  const top = useTopBarTop();
  const column = useColumnWidth();
  const keyboardHeight = useAndroidKeyboardHeight();
  const keyboardOpen = keyboardHeight > 0;
  // The part of the screen under the keyboard: the screen ends at the bottom edge of the root view,
  // which on Android 15+ (edge to edge) is under the navigation bar (bottom inset); the keyboard
  // covers the reported height plus that bar. KeyboardAvoidingView placed the keyboard top from
  // the reported screenY instead, and on Android 16 (360 x 640, largest text) the scroll area then
  // went on under the keyboard: the scroll stopped at the end of the content with Continue half
  // under the keyboard (Android QA of 76f84da9).
  const insets = useSafeAreaInsets();
  const keyboardInset = keyboardOpen ? keyboardHeight + insets.bottom : 0;
  // Large system text with the keyboard open: the button ends the scrolling content (as on iOS).
  const stacked = useStacked();
  // pinFooter, cramped (isCramped; Max, 2026-12-18: the field wins): the focused field does not fit
  // between the top bar and the pinned button. Until the keyboard closes, the button ends the content
  // (reachable by scroll, or right under the field) and the top bar is the start of the content: it
  // scrolls away with the heading and comes back with a scroll up (Back, Paste). The scroll area
  // then starts under the status bar.
  const [cramped, setCramped] = useState(false);
  const crampedNow = useRef(false);
  crampedNow.current = cramped && keyboardOpen;
  const keyboardOpenNow = useRef(keyboardOpen);
  keyboardOpenNow.current = keyboardOpen;
  useEffect(() => {
    if (!keyboardOpen) setCramped(false);
  }, [keyboardOpen]);
  const barInContent = !!pinFooter && cramped && keyboardOpen;
  const inline = keyboardOpen && !!footer && ((stacked && !pinFooter) || barInContent);
  // Where the column starts in the scrolling content.
  const contentTop = CONTENT_TOP + (barInContent ? BACK_SIZE + 16 : 0);
  const contentTopNow = useRef(contentTop);
  contentTopNow.current = contentTop;
  // Paper: with the keyboard open, the button sits 12 above the keyboard.
  // At rest the footer is the step's bottom action area (useBottomActions).
  const {pad: restGap, register: countLink} = useBottomActions();
  const bottomGap = keyboardOpen ? KEYBOARD_GAP : restGap;
  const scroll = useRef(null);
  const inner = useRef(null);
  // pinFooter, keyboard closed: the footer ends the content when the heading and the first field do
  // not fit above it (useFooterInContentAtRest).
  const rest = useFooterInContentAtRest({pinFooter, restEnd, keyboardOpen, content: inner, pad: restGap});
  const footerInContent = inline || (!!footer && rest.inContent);
  const view = useRef({height: 0, y: 0, content: 0});
  const extraRoom = useRef(0); // the focused field's extra room (useRevealOnFocus)
  const tailRoom = useRef(undefined); // the focused field's tail room (useRevealOnFocus)
  const inlineTop = useRef(0); // the top of the button in the content (large text, keyboard open)
  if (!inline) inlineTop.current = 0;
  const inlineNow = useRef(false);
  inlineNow.current = inline;
  const pinned = useRef(pinFooter);
  pinned.current = pinFooter;
  const setScroll = node => {
    scroll.current = node;
    if (typeof scrollRef === 'function') scrollRef(node);
    else if (scrollRef) scrollRef.current = node;
  };
  // The keyboard shrinks the scroll area: a field low on the screen then sits under the button.
  // As on iOS (revealTarget): the field with its room shows, and with large text the button that
  // ends the content too (Android QA of mockup v2, 360 x 640 at the largest text: Continue stayed
  // under the keyboard), but never so far that the field's label leaves the view (QA 3).
  const reveal = useCallback((extra, tail) => {
    if (extra !== undefined) {
      extraRoom.current = extra;
      tailRoom.current = tail;
    }
    const input = TextInput.State.currentlyFocusedInput?.();
    if (!input || !inner.current || !scroll.current) return;
    input.measureLayout(
      inner.current,
      (x, y, w, h) => {
        const {height, y: offset, content: full} = view.current;
        if (pinned.current && keyboardOpenNow.current && !crampedNow.current && isCramped({visible: height, fieldHeight: h})) {
          // The new layout reveals again (onLayout).
          setCramped(true);
          return;
        }
        if (!(height > 0)) return;
        const start = contentTopNow.current;
        // pinFooter: no button follows the field in the content, so the field keeps its top in view
        // (FIELD_LABEL_ROOM_MIN above it) and a hint under it gives way (the key screen, 360 x 640,
        // largest text: about 106 dp above Continue for an 80 dp field).
        const own = pinned.current
          ? {tailRoom: Infinity}
          : inlineNow.current && tailRoom.current !== undefined
            ? {tailRoom: tailRoom.current}
            : {};
        // A field with its own tail room (the address) shows the button whole, KEYBOARD_GAP above
        // the keyboard, not the whole content: a status of 2 or more lines under the field put
        // Continue under the keyboard while the scroll stopped at the field (Android QA, 360 x 640,
        // largest text: 3 status lines, Continue's top 10 dp above the keyboard top).
        const buttonEnd = start + inlineTop.current + BUTTON_HEIGHT + KEYBOARD_GAP - height;
        const end = !inlineNow.current ? 0 : own.tailRoom !== undefined ? Math.max(0, buttonEnd) : Math.max(0, full - height);
        const target = revealTarget({fieldTop: start + y, fieldHeight: h, extra: extraRoom.current, visible: height, end, ...own});
        // pinFooter: the field itself stays in view, before its label, hint or the button.
        const to = Math.max(0, pinned.current ? fieldInView({to: target, fieldTop: start + y, fieldHeight: h, visible: height}) : target);
        const goTo = pinned.current ? revealScrollTo({to, offset, fieldTop: start + y}) : to > offset + 1 ? to : null;
        if (goTo != null) scroll.current?.scrollTo({y: Math.max(0, goTo), animated: true});
      },
      () => {},
    );
  }, []);
  // The button moves into the content (large text, keyboard open): show it with the field.
  useEffect(() => {
    if (!inline) return undefined;
    const frame = requestAnimationFrame(() => reveal());
    return () => cancelAnimationFrame(frame);
  }, [inline, reveal]);
  const revealView = useCallback(node => {
    requestAnimationFrame(() => {
      if (!node || !inner.current) return;
      node.measureLayout(
        inner.current,
        (x, y, w, h) => {
          const bottom = contentTopNow.current + y + h + VIEW_MARGIN;
          const {height, y: offset} = view.current;
          if (height > 0 && bottom > offset + height) scroll.current?.scrollTo({y: bottom - height, animated: true});
        },
        () => {},
      );
    });
  }, []);
  return (
    <View style={styles.flex} onLayout={rest.onRoot}>
      {/* The padding lifts the fields and the button above the keyboard. The window does not pan
          (useNoWindowPan): a pan moved the top bar off the screen and hid the next field. */}
      <FadeView style={styles.flex}>
        <View style={[styles.flex, {paddingBottom: keyboardInset}]}>
          {/* The scroll area starts under the top bar, so scrolled content never runs into it. */}
          <ScrollView
            ref={setScroll}
            style={[styles.flex, {marginTop: barInContent ? top - 8 : top + BACK_SIZE + 8}]}
            // Continue in the content at rest: under it the space of the bottom action area.
            contentContainerStyle={{paddingTop: contentTop, paddingBottom: rest.inContent ? restGap : 24, alignItems: 'center'}}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            showsVerticalScrollIndicator={stacked || scrollBar}
            scrollEventThrottle={16}
            onScroll={e => {
              view.current.y = e.nativeEvent.contentOffset.y;
            }}
            onContentSizeChange={(w, h) => {
              view.current.content = h;
              rest.check();
              // The button just moved into the content: its end is known now.
              if (inlineNow.current) reveal();
            }}
            onLayout={e => {
              view.current.height = e.nativeEvent.layout.height;
              reveal();
            }}>
            <View ref={inner} style={{width: column}}>
              <RevealViewContext.Provider value={revealView}>
                <RevealFocusedContext.Provider value={reveal}>
                  <InlineFooterContext.Provider value={inline}>{children}</InlineFooterContext.Provider>
                </RevealFocusedContext.Provider>
              </RevealViewContext.Provider>
              {footerInContent ? (
                <View
                  style={styles.inlineFooter}
                  // The button's place is known only now (it can come after the content size): reveal again.
                  onLayout={e => {
                    if (!inlineNow.current) return;
                    inlineTop.current = e.nativeEvent.layout.y;
                    reveal();
                  }}>
                  <View onLayout={rest.onFooter}>
                    <ActionsLinkContext.Provider value={countLink}>
                      <InlineFooterContext.Provider value={inline}>{footer}</InlineFooterContext.Provider>
                    </ActionsLinkContext.Provider>
                  </View>
                </View>
              ) : null}
            </View>
            {/* Cramped: the top bar at its usual place on the screen while the content is not
                scrolled (the frame starts at the screen's top edge), and it scrolls with it. */}
            {barInContent ? (
              <View style={[styles.topBarInContent, {top: 8 - top, height: top + BACK_SIZE}]} pointerEvents="box-none">
                {topBar}
              </View>
            ) : null}
          </ScrollView>
          {footer && !footerInContent ? (
            <View style={[styles.footer, {paddingBottom: bottomGap}]}>
              <View style={{width: column}} onLayout={rest.onFooter}>
                <ActionsLinkContext.Provider value={countLink}>{footer}</ActionsLinkContext.Provider>
              </View>
            </View>
          ) : null}
          {/* The keyboard bar: on the keyboard's top edge, under the button. Its arrival shrinks the
              scroll area, and Android's own ScrollView then scrolls the focused input just into view,
              flush with the area's end (the slot's border cut under the button, 360 x 640 check of
              2026-12-18): reveal again once the bar has its place. */}
          {keyboardBar && keyboardOpen ? (
            <View style={styles.keyboardBarAndroid} onLayout={() => requestAnimationFrame(() => reveal())}>
              {keyboardBar}
            </View>
          ) : null}
        </View>
      </FadeView>
      {barInContent ? null : topBar}
    </View>
  );
}

// Title and body (gap 8). With an icon (the step icon of the step list): icon, then the heading, gap 16.
// DenseScreenIos scrolls the screen title to the top when the keyboard opens (Paper "Create 03
// state - Keyboard open"). The Heading gives it the title view.
const TitleAnchorContext = createContext(null);

// centered: the centred heading of a card screen (mockup v2 "What's your name?", "Create a Valu@
// address"): title 20, body 14, gap 4.
export function Heading({title, body, gap = 8, icon, centered = false}) {
  const colors = useColors();
  const styles = useStyles();
  const anchor = useContext(TitleAnchorContext);
  const heading = (
    <View style={{gap: centered ? 4 : gap}}>
      <Text ref={anchor} style={[centered ? type.titleSmall : type.title, {color: colors.text}, centered && styles.centered]} accessibilityRole="header">
        {title}
      </Text>
      {body ? <Text style={[centered ? type.body : type.bodyLarge, {color: colors.textSecondary}, centered && styles.centered]}>{body}</Text> : null}
    </View>
  );
  if (!icon) return heading;
  return (
    <View style={{gap: 16}}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {icon}
      </View>
      {heading}
    </View>
  );
}

// App icon tile: 96 x 96, radius 32, white, Valu logo, in a 112 x 112 frame. Backup iCloud 06
// (Saving) uses the same tile with the cloud icon (#3D3D3D in the dark set).
export function LogoTile({tileStyle, onPress, icon}) {
  const styles = useStyles();
  const inner = (
    <View style={styles.logoFrame}>
      <View style={[styles.tile, !icon && styles.logoTile, tileStyle]}>
        {icon ? <Icon name={icon} /> : <ValuLogo />}
      </View>
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable onPress={onPress} accessible={false} focusable={false}>
      {inner}
    </Pressable>
  );
}

// What a screen reader says for a step of the step list. The step names are commands ("Verify it"):
// "Verify it, next" sounded like an order (TalkBack round, 2026-12-14). The state comes first.
export const stepLabel = (name, done) => (done ? `Step done: ${name}` : `Next step: ${name}`);

// Step list (R07, R09): done steps with a check, next steps dimmed.
export function DoneSteps({steps}) {
  const styles = useStyles();
  if (!steps.length) return null;
  return (
    <View style={{gap: 16}}>
      {steps.map(name => (
        <View key={name} style={styles.stepRow} accessible accessibilityLabel={stepLabel(name, true)}>
          <Icon name="checkCircle" />
          <Text style={[type.label, styles.stepText]}>{name}</Text>
        </View>
      ))}
    </View>
  );
}

export function NextSteps({steps}) {
  const styles = useStyles();
  if (!steps.length) return null;
  return (
    <View style={{gap: 24}}>
      {steps.map(name => (
        <Text key={name} style={[type.label, styles.stepText]} accessibilityLabel={stepLabel(name, false)}>
          {name}
        </Text>
      ))}
    </View>
  );
}

// The team step list inside a dense screen (Paper round 8): done steps above, the current step
// block (children: step icon, title, body, fields) 40 below them, next steps 40 below the block
// (Paper "Create 03": block ends 587, next steps at 627). It is screen content, so it fades and
// slides with the card.
// true while the DenseScreen shows its button at the end of the content (large text, keyboard
// open). A screen can move a note from between its fields and the button to after the button then
// (InlineNote), so the button follows the fields.
export const useInlineFooter = () => useContext(InlineFooterContext);

// A note under the fields (Create password: "If you forget it, ..."): in its place, but with large
// text and the keyboard open it moves after the button. Put it in both places with `where`:
// 'content' in the screen's children, 'footer' after the button in the footer.
export function InlineNote({where, children}) {
  const inline = useInlineFooter();
  if ((where === 'footer') !== inline) return null;
  return children;
}

// The current step's block inside a dense screen (children: step icon, title, body, fields). The
// iOS DenseScreen keeps it in view above the button. The onboarding steps use it alone: no step list
// there (Max 2026-12-16); the backup steps put it inside StepList.
export function StepBlock({style, children}) {
  const blockEnd = useContext(BlockEndContext);
  return (
    <View
      ref={
        blockEnd
          ? node => {
              blockEnd.current = node;
            }
          : undefined
      }
      style={style}>
      {children}
    </View>
  );
}

export function StepList({done = [], next: nextSteps = [], children}) {
  const next = useContext(InlineFooterContext) ? [] : nextSteps;
  return (
    <View>
      <DoneSteps steps={done} />
      <StepBlock style={done.length ? {marginTop: 40} : null}>{children}</StepBlock>
      {next.length ? (
        <View style={{marginTop: 40}}>
          <NextSteps steps={next} />
        </View>
      ) : null}
    </View>
  );
}

// reveal: the error belongs to the field just above it (the field the user is in): inside a dense
// screen a new or longer error scrolls into view in full. Not for an error far from the focused
// field (the phrase grid's error under word 24), which would scroll away from the field.
export function ErrorText({children, style, reveal = false}) {
  const styles = useStyles();
  // Android reads a new error through the live region. iOS has none: announce it once, so it is
  // heard while the focus stays in the field (accessibility rule 10).
  useEffect(() => {
    if (Platform.OS === 'ios' && typeof children === 'string' && children) AccessibilityInfo.announceForAccessibility?.(children);
  }, [children]);
  // Inside a dense screen: a new or longer error scrolls into view in full (it could end under the
  // button, cut to its first line, when the keyboard was open).
  const context = useContext(RevealViewContext);
  const revealView = reveal ? context : null;
  const node = useRef(null);
  if (!children) return null;
  return (
    <Text
      ref={node}
      onLayout={revealView ? () => revealView(node.current) : undefined}
      style={[type.body, styles.error, style]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert">
      {children}
    </Text>
  );
}

// The top bar frame starts this far left of the screen edge (TopBar).
const FRAME_OUT = 1;

const useStyles = themedStyles(colors => ({
  flex: {flex: 1},
  centered: {textAlign: 'center'},
  topBarFrame: {position: 'absolute', top: 0, left: -FRAME_OUT, right: 0},
  topBar: {
    position: 'absolute',
    height: BACK_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  right: {marginLeft: 'auto'},
  headerLabelOff: {opacity: 0.4},
  // a11y-reason: HeaderButton disabled (Edit profile Save before a change; an inactive control, WCAG
  // 1.4.3 exception) dims the label to 40 %; screen readers read its state.
  headerLabel: {color: colors.text},
  confirmLabel: {color: colors.textOnAccent},
  confirmLabelOff: {color: colors.textSecondary},
  headerIos: {minHeight: 44, minWidth: 44, borderRadius: 22, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center'},
  headerAndroid: {minHeight: 48, minWidth: 48, borderRadius: 24, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center'},
  backHit: {width: BACK_SIZE, height: BACK_SIZE},
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Android: the 48 dp touch target (margin -4 keeps the layout box at 40) around the 40 dp round circle.
  backTouchAndroid: {width: 48, height: 48, margin: -4, alignItems: 'center', justifyContent: 'center'},
  backAndroid: {width: BACK_CIRCLE, height: BACK_CIRCLE, borderRadius: BACK_CIRCLE / 2, backgroundColor: colors.fillBackButton, alignItems: 'center', justifyContent: 'center'},
  // iOS: the close button of a system sheet while the sheet closes.
  backPlain: {backgroundColor: colors.fillGlass},
  sharedGlass: {position: 'absolute', left: SIDE, width: 44, height: 44},
  track: {height: 4, borderRadius: 2, backgroundColor: colors.progressTrack, overflow: 'hidden'},
  fill: {height: 4, borderRadius: 2, backgroundColor: colors.primary},
  pill: {
    minHeight: 44,
    minWidth: 110,
    borderRadius: 22,
    paddingLeft: 12,
    paddingRight: 14,
    gap: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fillSubtle,
  },
  footer: {alignItems: 'center', paddingTop: FOOTER_TOP},
  inlineFooter: {marginTop: 24},
  keyboardBarIos: {position: 'absolute', left: 0, right: 0, bottom: 0},
  keyboardBarAndroid: {alignSelf: 'stretch'},
  topBarInContent: {position: 'absolute', left: 0, right: 0},
  logoFrame: {width: 112, height: 112, alignItems: 'center', justifyContent: 'center'},
  tile: {
    width: 96,
    height: 96,
    borderRadius: radius.tile,
    backgroundColor: colors.fillAppTile,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoTile: {backgroundColor: colors.fillLogoTile},
  stepRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  stepText: {color: colors.textSecondary, opacity: colors.opacityQuiet},
  error: {color: colors.error, paddingHorizontal: 4, paddingTop: 4},
}));
