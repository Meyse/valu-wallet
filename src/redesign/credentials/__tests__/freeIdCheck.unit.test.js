// Create a Valu@ address (mockup v2, Max 2026-12-16): the name -> label + digits mapping, the rule
// that the digits stay while the name part is edited, and the debounced check states.
jest.mock('../../../utils/services/ValuProvider', () => ({}));
jest.mock('../../../utils/CoinData/CoinDirectory', () => ({CoinDirectory: {}}));
jest.mock('../../../utils/api/channels/vrpc/requests/signIdProvisioningRequest', () => ({}));
jest.mock('../../../utils/api/channels/vrpc/requests/verifyIdProvisioningResponse', () => ({}));
jest.mock('../../../utils/api/channels/verusid/callCreators', () => ({}));
jest.mock('../../../actions/actions/services/dispatchers/verusid/verusid', () => ({}));
jest.mock('../../../actions/actions/channels/verusid/dispatchers/VerusidWalletReduxManager', () => ({}));

import {FREE_ID, FREE_ID_NAME_MAX, freeIdFqn, freeIdLabel, freeIdNameFrom, freeIdNameLongEnough, freeIdNamePart, freeIdNameTyped, freeIdTail} from '../freeValuId';
import {ID_CHECK_DELAY, ID_CHECK_TEXT, createIdChecker} from '../freeIdCheck';

describe('name -> Valu ID label', () => {
  it('lower case, spaces become _, other characters are left out, then _ and four digits', () => {
    expect(freeIdNameFrom('Bob Stones')).toBe('bob_stones');
    expect(freeIdFqn(freeIdLabel(freeIdNameFrom('Bob Stones'), '4821'))).toBe('bob_stones_4821.valuid@');
    expect(freeIdNameFrom('  Mary   Jo  ')).toBe('mary_jo');
    // Separators in a row become one (never "__").
    expect(freeIdNameFrom("O'Brien & Co.")).toBe('obrien_co');
    expect(freeIdNameFrom('Mira - Holt')).toBe('mira_holt');
    expect(freeIdNameFrom('Anne-Marie')).toBe('anne-marie');
  });

  it('never a double separator (iOS QA of mockup v2: "mira_" showed as "mira__7832")', () => {
    expect(freeIdNameTyped('mira__')).toBe('mira_');
    expect(freeIdNameTyped('mira_-holt')).toBe('mira_holt');
    expect(freeIdNameTyped('mira  holt')).toBe('mira_holt');
    // A separator at the end joins the digits.
    expect(freeIdLabel('mira_', '7832')).toBe('mira_7832');
    expect(freeIdLabel('mira__', '7832')).toBe('mira_7832');
    expect(freeIdLabel('mira-', '7832')).toBe('mira-7832');
    expect(freeIdLabel('mira', '7832')).toBe('mira_7832');
    expect(freeIdLabel('mira__holt', '7832')).toBe('mira_holt_7832');
    // The field shows the name and the rest of the label: exactly the label.
    for (const part of ['mira', 'mira_', 'mira-', 'bob_stones', 'a_b-c-']) {
      const shown = `${part}${freeIdTail(part, '7832')}`;
      expect(shown).toBe(freeIdFqn(freeIdLabel(part, '7832')));
      expect(shown).not.toMatch(/[_-]{2}/);
    }
    expect(freeIdTail('mira', null)).toBe('.valuid@');
    // The name part of a label gives the same label again.
    for (const label of ['mira_7832', 'mira-7832', 'bob_stones_4821', 'ab-1234_4821', 'ab_1234-4821', 'jo-2024-7832']) {
      expect(freeIdLabel(freeIdNamePart(label), label.slice(-4))).toBe(label);
    }
    // The longest name with a separator at the end still fits 33.
    const long = `${'a'.repeat(FREE_ID_NAME_MAX - 1)}_`;
    expect(freeIdLabel(long, '7832').length).toBeLessThanOrEqual(FREE_ID.labelMax);
  });

  it('digits in the name itself stay part of it (Codex review: "ab-1234" counted as "ab")', () => {
    expect(freeIdNamePart('ab-1234_4821')).toBe('ab-1234');
    expect(freeIdNameLongEnough('ab-1234')).toBe(true);
    expect(freeIdLabel('ab-1234', '4821')).toBe('ab-1234_4821');
  });

  it('accents come off the letters (the marks are left out)', () => {
    expect(freeIdNameFrom('Zoë Müller')).toBe('zoe_muller');
    expect(freeIdNameFrom('José')).toBe('jose');
    expect(freeIdNameTyped('Ångström')).toBe('angstrom');
  });

  it('a name with no letters or numbers gives no name part (the field opens empty)', () => {
    expect(freeIdNameFrom('🙂🎉')).toBe('');
    expect(freeIdNameFrom('🙂 🎉')).toBe('');
    expect(freeIdNameFrom('___')).toBe('');
    expect(freeIdNameFrom('')).toBe('');
    expect(freeIdNameFrom(null)).toBe('');
    // Emoji next to letters: the letters stay.
    expect(freeIdNameFrom('Bob 🚀')).toBe('bob');
  });

  it('too short: fewer than 3 letters or numbers', () => {
    expect(freeIdNameLongEnough(freeIdNameFrom('Al'))).toBe(false);
    expect(freeIdNameLongEnough(freeIdNameFrom('A_l'))).toBe(false);
    expect(freeIdNameLongEnough(freeIdNameFrom('Ali'))).toBe(true);
    expect(freeIdNameLongEnough('')).toBe(false);
  });

  it('the name part is cut so the whole label with its digits is at most 33 characters', () => {
    expect(FREE_ID_NAME_MAX).toBe(28);
    const part = freeIdNameFrom('Alexandra Konstantinopoulou Featherstonehaugh');
    expect(part.length).toBeLessThanOrEqual(28);
    const label = freeIdLabel(part, '4821');
    expect(label.length).toBeLessThanOrEqual(FREE_ID.labelMax);
    expect(label).toBe('alexandra_konstantinopoulou_4821');
    // A cut that ends on "_" drops it.
    expect(freeIdNameFrom(`${'a'.repeat(27)} b`)).toBe('a'.repeat(27));
    expect(freeIdNameTyped('x'.repeat(40))).toHaveLength(28);
  });

  it('the digits stay when the name part is edited', () => {
    const digits = '4821';
    const first = freeIdLabel(freeIdNameFrom('Bob Stones'), digits);
    const typedPart = freeIdNameTyped('bobby_s');
    const edited = freeIdLabel(typedPart, digits);
    expect(first.slice(-4)).toBe(digits);
    expect(edited).toBe('bobby_s_4821');
    expect(freeIdNamePart(edited)).toBe('bobby_s');
    // A "_" at the end stays while typing, and the label leaves it out.
    expect(freeIdNameTyped('Bob ')).toBe('bob_');
    expect(freeIdLabel(freeIdNameTyped('Bob '), digits)).toBe('bob_4821');
  });
});

