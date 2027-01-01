// Where a coin can go: other networks for a send, and the coins, networks and baskets for a conversion.
// Port of Verus Mobile (redesign, SendWizard/wizardUtils.js), from the conversion paths of the node
// (utils/api/routers/getConversionPaths.js). Pure, except the two load functions at the end.
import {DEST_ETH, FLAG_MASK} from 'verus-typescript-primitives';
import {getConversionPaths} from '../../../utils/api/routers/getConversionPaths';
import {CONVERSION_DISABLED} from '../../../../env/index';
import {VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT, VERUS_BRIDGE_DELEGATOR_SEPOLIA_CONTRACT} from '../../../utils/constants/web3Constants';
import {channelSystem, checkedName, currencyDisplay, currencyIdOf, isConversionChannel, isEthereumChannel, lookupCoin, networkOf, rootVerusCoin, withLimit} from './core';
import {mainnetLogoId} from '../../logic/assetPresentation';
import {ADDRESS_TYPE, ownAddressType} from './addressType';
import {COPY, fail, PROBLEM} from './problems';

export const ROUTES_TIMEOUT_MS = 20000;

export const definitionId = d => (d == null ? null : typeof d === 'string' ? d : d.currencyid || d.currency_id || d.address || null);
export const definitionName = d => (d == null ? null : typeof d === 'string' ? d : d.fullyqualifiedname || d.name || d.symbol || definitionId(d));
// The name of a Verus currency of a path, or its id when the node gives the name of another one.
const ownName = (d, testnet) => {
  const id = definitionId(d);
  return /^i/.test(id ?? '') ? checkedName(rootVerusCoin(testnet).system_id, id, definitionName(d)) ?? id : definitionName(d);
};

// ---------- names on Ethereum ----------

// A contract lookup that failed gives the address as the name. A raw address is never a name.
const cleanTicker = value => {
  if (typeof value !== 'string') return null;
  const ticker = value.replace(/\s*\[ERC20\]\s*$/i, '').trim();
  return ticker && !/^0x[0-9a-f]*$/i.test(ticker) ? ticker : null;
};
const sameAddress = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

// What a currency is called on Ethereum: vETH is ETH there, DAI.vETH is DAI. null when it is not known.
const ethereumName = (destination, route, testnet) => {
  if (route?.mapTo) return cleanTicker(route.mapTo);
  const native = destination?.nativecurrencyid;
  const onEthereum = native && (Number(native.type) & ~FLAG_MASK.toNumber()) === DEST_ETH.toNumber();
  const bridge = testnet ? VERUS_BRIDGE_DELEGATOR_SEPOLIA_CONTRACT : VERUS_BRIDGE_DELEGATOR_MAINNET_CONTRACT;
  if (
    (destination?.currencyid && destination.currencyid === route?.exportTo) ||
    (onEthereum && sameAddress(native.address, bridge)) ||
    destination?.proto === 'eth' ||
    sameAddress(destination?.address, '0x0000000000000000000000000000000000000000')
  ) {
    return 'ETH';
  }
  if (onEthereum) return cleanTicker(lookupCoin(native.address)?.display_ticker) || cleanTicker(destination.name);
  if (destination?.address) return cleanTicker(destination.symbol) || cleanTicker(lookupCoin(destination.address)?.display_ticker) || cleanTicker(destination.name);
  const coin = lookupCoin(destination?.currencyid || destination?.id) || destination;
  if (!coin?.mapped_to) return null;
  const original = lookupCoin(coin.mapped_to);
  if (original?.proto === 'eth') return 'ETH';
  return cleanTicker(original?.display_ticker) || (/^0x/i.test(coin.mapped_to) ? null : cleanTicker(coin.mapped_to));
};

// ---------- one route ----------

const routeAddressType = (coin, path) => {
  if (path.ethdest === true || path.exportto?.nativecurrencyid?.type === DEST_ETH.toNumber()) return ADDRESS_TYPE.ETHEREUM;
  // Any other export goes to a Verus chain, also when the funds start on Ethereum.
  if (path.exportto) return ADDRESS_TYPE.VERUS;
  return ownAddressType(coin);
};

const LAUNCH_KEYS = ['currencyid', 'fullyqualifiedname', 'name', 'startblock', 'currencies', 'currencynames', 'weights', 'minpreconversion', 'maxpreconversion', 'initialsupply', 'systemid', 'launchsystemid'];
const launchDefinition = d => (d && typeof d === 'object' ? Object.fromEntries(LAUNCH_KEYS.filter(k => d[k] != null).map(k => [k, d[k]])) : null);
const startBlock = d => (Number.isFinite(Number(d?.startblock)) && d?.startblock != null ? Number(d.startblock) : null);

