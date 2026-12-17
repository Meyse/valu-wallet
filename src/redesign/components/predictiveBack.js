// Android predictive back for the pages of the new Home stack (DESIGN.md, Platform: Android, Back
// gesture), as Android 17 Settings: while the finger is down the page shrinks (to 85 %) with rounded
// corners and moves a little with the finger, the page before shows dimmed behind it. The release
// goes back with the page close motion from where the preview is; a cancelled swipe springs back.
//
// Native (android/.../ValuPredictiveBack.kt) reports the gesture only while JS has set it active,
// and the release always runs React Native's own back path (JS `hardwareBackPress`): this file only
// draws, it never navigates. Where the preview does not apply (older Android, Remove animations, a
// sheet, the keyboard, Home, a page of its own flow, a page change running) native is not active
// and Back is as before.
//
// The preview moves the stack's card through its style interpolator (stackMotion.js) with
// Animated values on the native driver: each event sets a value, no React render per frame.
import {Animated} from 'react-native';

export const BACK_EVENT = 'ValuPredictiveBack';

// The pages of the Home stack that preview (HomeShell.js, MainStack). Not: the tabs (Back leaves
// the app), Backup and Add account (flows with their own steps and sheets), Scan QR (the camera
// preview is a SurfaceView: it ignores the card's rounded clip and fade).
export const PREVIEW_ROUTES = [
  'RedesignSettings',
  'RedesignMoneyDetails',
  'RedesignCoin',
  'RedesignManageAccounts',
  'RedesignSecurity',
  'RedesignChangePassword',
  'RedesignRenameProfile',
  'RedesignActivity',
];

// Material 3 predictive back (in-app), as Android 17 Settings (measured on an Android 17 emulator,
// 1080 px wide, finger at 20 / 40 / 60 / 80 % of the width: page width 91.7 / 88.2 / 86.4 / 85.5 %,
// centre moved 34 / 47 / 55 / 58 px, corners about 40 dp at every position, page behind dimmed 40
// to 50 %). The preview follows the finger's travel x (0 to 1 of the screen width), not
// BackEventCompat.progress, which runs about 0.87 of the travel: linear in the travel it left the
// page at 93 % where the system has 85.5 %.
//   loss  = PREVIEW_LOSS * (1 - exp(-4 x))     (reaches 90 % at x = 0.27, flattens at 85 %)
//   shift = PREVIEW_SHIFT * (1 - exp(-4 x))    (left edge swipe only; none from the right edge)
export const PREVIEW_LOSS = 0.15;
export const PREVIEW_SHIFT = 23; // dp (60 px on the 1080 px phone)
// 28 dp stays the corner token; the system's 40 dp is larger (DESIGN.md decision 2026-12-15).
export const PREVIEW_RADIUS = 28;
// The corners are full, and the page behind is dimmed in full, from this travel on.
export const PREVIEW_RAMP = 0.1;
// The page behind is dimmed by a black scrim of this opacity (overlayStyle of the top card).
export const PREVIEW_DIM = 0.45;
const clamp01 = v => (v > 1 ? 1 : v > 0 ? v : 0);
const eased = x => 1 - Math.exp(-4 * x);

// The travel of the finger as a fraction of the screen width. native sends `travel` (touchX against
// the window width, from the swipe edge); an event without it falls back to `progress`.
// A travel outside 0 to 1 (touchX in other coordinates) is not used: `progress` is.
export function travelOf(event) {
  const travel = Number(event?.travel);
  if (event?.travel != null && travel >= 0 && travel <= 1) return travel;
  return clamp01(Number(event?.progress) || 0);
}

// While the gesture is cancelled Android shrinks `progress` to 0 and repeats the last touchX, so the
// travel is scaled by progress / the largest progress of the gesture: the preview goes back with it.
function dragTravel(g, event) {
  const progress = clamp01(Number(event?.progress) || 0);
  g.maxProgress = Math.max(g.maxProgress || 0, progress);
  const travel = travelOf(event);
  return event?.travel != null && g.maxProgress > 0 && progress < g.maxProgress ? (travel * progress) / g.maxProgress : travel;
}

// The frame of the preview at finger travel x (0 to 1 of the width), for the swipe edge.
export function previewFrame(travel, edge) {
  const x = clamp01(Number(travel) || 0);
  const e = eased(x);
  return {
    scale: 1 - PREVIEW_LOSS * e,
    translateX: edge === 'left' ? PREVIEW_SHIFT * e : 0,
    borderRadius: PREVIEW_RADIUS * clamp01(x / PREVIEW_RAMP),
    dim: PREVIEW_DIM * clamp01(x / PREVIEW_RAMP),
  };
}

