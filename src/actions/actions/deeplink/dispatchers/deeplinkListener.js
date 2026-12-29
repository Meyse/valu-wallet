import store from "../../../../store";
import { setDeeplinkUrl } from "../creators/deeplink";

const dispatchDeeplinkUrl = (url) => store.dispatch(setDeeplinkUrl(url))

// The store holds one link, and a new one stops the parser of the one before it (sagas/deeplink.js).
// Another link waits until a screen took over the one that is there, and at most this long for one that is being read.
// (The parser can ask the user something first: "Open in Valu Mobile?".)
const TAKE_OVER_MS = 60000;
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
    // One that was read is taken over as soon as there is a screen for it.
    let timer;
    const look = () => {
      const {id, parsingUrl} = store.getState().deeplink;
      if (id != null && !parsingUrl) timer = setTimeout(look, TAKE_OVER_MS);
      else done();
    };
    timer = setTimeout(look, TAKE_OVER_MS);
  });
}

let last = Promise.resolve();
let turn = 0;
// The links that wait belong to a profile that is removed or closed.
export const forgetWaitingUrls = () => { turn += 1 };
export const updateDeeplinkUrl = (url) => {
  const mine = turn;
  // It ends with the session it came in, or with the first one after the unlock: never for the next profile. The
  // listener hears a sign-out before anything that waits goes on.
  let wasOpen = false;
  let ended = false;
  const look = () => {
    const open = store.getState().authentication?.signedIn === true;
    if (wasOpen && !open) ended = true;
    wasOpen = open;
  };
  look();
  const unsubscribe = store.subscribe(look);
  const isGood = () => mine === turn && !ended;
  last = last.then(() => isGood() && takenOver(url)).then(() => {
    unsubscribe();
    if (isGood()) dispatchDeeplinkUrl(url);
  });
  return last;
}
