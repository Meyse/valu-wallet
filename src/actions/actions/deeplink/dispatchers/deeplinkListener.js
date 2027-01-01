import store from "../../../../store";
import { setDeeplinkUrl } from "../creators/deeplink";

export const updateDeeplinkUrl = (url) => {
  // The app was started without a link: nothing to read, and nothing to take from a link that came meanwhile.
  if (url == null) return;
  store.dispatch(setDeeplinkUrl(url));
}