// The network that a route ends on: '.eth', or the id of a Verus chain.
export const networkFacts = ({coin, channel}, route) => {
  const own = networkOf({coin, channel});
  if (route.addressType === ADDRESS_TYPE.ETHEREUM) {
    const eth = networkOf({coin, channel: 'eth'});
    return {networkId: eth.id, networkName: eth.name, networkLogoId: eth.logoId, sameNetwork: own.id === eth.id};
  }
  const id = route.exportTo || own.id;
  const display = currencyDisplay(id, route.exportToName || own.name);
  return {networkId: id, networkName: display.name, networkLogoId: display.logoId, sameNetwork: id === own.id};
};

// source: {coin, channel}. path: one entry of getConversionPaths.
export const buildRoute = (source, path) => {
  const {coin} = source;
  const mapsTo = path.mappingdestination || path.destination.mapto || path.destination;
  const mapTo = !path.mapping ? null : coin.proto === 'vrsc' ? mapsTo.symbol || definitionName(mapsTo) : definitionName(mapsTo);
  const route = {
    exportTo: definitionId(path.exportto),
    exportToName: ownName(path.exportto, coin.testnet),
    via: definitionId(path.via),
    viaName: ownName(path.via, coin.testnet),
    mapTo,
    // An Ethereum coin that goes to Verus: the currency that it becomes there.
    mapToId: path.mapping && coin.proto !== 'vrsc' ? definitionId(path.destination) : null,
    // Output per unit at the last known price of the node, before slippage. An estimate is better.
    price: path.price ?? null,
    // The launch block of the basket that converts: its age (pickEstimateRoutes).
    converterStartBlock: startBlock(path.via || path.destination),
    preconvert: Boolean(path.prelaunch),
    launchDefinition: path.prelaunch ? launchDefinition(path.destination) : null,
    bridgePrelaunch: Boolean(path.bridgeprelaunch),
    crossChain: Boolean(path.exportto) || path.bounceback === true,
    addressType: routeAddressType(coin, path),
  };
  return {
    key: `${definitionId(path.destination) || 'same'}:${route.exportTo || 'local'}:${route.via || 'direct'}:${mapTo || 'native'}:${route.preconvert ? 'pre' : 'live'}`,
    ...route,
    ...networkFacts(source, route),
    // The coin's name on that network ("ETH" for vETH), or null: the same as the target.
    receiveTicker:
      route.addressType === ADDRESS_TYPE.ETHEREUM
        ? ethereumName(path.destination, route, coin.testnet)
        : mapTo && coin.proto !== 'vrsc'
          ? lookupCoin(definitionId(path.destination))?.display_ticker || mapTo
          : null,
  };
};

// The basket of a route for the screen; a route without one is "Direct".
export const routeName = route => (route?.via ? currencyDisplay(route.via, route.viaName).ticker : 'Direct');

// ---------- networks ----------

// A target (or the sent coin) once for each network it can arrive on.
const byNetwork = (option, source) => {
  const networks = new Map();
  for (const route of option.routes) {
    const ticker = route.receiveTicker || option.ticker;
    const network = networks.get(route.networkId) ?? {
      ...option,
      ticker,
      name: route.receiveTicker ? ticker : option.name,
      networkId: route.networkId,
      networkName: route.networkName,
      networkLogoId: route.networkLogoId,
      sameNetwork: route.sameNetwork,
      routes: [],
    };
    if (!network.routes.some(r => r.key === route.key)) network.routes.push(route);
    networks.set(route.networkId, network);
  }
  return [...networks.values()];
};

export const pathsOf = paths => Object.entries(paths || {}).flatMap(([key, list]) => (Array.isArray(list) ? list.filter(p => p?.destination).map(p => [key, p]) : []));
// The same coin on another network, not a conversion.
const isPlainMove = (source, key, path) => (definitionId(path.destination) || key) === currencyIdOf(source.coin) || Boolean(path.mapping && path.exportto);

// The send of a coin without a conversion: {…, routes, networks}. It starts on the coin's own network;
// the others need the node's paths (loadNetworks). source: {coin, channel}.
export const sendTarget = (source, paths = null) => {
  const {coin} = source;
  const direct = {
    key: 'local:direct:live:send',
    exportTo: null, exportToName: null, via: null, viaName: null, mapTo: null, mapToId: null, price: null, converterStartBlock: null,
    preconvert: false, launchDefinition: null, bridgePrelaunch: false, crossChain: false,
    addressType: ownAddressType(coin),
    receiveTicker: null,
  };
  const display = currencyDisplay(coin.id, coin.display_name);
  const option = {
    id: currencyIdOf(coin),
    currencyId: currencyIdOf(coin),
    ...display,
    coinId: coin.id,
    isConversion: false,
    routes: [{...direct, ...networkFacts(source, direct)}],
  };
  for (const [key, path] of pathsOf(paths)) {
    if (!isPlainMove(source, key, path)) continue;
    const route = buildRoute(source, path);
    if (route.crossChain && !option.routes.some(r => r.key === route.key)) option.routes.push(route);
  }
  return {...option, networks: byNetwork(option, source)};
};

