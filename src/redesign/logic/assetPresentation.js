// How the redesign names and marks an asset. Port of Verus Mobile (branch redesign)
// src/utils/assets/assetPresentation.js getAssetPresentation, for the fields the Money screens use
// (no cards or system context: one network, the coin's own):
// - name: the catalogue display name ("Verus Testnet", "Testnet Ethereum"), else the coin's own,
//   else "Unknown asset".
// - ticker: the catalogue display ticker ("VRSCTEST", "sETH"), else the coin's own, else the name.
// - logoId: the id for getSimpleLogo. The catalogue id when it has a logo, else the coin id; a
//   token with no logo shows the Ethereum logo and an unknown Verus currency its generated logo,
//   as Verus Mobile getCoinLogo.
// - badgeTicker: the network logo at the bottom right, or null: the Ethereum logo on an ERC-20
//   token, the Verus chain's logo on a mapped Verus currency (DAI.vETH, vUSDC.vETH).
// Valu change (Max, 2026-12-10): a testnet coin shows the logo of its mainnet equivalent, also as
// a badge (VRSCTEST: Verus, sETH: Ethereum, testnet vUSDC: USDC).
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {CoinLogos} from '../../utils/CoinData/CoinData';
import {coinsList} from '../../utils/CoinData/CoinsList';
import {IS_PBAAS_CHAIN} from '../../utils/constants/currencies';
import {TEST_PROFILE_OVERRIDES} from '../../utils/constants/constants';

const readCoin = id => {
  try {
    return CoinDirectory.getBasicCoinObj(id);
  } catch (_) {
    return null;
  }
};

const isEthereum = coin => coin.proto === 'eth' || coin.proto === 'erc20';
const ethereumNetwork = coin => coin.network || (coin.testnet ? 'sepolia' : 'homestead');
const currencyId = coin => (coin.proto === 'erc20' ? String(coin.currency_id || coin.id).toLowerCase() : coin.currency_id || coin.id);

const catalogueCoin = coin =>
  Object.values(coinsList).find(
    candidate =>
      candidate.proto === coin.proto &&
      Boolean(candidate.testnet) === Boolean(coin.testnet) &&
      currencyId(candidate) === currencyId(coin) &&
      (!isEthereum(coin) || ethereumNetwork(candidate) === ethereumNetwork(coin)),
  );

// Follow a currency's system (a gateway can sit between) to the PBaaS chain it runs on.
export const vrpcChain = (systemId, testnet) => {
  const seen = new Set();
  let id = systemId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const coin = readCoin(id);
    if (!coin || coin.proto !== 'vrsc' || Boolean(coin.testnet) !== Boolean(testnet)) return null;
    if ((coin.pbaas_options & IS_PBAAS_CHAIN) === IS_PBAAS_CHAIN && coin.currency_id === coin.system_id) return coin;
    id = coin.system_id;
  }
  return null;
};

// ---------- testnet: the mainnet logo ----------
// The wallet's own testnet pairs: a new test profile adds VRSCTEST for VRSC, GETH for ETH and the
// testnet vUSDC for vUSDC.vETH.
const MAINNET_OF = Object.fromEntries(Object.entries(TEST_PROFILE_OVERRIDES).map(([mainnet, testnet]) => [testnet, mainnet]));

const hasLogo = id => id != null && Object.prototype.hasOwnProperty.call(CoinLogos, id);

// A mainnet catalogue coin with the same ticker and protocol (one with a logo first): the
// equivalent of a testnet token or bridged testnet currency that the catalogue does not know
// (sepolia USDC: USDC, testnet DAI.vETH: DAI, testnet vDEX: the generated logo of mainnet vDEX).
// Only used for a testnet coin's logo, never for its identity or name.
const mainnetByTicker = coin => {
  const ticker = String(coin.display_ticker || '').toLowerCase();
  if (!ticker) return null;
  const matches = Object.values(coinsList).filter(
    candidate =>
      !candidate.testnet &&
      candidate.proto === coin.proto &&
      candidate.system_id !== '.wyre' &&
      String(candidate.display_ticker || '').toLowerCase() === ticker,
  );
  return (matches.find(candidate => hasLogo(candidate.id)) ?? matches[0])?.id ?? null;
};

// The logo id of a testnet coin's mainnet equivalent, or null when there is none.
export function mainnetLogoId(coin) {
  if (!coin?.testnet) return null;
  const id = coin.id;
  const candidates = [coin.mainnet_id, MAINNET_OF[id], id === coinsList.VRSCTEST.currency_id ? 'VRSC' : null];
  const known = candidates.find(hasLogo);
  return known ?? mainnetByTicker(coin);
}

// A badge id: a testnet chain shows its mainnet chain's logo (VRSCTEST: VRSC).
const badgeLogoId = id => {
  if (id == null) return null;
  const coin = readCoin(id);
  return (coin && mainnetLogoId(coin)) || id;
};

// The id getSimpleLogo draws, as Verus Mobile getCoinLogo: a logo of the catalogue, else Ethereum
// for a token (not the token's own ticker), else the coin id (a generated Verus currency logo).
const logoIdFor = (coin, known) => {
  const testnet = mainnetLogoId(known || coin);
  if (testnet) return testnet;
  if (known && hasLogo(known.id)) return known.id;
  if (hasLogo(coin.id)) return coin.id;
  if (isEthereum(coin)) return 'ETH';
  return coin.id;
};

// The network logo, as Verus Mobile: none on a Wyre coin; icon_badge of the catalogue wins; the
// Ethereum logo on a token; on a mapped Verus currency, the chain it runs on. No chain found: none.
const badgeFor = (coin, definition) => {
  if (coin.system_id === '.wyre') return null;
  if (isEthereum(coin)) {
    if (Object.prototype.hasOwnProperty.call(definition, 'icon_badge')) return definition.icon_badge;
    return coin.proto === 'erc20' ? 'ETH' : null;
  }
  if (coin.proto !== 'vrsc') return Object.prototype.hasOwnProperty.call(definition, 'icon_badge') ? definition.icon_badge : null;
  const chain = vrpcChain(coin.system_id, coin.testnet);
  if (!chain) return null;
  if (Object.prototype.hasOwnProperty.call(definition, 'icon_badge')) return definition.icon_badge;
  if (definition.mapped_to && (coin.currency_id || coin.id) !== chain.currency_id) return chain.id;
  return null;
};

export function assetPresentation(coin) {
  const known = catalogueCoin(coin);
  const name = known?.display_name || coin.display_name || 'Unknown asset';
  const ticker = known?.display_ticker || coin.display_ticker || name;
  return {name, ticker, logoId: logoIdFor(coin, known), badgeTicker: badgeLogoId(badgeFor(coin, known || coin))};
}
