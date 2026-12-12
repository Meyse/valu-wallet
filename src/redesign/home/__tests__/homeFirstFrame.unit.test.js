// Home has the backup card (or its absence) and the backup row in its first frame: the records are
// read with the start-up reads (VerusMobile preloadWelcome / preloadBackup), not after Home shows.
import React from 'react';
import {act, create} from 'react-test-renderer';
import {Text} from 'react-native';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-redux', () => {
  const state = {
    authentication: {activeAccount: {accountHash: 'acct'}},
    coins: {activeCoinsForUser: [{id: 'VRSC'}], showBalance: true},
    coinMenus: {allSubWallets: {}},
    ledger: {rates: {}},
    settings: {generalWalletSettings: {displayCurrency: 'USD'}},
  };
  return {useSelector: fn => fn(state), useDispatch: () => jest.fn(), useStore: () => ({getState: () => state})};
});
jest.mock('@react-navigation/native', () => ({useFocusEffect: fn => require('react').useEffect(fn, [fn])}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0})}));
jest.mock('../../../actions/actionDispatchers', () => ({conditionallyUpdateWallets: () => Promise.resolve()}));
jest.mock('../../../utils/ledger/extractLedgerData', () => ({extractLedgerData: () => ({})}));
// Funds in the wallet: the backup card shows while a backup is needed.
jest.mock('../../logic/balances', () => ({
  ...jest.requireActual('../../logic/balances'),
  summarizeBalances: () => ({assets: [{crypto: require('bignumber.js').default(1)}], total: require('bignumber.js').default(1)}),
}));
jest.mock('../../components/GlassSurface', () => ({children}) => children ?? null);
jest.mock('../../components/Icon', () => () => null);
jest.mock('../../components/ValuButton', () => () => null);
jest.mock('../../components/Sheet', () => ({__esModule: true, default: () => null, BackdropSourceContext: require('react').createContext(null)}));
jest.mock('../../components/useAfterDismiss', () => ({useAfterDismiss: () => ({after: jest.fn()})}));
jest.mock('../../money/parts', () => ({CoinAvatar: () => null}));
jest.mock('../ActivityList', () => ({__esModule: true, default: ({rows}) => require('react').createElement(require('react-native').Text, {testID: 'rows'}, (rows || []).map(r => r.key).join(',')), HOME_ACTIVITY_MAX: 5}));
jest.mock('../homeArt', () => ({HEX_BACKGROUND: {source: 1}}));
jest.mock('../../credentials/HomeRequests', () => ({HomeRequests: () => null, useCredentialActivity: () => ({rows: [], count: 0, loaded: true})}));
jest.mock('../../credentials/credentialRequests', () => ({useOpenRequests: () => []}));

const AsyncStorage = require('@react-native-async-storage/async-storage/jest/async-storage-mock');
const HomeScreen = require('../HomeScreen').default;
const {preloadBackup, __resetBackupForTests} = require('../../state/backupState');
const {preloadWelcome, __resetWelcomeForTests} = require('../../state/welcomeState');

// The first commit of Home, with Home's own reads never ending: what shows comes from memory.
async function firstFrame() {
  const getItem = AsyncStorage.getItem;
  AsyncStorage.getItem = jest.fn(() => new Promise(() => {}));
  let tree;
  try {
    act(() => {
      tree = create(<HomeScreen navigation={{navigate: jest.fn()}} />);
    });
  } finally {
    AsyncStorage.getItem = getItem;
  }
  return tree;
}
const has = (tree, testID) => tree.root.findAll(n => n.props.testID === testID && typeof n.type === 'string').length > 0;
const rowKeys = tree => tree.root.findAll(n => n.type === Text && n.props.testID === 'rows')[0]?.props.children;

describe('Home first frame', () => {
  beforeEach(async () => {
    __resetBackupForTests();
    __resetWelcomeForTests();
    await AsyncStorage.clear();
  });

  it('a wallet with funds and no backup has the backup card in its first frame', async () => {
    await AsyncStorage.setItem('valu.redesign.backup.acct', JSON.stringify({needsBackup: true, fundsSheetShown: true}));
    await Promise.all([preloadWelcome(['acct']), preloadBackup(['acct'])]);
    const tree = await firstFrame();
    expect(has(tree, 'home-backup-card')).toBe(true);
  });

  it('a backed-up wallet has its backup row, and no card, in its first frame', async () => {
    await AsyncStorage.setItem('valu.redesign.backup.acct', JSON.stringify({needsBackup: false, backedUpAt: 1000, method: 'words'}));
    await Promise.all([preloadWelcome(['acct']), preloadBackup(['acct'])]);
    const tree = await firstFrame();
    expect(has(tree, 'home-backup-card')).toBe(false);
    expect(rowKeys(tree)).toContain('backup');
  });

  it('a write in this run (the backup flow) is what the next Home shows', async () => {
    const {recordNeedsBackup, markBackedUp} = require('../../state/backupState');
    await recordNeedsBackup('acct');
    await markBackedUp('acct', 'words');
    const tree = await firstFrame();
    expect(rowKeys(tree)).toContain('backup');
  });
});
