import {placeWords} from '../importValidation';
import {CLOUD_BACKUP_MIN_SCORE, getPasswordGate, getPasswordStrength} from '../password';
import {createVerifyQuestions, findVerifyMismatches} from '../verify';
import {
  checkPhrase,
  checkPrivateKey,
  classifyScannedText,
  parsePastedPhrase,
} from '../importValidation';
import {nextRoute, ROUTES, stepListFor} from '../steps';
import {checkProfileName, defaultProfileName, PROFILE_NAME_MAX, readableIdName} from '../profileName';

// Public BIP39 test vectors (trezor/python-mnemonic vectors.json). Not wallets of anyone.
const VECTOR_12 =
  'legal winner thank year wave sausage worth useful legal winner thank yellow';
const VECTOR_24 =
  'legal winner thank year wave sausage worth useful legal winner thank year ' +
  'wave sausage worth useful legal winner thank year wave sausage worth title';
// Public example WIF from the Bitcoin wiki "Wallet import format" page.
const EXAMPLE_WIF = '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ';

describe('password rule (plan A5 and C2): 8 characters and zxcvbn score 2', () => {
  // The lists and the expected levels are from the plan (C2 "Rule"), not from the library.
  it.each(['12345678', 'password1', 'Password1!', 'qwertyui', 'valuwallet1', 'iloveyou2024'])(
    'rates %s as Weak and keeps Continue off',
    password => {
      expect(getPasswordStrength(password).label).toBe('Weak');
      expect(getPasswordGate(password, password)).toMatchObject({error: 'weak', canContinue: false});
    },
  );

  it.each(['orbit lantern cactus velvet', 'kX9#vQ2$mL7!pR4w'])('lets %s pass', password => {
    expect(getPasswordStrength(password).strongEnough).toBe(true);
    expect(getPasswordGate(password, password)).toMatchObject({error: null, canContinue: true});
  });

  // Meter levels (plan A5): score 2 Fair, 3 Good, 4 Strong. The app gate takes Fair; the cloud
  // backup gate (score 3) takes Good, not Fair.
  it.each([
    ['velvetfox', 'Fair', true, false],
    ['harbor quill', 'Good', true, true],
    ['mosaic pickle ember', 'Strong', true, true],
  ])('rates %s as %s (app gate %s, cloud gate %s)', (password, label, app, cloud) => {
    expect(getPasswordStrength(password).label).toBe(label);
    expect(getPasswordStrength(password).strongEnough).toBe(app);
    expect(getPasswordStrength(password, CLOUD_BACKUP_MIN_SCORE).strongEnough).toBe(cloud);
  });

  it('reads past the first 256 characters', () => {
    const password = 'a'.repeat(256) + 'orbit lantern cactus velvet';
    expect(getPasswordGate(password, password).canContinue).toBe(true);
  });

  it('needs 8 characters: the same random characters are Weak at 7', () => {
    expect(getPasswordStrength('kX9#vQ2').label).toBe('Weak');
    expect(getPasswordStrength('kX9#vQ2$').strongEnough).toBe(true);
  });

  it('counts an emoji as one character', () => {
    // 7 characters, 9 UTF-16 units.
    expect(getPasswordStrength('kX9#v\u{1F511}\u{1F512}').label).toBe('Weak');
  });

  it('checks every character of a 70-character password (no truncation)', () => {
    const long = 'orbit lantern cactus velvet tundra mosaic pickle ember harbor quill 🔑!';
    expect(Array.from(long).length).toBeGreaterThanOrEqual(64);
    expect(getPasswordGate(long, long).canContinue).toBe(true);
    expect(getPasswordGate(long, long.slice(0, -1) + '?')).toMatchObject({
      error: 'mismatch',
      canContinue: false,
    });
  });

  it('shows no meter for an empty password', () => {
    expect(getPasswordStrength('')).toMatchObject({level: 0, label: null, strongEnough: false});
  });

  it('needs the confirmation to match before Continue turns on', () => {
    const p = 'orbit lantern cactus velvet';
    expect(getPasswordGate(p, '')).toMatchObject({error: null, canContinue: false});
    expect(getPasswordGate(p, 'orbit lantern cactus')).toMatchObject({error: 'mismatch', canContinue: false});
  });
});