// Whether a back gesture previews now. Every input must agree; anything unknown says no.
export function previewApplies({
  supported,
  reduceMotion,
  appActive,
  focused,
  routeName,
  index,
  sheetOpen,
  alertOpen = false,
  keyboard,
  transitioning,
}) {
  return (
    supported === true &&
    reduceMotion === false &&
    appActive === true &&
    focused === true &&
    index > 0 &&
    PREVIEW_ROUTES.includes(routeName) &&
    sheetOpen === false &&
    alertOpen === false &&
    keyboard === false &&
    transitioning === false
  );
}

// The stack's `index` for a card's style interpolator: the cards before it with the same
// interpolator (@react-navigation/stack CardStack, getInterpolationIndex).
export function interpolationIndex(interpolators, index) {
  let n = 0;
  for (let i = index - 1; i >= 0 && interpolators[i] === interpolators[index]; i--) n++;
  return n;
}

// After the release: if the page is still there after this time, Back did something else (a sheet
// step, a page that keeps itself) and the page springs back.
export const KEPT_MS = 400;
// After the page left the navigation state: the preview resets when its close motion ends, at the
// latest after this time (the page close takes 200 ms).
export const CLOSE_FALLBACK_MS = 800;
// After a sheet (in-app or a native sheet over the stack) or an alert closes, the preview waits
// this long: the sheet may still slide out.
export const SETTLE_MS = 500;
const SETTLE = Symbol('settle');
// A page change that reports no end stops counting as running after this time.
export const TRANSITION_FALLBACK_MS = 1000;

const defaultSchedule = (fn, ms) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

// The preview state machine. Inputs come from the stack and the system; outputs go to `animator`
// ({set(slot, progress, edge), springBack(slot), reset(slot)}) and `setActive(bool)` (native).
// slot: the stack's interpolation index of the page (interpolationIndex).
export class PreviewController {
  constructor({animator, setActive, supported, schedule = defaultSchedule}) {
    this.animator = animator;
    this.setActive = setActive;
    this.schedule = schedule;
    this.inputs = {supported: supported === true, reduceMotion: true, appActive: true, focused: false, sheetOpen: false, alertOpen: false, keyboard: false};
    this.top = {key: null, name: null, index: 0, slot: 0};
    this.keys = [];
    this.transitions = new Map(); // route key -> cancel of its fallback
    this.gesture = null; // {phase: 'drag' | 'ignore', key, slot}
    this.pending = null; // the released page: {key, slot, removed, cancel}
    this.active = null;
    this.disposed = false;
  }

  applies() {
    return previewApplies({
      ...this.inputs,
      routeName: this.top.name,
      index: this.top.index,
      transitioning: this.transitions.size > 0 || this.pending !== null,
    });
  }

  // Inputs: reduceMotion, appActive, focused (the stack's screen has focus), sheetOpen, alertOpen
  // (the app's Paper alert, drawn in a portal over the stack), keyboard.
  update(partial) {
    const was = this.inputs;
    const closed =
      (partial.sheetOpen === false && was.sheetOpen === true) ||
      (partial.alertOpen === false && was.alertOpen === true) ||
      (partial.focused === true && was.focused === false);
    this.inputs = {...was, ...partial};
    if (closed) {
      this.transitions.get(SETTLE)?.();
      this.transitions.set(
        SETTLE,
        this.schedule(() => {
          this.transitions.delete(SETTLE);
          this.refresh();
        }, SETTLE_MS),
      );
    }
    if (partial.appActive === false && this.gesture?.phase === 'drag') {
      this.animator.reset(this.gesture.slot);
      this.gesture = {...this.gesture, phase: 'ignore'};
    }
    this.refresh();
  }

  // The stack's navigation state: route keys bottom to top, and the top page.
  setRoutes(keys, top) {
    this.keys = keys;
    this.top = top;
    // A popped page keeps its page change until its card is gone (onGone): it still closes.
    const p = this.pending;
    if (p && !p.removed && !keys.includes(p.key)) {
      p.cancel();
      p.removed = true;
      p.cancel = this.schedule(() => this.finish(p, 'reset'), CLOSE_FALLBACK_MS);
    }
    this.refresh();
  }

