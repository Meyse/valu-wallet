import {engineWords, inventoryNote} from '../engineWords';

it.each([
  ['a library text', 'Noncanonical transaction bytes.'],
  ['a library text inside a sentence of the engine', 'App records for iUser could not be read, so nothing was changed. Unexpected token < in JSON at position 0.'],
  ['no text', undefined],
])('never shows %s', (name, message) => {
  const words = engineWords(new Error(message));
  expect(words).toBe('This did not work. Try again. If it happens again, ask the app for a new request.');
});

it('names what the user can do something about', () => {
  const names = text => text.replace('iStore', 'store@');
  expect(engineWords(new Error('Choose an empty storage identity. iStore has funds.'), names)).toContain('store@ has funds.');
  expect(engineWords(Object.assign(new Error('Not enough VRSC. Send VRSC to iStore.'), {code: 'AUTHORIZATION_FEE_UNFUNDED'}), names)).toBe('Not enough VRSC. Send VRSC to store@.');
  expect(engineWords(new Error('The network rejected the transaction, so nothing was sent: 16: bad-txns'))).toBe('The network refused the transaction. Nothing was sent. Try again.');
  expect(engineWords(Object.assign(new Error('x'), {submitted: true}))).toContain('only once');
});

it('says why an ID cannot keep a connection encrypted', () => {
  const {CREDENTIAL_ERROR_CODES: codes} = require('../../../utils/crypto/encryptCredentials');
  const words = code => engineWords(Object.assign(new Error('Identity must have a z-address.'), {code}));
  expect(words(codes.NO_PRIVATE_ADDRESS)).toContain('has no private address');
  expect(words(codes.PRIVATE_ADDRESS_MISMATCH)).toContain('not from this profile');
});

it('says in own words what the list could not read', () => {
  const user = {title: 'maya@'};
  expect(inventoryNote({user, message: 'maya@: Request failed at 0x1. Its approvals and storage are not shown.'})).toBe('maya@: its connections could not be read, so they are not shown. Refresh to try again.');
  expect(inventoryNote({message: 'Saved app information could not be read. SyntaxError'})).not.toContain('Syntax');
});