describe('debounced check', () => {
  const timers = () => {
    let now = 0;
    let id = 0;
    const list = new Map();
    return {
      setTimeout: (fn, ms) => {
        id += 1;
        list.set(id, {fn, at: now + ms});
        return id;
      },
      clearTimeout: t => list.delete(t),
      advance: ms => {
        now += ms;
        [...list.entries()].filter(([, t]) => t.at <= now).forEach(([k, t]) => {
          list.delete(k);
          t.fn();
        });
      },
    };
  };
  const flush = () => new Promise(r => setImmediate(r));
  const refusal = kind => Object.assign(new Error('x'), {refusal: kind});

  it('checking at once, then available after the pause; only the last label is asked', async () => {
    const t = timers();
    const check = jest.fn().mockResolvedValue(undefined);
    const states = [];
    const c = createIdChecker({check, onChange: s => states.push(s), timers: t});
    c.request('bob_4821');
    c.request('bobb_4821');
    c.request('bobby_4821');
    expect(c.state()).toEqual({status: 'checking', error: null, label: 'bobby_4821'});
    t.advance(ID_CHECK_DELAY - 1);
    expect(check).not.toHaveBeenCalled();
    t.advance(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledWith('bobby_4821');
    await flush();
    expect(c.state()).toEqual({status: 'available', error: null, label: 'bobby_4821'});
    expect(states.map(s => s.status)).toEqual(['checking', 'checking', 'checking', 'available']);
  });

  it('taken (and banned: the same reply) and errors', async () => {
    const t = timers();
    const check = jest
      .fn()
      .mockRejectedValueOnce(refusal('unavailable'))
      .mockRejectedValueOnce(refusal('offline'))
      .mockRejectedValueOnce(new Error('boom'));
    const c = createIdChecker({check, onChange: () => {}, timers: t});
    c.request('admin_4821', {now: true});
    await flush();
    expect(c.state()).toEqual({status: 'error', error: 'unavailable', label: 'admin_4821'});
    expect(ID_CHECK_TEXT.unavailable).toBe('This name is taken. Try another one.');
    c.request('bob_4821', {now: true});
    await flush();
    expect(c.state().error).toBe('offline');
    // A failed check is asked again for the same label.
    c.request('bob_4821');
    t.advance(ID_CHECK_DELAY);
    await flush();
    expect(check).toHaveBeenCalledTimes(3);
    expect(c.state()).toEqual({status: 'error', error: 'failed', label: 'bob_4821'});
  });

  it('a late answer for an older label is dropped; nothing to check goes idle; stop ends it', async () => {
    const t = timers();
    let answer;
    const check = jest.fn(() => new Promise(r => (answer = r)));
    const onChange = jest.fn();
    const c = createIdChecker({check, onChange, timers: t});
    c.request('bob_4821', {now: true});
    c.request(null);
    expect(c.state().status).toBe('idle');
    answer();
    await flush();
    expect(c.state().status).toBe('idle');
    c.request('bob_4821');
    c.stop();
    t.advance(ID_CHECK_DELAY);
    expect(check).toHaveBeenCalledTimes(1);
    const calls = onChange.mock.calls.length;
    c.request('x_4821', {now: true});
    await flush();
    expect(onChange.mock.calls.length).toBe(calls);
  });

  it('the same label is not asked twice', async () => {
    const t = timers();
    const check = jest.fn().mockResolvedValue(undefined);
    const c = createIdChecker({check, onChange: () => {}, timers: t});
    c.request('bob_4821');
    c.request('bob_4821');
    t.advance(ID_CHECK_DELAY);
    await flush();
    c.request('bob_4821');
    t.advance(ID_CHECK_DELAY);
    expect(check).toHaveBeenCalledTimes(1);
    expect(c.state().status).toBe('available');
  });
});
