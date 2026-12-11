// One sheet for every in-app question (DESIGN.md, Sheet and alert; Figma CSS of the team sheet).
// iOS: backdrop: the real screen, blurred, under #1C1C1F at 60 % (blur 20). Card: #292929 with the
// rebuilt 1 px gradient border, floating 24 above the bottom edge.
// Android: a Material 3 modal bottom sheet (DESIGN.md, Platform: Android). Full width (640 at
// most), attached to the bottom edge, 28 top corners, a black scrim at 32 %, no blur, no border.
import React, {createContext, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {Keyboard, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {Gesture, GestureDetector, GestureHandlerRootView} from 'react-native-gesture-handler';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {Blur, Canvas, Image as SkImage, makeImageFromView} from '@shopify/react-native-skia';
import {colors, radius, type} from '../theme/tokens';
import ValuButton from './ValuButton';
import {BackdropSourceContext} from './backdropSource';
import {knownKeyboardHeight} from './knownKeyboard';

// The onboarding root (or any redesigned root) provides the view to blur.
export {BackdropSourceContext};
// With `fit`, the swipe-down gesture lives on the grabber and on SheetDragArea (the title row), so a
// swipe that starts on a scroll area inside the sheet scrolls it.
const SheetPanContext = createContext(null);
export function SheetDragArea({children, style}) {
  // A gesture object works in one GestureDetector only: the title row builds its own.
  const makePan = useContext(SheetPanContext);
  const pan = useMemo(() => (makePan ? makePan() : null), [makePan]);
  const body = <View style={style}>{children}</View>;
  return pan ? <GestureDetector gesture={pan}>{body}</GestureDetector> : body;
}

const CARD_WIDTH = 343;
const MATERIAL = Platform.OS === 'android';
const MATERIAL_MAX_WIDTH = 640;
const MATERIAL_RADIUS = 28;

function GradientBorder({width, height}) {
  if (!width || !height) return null;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="sheetBorder" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.2" />
          <Stop offset="0.55" stopColor="#FFFFFF" stopOpacity="0.06" />
          <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0.04" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} rx={radius.lg} fill="url(#sheetBorder)" />
    </Svg>
  );
}

function BlurredBackdrop({image}) {
  const {width, height} = useWindowDimensions();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {image && !MATERIAL ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <SkImage image={image} x={0} y={0} width={width} height={height} fit="cover">
            <Blur blur={20} mode="clamp" />
          </SkImage>
        </Canvas>
      ) : null}
      <View style={[StyleSheet.absoluteFill, {backgroundColor: MATERIAL ? colors.androidScrim : colors.sheetBackdrop}]} />
    </View>
  );
}

// The sheet chrome: blurred backdrop (tap closes), the card with its gradient border, the slide.
// grabber: a handle on top, and a swipe down closes the sheet (Paper Import 02 - Choose a way).
// swipe: whether the swipe works (default: with the grabber). A sheet in the middle of an action turns it off.
// fit: the card is at most as high as the screen leaves room for (safe area, margin); a child with
// flexShrink (a ScrollView) shrinks. The swipe then starts on the grabber and SheetDragArea only.
// cardStyle: padding and gap of the card content.
// onDismiss: iOS only, once the Modal is gone (the next Modal may open then).
// onBack: Android Back, when it steps back inside the sheet instead of closing it (default onClose).
// Android: a sheet starts to rise when one of its fields gets focus, by the keyboard height of
// knownKeyboard.js, so it moves together with the keyboard. The keyboard report then sets the exact
// value. The rise is short and fast at the start: the sheet must stay ahead of the keyboard.
const PREDICT_MS = 160;
// No keyboard came after a focus (a hardware keyboard): the sheet goes back down.
const PREDICT_GIVE_UP_MS = 900;

// true while the sheet and the keyboard do not fit on the screen: the content takes its tight form.
export const SheetTightContext = createContext(false);

