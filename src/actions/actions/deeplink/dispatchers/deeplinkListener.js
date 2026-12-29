import store from "../../../../store";
import { setDeeplinkUrl } from "../creators/deeplink";

const dispatchDeeplinkUrl = (url) => store.dispatch(setDeeplinkUrl(url))

// The store holds one link, and a new one stops the parser of the one before it (sagas/deeplink.js).
// Another link waits until a screen took over the one that is there, at most this long.
const TAKE_OVER_MS = 3000;
const takenOver = (url) => {
  const other = () => {
    const current = store.getState().deeplink?.url;
    return current != null && url != null && current !== url;
  };
  if (!other()) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = store.subscribe(() => { if (!other()) done(); });
    const timer = setTimeout(done, TAKE_OVER_MS);
  });
}

let last = Promise.resolve();
export const updateDeeplinkUrl = (url) => {
  last = last.then(() => takenOver(url)).then(() => { dispatchDeeplinkUrl(url) });
  return last;
}