describe('verify questions', () => {
  const words = VECTOR_24.split(' ');
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  it('asks one position from each third with 4 different choices that include the answer', () => {
    const questions = createVerifyQuestions(words, random);
    expect(questions).toHaveLength(3);
    questions.forEach((q, part) => {
      expect(q.index).toBeGreaterThanOrEqual(part * 8);
      expect(q.index).toBeLessThan((part + 1) * 8);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.options).toContain(words[q.index]);
    });
  });

  it('marks only the wrong picks', () => {
    const questions = createVerifyQuestions(words, random);
    const picks = questions.map(q => words[q.index]);
    expect(findVerifyMismatches(words, questions, picks)).toEqual([false, false, false]);
    const wrong = questions[1].options.find(o => o !== words[questions[1].index]);
    picks[1] = wrong;
    expect(findVerifyMismatches(words, questions, picks)).toEqual([false, true, false]);
  });
});

describe('phrase and key checks', () => {
  it('accepts the 12- and 24-word test vectors', () => {
    expect(checkPhrase(VECTOR_12.split(' '))).toEqual({
      status: 'valid',
      unknownIndexes: [],
      phrase: VECTOR_12,
    });
    expect(checkPhrase(VECTOR_24.split(' ')).status).toBe('valid');
  });

  it('names the slot of a word that is not in the BIP39 list', () => {
    const words = VECTOR_12.split(' ');
    words[4] = 'wavy';
    expect(checkPhrase(words)).toMatchObject({status: 'unknown-word', unknownIndexes: [4]});
  });

  it('rejects a phrase with a bad checksum and an unfinished phrase', () => {
    const words = VECTOR_12.split(' ');
    words[11] = 'year';
    expect(checkPhrase(words).status).toBe('checksum');
    expect(checkPhrase([...VECTOR_12.split(' ').slice(0, 11), '']).status).toBe('incomplete');
  });

  it('reads a pasted phrase of a valid length, with any spacing and case', () => {
    expect(parsePastedPhrase(`  ${VECTOR_12.toUpperCase().replace(/ /g, '\n ')} `)).toEqual(
      VECTOR_12.split(' '),
    );
    expect(parsePastedPhrase('legal winner thank')).toBeNull();
  });

  it('accepts a WIF private key and rejects a changed one', () => {
    expect(checkPrivateKey(` ${EXAMPLE_WIF}\n`)).toEqual({status: 'valid', key: EXAMPLE_WIF});
    expect(checkPrivateKey(EXAMPLE_WIF.slice(0, -1) + 'K').status).toBe('invalid');
    expect(checkPrivateKey('   ').status).toBe('empty');
  });

  it('sorts a scanned QR text into phrase, key or invalid', () => {
    expect(classifyScannedText(VECTOR_12).kind).toBe('phrase');
    expect(classifyScannedText(EXAMPLE_WIF).kind).toBe('key');
    expect(classifyScannedText('https://example.com').kind).toBe('invalid');
  });
});

