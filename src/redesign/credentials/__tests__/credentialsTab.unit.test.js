// Credentials tab (approved 2026-12-15): expired passes leave the passes stack for the one
// "Expired" row; expired credentials stay. And the PROVISIONAL QR payload of an open pass.
import {credentialSections} from '../credentialSections';
import {describeCredential, passQrPayload} from '../credentialFormat';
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

  it('lists the newest expiry first, an unreadable expiry last, and the newest stored first on a tie', () => {
    const items = [
      item('a-2024', 'pass', {expired: true, expiry: '2024-05-01'}),
      item('b-unreadable', 'pass', {expired: true, unreadable: true}),
      item('c-2026', 'pass', {expired: true, expiry: '2026-03-01'}),
      item('d-2024', 'pass', {expired: true, expiry: '2024-05-01'}),
    ];
    expect(credentialSections(items).expiredPasses.map(i => i.id)).toEqual(['c-2026', 'd-2024', 'a-2024', 'b-unreadable']);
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

describe('passQrPayload (PROVISIONAL)', () => {
  const field = (key, label, value) => ({key, label, value});

  it('takes the pass number field and names it', () => {
    const number = field('iEjwHpfQNgPGxbTK18YPAMccEbFv98wuxR', 'Membership number', 'GYM-000123');
    const card = {attestationId: 'abc', fields: [field('x', 'Tier', 'Gold'), number]};
    expect(passQrPayload(card)).toEqual({value: 'GYM-000123', field: number});
  });

  it('takes any field labelled as a number, but never a phone or issue number', () => {
    const card = {
      attestationId: 'abc',
      fields: [field('p', 'Phone number', '+44 1'), field('i', 'Issue number', '3'), field('t', 'Ticket number', 'T-9')],
    };
    expect(passQrPayload(card).value).toBe('T-9');
  });

  it('falls back to the attestation id, then to nothing', () => {
    expect(passQrPayload({attestationId: 'f0b9', fields: [field('p', 'Phone number', '+44 1'), field('n', 'Ticket number', ' ')]})).toEqual({value: 'f0b9', field: null});
    expect(passQrPayload({attestationId: null, fields: []})).toBeNull();
    expect(passQrPayload(undefined)).toBeNull();
  });

  it('uses the attestation id of the signed HumanPass fixture (it has no number field)', () => {
    const card = describeCredential(mmrOf('humanpass-none'));
    expect(card.kind).toBe('pass');
    expect(passQrPayload(card)).toEqual({value: card.attestationId, field: null});
  });
});