// The start of every send: the coin on its own network. {target, route}.
export const ownNetworkSend = source => {
  const target = sendTarget(source);
  return {target, route: target.routes[0]};
};

// ---------- conversion targets ----------

const CANONICAL = {BRIDGE: 'Bridge.vETH', ETH: 'Ethereum', MKR: 'Maker', TBTC: 'tBTC'};
// DAI, DAI.vETH and "DAI [ERC20]" are one coin in the list, with a choice of network.
const canonicalKey = option => {
  const name = String(option.currencyName || '').toUpperCase().split('.');
  let ticker = String(option.ticker || option.name || option.id).trim().toUpperCase().replace(/\s*\[ERC20\]\s*/g, '');
  if (name.length > 1 && ticker === name[name.length - 1]) ticker = name.slice(0, -1).join('.');
  if (ticker.endsWith('.VETH')) {
    ticker = ticker.slice(0, -5);
    if (ticker.startsWith('V') && ticker.length > 1) ticker = ticker.slice(1);
  }
  return ticker === 'VETH' ? 'ETH' : ticker || option.id;
};

// A Verus network is faster and cheaper than Ethereum, and the one of the coin itself comes first.
const rankOf = network => (network.networkId === '.eth' ? 2 : network.sameNetwork ? 0 : 1);

const allRoutes = target => [...(target?.routes ?? []), ...(target?.networks ?? []).flatMap(n => n.routes)];
// Before its launch: every way to it is a pre-conversion.
export const isPrelaunchTarget = target => {
  const routes = allRoutes(target);
  return routes.length > 0 && routes.every(r => r.preconvert);
};
export const launchDefinitionOf = target => allRoutes(target).find(r => r.launchDefinition)?.launchDefinition ?? null;

// A testnet coin that is not in the wallet has the logo of its mainnet coin too, as it has in Money when it is.
const targetDisplay = (id, name, testnet) => {
  const display = currencyDisplay(id, name);
  return lookupCoin(id) ? display : {...display, logoId: mainnetLogoId({id, display_ticker: name, proto: 'vrsc', testnet}) ?? display.logoId};
};

