import { ADDRESS_BLOCKLIST_FETCH_TIMEOUT_MS, DEFAULT_ADDRESS_BLOCKLIST_WEBSERVER } from '../../../../constants/constants';
import { isJson } from '../../../../objectManip'
import axios from 'axios'

export const getAddressBlocklistFromServer = async (source) => {
  //const server = source == null || source.length === 0 ? DEFAULT_ADDRESS_BLOCKLIST_WEBSERVER : source;
  const server = DEFAULT_ADDRESS_BLOCKLIST_WEBSERVER;

  // `timeout` alone is not a limit on the total time on every platform: on iOS it counts
  // silence, so a server that sends a small piece again and again can pass it. The abort
  // below is the hard stop.
  const controller = new AbortController();
  const hardStop = setTimeout(() => controller.abort(), ADDRESS_BLOCKLIST_FETCH_TIMEOUT_MS);
  let res;

  try {
    res = await axios.get(server, {
      timeout: ADDRESS_BLOCKLIST_FETCH_TIMEOUT_MS,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(hardStop);
  }

  if (!isJson(res.data)) {
    throw new Error(
      "Invalid JSON for address blocklist"
    );
  }

  const lists = Object.values(res.data);

  return lists.flat().map(x => {
    if (typeof x !== 'string') throw new Error("Invalid format in blocklist response");
    else return x
  });
}