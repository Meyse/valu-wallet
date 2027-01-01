import {coinsList} from '../../CoinData/CoinsList';
import {explorers} from '../../CoinData/CoinData';
import {explorerUrl} from '../../../redesign/money/moneyLogic';

it('a payment of testnet ETH opens the explorer of Sepolia', () => {
  expect(coinsList.GETH.network).toBe('sepolia');
  expect(explorerUrl(coinsList.GETH, '0x1', explorers)).toBe('https://sepolia.etherscan.io/tx/0x1');
});