export function SheetFrame({visible, onClose, onBack, onDismiss, grabber = false, swipe = grabber, fit = false, cardStyle, tightCardStyle, children, testID}) {
  const source = useContext(BackdropSourceContext);
  const insets = useSafeAreaInsets();
  const {width: screenW} = useWindowDimensions();
  const [image, setImage] = useState(null);
  const [cardSize, setCardSize] = useState({width: 0, height: 0});
  const drag = useSharedValue(0);

  useEffect(() => {
    let alive = true;
    if (visible) drag.value = 0;
    if (visible && source?.current && !MATERIAL) {
      makeImageFromView(source)
        .then(img => alive && setImage(img))
        .catch(() => alive && setImage(null));
    }
    if (!visible) setImage(null);
    return () => {
      alive = false;
    };
  }, [visible, source, drag]);

  const close = () => onClose && onClose();
  // Down follows the finger; up resists. Far enough or fast enough closes, else it springs back.
  const makePan = () =>
    Gesture.Pan()
      .enabled(swipe)
      .activeOffsetY([-10, 10])
      .failOffsetX([-24, 24])
      .onUpdate(e => {
        // Android: the sheet is attached to the bottom edge and does not move up.
        drag.value = e.translationY > 0 ? e.translationY : MATERIAL ? 0 : e.translationY / 6;
      })
      .onEnd(e => {
        if (e.translationY > 80 || e.velocityY > 800) runOnJS(close)();
        else drag.value = withSpring(0, {damping: 20, stiffness: 260});
      });
  const pan = makePan();
  const panFactory = useMemo(() => makePan, [swipe, drag, onClose]); // eslint-disable-line react-hooks/exhaustive-deps
  const width = MATERIAL ? Math.min(MATERIAL_MAX_WIDTH, screenW) : Math.min(CARD_WIDTH, screenW - 32);
  const bottom = MATERIAL ? 0 : Math.max(24, insets.bottom + 8);
  // Android: the sheet colour goes under the system navigation area.
  const under = MATERIAL ? insets.bottom : 0;
  const {height: screenH} = useWindowDimensions();
  const maxH = fit ? Math.max(200, screenH - insets.top - bottom - 16) : undefined;

  // A sheet with a text field rises with the keyboard and stays 12 above it (Android: on it). Android too: the modal
  // window is edge to edge and does not resize or pan for the keyboard (seen on Android 16).
  const lift = useSharedValue(0);
  const [keyboard, setKeyboard] = useState({rise: 0, duration: 180});
  const predicted = useRef(null);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const move = to => e => {
      clearTimeout(predicted.current);
      const rise = to(e);
      setKeyboard({rise, duration: e?.duration || (ios ? 250 : 180)});
    };
    const subs = [
      Keyboard.addListener(
        ios ? 'keyboardWillShow' : 'keyboardDidShow',
        // Android: the height that React Native reports is already without the system navigation
        // area (ime inset minus bar inset), and the sheet has that area as padding. So the rise is
        // the reported height: the padding goes behind the keyboard, the content stays above it.
        move(e => Math.max(0, e.endCoordinates.height + (MATERIAL ? 0 : 12 - bottom))),
      ),
      Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', move(() => 0)),
    ];
    return () => {
      clearTimeout(predicted.current);
      subs.forEach(sub => sub.remove());
    };
  }, [bottom]);
  // Android: a field of this sheet got focus, so the keyboard comes. Rise with it.
  const onFieldFocus = () => {
    const known = knownKeyboardHeight();
    if (!MATERIAL || known === 0 || keyboard.rise > 0 || Keyboard.isVisible()) return;
    // The move starts here, not after the next render.
    const first = fit || cardSize.height === 0 ? known : Math.min(known, Math.max(0, room - cardSize.height));
    lift.value = withTiming(first, {duration: PREDICT_MS, easing: Easing.out(Easing.cubic)});
    setKeyboard({rise: known, duration: PREDICT_MS});
    clearTimeout(predicted.current);
    predicted.current = setTimeout(() => setKeyboard({rise: 0, duration: 180}), PREDICT_GIVE_UP_MS);
  };
  // Android Back with the keyboard open closes the keyboard only. (The system gave Back to the
  // sheet and to the keyboard at the same time: one press closed both.)
  const back = () => {
    if (MATERIAL && (keyboard.rise > 0 || Keyboard.isVisible())) {
      Keyboard.dismiss();
      return;
    }
    (onBack ?? onClose)?.();
  };
  // A short phone (360 x 640): the sheet and the keyboard are higher than the screen. The content
  // then takes its tight form (SheetTightContext), and the sheet never rises under the status bar.
  // The height of the normal form decides, so the form does not switch back and forth.
  const fullHeight = useRef(0);
  const room = screenH - insets.top - 8 - bottom;
  const tight = !fit && keyboard.rise > 0 && fullHeight.current > 0 && fullHeight.current + keyboard.rise > room;
  const rise = fit || cardSize.height === 0 ? keyboard.rise : Math.min(keyboard.rise, Math.max(0, room - cardSize.height));
  useEffect(() => {
    lift.value = withTiming(rise, MATERIAL ? {duration: keyboard.duration, easing: Easing.out(Easing.cubic)} : {duration: keyboard.duration});
  }, [rise, keyboard.duration, lift]);
  const dragStyle = useAnimatedStyle(() => ({transform: [{translateY: drag.value - lift.value}]}));

  // The handle is the one "Close" element for screen readers (Max, 2026-12-09: no close button).
  // It has no touch handler; only the accessibility activation closes.
  const grabberA11y =
    grabber && swipe
      ? {
          accessible: true,
          accessibilityRole: 'button',
          accessibilityLabel: 'Close',
          accessibilityActions: [{name: 'activate'}],
          onAccessibilityAction: e => e.nativeEvent.actionName === 'activate' && close(),
          onAccessibilityTap: close,
          testID: 'sheet-grabber',
        }
      : null;
  const grabberRow = (
    <View style={styles.grabberRow} {...grabberA11y}>
      <View style={[styles.grabber, MATERIAL && styles.grabberMaterial]} />
    </View>
  );
  const content = (
    <>
      {grabber ? (fit ? <GestureDetector gesture={makePan()}>{grabberRow}</GestureDetector> : grabberRow) : null}
      {children}
    </>
  );
  const cardBody = MATERIAL ? (
    <View style={[styles.cardMaterial, {paddingBottom: under}, fit && {maxHeight: maxH - 2}]}>
      <View style={[cardStyle, tight && tightCardStyle, fit && styles.fitBody]}>{content}</View>
    </View>
  ) : (
    <>
      <GradientBorder width={cardSize.width} height={cardSize.height} />
      <View style={[styles.card, cardStyle, tight && tightCardStyle, fit && {maxHeight: maxH - 2}]}>{content}</View>
    </>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={back}
      onDismiss={onDismiss}>
      {visible ? (
        <GestureHandlerRootView style={StyleSheet.absoluteFill} testID={testID}>
          <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill}>
            <BlurredBackdrop image={image} />
            {/* A tap on the backdrop closes the sheet. Hidden from accessibility (QA D8): the handle
                (when the sheet swipes) or a sheet button is the one "Close"; the escape gesture (VoiceOver) and Back
                (Android) close the sheet too. */}
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onClose}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
            />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.duration(320)}
            exiting={SlideOutDown.duration(220)}
            style={[styles.cardWrap, MATERIAL && styles.cardWrapMaterial, {width, bottom}, fit && {maxHeight: maxH}]}
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            onFocus={onFieldFocus}
            onLayout={e => {
              if (!tight) fullHeight.current = e.nativeEvent.layout.height;
              setCardSize(e.nativeEvent.layout);
            }}>
            <SheetTightContext.Provider value={tight}>
            <SheetPanContext.Provider value={fit ? panFactory : null}>
              {fit ? (
                <Animated.View style={[dragStyle, {maxHeight: maxH - 2}]}>{cardBody}</Animated.View>
              ) : (
                <GestureDetector gesture={pan}>
                  <Animated.View style={dragStyle}>{cardBody}</Animated.View>
                </GestureDetector>
              )}
            </SheetPanContext.Provider>
            </SheetTightContext.Provider>
          </Animated.View>
        </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

