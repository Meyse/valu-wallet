// Home's activity rows from the stored credentials: an empty list while the store text decrypts is
// not "nothing stored" (Home shows sample rows only after the read has finished and found nothing).
import React from 'react';
import {act, create} from 'react-test-renderer';

const mockState = {attestation: {}, authentication: {signedIn: true}};
let mockFinish;
const mockStore = {getState: () => mockState, subscribe: () => () => {}};
jest.mock('../../components/Sheet', () => () => null);
jest.mock('react-redux', () => ({useSelector: fn => fn(mockState), useStore: () => mockStore}));
jest.mock('../../../utils/auth/authBox', () => ({
  requestAttestationData: () => new Promise(resolve => (mockFinish = resolve)),
}));
jest.mock('../../components/ValuButton', () => () => null);
import {ATTESTATIONS_PROVISIONED} from '../../../utils/constants/attestations';
import {useCredentialActivity} from '../HomeRequests';

let seen;
function Probe() {
  seen = useCredentialActivity();
  return null;
}

it('does not count the empty list as loaded while the stored credentials decrypt', async () => {
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  // No store text yet: nothing stored, loaded.
  expect(seen.loaded).toBe(true);
  expect(seen.rows).toEqual([]);
  // The store text arrives after unlock: not loaded until it is decrypted.
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted'};
  await act(async () => {
    tree.update(<Probe />);
  });
  expect(seen.loaded).toBe(false);
  await act(async () => mockFinish({}));
  expect(seen.loaded).toBe(true);
});

it('counts a stored item that has no time, so Home does not show sample rows beside it', async () => {
  const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
  const {buildStoreEntry} = require('../credentialStore');
  const {describeCredential} = require('../credentialFormat');
  const f = require('./fixtures/humanpass-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient});
  for (const entry of Object.values(store)) delete entry.timestamp;
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-no-time'};
  await act(async () => {
    create(<Probe />);
  });
  await act(async () => mockFinish(store));
  expect(seen.loaded).toBe(true);
  expect(seen.rows).toEqual([]);
  expect(seen.count).toBe(1);
});

it('reads the store again on retry after a read that failed', async () => {
  const {useStoredCredentials} = require('../useStoredCredentials');
  let stored;
  function StoreProbe() {
    stored = useStoredCredentials();
    return null;
  }
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-unreadable'};
  let fail;
  const authBox = require('../../../utils/auth/authBox');
  const spy = jest.spyOn(authBox, 'requestAttestationData').mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  await act(async () => {
    create(<StoreProbe />);
  });
  await act(async () => fail(new Error('decrypt failed')));
  expect(stored.error).toBe(true);
  expect(stored.loaded).toBe(true);
  await act(async () => stored.retry());
  // The read runs again: not loaded until it ends, then read without an error.
  expect(stored.loaded).toBe(false);
  await act(async () => mockFinish({}));
  expect(stored.loaded).toBe(true);
  expect(stored.error).toBe(false);
  spy.mockRestore();
});

it('names a share Signed when the request gave no response address, Shared when it did', async () => {
  const {rememberShare, clearRequests} = require('../credentialRequests');
  mockState.attestation = {};
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => mockFinish && mockFinish({}));
  await act(async () => {
    rememberShare('aa'.repeat(20), 'Gym', true);
    rememberShare('bb'.repeat(20), 'Bar', false);
  });
  expect(seen.rows.map(r => [r.title, r.body]).sort()).toEqual([['Bar', 'Shared'], ['Gym', 'Signed']]);
  await act(async () => clearRequests());
  await act(async () => tree.unmount());
});

