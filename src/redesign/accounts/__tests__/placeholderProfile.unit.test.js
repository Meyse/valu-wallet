// No made-up Valu ID (Android QA 2026-12-15): a profile shows an ID only when it has one.
import {accountRows, placeholderIcon, profileDisplayName, profileValuId, unlockPromptText} from '../accountList';

describe('profile Valu ID', () => {
  it('keeps a real Valu ID; a plain address or no publicId gives none', () => {
    expect(profileValuId({id: 'Main', publicId: 'penelope_kourias.valu@'})).toBe('penelope_kourias.valu@');
    expect(profileValuId({id: 'Main', publicId: 'RMk4abcdefghijklmnopx8Qe'})).toBeNull();
    expect(profileValuId({id: 'qa new user'})).toBeNull();
    expect(profileValuId(undefined)).toBeNull();
  });

  it('a row shows the claimed ID (registering or registered), else none (after Skip or a failed claim)', () => {
    const account = {id: 'My profile', accountHash: 'h1'};
    expect(accountRows([account], 'h1', {}, {h1: {name: 'qa new user'}})[0].valuId).toBeNull();
    const claimed = {name: 'qa new user', valuId: {fqn: 'qa_new_user_4821.valuid@', status: 'registering'}};
    expect(accountRows([account], 'h1', {}, {h1: claimed})[0].valuId).toBe('qa_new_user_4821.valuid@');
  });

  it('the unlock prompt and the cloud backup use the chosen name, not the stored key name', () => {
    const account = {id: 'My profile', accountHash: 'h1'};
    expect(profileDisplayName(account, {name: 'qa new user'})).toBe('qa new user');
    expect(profileDisplayName(account, null)).toBe('My profile');
    expect(profileDisplayName(account, {name: '   '})).toBe('My profile');
    const accounts = [account, {id: 'Other', accountHash: 'h2'}];
    expect(unlockPromptText(accounts, {...account, id: profileDisplayName(account, {name: 'qa new user'})})).toBe(
      'Enter your password to unlock qa new user.',
    );
  });

  it('gives the same profile the same icon every time', () => {
    expect(placeholderIcon('hash-1')).toEqual(placeholderIcon('hash-1'));
  });
});
