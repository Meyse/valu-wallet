import {__resetIdentityNamesForTests, knownIdentityName, lookupIdentityName, rememberIdentityName} from '../identityNames';
import {leafValueKind, plainTypeWord} from '../credentialFormat';

jest.mock('../../../utils/fullyqualifiedname', () => ({convertFqnToDisplayFormat: v => v}));

const SYS = 'iJhCezBExJHvtyH3fGhNnt2NhU4Ztkf2yq';
const ID = 'iQa13cLx5a4bB9nnd8EZPigrqLTsn75VrF';

describe('identity names', () => {
  beforeEach(() => __resetIdentityNamesForTests());

  it('looks a name up once and keeps it in memory', async () => {
    const lookup = jest.fn(async () => 'test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, lookup)).toBe('test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, lookup)).toBe('test2.VRSCTEST@');
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
  });

  it('gives null when the lookup fails, and tries again later', async () => {
    const failing = jest.fn(async () => {
      throw new Error('offline');
    });
    expect(await lookupIdentityName(SYS, ID, failing)).toBeNull();
    expect(knownIdentityName(SYS, ID)).toBeNull();
    const ok = jest.fn(async () => 'test2.VRSCTEST@');
    expect(await lookupIdentityName(SYS, ID, ok)).toBe('test2.VRSCTEST@');
  });

  it('does not look up a value that is not an i-address', async () => {
    const lookup = jest.fn();
    expect(await lookupIdentityName(SYS, 'test2.VRSCTEST@', lookup)).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('keeps a checked name, never an i-address as a name', () => {
    rememberIdentityName(SYS, ID, ID);
    expect(knownIdentityName(SYS, ID)).toBeNull();
    rememberIdentityName(SYS, ID, 'test2.VRSCTEST@');
    expect(knownIdentityName(SYS, ID)).toBe('test2.VRSCTEST@');
  });
});

describe('share list values', () => {
  it('shows the attestation type as a plain word', () => {
    expect(plainTypeWord('pass/humanpass')).toBe('Pass');
    expect(plainTypeWord('credential/passport')).toBe('Credential');
    expect(plainTypeWord('')).toBe('');
  });
  it('marks the recipient as an identity', () => {
    const {IDENTITY_ATTESTATION_RECIPIENT, ATTESTATION_TYPE} = require('verus-typescript-primitives');
    expect(leafValueKind(IDENTITY_ATTESTATION_RECIPIENT.vdxfid)).toBe('identity');
    expect(leafValueKind(ATTESTATION_TYPE.vdxfid)).toBe('type');
    expect(leafValueKind('iSomethingElse')).toBe('plain');
  });
});