// Everything that the coin converts to, by name: [{id, currencyId, name, ticker, coinId, logoId,
// networks: [{…, networkId, networkName, routes}], isPrelaunch}]. A target on one network has it chosen.
export const conversionTargets = (source, paths) => {
  if (!source?.coin || CONVERSION_DISABLED) return [];
  const options = new Map();
  for (const [key, path] of pathsOf(paths)) {
    if (isPlainMove(source, key, path)) continue;
    const id = definitionId(path.destination) || key;
    // A conversion that comes back to Ethereum names the Verus currency that it converts to.
    const back = path.ethdest && path.destination.mapto;
    const option = options.get(id) ?? {
      id,
      currencyId: (back && definitionId(path.destination.mapto)) || id,
      currencyName: ownName(back ? path.destination.mapto : path.destination, source.coin.testnet) || id,
      ...targetDisplay(id, ownName(path.destination, source.coin.testnet), source.coin.testnet),
      isConversion: true,
      routes: [],
    };
    const route = buildRoute(source, path);
    if (!option.routes.some(r => r.key === route.key)) option.routes.push(route);
    options.set(id, option);
  }
  const groups = new Map();
  for (const option of options.values()) {
    const key = canonicalKey(option);
    const networks = groups.get(key) ?? [];
    for (const network of byNetwork(option, source)) {
      const same = networks.find(n => n.networkId === network.networkId && n.currencyId === network.currencyId);
      if (same) network.routes.forEach(r => same.routes.some(x => x.key === r.key) || same.routes.push(r));
      else networks.push(network);
    }
    groups.set(key, networks);
  }
  return [...groups.entries()]
    .map(([key, networks]) => {
      const own = networks.length === 1 ? networks[0] : null;
      const face = own ?? networks.find(n => !String(n.coinId).startsWith('0x')) ?? networks[0];
      const target = {
        ...face,
        id: own ? own.id : key,
        name: own ? own.name : CANONICAL[key] ?? face.name,
        ticker: own ? own.ticker : key === 'BRIDGE' ? 'Bridge.vETH' : key === 'TBTC' ? 'tBTC' : key,
        routes: own ? own.routes : [],
        networks: [...networks].sort((a, b) => rankOf(a) - rankOf(b)),
      };
      return {...target, isPrelaunch: isPrelaunchTarget(target)};
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};

const POPULAR = ['VRSC', 'USDC', 'ETH', 'TBTC', 'DAI'];
export const isPopularTarget = target => {
  const values = [target.ticker, target.name, target.id].filter(Boolean).map(v => String(v).toUpperCase());
  return POPULAR.some(p => values.some(v => v === p || v.includes(`.${p}`)));
};

// The list of "You receive" in its parts, after the search: {popular, more, prelaunch, count}.
export const targetSections = (targets, query = '') => {
  const found = targets.filter(t => matchesTarget(t, query));
  return {
    popular: found.filter(t => !t.isPrelaunch && isPopularTarget(t)),
    more: found.filter(t => !t.isPrelaunch && !isPopularTarget(t)),
    prelaunch: found.filter(t => t.isPrelaunch),
    count: found.length,
  };
};

// Names, tickers and networks match anywhere, in any case. A currency id matches from its start only, in
// its own case: "EUR" must not find an id that ends in "…DDEUr".
const ID_SHAPE = /^(i[1-9A-HJ-NP-Za-km-z]{33}|0x[0-9a-fA-F]{40})$/;
export const matchesTarget = (target, query) => {
  const text = String(query ?? '').trim();
  if (!text) return true;
  const values = [target, ...(target.networks ?? [])].flatMap(o => [o.id, o.currencyId, o.name, o.ticker, o.currencyName, o.networkName]).filter(Boolean).map(String);
  const ids = new Set(values.filter(v => ID_SHAPE.test(v)));
  const lowerIds = new Set([...ids].map(v => v.toLowerCase()));
  const names = values.filter(v => !lowerIds.has(v.toLowerCase()));
  return names.some(v => v.toLowerCase().includes(text.toLowerCase())) || [...ids].some(v => v.startsWith(text));
};

// The route that a chosen network starts with: without a basket when there is one (TGT12). The best
// price replaces it when the estimates are in (quotes.js).
export const firstRoute = network => network.routes.find(r => !r.via) ?? network.routes[0] ?? null;

// The networks of `target` that take this kind of address (a scanned address): all without one.
export const networksFor = (target, addressType = null) => {
  const type = addressType === ADDRESS_TYPE.PRIVATE ? ADDRESS_TYPE.VERUS : addressType;
  return (target?.networks ?? []).filter(n => !type || n.routes.some(r => r.addressType === type));
};

// ---------- what the node estimates ----------

export const MAX_ESTIMATED_ROUTES = 30;
// At most `limit` routes, the oldest baskets first; the one the user picked always stays.
export const pickEstimateRoutes = (routes, pickedKey = null, limit = MAX_ESTIMATED_ROUTES) => {
  const list = routes ?? [];
  if (list.length <= limit) return list;
  const oldest = list
    .map((route, index) => ({route, index, age: route.converterStartBlock ?? Infinity}))
    .sort((a, b) => (a.age === b.age ? a.index - b.index : a.age - b.age))
    .slice(0, limit)
    .map(e => e.route);
  const picked = pickedKey == null ? null : list.find(r => r.key === pickedKey);
  if (picked && !oldest.includes(picked)) oldest[oldest.length - 1] = picked;
  return oldest;
};

// ---------- the node ----------

// The currency that stands for an Ethereum coin on Verus (ETH: vETH), for the estimates. It must be a
// reserve of the bridge basket or that basket itself, as the bridge preflight asks.
const mappedCurrency = paths => {
  const own = pathsOf(paths).find(([, p]) => p.mapping && p.destination.currencyid);
  return own ? own[1].destination.currencyid : null;
};

export const loadPaths = async source => {
  if (!isConversionChannel(source.channel)) return {};
  try {
    return (await withLimit(getConversionPaths(source.coin, source.channel, {src: currencyIdOf(source.coin)}), ROUTES_TIMEOUT_MS)) ?? {};
  } catch (e) {
    return fail(PROBLEM.CONNECTION, COPY.connection, {retry: true});
  }
};

// Where the estimates of this source are asked: {systemId, currencyId}. An Ethereum coin converts on the
// Verus chain of its bridge, as the currency it is mapped to.
export const estimateSource = (source, paths = null) =>
  isEthereumChannel(source.channel)
    ? {systemId: rootVerusCoin(source.coin.testnet).system_id, currencyId: mappedCurrency(paths)}
    : {systemId: channelSystem(source.channel), currencyId: currencyIdOf(source.coin)};

// "Arrives on" of a send: the target with every network. Throws {problem} (try again).
export const loadNetworks = async source => sendTarget(source, await loadPaths(source));

// "You receive": {targets, estimateSource}. Throws {problem} (try again). No target: targets is [].
export const loadTargets = async source => {
  const paths = await loadPaths(source);
  return {targets: conversionTargets(source, paths), estimateSource: estimateSource(source, paths)};
};
