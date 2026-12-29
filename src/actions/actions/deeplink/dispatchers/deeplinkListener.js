import store from "../../../../store";
import { setDeeplinkUrl } from "../creators/deeplink";

const dispatchDeeplinkUrl = (url) => store.dispatch(setDeeplinkUrl(url))

// The store holds one link, and a new one stops the parser of the one before it (sagas/deeplink.js).
// Another link waits until a screen took over the one that is there, and at most this long for one that is being read.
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
  const {signedIn, sessionEpoch} = store.getState().authentication ?? {};
  // A link of an open profile never goes to the next one: it ends with the session it came in.
  const isGood = () => mine === turn && (!signedIn || store.getState().authentication.sessionEpoch === sessionEpoch);
  last = last.then(() => isGood() && takenOver(url)).then(() => { if (isGood()) dispatchDeeplinkUrl(url) });
  return last;
}
