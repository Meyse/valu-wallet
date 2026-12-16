// Credentials tab (approved 2026-12-15): expired passes leave the passes stack for the one
// "Expired" row; expired credentials stay. And the PROVISIONAL QR payload of an open pass.
import {credentialSections, rowStatus} from '../credentialSections';
import {describeCredential, passQrPayload, qrModuleCount} from '../credentialFormat';
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';

const mmrOf = name => decodeHostedPacket(hostedBytes(require(`./fixtures/${name}.json`).dataHex)).mmrDescriptor;

const item = (id, kind, {expired = false, expiry = null, unreadable = false} = {}) => ({
  id,
  expired,
  verified: true,
  card: {kind, name: id, expiryDate: expiry ? new Date(expiry) : null, expiryUnreadable: unreadable, fields: []},
});

describe('credentialSections', () => {
  it('moves expired passes into the Expired list and keeps expired credentials in theirs', () => {
    const items = [
      item('pass-live', 'pass', {expiry: '2030-01-01'}),
      item('pass-old', 'pass', {expired: true, expiry: '2025-01-01'}),
      item('cred-old', 'credential', {expired: true, expiry: '2024-01-01'}),
      item('cred-live', 'credential'),
    ];
    const {passes, expiredPasses, credentials} = credentialSections(items);
    expect(passes.map(i => i.id)).toEqual(['pass-live']);
    expect(expiredPasses.map(i => i.id)).toEqual(['pass-old']);
    // Store order, expired one included (the stack shows its EXPIRED mark).
    expect(credentials.map(i => i.id)).toEqual(['cred-old', 'cred-live']);
  });

  it('lists the newest expiry first, an unreadable expiry last, and keeps the store order (newest received first) on a tie', () => {
    // Store order: newest received first (credentialStore.listCredentials).
    const items = [
      item('a-2024-newer', 'pass', {expired: true, expiry: '2024-05-01'}),
      item('b-unreadable', 'pass', {expired: true, unreadable: true}),
      item('c-2026', 'pass', {expired: true, expiry: '2026-03-01'}),
      item('d-2024-older', 'pass', {expired: true, expiry: '2024-05-01'}),
    ];
    expect(credentialSections(items).expiredPasses.map(i => i.id)).toEqual(['c-2026', 'a-2024-newer', 'd-2024-older', 'b-unreadable']);
  });

  it('checks the expiry again at the given time: a pass that expired after the store read moves to Expired', () => {
    const items = [item('pass', 'pass', {expiry: '2026-12-15T12:00:00Z'}), item('cred', 'credential', {expiry: '2026-12-15T12:00:00Z'})];
    const before = credentialSections(items, new Date('2026-12-15T11:59:59Z'));
    expect(before.passes.map(i => i.id)).toEqual(['pass']);
    const after = credentialSections(items, new Date('2026-12-15T12:00:01Z'));
    expect(after.passes).toEqual([]);
    expect(after.expiredPasses.map(i => [i.id, i.expired])).toEqual([['pass', true]]);
    expect(after.credentials.map(i => [i.id, i.expired])).toEqual([['cred', true]]);
    // The store item itself is not changed.
    expect(items[0].expired).toBe(false);
  });

  it('does not change the store items', () => {
    const items = [item('p1', 'pass', {expired: true, expiry: '2024-01-01'}), item('p2', 'pass', {expired: true, expiry: '2025-01-01'})];
    credentialSections(items);
    expect(items.map(i => i.id)).toEqual(['p1', 'p2']);
  });

  it('gives empty sections for no items', () => {
    expect(credentialSections([])).toEqual({passes: [], expiredPasses: [], credentials: []});
    expect(credentialSections(undefined)).toEqual({passes: [], expiredPasses: [], credentials: []});
  });
});

describe('rowStatus (a row of the tab)', () => {
  const row = (over = {}, card = {}) => ({expired: false, verified: true, ...over, card: {name: 'Student ID', expiryDate: null, expiryUnreadable: false, ...card}});

  it('says when a live credential expires, with no pill', () => {
    expect(rowStatus(row({}, {expiryDate: new Date('2029-01-15')}))).toEqual({line: 'Expires Jan 2029', mark: null, label: 'Student ID, Expires Jan 2029'});
  });

  it('gives an expired credential the Expired line and the EXPIRED pill', () => {
    expect(rowStatus(row({expired: true}, {expiryDate: new Date('2026-11-02')}))).toEqual({line: 'Expired Nov 2026', mark: 'EXPIRED', label: 'Student ID, Expired Nov 2026'});
  });

  it('says only "Expired" when the expiry date does not read', () => {
    expect(rowStatus(row({expired: true}, {expiryUnreadable: true})).line).toBe('Expired');
  });

  it('has no second line without an expiry date', () => {
    expect(rowStatus(row())).toEqual({line: null, mark: null, label: 'Student ID'});
  });

  it('puts NOT VERIFIED before EXPIRED, as the card stamps it, and says it to screen readers', () => {
    const status = rowStatus(row({expired: true, verified: false}, {expiryDate: new Date('2026-11-02')}));
    expect(status.mark).toBe('NOT VERIFIED');
    expect(status.label).toBe('Student ID, Expired Nov 2026, not verified');
  });

  it('leaves the EXPIRED pill out in the Expired group, not the NOT VERIFIED one', () => {
    const expiry = {expiryDate: new Date('2026-11-02')};
    expect(rowStatus(row({expired: true}, expiry), {hideExpired: true}).mark).toBeNull();
    expect(rowStatus(row({expired: true, verified: false}, expiry), {hideExpired: true}).mark).toBe('NOT VERIFIED');
  });
});

describe('passQrPayload (PROVISIONAL)', () => {
  const field = (key, label, value) => ({key, label, value});

  it('takes the pass number field and names it', () => {
    const number = field('iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR', 'Membership number', 'GYM-000123');
    const card = {attestationId: 'abc', fields: [field('x', 'Tier', 'Gold'), number]};
    expect(passQrPayload(card)).toEqual({value: 'GYM-000123', field: number});
  });

  it('never takes another field that only has "number" in its label (a passport or bank number)', () => {
    const card = {
      attestationId: 'abc',
      fields: [field('iPass', 'Passport number', 'P1234567'), field('iBank', 'Number', '12345678'), field('p', 'Phone number', '+44 1')],
    };
    expect(passQrPayload(card)).toEqual({value: 'abc', field: null});
  });

  it('falls back to the attestation id, then to nothing', () => {
    expect(passQrPayload({attestationId: 'f0b9', fields: [field('iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR', 'Membership number', ' ')]})).toEqual({value: 'f0b9', field: null});
    expect(passQrPayload({attestationId: null, fields: []})).toBeNull();
    expect(passQrPayload(undefined)).toBeNull();
  });

  it('uses the attestation id of the signed HumanPass fixture (it has no number field)', () => {
    const card = describeCredential(mmrOf('humanpass-none'));
    expect(card.kind).toBe('pass');
    expect(passQrPayload(card)).toEqual({value: card.attestationId, field: null});
  });
});

describe('qrModuleCount', () => {
  it('gives the symbol side for a short code and null for a value no QR code holds', () => {
    expect(qrModuleCount('GYM-000123')).toBe(21);
    expect(qrModuleCount('x'.repeat(5000))).toBeNull();
    expect(qrModuleCount('')).toBeNull();
  });
});
