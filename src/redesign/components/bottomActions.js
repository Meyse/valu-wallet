// The bottom action area of a step (Layout.js, useBottomActions; DESIGN.md, Primary button). A text
// button (ValuButton.js, TextLink) inside it says so through this context: the area then ends with
// that text button, one row lower than a filled button alone (Max, 2026-12-18). A file of its own, so
// ValuButton.js and Layout.js both read it without importing each other.
import {createContext, useContext, useLayoutEffect} from 'react';

// The value: a function that counts one more text button and returns the function that counts it
// out again; null outside a bottom action area.
export const ActionsLinkContext = createContext(null);

// For a text button: counted while it is mounted inside a bottom action area. A layout effect, so
// the area has its place before the first frame shows.
export function useCountAsActionsLink() {
  const register = useContext(ActionsLinkContext);
  useLayoutEffect(() => (register ? register() : undefined), [register]);
}