  // transitionStart / transitionEnd of a route of the stack.
  onTransition(key, started, closing) {
    this.transitions.get(key)?.();
    this.transitions.delete(key);
    const p = this.pending;
    if (started) {
      this.transitions.set(
        key,
        this.schedule(() => {
          this.transitions.delete(key);
          this.refresh();
        }, TRANSITION_FALLBACK_MS),
      );
      // Another page opens: its card may take the released page's slot.
      if (p && !closing && key !== p.key) this.finish(p, 'reset');
    } else if (p && closing && key === p.key) {
      // The released page has closed: its card is gone.
      this.finish(p, 'reset');
    }
    this.refresh();
  }

  // The screen of a route unmounted: its card is gone (also a close that reported no end).
  onGone(key) {
    this.transitions.get(key)?.();
    const had = this.transitions.delete(key);
    if (this.pending?.key === key) this.finish(this.pending, 'reset');
    else if (had) this.refresh();
  }

  // An event of the native callback: {type: start | progress | cancel | commit, progress, edge}.
  onNative(event) {
    const type = event?.type;
    const g = this.gesture;
    if (type === 'start') {
      if (g?.phase === 'drag') this.animator.springBack(g.slot);
      this.gesture = this.applies() ? {phase: 'drag', key: this.top.key, slot: this.top.slot, edge: event.edge, maxProgress: 0} : {phase: 'ignore'};
      if (this.gesture.phase === 'drag') this.animator.set(this.gesture.slot, dragTravel(this.gesture, event), event.edge);
    } else if (type === 'progress') {
      if (g?.phase === 'drag') this.animator.set(g.slot, dragTravel(g, event), g.edge);
    } else if (type === 'cancel') {
      if (g?.phase === 'drag') this.animator.springBack(g.slot);
      this.gesture = null;
    } else if (type === 'commit') {
      // Back itself comes through `hardwareBackPress` (also without a gesture): nothing to do here
      // but keep the page where the preview is until it closes, or spring back if it stays.
      this.gesture = null;
      if (g?.phase === 'drag') {
        if (this.pending) this.finish(this.pending, 'reset');
        const p = {key: g.key, slot: g.slot, removed: false, cancel: () => {}};
        p.cancel = this.schedule(() => {
          if (this.pending === p && !p.removed) this.finish(p, 'spring');
        }, KEPT_MS);
        this.pending = p;
      }
    }
    this.refresh();
  }

  finish(p, how) {
    if (this.pending !== p) return;
    p.cancel();
    this.pending = null;
    if (how === 'spring') this.animator.springBack(p.slot);
    else this.animator.reset(p.slot);
    this.refresh();
  }

  refresh() {
    if (this.disposed) return;
    const applies = this.applies();
    const g = this.gesture;
    // The page changed or something came in front during the gesture: the preview springs back
    // and the rest of the gesture shows nothing (Back still acts on release).
    if (g?.phase === 'drag' && (!applies || this.top.key !== g.key)) {
      this.animator.springBack(g.slot);
      this.gesture = {phase: 'ignore'};
    }
    if (applies !== this.active) {
      this.active = applies;
      this.setActive(applies);
    }
  }

  dispose() {
    this.transitions.forEach(cancel => cancel());
    this.transitions.clear();
    if (this.pending) this.finish(this.pending, 'reset');
    if (this.gesture?.phase === 'drag') this.animator.reset(this.gesture.slot);
    this.gesture = null;
    if (this.active) this.setActive(false);
    this.active = false;
    this.disposed = true;
  }
}

// A cancelled swipe returns on a short critically damped spring.
const SPRING_BACK = {stiffness: 600, damping: 2 * Math.sqrt(600), mass: 1, overshootClamping: true, useNativeDriver: true};

// The Animated values of one stack: progress per slot, and the side the page moves to.
export function createPreviewValues() {
  const values = new Map();
  const direction = new Animated.Value(1);
  const at = slot => {
    let v = values.get(slot);
    if (!v) {
      v = new Animated.Value(0);
      values.set(slot, v);
    }
    return v;
  };
  return {
    at,
    direction,
    set(slot, travel, edge) {
      direction.setValue(edge === 'left' ? 1 : 0);
      at(slot).setValue(clamp01(Number(travel) || 0));
    },
    springBack(slot) {
      Animated.spring(at(slot), {toValue: 0, ...SPRING_BACK}).start();
    },
    reset(slot) {
      at(slot).stopAnimation();
      at(slot).setValue(0);
    },
  };
}
