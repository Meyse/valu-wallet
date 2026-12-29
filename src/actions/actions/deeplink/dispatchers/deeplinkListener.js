import store from "../../../../store";
import { setDeeplinkUrl } from "../creators/deeplink";
import { isAsking } from "../../../../sagas/deeplink";
import { linkSession } from "../../../../redesign/requests/oneSheet";

const dispatchDeeplinkUrl = (url) => store.dispatch(setDeeplinkUrl(url))

// The store holds one link, and a new one stops the parser of the one before it (sagas/deeplink.js).
// Another link waits until a screen took over the one that is there, and at most this long for one that is being read.
const TAKE_OVER_MS = 3000;
const takenOver = (url) => {
  const other = () => {
    const current = store.getState().deeplink?.url;
    return current != null && current !== url;
  };
  if (!other()) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const unsubscribe = store.subscribe(() => { if (!other()) done(); });
    // One that was read is taken over as soon as there is a screen for it, and a question waits for the user.
    let timer;
    const look = () => {
      const {id, parsingUrl} = store.getState().deeplink;
      if ((id != null && !parsingUrl) || isAsking()) timer = setTimeout(look, TAKE_OVER_MS);
      else done();
    };
    timer = setTimeout(look, TAKE_OVER_MS);
  });
}

let last = Promise.resolve();
export const updateDeeplinkUrl = (url) => {
  // The app was started without a link: nothing to read, and nothing to take from a link that came meanwhile.
  if (url == null) return last;
  // It ends with the session, as every link that waits: never for the next profile (sagas/deeplink.js).
  const session = linkSession();
  const isGood = () => session === linkSession();
  last = last.then(() => isGood() && takenOver(url)).then(() => { if (isGood()) dispatchDeeplinkUrl(url) });
  return last;
}