describe('step order ("I\'m new to Valu", Max 2026-12-15; recover: name before password)', () => {
  const walk = (path, opts) => {
    const order = [ROUTES.welcome];
    let r = ROUTES.welcome;
    while ((r = nextRoute(path, r, opts))) order.push(r);
    return order;
  };

  it("I'm new to Valu (Max's review 2026-12-15): Create your Valu ID first, then password, Face ID, creating, the identity check, Customize your profile, Welcome to ValuMe; no name step and no recovery phrase step", () => {
    expect(walk('create')).toEqual([
      'Welcome',
      'CreateValuId',
      'CreatePassword',
      'UseFaceId',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
    // The icon picker opens from Customize your profile; it is not a step.
    expect(walk('create')).not.toContain('ChooseProfileIcon');
    expect(walk('create')).not.toContain('NameProfile');
  });

  it('the identity check comes only after the wallet is made (create and import), and Add account has none', () => {
    expect(walk('import')).toEqual([
      'Welcome',
      'ImportPhrase',
      'NameProfile',
      'CreatePassword',
      'UseFaceId',
      'Creating',
      'VerifyIdentity',
    ]);
    expect(walk('create', {biometry: false})).toEqual([
      'Welcome',
      'CreateValuId',
      'CreatePassword',
      'Creating',
      'VerifyIdentity',
      'CustomizeProfile',
      'WelcomeValuMe',
    ]);
    // The Valu ID is chosen before the wallet exists; the claim runs at Creating (after the keys).
    expect(nextRoute('create', ROUTES.welcome)).toBe('CreateValuId');
    expect(nextRoute('create', ROUTES.valuId)).toBe('CreatePassword');
    expect(nextRoute('create', ROUTES.valuId, {biometry: false})).toBe('CreatePassword');
    expect(walk('create').indexOf('CreateValuId')).toBeLessThan(walk('create').indexOf('Creating'));
    // Recover and Add account have no Valu ID step.
    expect(walk('import')).not.toContain('CreateValuId');
    expect(nextRoute('create', ROUTES.creating)).toBe('VerifyIdentity');
    expect(nextRoute('create', ROUTES.verifyIdentity)).toBe('CustomizeProfile');
    expect(nextRoute('create', ROUTES.welcomeDone)).toBeNull();
    // Recover ends with the identity check (its ready sheet), as before.
    expect(nextRoute('import', ROUTES.verifyIdentity)).toBeNull();
    expect(nextRoute('create', ROUTES.name, {add: true})).toBe('Creating');
    expect(nextRoute('create', ROUTES.creating, {add: true})).toBeNull();
    expect(nextRoute('import', ROUTES.creating, {add: true})).toBeNull();
  });

  it('recover: each lane (phrase, key, QR, NFC chip password, cloud) joins at the name, then the password', () => {
    expect(nextRoute('import', ROUTES.welcome)).toBe('ImportPhrase');
    expect(nextRoute('import', ROUTES.importPhrase)).toBe('NameProfile');
    expect(nextRoute('import', ROUTES.importKey)).toBe('NameProfile');
    expect(nextRoute('import', ROUTES.scanQr)).toBe('NameProfile');
    expect(nextRoute('import', ROUTES.importNfcPassword)).toBe('NameProfile');
    expect(nextRoute('import', ROUTES.importCloud)).toBe('NameProfile');
    expect(nextRoute('import', ROUTES.name)).toBe('CreatePassword');
    expect(nextRoute('import', ROUTES.password)).toBe('UseFaceId');
    expect(nextRoute('import', ROUTES.faceId)).toBe('Creating');
  });

  it('skips Face ID when the device has no biometry', () => {
    expect(nextRoute('create', ROUTES.password, {biometry: false})).toBe('Creating');
    expect(nextRoute('import', ROUTES.password, {biometry: false})).toBe('Creating');
  });
});

describe('step list (round 8; "I\'m new to Valu" has no name step)', () => {
  it("I'm new to Valu: Create your Valu ID, Create password, Use Face ID, Verify your identity, Customize your profile", () => {
    expect(stepListFor('create', ROUTES.valuId)).toEqual({
      done: [],
      current: 'Create your Valu ID',
      next: ['Create password', 'Use Face ID', 'Verify your identity', 'Customize your profile'],
    });
    expect(stepListFor('create', ROUTES.password)).toEqual({
      done: ['Create your Valu ID'],
      current: 'Create password',
      next: ['Use Face ID', 'Verify your identity', 'Customize your profile'],
    });
    expect(stepListFor('create', ROUTES.faceId).done).toEqual(['Create your Valu ID', 'Create password']);
    // The identity check step follows Face ID in the list (Figma: Device key, then the check).
    expect(stepListFor('create', ROUTES.verifyIdentity, {bioName: 'Touch ID'})).toEqual({
      done: ['Create your Valu ID', 'Create password', 'Use Touch ID'],
      current: 'Verify your identity',
      next: ['Customize your profile'],
    });
    expect(stepListFor('create', ROUTES.profile, {biometry: false})).toEqual({
      done: ['Create your Valu ID', 'Create password', 'Verify your identity'],
      current: 'Customize your profile',
      next: [],
    });
    expect(stepListFor('import', ROUTES.verifyIdentity, {biometry: false}).done).toEqual([
      'Import wallet',
      'Name your profile',
      'Create password',
    ]);
    // Add account keeps its name step and has no identity check step.
    expect(stepListFor('create', ROUTES.name, {add: true})).toEqual({done: [], current: 'Name your profile', next: []});
  });

  it('recover: Import wallet, Name your profile, Create password, Use Face ID; every lane is Import wallet', () => {
    [ROUTES.importPhrase, ROUTES.importKey, ROUTES.importNfcPassword, ROUTES.importCloud].forEach(lane => {
      expect(stepListFor('import', lane)).toEqual({
        done: [],
        current: 'Import wallet',
        next: ['Name your profile', 'Create password', 'Use Face ID', 'Verify your identity'],
      });
    });
    expect(stepListFor('import', ROUTES.name)).toEqual({
      done: ['Import wallet'],
      current: 'Name your profile',
      next: ['Create password', 'Use Face ID', 'Verify your identity'],
    });
    expect(stepListFor('import', ROUTES.password)).toEqual({
      done: ['Import wallet', 'Name your profile'],
      current: 'Create password',
      next: ['Use Face ID', 'Verify your identity'],
    });
  });

  it('leaves out the Face ID step when the phone has no biometry', () => {
    expect(stepListFor('create', ROUTES.password, {biometry: false}).next).toEqual(['Verify your identity', 'Customize your profile']);
    expect(stepListFor('import', ROUTES.importKey, {biometry: false}).next).toEqual([
      'Name your profile',
      'Create password',
      'Verify your identity',
    ]);
  });

  it('names the step after the phone biometry', () => {
    expect(stepListFor('create', ROUTES.password, {bioName: 'Touch ID'}).next).toEqual([
      'Use Touch ID',
      'Verify your identity',
      'Customize your profile',
    ]);
  });
});

describe("default profile name (I'm new to Valu: no name step)", () => {
  it('is "My profile", the next free number when the phone or a refused creation has it, and always a valid name', () => {
    expect(defaultProfileName([])).toBe('My profile');
    expect(defaultProfileName([{id: 'My profile'}, {id: 'My profile 2'}])).toBe('My profile 3');
    expect(defaultProfileName([{id: 'My profile'}], ['My profile 2'])).toBe('My profile 3');
    const name = defaultProfileName([{id: 'Main wallet'}]);
    expect(checkProfileName(name, [{id: 'Main wallet'}]).status).toBe('valid');
  });

  it('the Valu ID is not the profile name: the default name is the ID name in readable form (Max 2026-12-15)', () => {
    expect(readableIdName('penelope_kourias')).toBe('Penelope Kourias');
    expect(readableIdName('Bob Stones')).toBe('Bob Stones');
    expect(readableIdName('  mcKay-o  ')).toBe('mcKay O');
    expect(readableIdName('___')).toBeNull();
    expect(defaultProfileName([], [], readableIdName('penelope_kourias'))).toBe('Penelope Kourias');
    expect(defaultProfileName([{id: 'Penelope Kourias'}], [], 'Penelope Kourias')).toBe('Penelope Kourias 2');
    // With no ID (Skip): "My profile".
    expect(defaultProfileName([], [], null)).toBe('My profile');
    // A long name stays a valid profile name with its number.
    const long = defaultProfileName([{id: 'a'.repeat(47)}], [], 'a'.repeat(60));
    expect(checkProfileName(long, [{id: 'a'.repeat(47)}]).status).toBe('valid');
  });
});

describe('profile name rule (V11)', () => {
  const phone = [{id: 'Main wallet'}, {id: 'Savings'}];

  it('cuts spaces at both ends and keeps the inner spaces', () => {
    expect(checkProfileName('  Main  savings  ', [])).toEqual({name: 'Main  savings', status: 'valid'});
  });

  it('keeps Continue off for an empty name or a name of only spaces', () => {
    expect(checkProfileName('', []).status).toBe('empty');
    expect(checkProfileName('    ', []).status).toBe('empty');
  });

  it('takes 1 and 50 characters, and refuses 51', () => {
    expect(checkProfileName('a', []).status).toBe('valid');
    expect(checkProfileName('a'.repeat(50), []).status).toBe('valid');
    expect(checkProfileName('a'.repeat(51), []).status).toBe('tooLong');
    // The spaces at the ends do not count.
    expect(checkProfileName(` ${'a'.repeat(50)} `, []).status).toBe('valid');
  });

  it('the field stops at 50 characters', () => {
    expect(PROFILE_NAME_MAX).toBe(50);
  });

  it('has no character rule', () => {
    expect(checkProfileName('Ünïcødé ☕ #1 / test', []).status).toBe('valid');
  });

  it('finds an exact duplicate, also with spaces at the ends', () => {
    expect(checkProfileName('Main wallet', phone).status).toBe('duplicate');
    expect(checkProfileName('  Savings ', phone).status).toBe('duplicate');
  });

  it('does not count the same letters in another case as a duplicate', () => {
    expect(checkProfileName('main wallet', phone).status).toBe('valid');
    expect(checkProfileName('SAVINGS', phone).status).toBe('valid');
  });
});

describe('placeWords', () => {
  const empty = n => Array(n).fill('');

  it('ends a typed word with a space and moves to the next slot', () => {
    expect(placeWords(empty(12), 0, 'legal ')).toEqual({words: ['legal', ...empty(11)], focus: 1});
  });

  it('spreads a partial paste over the next slots', () => {
    const r = placeWords(empty(12), 10, 'winner thank');
    expect(r.words.slice(10)).toEqual(['winner', 'thank']);
  });

  it('refuses a paste with more words than the slots left, so no word is dropped', () => {
    // 23 words of a 24-word backup pasted into the 12-word grid.
    const text = Array(23).fill('abandon').join(' ');
    expect(placeWords(empty(12), 0, text)).toEqual({overflow: 23});
  });
});
