// The rules of the Share Request pages: which fields the first page shows, the groups of "All
// fields", and the line that says what happens after Send. With the test credentials of the
// credential lab (made-up data).
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';
import {describeCredential, everyLeaf} from '../credentialFormat';
import {FIRST_PAGE_MAX, firstPageFields, groupSentFields, nextStepLine, signedAtText} from '../shareFields';

const load = name => {
  const {mmrDescriptor} = decodeHostedPacket(hostedBytes(require(`./fixtures/${name}.json`).dataHex));
  return {card: describeCredential(mmrDescriptor), fields: everyLeaf(mmrDescriptor)};
};
const labels = list => list.map(f => f.label);

describe('first page fields', () => {
  it('shows the plain personal attributes of a credential, in the order sent, at most five', () => {
    const {card, fields} = load('uk-passport-none');
    expect(labels(firstPageFields(fields, card))).toEqual(['First name', 'Last name', 'Date of birth', 'Passport number', 'Nationality']);
    expect(firstPageFields(fields, card)).toHaveLength(FIRST_PAGE_MAX);
    expect(labels(firstPageFields(fields, card, 2))).toEqual(['First name', 'Last name']);
  });

  it('shows what the front of a pass shows', () => {
    const {card, fields} = load('humanpass-none');
    expect(labels(firstPageFields(fields, card))).toEqual(['Real human', 'Over 18', 'Over 21']);
  });

  it('does not let a repeated card-front key take a second slot from a personal field', () => {
    const {IDENTITY_DATEOFBIRTH} = require('verus-typescript-primitives/dist/vdxf/identitydatakeys');
    const leaf = (leafKey, value) => ({key: `${leafKey}-${value}`, leafKey, label: leafKey, value});
    const card = {kind: 'pass', fields: ['kA', 'kB', 'kC', 'kD'].map(key => ({key}))};
    // The front shows kA, kB, kC and kD once each; kA comes again later, before the date of birth.
    const sent = [leaf('kA', '1'), leaf('kB', '2'), leaf('kC', '3'), leaf('kD', '4'), leaf('kA', '5'), leaf(IDENTITY_DATEOFBIRTH.vdxfid, '1990-04-12')];
    expect(firstPageFields(sent, card).map(f => f.value)).toEqual(['1', '2', '3', '4', '1990-04-12']);
    // Every leaf stays on All fields.
    expect(groupSentFields(sent).flatMap(g => g.fields)).toHaveLength(6);
  });

  it('never shows a picture or other data, nor the IDs and the type', () => {
    const {card, fields} = load('gym-membership-none');
    const shown = firstPageFields(fields, card);
    expect(labels(shown)).toEqual(['First name', 'Last name']);
    expect(shown.every(f => f.bytes === undefined)).toBe(true);
  });
});

describe('All fields groups', () => {
  it('puts every sent field in exactly one group, and the IDs and the type last', () => {
    for (const name of ['uk-passport-none', 'humanpass-none', 'gym-membership-none']) {
      const {fields} = load(name);
      const groups = groupSentFields(fields);
      const grouped = groups.flatMap(g => g.fields);
      expect(grouped).toHaveLength(fields.length);
      expect(new Set(grouped.map(f => f.key)).size).toBe(fields.length);
      const technical = groups.find(g => g.title === 'Technical data').fields;
      expect(labels(technical).slice(-4)).toEqual(['Credential type', 'Credential ID', 'Issuer ID in the data', 'Issued to']);
    }
    const passport = groupSentFields(load('uk-passport-none').fields);
    expect(passport.map(g => g.title)).toEqual(['Personal data', 'Document', 'Technical data']);
    expect(labels(passport[0].fields)).toEqual(['First name', 'Last name', 'Date of birth', 'Nationality', 'Place of birth', 'Sex', 'Face']);
    expect(labels(passport[1].fields)).toEqual(['Credential name', 'Issue date', 'Expiry date', 'Passport number', 'Issuing country']);
  });

  it('leaves out an empty group', () => {
    const {fields} = load('humanpass-none');
    expect(groupSentFields(fields).map(g => g.title)).toEqual(['Document', 'Technical data']);
    expect(groupSentFields([])).toEqual([]);
  });
});

describe('what happens after Send', () => {
  it('follows the response mode of the request', () => {
    expect(nextStepLine({kind: 'post', host: 'bank.example'})).toBe('The wallet sends it to bank.example.');
    expect(nextStepLine({kind: 'redirect', host: '127.0.0.1:8790'})).toBe('Then the wallet opens 127.0.0.1:8790 to finish.');
    expect(nextStepLine({kind: 'none', host: null})).toBe('The wallet only signs. Nothing is sent.');
  });
});

it('writes the sign time only when the wallet knows it', () => {
  expect(signedAtText(null)).toBeNull();
  expect(signedAtText(0)).toBeNull();
  expect(signedAtText(1765802400)).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
});
