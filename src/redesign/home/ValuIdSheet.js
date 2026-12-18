// The tall Valu ID sheet (Max, 2026-12-18): the one tall sheet with a pager and dots (DESIGN.md,
// "Valu ID sheet"). The Home Valu ID row opens it in the states offer, registering and taking
// longer (credentials/valuIdRow.js valuIdRowOpens). A system sheet at detent 1.0, as the credential
// view (HomeShell credentialSheets, credentials/SheetScreen.js): iOS the system sheet with the
// grabber and the X (iOS 26: the X in the system bar), Android the Material 3 sheet with the handle
// and the X. No visible title: the slides name themselves; "Valu ID" is the screen reader header.
// From top to bottom: three slides (art, title, line) that the user swipes sideways, three page dots
// that follow the swipe (a tap on a dot opens its page: the button for the swipe, accessibility rule
// 12), and a fixed bottom part that does not move with the swipe (valuIdSheetBottom): the button
// "Create your free Valu ID", or the status with the moving bar, or, once the ID is made while the
// sheet is open, "Your Valu ID is ready", the ID and "Done". The sheet reads the profile's ID
// record itself, so it follows the state while it is open; no second sheet opens.
// Fit: the art scales down (never up past the mock-up's 354 x 400) so that the slides, the dots and
// the bottom part fit the sheet; only at a very large text size, with the art at its smallest, does
// the content scroll (nothing is cut).
import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View} from 'react-native';
import {useSelector} from 'react-redux';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {useReduceMotion} from '../components/stackMotion';
import {RIPPLE, rippleClip} from '../components/press';
import SheetScreen from '../credentials/SheetScreen';
import {breakableId} from '../credentials/breakableId';
import {
  VALU_ID_SLIDES,
  markValuIdSeen,
  valuIdPageText,
  valuIdSheetBottom,
  valuIdSheetBottomLabel,
  valuIdSlideLabel,
} from '../credentials/valuIdRow';
import {useProfileLook, writeValuId} from '../state/profileLook';
import {useValuIdRecheck} from '../state/valuIdClaim';
import {noteValuIdSheetClosed} from './valuIdSheetClosed';
import {DOT_GAP, DOT_SIZE as DOT, dotsTapPage} from './valuIdDotsTap';
import {colors, type} from '../theme/tokens';
import ValuIdSlideArt, {SLIDE_ART_H, slideArtSize} from './ValuIdSlideArt';

const IS_ANDROID = Platform.OS === 'android';
// The content padding of SheetScreen (20 at the sides): the pager reaches the sheet edges.
const SIDE = 20;
// The slide text: title 28 / 36 (600), the line 16 / 22 (400), 300 wide at most.
const LINE = {...type.bodyLarge, lineHeight: 22};
const TEXT_GAP = 8;
// The art at its smallest (a very large text size on a short phone); then the content scrolls.
const ART_MIN = 80;
// The dot row: 8 dots, 10 apart, in a row with the touch height of a control.
// Inactive dot: white at 0x57 / 255 (#FFFFFF57), 3:1 on the sheet surface (graphics).
const DOT_IDLE = 87 / 255;
const DOTS_H = IS_ANDROID ? 48 : 44;
const DOTS_W = 3 * 48;
// At least this much room between the dots and the bottom part.
const SPACER_MIN = 16;
// The moving bar: one pass of the white segment, left to right or back.
export const BAR_PASS_MS = 1600;
const BAR_SEGMENT = 0.3;
const PENDING = ['claiming', 'registering'];