it('a sheet that opens after the read shows the cards in its first frame, but not in a new session', async () => {
  const {useStoredCredentials} = require('../useStoredCredentials');
  const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
  const {buildStoreEntry} = require('../credentialStore');
  const {describeCredential} = require('../credentialFormat');
  const f = require('./fixtures/humanpass-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient});
  const firstRender = {};
  function Opened({name}) {
    const stored = useStoredCredentials();
    if (!firstRender[name]) firstRender[name] = {loaded: stored.loaded, count: stored.items.length};
    return null;
  }
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-home'};
  await act(async () => {
    create(<Opened name="home" />);
  });
  await act(async () => mockFinish(store));
  // Home read the store. The credential view opens later: its first render already has the card.
  await act(async () => {
    create(<Opened name="sheet" />);
  });
  expect(firstRender.home).toEqual({loaded: false, count: 0});
  expect(firstRender.sheet).toEqual({loaded: true, count: 1});
  // After a lock and a new unlock (a new session), nothing of the old read shows.
  mockState.authentication = {...mockState.authentication, sessionEpoch: 1};
  await act(async () => {
    create(<Opened name="nextSession" />);
  });
  expect(firstRender.nextSession).toEqual({loaded: false, count: 0});
  mockState.authentication = {signedIn: true};
});

describe('the last read kept for a sheet that opens later', () => {
  const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
  const {buildStoreEntry} = require('../credentialStore');
  const {describeCredential} = require('../credentialFormat');
  const storeOf = name => {
    const f = require(`./fixtures/${name}.json`);
    const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
    const card = describeCredential(mmrDescriptor);
    return {card, store: buildStoreEntry({mmrDescriptor, signatureData, card, recipientId: f.recipient})};
  };
  let stored;
  function Opened() {
    stored = useStoredCredentials();
    return null;
  }
  const {useStoredCredentials} = require('../useStoredCredentials');
  const authBox = require('../../../utils/auth/authBox');
  afterEach(() => {
    mockState.authentication = {signedIn: true};
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('does not decrypt the store a second time for the sheet', async () => {
    const {store} = storeOf('humanpass-none');
    const read = jest.spyOn(authBox, 'requestAttestationData');
    mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-count'};
    await act(async () => {
      create(<Opened />);
    });
    await act(async () => mockFinish(store));
    expect(read).toHaveBeenCalledTimes(1);
    await act(async () => {
      create(<Opened />);
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(stored.items).toHaveLength(1);
  });

  it('keeps nothing of a read that ends after the wallet locked', async () => {
    const {store} = storeOf('humanpass-none');
    mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-lock'};
    await act(async () => {
      create(<Opened />);
    });
    // The wallet locks while the read waits for the keychain; then the read ends.
    mockState.authentication = {signedIn: false};
    await act(async () => mockFinish(store));
    mockState.authentication = {signedIn: true};
    await act(async () => {
      create(<Opened />);
    });
    expect(stored.loaded).toBe(false);
    expect(stored.items).toEqual([]);
  });

  it('shows a card that expired after the read as expired in the sheet', async () => {
    const {card, store} = storeOf('gym-membership-none');
    const expiry = card.expiryDate.getTime();
    const DAY = 24 * 60 * 60 * 1000;
    // Fake only the clock: the reads still end through real promises.
    const fakeOnlyDate = {doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout']};
    jest.useFakeTimers({...fakeOnlyDate, now: expiry - DAY});
    mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-expiry'};
    await act(async () => {
      create(<Opened />);
    });
    await act(async () => mockFinish(store));
    expect(stored.items[0].expired).toBe(false);
    jest.setSystemTime(expiry + DAY);
    await act(async () => {
      create(<Opened />);
    });
    expect(stored.loaded).toBe(true);
    expect(stored.items[0].expired).toBe(true);
  });
});

it('shows the neutral tile, not the issuer colour or logo image, for a stored item that fails its check', async () => {
  const {decodeHostedPacket, hostedBytes} = require('../credentialOffer');
  const {buildStoreEntry, listCredentials} = require('../credentialStore');
  const {describeCredential} = require('../credentialFormat');
  const f = require('./fixtures/gym-membership-none.json');
  const {mmrDescriptor, signatureData} = decodeHostedPacket(hostedBytes(f.dataHex));
  const store = buildStoreEntry({mmrDescriptor, signatureData, card: describeCredential(mmrDescriptor), recipientId: f.recipient});
  const good = listCredentials(store);
  expect(good[0].verified).toBe(true);
  // Change one byte inside the signed data: the stored text still parses, the MMR check fails.
  const [id, entry] = Object.entries(store)[0];
  const tampered = {[id]: {...entry, data: entry.data.slice(0, 600) + (entry.data[600] === '0' ? '1' : '0') + entry.data.slice(601)}};
  const bad = listCredentials(tampered);
  expect(bad.length === 1 && bad[0].verified).toBe(false);
  mockState.attestation = {[ATTESTATIONS_PROVISIONED]: 'encrypted-tampered'};
  await act(async () => {
    create(<Probe />);
  });
  await act(async () => mockFinish(tampered));
  expect(seen.rows[0].tile.logoImage).toBeUndefined();
  expect(seen.rows[0].tile.colour).toBeUndefined();
});

it('shows the logo text in the Home tile when the logo image cannot be decoded, and does not tint an opaque image', () => {
  const {Image} = require('react-native');
  const {CredentialTile} = require('../HomeRequests');
  const logoImage = {mimetype: 'image/png', base64: 'AAAA', transparent: false};
  let tree;
  act(() => {
    tree = create(<CredentialTile logo="GM" logoImage={logoImage} />);
  });
  const image = tree.root.findByType(Image);
  expect(image.props.style.some(s => s && s.tintColor)).toBe(false);
  act(() => image.props.onError());
  expect(tree.root.findAllByType(Image)).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('GM');
});

it('tries a new logo image on a reused Home tile after the previous one failed, and never shows an empty tile', () => {
  const {Image} = require('react-native');
  const {CredentialTile} = require('../HomeRequests');
  const a = {mimetype: 'image/png', base64: 'AAAA', transparent: false};
  const b = {mimetype: 'image/png', base64: 'BBBB', transparent: false};
  let tree;
  act(() => {
    tree = create(<CredentialTile logo="GM" logoImage={a} />);
  });
  act(() => tree.root.findByType(Image).props.onError());
  expect(tree.root.findAllByType(Image)).toHaveLength(0);
  act(() => tree.update(<CredentialTile logo="GM" logoImage={b} />));
  expect(tree.root.findAllByType(Image)).toHaveLength(1);
  act(() => tree.update(<CredentialTile logoImage={{...a, base64: 'CCCC'}} title="gym" />));
  act(() => tree.root.findByType(Image).props.onError());
  expect(JSON.stringify(tree.toJSON())).toContain('G');
});

// Home request rows (Max, 2026-12-17: no buttons on the card): an offer by its item name with the
// issuer and the time under it; a share request by its requester with the ask. One screen reader
// label with the name, the kind and the issuer.
it('names an open request as a Home row: title, issuer and time, tag, one label', () => {
  const {requestRowFor} = require('../HomeRequests');
  const now = 1_000_000_000;
  const offer = requestRowFor({kind: 'pass', title: 'ValuAttestation@', body: 'HumanPass', receivedAt: now - 2 * 60000}, now);
  expect(offer).toEqual({
    title: 'HumanPass',
    line: 'ValuAttestation@ · 2 min ago',
    tag: 'Pass',
    share: false,
    label: 'HumanPass, pass from ValuAttestation@, 2 min ago',
  });
  const share = requestRowFor({kind: 'share', title: 'verification@', body: 'Asks for Over 21, Real human', receivedAt: now}, now);
  expect(share.title).toBe('verification@');
  expect(share.line).toBe('Asks for Over 21, Real human · Just now');
  expect(share.tag).toBe('Request');
  expect(share.label).toBe('verification@, request, Asks for Over 21, Real human, Just now');
  // A credential whose title is its own issuer: no repeat on the line.
  expect(requestRowFor({kind: 'credential', title: 'Gym', body: 'Gym', receivedAt: now}, now).line).toBe('Just now');
});

// The close mark dismisses the request (as "Dismiss" did); the row opens its sheet.
it('a Home request row: the row opens the sheet, its close mark dismisses the request', async () => {
  const {HomeRequests} = require('../HomeRequests');
  const {rememberRequest, openRequests, clearRequests} = require('../credentialRequests');
  // A real request: one that cannot be read is never kept.
  const {GenericRequest} = require('verus-typescript-primitives');
  const hex = GenericRequest.fromWalletDeeplinkUri(require('./fixtures/humanpass-none.json').deeplink).toBuffer().toString('hex');
  act(() => {
    clearRequests();
    rememberRequest('ab'.repeat(40), {kind: 'pass', title: 'Nobody@', body: 'Not a request'});
    expect(openRequests()).toEqual([]);
    rememberRequest(hex, {kind: 'pass', title: 'ValuAttestation@', body: 'HumanPass'});
  });
  const navigation = {navigate: jest.fn()};
  let tree;
  await act(async () => {
    tree = create(<HomeRequests navigation={navigation} showEmpty />);
  });
  const row = tree.root.find(n => n.props.testID === 'home-request-open' && typeof n.props.onPress === 'function');
  expect(row.props.accessibilityLabel).toBe('HumanPass, pass from ValuAttestation@, Just now');
  expect(row.props.accessibilityHint).toBe('Opens details');
  act(() => row.props.onPress());
  expect(navigation.navigate.mock.calls[0][1]).toEqual({requestHex: hex});
  // No filled buttons on the card any more.
  expect(tree.root.findAll(n => n.props.label === 'See more' || n.props.label === 'Dismiss')).toHaveLength(0);
  const close = tree.root.find(n => n.props.testID === 'home-request-dismiss' && typeof n.props.onPress === 'function');
  expect(close.props.accessibilityLabel).toBe('Dismiss, HumanPass');
  await act(async () => close.props.onPress());
  expect(openRequests().some(r => r.hex === hex)).toBe(false);
  expect(tree.root.findAll(n => n.props.testID === 'home-request-open')).toHaveLength(0);
  act(() => tree.unmount());
});

it('names the shared item: "<requester>" / "You shared your HumanPass"', async () => {
  const {rememberShare, clearRequests} = require('../credentialRequests');
  mockState.attestation = {};
  let tree;
  await act(async () => {
    tree = create(<Probe />);
  });
  await act(async () => mockFinish && mockFinish({}));
  await act(async () => {
    rememberShare('cc'.repeat(20), 'age-check.example', false, 'HumanPass');
  });
  expect(seen.rows.map(r => [r.title, r.body])).toEqual([['age-check.example', 'You shared your HumanPass']]);
  await act(async () => clearRequests());
  await act(async () => tree.unmount());
});
