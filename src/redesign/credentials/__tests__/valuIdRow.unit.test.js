// The Valu ID row on Home (direction A): the state of the row for each ID record.
import {TAKING_LONGER_MS, VALU_ID_ROW, startedText, valuIdRowFor, valuIdRowLabel} from '../valuIdRow';

const NOW = 1_800_000_000_000;
const id = (status, extra = {}) => ({fqn: 'bob_stones_4821.valuid@', label: 'bob_stones_4821', status, claimedAt: NOW - 2 * 60000, server: null, seen: false, ...extra});

describe('Home Valu ID row', () => {
  it('a refused claim keeps a row with "Choose another Valu ID" (a retry from Home goes back before the answer)', () => {
    const name = valuIdRowFor(id('refused', {refusal: 'unavailable'}), NOW);
    expect(name).toMatchObject({state: VALU_ID_ROW.NOT_AVAILABLE, title: 'Choose a new Valu ID name', line: 'Your first choice is not available.'});
    expect(name.sheet.primary).toEqual({label: 'Choose another Valu ID', action: 'choose'});
    expect(valuIdRowFor(id('refused', {refusal: 'failed'}), NOW).state).toBe(VALU_ID_ROW.FAILED);
    expect(valuIdRowFor(id('refused', {refusal: 'busy'}), NOW).state).toBe(VALU_ID_ROW.FAILED);
  });

  it('no ID, or a registered ID already opened: no row', () => {
    expect(valuIdRowFor(null, NOW)).toBeNull();
    expect(valuIdRowFor(id('registered', {seen: true}), NOW)).toBeNull();
  });

  it('claiming or registering for under 10 minutes: Registering, no button', () => {
    for (const status of ['claiming', 'registering']) {
      const row = valuIdRowFor(id(status), NOW);
      expect(row).toMatchObject({state: VALU_ID_ROW.REGISTERING, title: 'Making your Valu ID', line: row.fqn});
      // The full ID shows here first (the Valu ID step shows only the name).
      expect(row.line).toMatch(/_\d{4}\.valuid@$/);
      expect(row.sheet.body).toBe('Started 2 min ago. It usually takes about 5 minutes. You can close the app.');
      expect(row.sheet.primary).toBeUndefined();
    }
  });

  it('after 10 minutes, or at once when the server has no job: Taking longer, no button', () => {
    const late = valuIdRowFor(id('registering', {claimedAt: NOW - TAKING_LONGER_MS}), NOW);
    expect(late).toMatchObject({state: VALU_ID_ROW.TAKING_LONGER, title: 'Your Valu ID is taking longer', line: late.fqn});
    expect(late.sheet).toEqual({title: 'Taking longer than usual', body: 'Started 10 min ago. We keep trying. You can close the app.'});
    expect(valuIdRowFor(id('claiming', {server: 'none'}), NOW).state).toBe(VALU_ID_ROW.TAKING_LONGER);
    expect(valuIdRowFor(id('registering', {claimedAt: NOW - TAKING_LONGER_MS + 1}), NOW).state).toBe(VALU_ID_ROW.REGISTERING);
  });

  it('registered and not opened yet: Ready with the ID as its line, one Done button', () => {
    const row = valuIdRowFor(id('registered'), NOW);
    expect(row).toMatchObject({state: VALU_ID_ROW.READY, title: 'Your Valu ID is ready', line: 'bob_stones_4821.valuid@'});
    expect(row.sheet.primary).toEqual({label: 'Done', action: 'done'});
  });

  it('failed: Not made with "Choose another Valu ID"', () => {
    const row = valuIdRowFor(id('failed'), NOW);
    expect(row).toMatchObject({state: VALU_ID_ROW.FAILED, title: 'Your Valu ID was not made', line: 'Something went wrong.'});
    expect(row.sheet.primary).toEqual({label: 'Choose another Valu ID', action: 'choose'});
    expect(valuIdRowLabel(row)).toBe('Your Valu ID was not made, Something went wrong.');
  });

  it('says when the claim started', () => {
    expect(startedText(NOW - 20000, NOW)).toBe('Started just now. ');
    expect(startedText(NOW - 45 * 60000, NOW)).toBe('Started 45 min ago. ');
    expect(startedText(NOW - 3 * 3600000, NOW)).toBe('Started 3 hours ago. ');
    expect(startedText(null, NOW)).toBe('');
  });
});

describe('the chain search of a restored profile (state/valuIdSearch.js)', () => {
  const {valuIdSearchRow, valuIdActivityRow, homeValuIdRow, valuIdRowFor} = require('../valuIdRow');
  const ids = n => Array.from({length: n}, (_, i) => ({fqn: `id_${i}.valuid@`, identityAddress: `i${i}`}));

  it('searching: Looking, busy, no sheet (no tap)', () => {
    expect(valuIdSearchRow({status: 'searching'})).toMatchObject({state: 'looking', title: 'Looking for your Valu ID', line: 'This takes a few seconds.', busy: true, sheet: null});
    // While the found ID is written.
    expect(valuIdSearchRow({status: 'one', ids: ids(1)}).state).toBe('looking');
  });

  it('unknown: Waiting, its sheet "No connection" with "Try again"', () => {
    expect(valuIdSearchRow({status: 'unknown'})).toMatchObject({
      state: 'waiting',
      title: 'Looking for your Valu ID',
      line: 'Waiting for a connection.',
      sheet: {title: 'No connection', body: 'We look for your Valu ID again when you are online.', primary: {label: 'Try again', action: 'retry'}},
    });
  });

  it('several: the real count', () => {
    expect(valuIdSearchRow({status: 'several', ids: ids(3)})).toMatchObject({
      state: 'choose',
      title: 'Choose your Valu ID',
      line: 'We found 3. A profile uses one.',
      sheet: {title: 'Choose your Valu ID', body: 'We found 3 for this profile. A profile uses one. The others stay yours.'},
    });
    expect(valuIdSearchRow({status: 'several', ids: ids(2)}).line).toBe('We found 2. A profile uses one.');
  });

  it('none: the look decides (the offer row); a quiet search keeps the offer row', () => {
    expect(valuIdSearchRow({status: 'none'})).toBeUndefined();
    expect(homeValuIdRow({valuId: null, idOffer: true}, 0, null, {status: 'none'})).toMatchObject({state: 'offer', title: 'Create your Valu ID'});
    expect(homeValuIdRow({valuId: null, idOffer: true}, 0, null, {status: 'searching', quiet: true})).toMatchObject({state: 'offer'});
  });

  it('an ID record always wins over the search state', () => {
    const id = {fqn: 'x_1234.valuid@', status: 'registering', claimedAt: 0};
    expect(homeValuIdRow({valuId: id}, 0, null, {status: 'unknown'}).state).toBe('registering');
  });

  it('one found: "Valu ID found" row, sheet and Activity; a claimed ID keeps "ready"', () => {
    const found = {fqn: 'bob_4821.valuid@', status: 'registered', found: true, readyAt: 5};
    expect(valuIdRowFor(found)).toMatchObject({state: 'ready', title: 'Valu ID found', line: 'bob_4821.valuid@', sheet: {title: 'Valu ID found', body: 'It now shows on your profile.', primary: {label: 'Done'}}, close: 'dismiss'});
    expect(valuIdActivityRow(found)).toMatchObject({title: 'Valu ID found', body: 'bob_4821.valuid@', at: 5});
    expect(valuIdRowFor({...found, found: false}).title).toBe('Your Valu ID is ready');
    expect(valuIdActivityRow({...found, found: false}).title).toBe('Valu ID ready');
  });
});
