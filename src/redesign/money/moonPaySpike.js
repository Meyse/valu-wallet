// MoonPay sheet spike (throwaway, 2026-12-18): logic of MoonPaySpikeSheet.js without React.
// The spike loads the widget URL that the Valu backend signs (POST /onramp/getonrampsession) in our
// own system sheet. Nothing here logs a URL query, an address or a token: only event names, hosts
// and status words (AGENTS.md: addresses and deeplink payloads are sensitive).
import {URL} from 'react-native-url-polyfill';

export const SPIKE_TAG = '[MoonPaySpike]';

// The full-screen MoonPay page (MoonPayPage.js; HomeShell registers it per platform).
export const MOONPAY_ROUTE = 'RedesignMoonPay';

// How many event names the sheet shows (the QA line).
export const EVENT_LINE_MAX = 5;

// The ways the sheet shows the widget, so QA can compare them on one device.
// sdk: @moonpay/react-native-moonpay-sdk, flow 'legacy' (the SDK loads the signed URL as it is and
// adds its postMessage handlers). direct: a plain react-native-webview with the same URL and our
// own onMessage. applePay (iOS): react-native-webview enableApplePay, which turns off all script
// injection and messaging, so only navigation events arrive. browser: the current in-app browser
// (react-native-inappbrowser-reborn), as ValuOnRampChooseSource opens it.
// pubDirect, pubSdk, pubApplePay: the UNSIGNED public sandbox widget (publicSandboxUrl), no backend
// session; for QA while the backend-signed URL fails with MoonPay 5_PARTNERS_IP_MISSING.
export const MODES = ['sdk', 'direct', 'applePay', 'browser', 'pubDirect', 'pubSdk', 'pubApplePay'];
export const MODE_LABELS = {
  sdk: 'SDK',
  direct: 'WebView',
  applePay: 'Apple Pay WebView',
  browser: 'In-app browser',
  pubDirect: 'Public sandbox',
  pubSdk: 'Public sandbox SDK',
  pubApplePay: 'Public sandbox Apple Pay',
};
export const modesFor = os => MODES.filter(m => (m !== 'applePay' && m !== 'pubApplePay') || os === 'ios');
export const isPublicMode = m => m === 'pubDirect' || m === 'pubSdk' || m === 'pubApplePay';

// MoonPay's public sandbox widget, no apiKey, no signature, no walletAddress (MoonPay asks for the
// address on its page; QA types the wallet's own testnet ETH address). colorCode is URL-encoded.
export const publicSandboxUrl = colorHex =>
  'https://buy-sandbox.moonpay.com/?currencyCode=eth&baseCurrencyCode=usd&baseCurrencyAmount=100' +
  `&theme=dark&colorCode=${encodeURIComponent(colorHex)}`;

// One log line: "[MoonPaySpike] <event> <status>". Status is a short word list, never a payload.
export function spikeLine(event, status) {
  return status ? `${SPIKE_TAG} ${event} ${status}` : `${SPIKE_TAG} ${event}`;
}

// The host of a URL, or '' (no path, no query).
export function hostOf(url) {
  if (typeof url !== 'string') return '';
  const m = url.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i);
  return m ? m[1].replace(/^[^@]*@/, '') : url.split(':')[0];
}

// The destination addresses a widget URL names (walletAddress, walletAddresses JSON). Kept in
// memory only, to compare with the wallet's own addresses.
export function urlDestinations(url) {
  let params;
  try {
    params = new URL(url).searchParams;
  } catch (e) {
    return [];
  }
  const out = [];
  const one = params.get('walletAddress');
  if (one) out.push(one);
  const many = params.get('walletAddresses');
  if (many) {
    try {
      const parsed = JSON.parse(many);
      if (parsed && typeof parsed === 'object') Object.values(parsed).forEach(v => typeof v === 'string' && out.push(v));
    } catch (e) {
      out.push('(unreadable walletAddresses)');
    }
  }
  return out;
}

// What the signed URL holds, as words that are safe to log: the host, which style parameters the
// backend signed in, and whether it has a signature.
export function urlFacts(url) {
  let params;
  try {
    params = new URL(url).searchParams;
  } catch (e) {
    return {host: hostOf(url), signed: false, sandbox: false, theme: false, colorCode: false, lockAmount: false, amount: false};
  }
  const host = hostOf(url);
  return {
    host,
    signed: !!params.get('signature'),
    sandbox: /sandbox/i.test(host),
    theme: !!params.get('theme'),
    colorCode: !!params.get('colorCode'),
    lockAmount: params.get('lockAmount') === 'true',
    amount: !!(params.get('baseCurrencyAmount') || params.get('quoteCurrencyAmount')),
  };
}