// The moving bar (not a progress value): a white segment 30 % wide goes from left to right and
// back without end. Reduce Motion: the segment stays still in the middle. Decorative: the label
// above says the state.
function MovingBar() {
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  // Starts at 0 (the left end): a loop resets its passes to the value the Animated.Value was made
  // with before each round, so any other start value made the segment jump (Codex review).
  const t = useRef(new Animated.Value(0)).current;
  const still = reduceMotion || !width;
  useEffect(() => {
    if (still) {
      t.stopAnimation();
      return undefined;
    }
    t.setValue(0);
    const ease = Easing.inOut(Easing.ease);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, {toValue: 1, duration: BAR_PASS_MS, easing: ease, useNativeDriver: true}),
        Animated.timing(t, {toValue: 0, duration: BAR_PASS_MS, easing: ease, useNativeDriver: true}),
      ]),
      {resetBeforeIteration: false},
    );
    loop.start();
    return () => loop.stop();
  }, [still, t]);
  const travel = width * (1 - BAR_SEGMENT);
  // Reduce Motion: still, in the middle.
  const translateX = still ? travel / 2 : t.interpolate({inputRange: [0, 1], outputRange: [0, travel]});
  return (
    <View
      style={styles.track}
      onLayout={e => setWidth(Math.round(e.nativeEvent.layout.width))}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="valu-id-sheet-bar">
      {width ? (
        <Animated.View style={[styles.segment, {width: width * BAR_SEGMENT, transform: [{translateX}]}]} />
      ) : null}
    </View>
  );
}

// The fixed bottom part of a state (valuIdSheetBottom). onAction(action): 'create', 'done', 'choose'.
function Bottom({bottom, onAction}) {
  if (!bottom) return null;
  const text = bottom.kind === 'offer' ? null : (
    // One screen reader element: the label and its detail (or the ID). Android reads a change.
    <View accessible accessibilityLabel={valuIdSheetBottomLabel(bottom)} accessibilityLiveRegion="polite" style={styles.status} testID="valu-id-sheet-status">
      <Text style={[type.bodyStrong, styles.text]}>{bottom.label}</Text>
      <Text style={[type.bodySmall, styles.muted]} testID={bottom.kind === 'ready' ? 'valu-id-sheet-id' : undefined}>
        {bottom.kind === 'ready' ? breakableId(bottom.fqn) : bottom.detail}
      </Text>
    </View>
  );
  return (
    <View style={styles.bottom}>
      {text}
      {bottom.kind === 'status' ? <MovingBar /> : null}
      {bottom.button ? (
        // The one filled white button of the sheet (Max, 2026-12-18).
        <ValuButton label={bottom.button.label} variant="secondary" onPress={() => onAction(bottom.button.action)} testID="valu-id-sheet-button" />
      ) : null}
    </View>
  );
}

