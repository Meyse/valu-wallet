// The first-run record and its Activity row on Home: "Profile created" for a new wallet, "Profile
// imported" for a phrase, key, QR or chip, "Profile restored" for a cloud restore (with the date of
// the backup that was opened). Real storage code on the AsyncStorage mock; the app store is not
// involved. createWallet decides the kind; Home shows what the record says.
// The account start (network calls and the coin update timers) is a system boundary here: without
// this mock the timers keep the test process open after the run.
jest.mock('../../../actions/actionDispatchers', () => ({
  initializeAccountData: jest.fn(async () => {}),
  clearActiveAccountLifecycles: jest.fn(async () => {}),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import {hashAccountId} from '../../../utils/crypto/hash';
import {createWallet} from '../../onboarding/createWallet';
import {installMemoryFiles} from '../../../tests/helpers/accountFixtures';
import {backupDateLabel, readWelcome, recordWalletMade, walletActivityCopy} from '../welcomeState';

beforeEach(async () => {
  await AsyncStorage.clear();
  installMemoryFiles();
});

const PHRASE_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ' +
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';
const store = () => ({
  getState: () => ({authentication: {accounts: []}, coins: {activeCoinList: []}}),
  dispatch: jest.fn(),
});
const run = changes => ({
  path: 'import',
  profileName: 'Restored',
  secret: PHRASE_24,
  password: 'fixture password',
  seedHasZ: true,
  testProfile: true,
  useBiometrics: false,
  cloudBackupId: null,
  ...changes,
});
const hash = hashAccountId('Restored');
const BACKUP_AT = Date.parse('2026-12-12T12:00:00Z');

describe('the record a creation writes', () => {
  it('a cloud restore: "restored", with the date of the opened backup', async () => {
    await createWallet(run({cloudBackupId: 'file-B', cloudBackupAt: BACKUP_AT}), store());
    expect(await readWelcome(hash)).toEqual({kind: 'restored', at: expect.any(Number), backupAt: BACKUP_AT});
  });

  it('a cloud restore with no known date: "restored", no date', async () => {
    await createWallet(run({cloudBackupId: 'file-B', cloudBackupAt: null}), store());
    const record = await readWelcome(hash);
    expect(record.kind).toBe('restored');
    expect(record).not.toHaveProperty('backupAt');
  });

  it('a new wallet: "created", never "restored"', async () => {
    await createWallet(run({path: 'create', secret: null, cloudBackupAt: BACKUP_AT}), store());
    const record = await readWelcome(hash);
    expect(record.kind).toBe('created');
    expect(record).not.toHaveProperty('backupAt');
  });

  it('a phrase, key, QR or chip import (no cloud file): still "imported"', async () => {
    await createWallet(run(), store());
    const record = await readWelcome(hash);
    expect(record.kind).toBe('imported');
    expect(record).not.toHaveProperty('backupAt');
  });
});

describe('the Activity row of the record', () => {
  it('restored: the date of the backup in the phone language, "From your cloud backup of <date>"', () => {
    const date = new Date(BACKUP_AT).toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'});
    expect(date).toMatch(/2026/);
    expect(walletActivityCopy({kind: 'restored', at: 1, backupAt: BACKUP_AT})).toEqual({
      title: 'Profile restored',
      body: `From your cloud backup of ${date}`,
    });
  });

  it.each([[undefined], [null], ['x'], [NaN]])('restored, date %p: the short line', backupAt => {
    expect(walletActivityCopy({kind: 'restored', at: 1, backupAt})).toEqual({
      title: 'Profile restored',
      body: 'From your cloud backup',
    });
  });

  it('created and imported are as before; no record or an unknown kind gives no row', () => {
    expect(walletActivityCopy({kind: 'created', at: 1})).toEqual({title: 'Profile created', body: 'On this phone'});
    expect(walletActivityCopy({kind: 'imported', at: 1})).toEqual({title: 'Profile imported', body: 'On this phone'});
    expect(walletActivityCopy(null)).toBeNull();
    expect(walletActivityCopy({kind: 'later'})).toBeNull();
  });

  it('backupDateLabel: null for no time', () => {
    expect(backupDateLabel(undefined)).toBeNull();
    expect(backupDateLabel(8.64e15 + 1)).toBeNull();
  });
});

describe('the record after a reload of the store', () => {
  it('is read back as written, per profile', async () => {
    await recordWalletMade('hash-a', 'restored', {backupAt: BACKUP_AT});
    await recordWalletMade('hash-b', 'created');
    // welcomeState keeps nothing in memory: after an app restart only AsyncStorage is left, and
    // the reads below use only it (the stored text, then readWelcome).
    expect(JSON.parse(await AsyncStorage.getItem('valu.redesign.welcome.hash-a'))).toEqual({
      kind: 'restored',
      at: expect.any(Number),
      backupAt: BACKUP_AT,
    });
    expect(await readWelcome('hash-a')).toEqual({kind: 'restored', at: expect.any(Number), backupAt: BACKUP_AT});
    expect((await readWelcome('hash-b')).kind).toBe('created');
    expect(await readWelcome('hash-c')).toBeNull();
  });
});
