// How the redesign names and marks an asset. Port of Verus Mobile (branch redesign)
// src/utils/assets/assetPresentation.js getAssetPresentation, for the fields the Money screens use:
// - name: the catalogue display name ("Verus Testnet", "Testnet Ethereum"), else the coin's own.
// - ticker: the catalogue display ticker ("VRSCTEST", "sETH").
// - logoId: the id for getSimpleLogo.
// - badgeTicker: the network logo at the bottom right, or null.
// Valu change: an ERC-20 token on Polygon gets the Polygon badge, as RenderSquareCoinLogo does.
import {CoinDirectory} from '../../utils/CoinData/CoinDirectory';
import {coinsList} from '../../utils/CoinData/CoinsList';
import {IS_PBAAS_CHAIN} from '../../utils/constants/currencies';

const POLYGON = new Set(['matic', 'matic-amoy']);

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
const vrpcChain = (systemId, testnet) => {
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

const badgeFor = (coin, definition) => {
  if (Object.prototype.hasOwnProperty.call(definition, 'icon_badge')) return definition.icon_badge;
  if (coin.proto === 'erc20' && coin.system_id !== '.wyre') return POLYGON.has(ethereumNetwork(coin)) ? 'MATIC' : 'ETH';
  if (coin.proto === 'vrsc' && definition.mapped_to) {
    // A mapped currency (DAI.vETH, USDC on Verus) shows the Verus chain it lives on.
    const chain = vrpcChain(coin.system_id, coin.testnet) ?? readCoin(coin.testnet ? 'VRSCTEST' : 'VRSC');
    if (chain && chain.currency_id !== (coin.currency_id || coin.id)) return chain.id;
  }
  return null;
};

export function assetPresentation(coin) {
  const known = catalogueCoin(coin);
  const name = known?.display_name || coin.display_name || coin.display_ticker || coin.id;
  const ticker = known?.display_ticker || coin.display_ticker || coin.id;
  return {name, ticker, logoId: known?.id ?? coin.id, badgeTicker: badgeFor(coin, known || coin)};
}
