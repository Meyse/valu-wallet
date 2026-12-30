// The keyboard on a tall sheet with a text field (SheetScreen `fields`), the way of Edit profile and DenseScreen: the
// window does not pan, the page ends at the keyboard, and the field in use shows with its status line.
import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Keyboard, Platform, View} from 'react-native';
import {holdNoWindowPan} from '../components/windowPan';
import {revealDelta} from './sheetScroll';

const ANDROID = Platform.OS === 'android';
// Below API 30 the window still pans (windowPan.js), so the page makes no room of its own there.
const MAKES_ROOM = !ANDROID || Platform.Version >= 30;
// After the page took its new height.
const SETTLE_MS = 120;
const RevealContext = createContext(null);

// active: the sheet has a field and the focus. scrollRef: its scroll view. covered(): what lies over the scroll view at
// its top and its bottom. Returns the height of the keyboard (0: closed), and what the scroll view needs.
export function useSheetKeyboard({active, scrollRef, covered}) {
  const [height, setHeight] = useState(0);
  const offset = useRef(0);
  const group = useRef(null);
  const timer = useRef(null);
  const now = useRef({});
  now.current = {height, covered};
  useEffect(() => {
    if (!active || !MAKES_ROOM) return undefined;
    const release = holdNoWindowPan();
    // Keyboard.isVisible() is no help: the old UI removes the listeners it depends on (EditProfile.js).
    const subs = [
      Keyboard.addListener(ANDROID ? 'keyboardDidShow' : 'keyboardWillShow', e => setHeight(Math.max(0, e.endCoordinates?.height ?? 0))),
      Keyboard.addListener(ANDROID ? 'keyboardDidHide' : 'keyboardWillHide', () => setHeight(0)),
    ];
    return () => {
      subs.forEach(sub => sub.remove());
      release();
      setHeight(0);
    };
  }, [active]);
  const bring = useCallback(node => {
    const scroll = scrollRef.current;
    if (!scroll?.measureInWindow || !node?.measureInWindow) return;
    node.measureInWindow((gx, gy, gw, gh) =>
      scroll.measureInWindow((sx, sy, sw, sh) => {
        const over = now.current.covered();
        const by = revealDelta({top: gy, bottom: gy + gh, viewTop: sy + over.top, viewBottom: sy + sh - over.bottom});
        if (by) scroll.scrollTo({y: Math.max(0, offset.current + by), animated: true});
      }),
    );
  }, [scrollRef]);
  const reveal = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => now.current.height > 0 && bring(group.current), SETTLE_MS);
  }, [bring]);
  useEffect(() => {
    if (height > 0) reveal();
  }, [height, reveal]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [field] = useState(() => ({
    use: node => {
      group.current = node;
      reveal();
    },
    leave: node => {
      if (group.current === node) group.current = null;
    },
    show: bring,
  }));
  return {height, field, onOffset: y => (offset.current = y)};
}

export const FieldRevealProvider = RevealContext.Provider;

// A problem that comes up on a page that is scrolled away from it (large text): the page brings it into view, and a screen
// reader goes to its words. alert: another object for each new problem, or null. Returns the refs of its box and its words.
export function useShownProblem(alert) {
  const page = useContext(RevealContext);
  const box = useRef(null);
  const words = useRef(null);
  useEffect(() => {
    if (!alert) return undefined;
    const settled = setTimeout(() => {
      page?.show(box.current);
      if (words.current) AccessibilityInfo.sendAccessibilityEvent?.(words.current, 'focus');
    }, SETTLE_MS);
    return () => clearTimeout(settled);
  }, [alert, page]);
  return [box, words];
}

// The label, the field and the status line under it: what shows above the keyboard while the field is in use.
export function FieldGroup({style, children}) {
  const field = useContext(RevealContext);
  const ref = useRef(null);
  const used = useRef(false);
  return (
    <View
      ref={ref}
      collapsable={false}
      style={style}
      onFocus={() => {
        used.current = true;
        field?.use(ref.current);
      }}
      onBlur={() => {
        used.current = false;
        field?.leave(ref.current);
      }}
      // The status line came, or got longer.
      onLayout={() => used.current && field?.use(ref.current)}>
      {children}
    </View>
  );
}