// The page dots: they follow the swipe (scrollX). One control for screen readers ("Page", "2 of 3",
// adjustable); a tap on a dot opens its page. The tap zones follow the dots (valuIdDotsTap.js): the
// zone of dot N is centred on dot N, split at the midpoints, the outer ones reach the row's edges
// (dot 1 and 3: 63 wide, dot 2: 18 wide; all 48 high, the dots are 18 apart). The dots take no touches of their own, so
// locationX is always in the row (Codex review).
function Dots({scrollX, pageWidth, page, onPage}) {
  const count = VALU_ID_SLIDES.length;
  const onPress = e => {
    const x = e.nativeEvent.locationX;
    onPage(dotsTapPage(x, DOTS_W, count));
  };
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="adjustable"
      accessibilityLabel="Page"
      accessibilityValue={{text: valuIdPageText(page)}}
      accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
      onAccessibilityAction={e => onPage(Math.max(0, Math.min(count - 1, page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
      android_ripple={RIPPLE}
      style={[rippleClip, styles.dots]}
      testID="valu-id-sheet-dots">
      {VALU_ID_SLIDES.map((s, i) => (
        <Animated.View
          key={s.key}
          pointerEvents="none"
          style={[
            styles.dot,
            {
              opacity: pageWidth
                ? scrollX.interpolate({inputRange: [(i - 1) * pageWidth, i * pageWidth, (i + 1) * pageWidth], outputRange: [DOT_IDLE, 1, DOT_IDLE], extrapolate: 'clamp'})
                : i === page
                  ? 1
                  : DOT_IDLE,
            },
          ]}
        />
      ))}
    </Pressable>
  );
}

export default function ValuIdSheet({navigation}) {
  // The chain check of a pending ID runs while a screen that shows it has focus; Home loses the
  // focus to this sheet, so the sheet runs it (one check at a time per profile, valuIdClaim.js).
  useValuIdRecheck();
  const accountHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const look = useProfileLook(accountHash);
  const id = look?.valuId ?? null;
  // Registering turns into Taking longer after 10 minutes.
  const [now, setNow] = useState(() => Date.now());
  const pending = PENDING.includes(id?.status);
  useEffect(() => {
    if (!pending) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [pending]);
  // The bottom part follows the ID; it keeps its last state while the look reloads (null).
  const current = valuIdSheetBottom(look, now);
  const kept = useRef(current);
  if (current) kept.current = current;
  const bottom = kept.current;

  // A new state while the sheet is open is said once (Android: the live region of the status).
  const said = useRef(bottom?.kind);
  useEffect(() => {
    if (!bottom || said.current === bottom.kind) return;
    said.current = bottom.kind;
    if (!IS_ANDROID) AccessibilityInfo.announceForAccessibility?.(valuIdSheetBottomLabel(bottom) || bottom.label || '');
  }, [bottom]);

  // A ready ID is stored as seen when the sheet closes in any way ("Done", the X, a drag down, Back),
  // as its small sheet does (credentials/valuIdRow.js): the Home row then goes.
  const seenFqn = useRef(null);
  seenFqn.current = bottom?.kind === 'ready' ? bottom.fqn : null;
  const hash = useRef(accountHash);
  useEffect(() => {
    const markSeen = () => {
      const fqn = seenFqn.current;
      if (!fqn || !hash.current) return;
      // Home leaves the row out until the write settles; a failed write shows it again (never hides
      // it by mistake).
      const done = noteValuIdSheetClosed(hash.current, fqn);
      writeValuId(hash.current, markValuIdSeen(fqn)).then(done, done);
    };
    // beforeRemove: before Home gets the focus back (Done, the X, a drag down, Back). The unmount
    // covers a sheet that goes with its whole stack (lock, sign-out).
    const off = navigation.addListener?.('beforeRemove', markSeen);
    return () => {
      off?.();
      markSeen();
    };
  }, [navigation]);

  const close = () => navigation.goBack();
  const leaving = useRef(false);
  const onAction = action => {
    if (leaving.current) return;
    if (action === 'create' || action === 'choose') {
      // Create a Valu@ address (Choose another Valu ID after a failed claim), as the offer row and
      // the row sheet open it: the sheet closes and the page opens on the Home stack.
      leaving.current = true;
      // popTo: React Navigation 7's navigate would push a second RedesignMain instead of going back.
      navigation.popTo('RedesignMain', {screen: 'RedesignChooseValuId', params: action === 'create' ? {retry: true, fresh: true} : {retry: true}});
    } else {
      leaving.current = true;
      close();
    }
  };

  // Layout: the place the content has (the scroll view's height less the content padding, measured
  // as the content height less the root height), each slide's text, and the bottom part. The art is
  // fitted to the place, never to the content: a taller bottom part (ready, with Done) shrinks the
  // art instead of pushing Done down (Codex review).
  const [rootH, setRootH] = useState(0);
  const [viewH, setViewH] = useState(0);
  const [contentH, setContentH] = useState(0);
  const pad = contentH > rootH && rootH > 0 ? contentH - rootH : 0;
  const place = viewH > 0 && contentH > 0 ? viewH - pad : rootH;
  const [pageW, setPageW] = useState(0);
  const [textH, setTextH] = useState({});
  const [bottomH, setBottomH] = useState(0);
  const maxText = Math.max(0, ...Object.values(textH));
  const measured = place > 0 && pageW > 0 && Object.keys(textH).length === VALU_ID_SLIDES.length;
  const artBox = measured ? Math.max(ART_MIN, Math.min(SLIDE_ART_H, place - maxText - TEXT_GAP - DOTS_H - SPACER_MIN - bottomH)) : 0;
  const art = slideArtSize(pageW - 2 * SIDE, artBox);
  const pagerH = artBox + TEXT_GAP + maxText;

  const reduceMotion = useReduceMotion();
  const scrollX = useRef(new Animated.Value(0)).current;
  const pager = useRef(null);
  const [page, setPage] = useState(0);
  const pageRef = useRef(0);
  const showPage = i => {
    if (i === pageRef.current) return;
    pageRef.current = i;
    setPage(i);
  };
  const goTo = i => {
    showPage(i);
    pager.current?.scrollTo({x: i * pageW, animated: !reduceMotion});
  };
  const onScroll = Animated.event([{nativeEvent: {contentOffset: {x: scrollX}}}], {
    useNativeDriver: true,
    listener: e => {
      if (pageW > 0) showPage(Math.max(0, Math.min(VALU_ID_SLIDES.length - 1, Math.round(e.nativeEvent.contentOffset.x / pageW))));
    },
  });

  return (
    <SheetScreen
      title="Valu ID"
      iosTitle={false}
      androidTitle={false}
      fill
      onClose={close}
      scrollProps={{
        onLayout: e => setViewH(Math.round(e.nativeEvent.layout.height)),
        onContentSizeChange: (w, h) => setContentH(Math.round(h)),
      }}
      testID="valu-id-sheet">
      <View style={styles.root} onLayout={e => setRootH(Math.round(e.nativeEvent.layout.height))}>
        <Animated.ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          nestedScrollEnabled
          style={[styles.pager, measured ? {height: pagerH} : null]}
          onLayout={e => setPageW(Math.round(e.nativeEvent.layout.width))}
          testID="valu-id-sheet-pager">
          {VALU_ID_SLIDES.map(slide => (
            <View key={slide.key} accessible accessibilityLabel={valuIdSlideLabel(slide)} style={[styles.slide, {width: pageW || undefined}]} testID={`valu-id-slide-${slide.key}`}>
              <View style={[styles.artBox, {height: artBox}]}>
                {art.width > 0 ? <ValuIdSlideArt kind={slide.art} width={art.width} height={art.height} /> : null}
              </View>
              <View style={styles.slideText} onLayout={e => {
                const h = Math.ceil(e.nativeEvent.layout.height);
                setTextH(m => (m[slide.key] === h ? m : {...m, [slide.key]: h}));
              }}>
                <Text style={[type.title, styles.text, styles.center]}>{slide.title}</Text>
                <Text style={[LINE, styles.muted, styles.center, styles.line]}>{slide.line}</Text>
              </View>
            </View>
          ))}
        </Animated.ScrollView>
        <Dots scrollX={scrollX} pageWidth={pageW} page={page} onPage={goTo} />
        <View style={styles.spacer} />
        <View onLayout={e => setBottomH(Math.ceil(e.nativeEvent.layout.height))}>
          <Bottom bottom={bottom} onAction={onAction} />
        </View>
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  text: {color: colors.text},
  muted: {color: colors.textSecondary},
  center: {textAlign: 'center'},
  pager: {marginHorizontal: -SIDE, flexGrow: 0},
  slide: {alignItems: 'center'},
  artBox: {alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center'},
  slideText: {marginTop: TEXT_GAP, paddingHorizontal: 24, alignItems: 'center', gap: 8},
  line: {maxWidth: 300},
  dots: {alignSelf: 'center', width: DOTS_W, height: DOTS_H, borderRadius: DOTS_H / 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: DOT_GAP},
  dot: {width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: '#FFFFFF'},
  spacer: {flexGrow: 1, minHeight: SPACER_MIN},
  bottom: {gap: 12},
  status: {gap: 2},
  track: {height: 4, borderRadius: 2, backgroundColor: '#FFFFFF1F', overflow: 'hidden'},
  segment: {position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 2, backgroundColor: '#FFFFFF'},
});