export const factsText = f =>
  `host=${f.host} signed=${f.signed} sandbox=${f.sandbox} theme=${f.theme} colorCode=${f.colorCode} lockAmount=${f.lockAmount} amount=${f.amount}`;

// Every address of the account's keys (all coins, all channels), lower case.
export function ownAddresses(activeAccount) {
  const set = new Set();
  const keys = activeAccount?.keys ?? {};
  Object.values(keys).forEach(channels => {
    Object.values(channels ?? {}).forEach(ch => {
      (ch?.addresses ?? []).forEach(a => typeof a === 'string' && a && set.add(a.toLowerCase()));
    });
  });
  return set;
}

// The account's own EVM address (the ETH / ERC20 channel address the wallet derives; the same
// keys[coin][channel].addresses[0] that the ERC20 requests read). The ETH coin first, then any
// other eth / erc20 channel. null when there is none: never the Verus address.
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export function ownEvmAddress(activeAccount) {
  const keys = activeAccount?.keys ?? {};
  const pick = ch => (ch?.addresses ?? []).find(a => typeof a === 'string' && EVM_ADDRESS.test(a));
  const first = pick(keys.ETH?.eth) ?? pick(keys.ETH?.erc20);
  if (first) return first;
  for (const channels of Object.values(keys)) {
    const found = pick(channels?.eth) ?? pick(channels?.erc20);
    if (found) return found;
  }
  return null;
}

// Max: Valu never holds funds. The widget may only pay to this wallet's own address.
// 'own': every destination is one of the wallet's addresses. 'none': the URL names none (MoonPay
// asks the user). 'other': at least one is not the wallet's (a server wallet): do not load.
export function destinationCheck(url, activeAccount) {
  const dest = urlDestinations(url);
  if (dest.length === 0) return 'none';
  const own = ownAddresses(activeAccount);
  return dest.every(d => own.has(d.toLowerCase())) ? 'own' : 'other';
}

// The style the spike asks for: dark theme, the accent colour. These are query parameters, and
// MoonPay signs the whole query, so adding them after the backend signed the URL may break the
// signature. 'styled' tests exactly that; 'asSigned' keeps the URL byte for byte.
export function withStyle(url, colorHex) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}theme=dark&colorCode=${encodeURIComponent(colorHex)}`;
}

// The option the spike picks from /onramp/getonrampoptions: MoonPay if listed, else the first.
// Returns {option, index, providers} (provider names are safe to log).
export function pickOption(options) {
  const list = Array.isArray(options) ? options : [];
  const providers = list.map(o => String(o?.provider ?? o?.name ?? '?'));
  let index = providers.findIndex(p => /moonpay/i.test(p));
  if (index < 0) index = list.length ? 0 : -1;
  return {option: index >= 0 ? list[index] : null, index, providers};
}

// The safe status words of a widget message (direct mode): its MoonPay protocol action and type.
export function messageWords(data) {
  if (typeof data !== 'string') return 'non-string';
  try {
    const m = JSON.parse(data);
    if (!m || typeof m !== 'object') return 'non-object';
    const action = typeof m.action === 'string' ? m.action.slice(0, 40) : '-';
    const kind = typeof m.type === 'string' ? m.type.slice(0, 20) : '-';
    return `action=${action} type=${kind}`;
  } catch (e) {
    return `text len=${data.length}`;
  }
}

// The testnet check of the entry point (same test as OnboardingNavigator).
export const isTestProfile = activeAccount => Object.keys(activeAccount?.testnetOverrides ?? {}).length > 0;

// A list of the last event names, newest last.
export const pushEvent = (list, name) => [...list, name].slice(-EVENT_LINE_MAX);

// The backend's return page after the MoonPay flow (redirectURL: <publicUrl>/onrampcomplete or
// /offrampcomplete). The full-screen page does not load it: it shows its own result screen.
// 'buy', 'sell' or null. Only the path counts, never the query.
export function rampCompleteKind(url) {
  let path;
  try {
    path = new URL(url).pathname;
  } catch (e) {
    return null;
  }
  if (/\/onrampcomplete\/?$/i.test(path)) return 'buy';
  if (/\/offrampcomplete\/?$/i.test(path)) return 'sell';
  return null;
}
