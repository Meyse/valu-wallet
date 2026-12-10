// Assets the app never shows or adds (Max, 2026-12-10: no Polygon coins or tokens).
// Hiding only: stored coin lists, keys and contract definitions stay as they are, so a wallet
// that already activated one keeps its data. Pure: no imports, safe for any caller.

const POLYGON_NETWORKS = ['matic', 'matic-amoy'];
const POLYGON_IDS = ['MATIC', 'MATIC_AMOY'];

// POL / MATIC, the Amoy test coin and any ERC-20 token on a Polygon network (stored as
// "matic:0x…" / "matic-amoy:0x…", or with network "matic" / "matic-amoy").
export const isPolygonAsset = coin => {
  if (coin == null || typeof coin !== 'object') return false;
  const id = typeof coin.id === 'string' ? coin.id : '';
  return (
    POLYGON_IDS.includes(id) ||
    POLYGON_NETWORKS.includes(coin.network) ||
    coin.system_id === '.matic' ||
    POLYGON_NETWORKS.some(network => id.startsWith(`${network}:`))
  );
};

export const isHiddenAsset = coin => isPolygonAsset(coin);

export const withoutHiddenAssets = coins => (Array.isArray(coins) ? coins.filter(coin => !isHiddenAsset(coin)) : coins);