// One question: icon (48 x 48 outline), title, body, then up to two buttons [{label, onPress, variant}].
// grabber: the handle and the swipe down (an informing or cancellable sheet); swipe: the swipe alone.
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

export default function Sheet({visible, onClose, onDismiss, icon, title, body, children, buttons = [], testID, grabber = false, swipe = grabber}) {
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} testID={testID} grabber={grabber} swipe={swipe} cardStyle={styles.question} tightCardStyle={styles.questionTight}>
      <Question icon={icon} title={title} body={body} buttons={buttons}>
        {children}
      </Question>
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  cardWrap: {
    position: 'absolute',
    alignSelf: 'center',
    padding: 1,
    borderRadius: radius.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg - 1,
  },
  cardWrapMaterial: {padding: 0, borderRadius: 0},
  cardMaterial: {backgroundColor: colors.surface, borderTopLeftRadius: MATERIAL_RADIUS, borderTopRightRadius: MATERIAL_RADIUS},
  // With `fit`, the content shrinks inside the card.
  fitBody: {flexShrink: 1},
  // Material 3 drag handle: 32 x 4.
  grabberMaterial: {width: 32, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF66'},
  question: {padding: 24, gap: 48},
  questionTight: {paddingTop: 16, paddingBottom: 16, gap: 16},
  buttonsTight: {flexDirection: 'row-reverse'},
  buttonTight: {flex: 1},
  // Paper: an 11 high row with a 36 x 5 handle at its top.
  grabberRow: {height: 24, alignItems: 'center', marginBottom: -13},
  grabber: {width: 36, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF52'},
  top: {gap: 16},
  icon: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
  texts: {gap: 16},
  title: {color: colors.text},
  body: {color: colors.text},
  buttons: {gap: 8},
});

export const isAndroid = Platform.OS === 'android';
