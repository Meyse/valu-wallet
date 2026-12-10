// Card visuals from signed leaves. Issuer logo image (credential-lab `visual.issuerlogoimage`): the
// card shows it only from a signed, small PNG or JPEG leaf; else the card keeps the logo text. A
// share lists it like the photo. Card surface: the text reads on every part of the gradient.
import fs from 'fs';
import path from 'path';
import {DataDescriptor, DataDescriptorKey} from 'verus-typescript-primitives';
import {decodeHostedPacket, hostedBytes} from '../credentialOffer';
import {cardPalette, contrastRatio, describeCredential, DERIVED_KEYS, everyLeaf, LOGO_IMAGE_MAX_BYTES} from '../credentialFormat';

// The test tool's own mark for test1@ (credential-lab share-responses logos/test1-gym.png).
const GYM_LOGO = fs.readFileSync(path.join(__dirname, 'fixtures/logo-test1-gym.png'));
const PNG_START = GYM_LOGO.subarray(0, 8);

const mmrOf = name => decodeHostedPacket(hostedBytes(require(`./fixtures/${name}.json`).dataHex)).mmrDescriptor;
// A leaf as the test tool signs it: the key and mimetype inside the nested descriptor.
const signedLeaf = (bytes, mimetype = 'image/png', label = DERIVED_KEYS.issuerLogoImage) =>
  DataDescriptor.fromJson({version: 1, objectdata: {[DataDescriptorKey.vdxfid]: {version: 1, mimetype, label, objectdata: bytes.toString('hex')}}});
const withLeaves = (mmr, ...extra) => ({...mmr, dataDescriptors: [...mmr.dataDescriptors, ...extra]});

describe('issuer logo image', () => {
  it('reads a signed PNG leaf as the logo, keeps the photo, and lists it in what a share sends', () => {
    const mmr = withLeaves(mmrOf('gym-membership-none'), signedLeaf(GYM_LOGO));
    const card = describeCredential(mmr);
    expect(card.logoImage).toEqual({mimetype: 'image/png', base64: GYM_LOGO.toString('base64')});
    expect(card.logo).toBe('GM');
    expect(card.photo.base64).not.toBe(GYM_LOGO.toString('base64'));
    expect(card.fields.some(f => f.key === DERIVED_KEYS.issuerLogoImage)).toBe(false);

    const row = everyLeaf(mmr).find(r => r.leafKey === DERIVED_KEYS.issuerLogoImage);
    expect(row).toMatchObject({label: 'Logo image', value: 'Image', mimetype: 'image/png'});
    expect(row.bytes.equals(GYM_LOGO)).toBe(true);
  });

  it('never takes the logo image as the photo of a card without a photo', () => {
    const plain = describeCredential(mmrOf('humanpass-none'));
    expect(plain.photo).toBeNull();
    const card = describeCredential(withLeaves(mmrOf('humanpass-none'), signedLeaf(GYM_LOGO)));
    expect(card.photo).toBeNull();
    expect(card.logoImage).not.toBeNull();
  });

  it('takes a JPEG and a PNG of exactly the size limit', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]);
    expect(describeCredential(withLeaves(mmrOf('gym-membership-none'), signedLeaf(jpeg, 'image/jpeg'))).logoImage?.mimetype).toBe('image/jpeg');
    const atLimit = Buffer.concat([PNG_START, Buffer.alloc(LOGO_IMAGE_MAX_BYTES - 8)]);
    expect(describeCredential(withLeaves(mmrOf('gym-membership-none'), signedLeaf(atLimit))).logoImage).not.toBeNull();
  });

  it('falls back to the logo text for a missing, unsigned, too large or wrong-type logo', () => {
    const tooLarge = Buffer.concat([PNG_START, Buffer.alloc(LOGO_IMAGE_MAX_BYTES - 7)]);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const cases = {
      absent: [],
      // Flat shape: the key and mimetype are outside the signed bytes.
      unsigned: [{label: DERIVED_KEYS.issuerLogoImage, mimetype: 'image/png', objectdata: GYM_LOGO.toString('hex')}],
      tooLarge: [signedLeaf(tooLarge)],
      svg: [signedLeaf(svg, 'image/svg+xml')],
      // The mimetype says PNG, the bytes are not a PNG.
      notPngBytes: [signedLeaf(svg, 'image/png')],
      jpegBytesAsPng: [signedLeaf(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]), 'image/png')],
      onlySignature: [signedLeaf(PNG_START)],
      text: [DataDescriptor.fromJson({version: 1, objectdata: {[DataDescriptorKey.vdxfid]: {version: 1, label: DERIVED_KEYS.issuerLogoImage, objectdata: {message: 'GM'}}}})],
    };
    for (const [name, extra] of Object.entries(cases)) {
      const card = describeCredential(withLeaves(mmrOf('gym-membership-none'), ...extra));
      expect([name, card.logoImage]).toEqual([name, null]);
      expect([name, card.logo]).toEqual([name, 'GM']);
    }
  });
});

// The card colours of the test tool (credential-lab src/visuals.ts) and the wallet's neutral colour,
// plus colours where neither white nor near-black text reads well.
const TEST_COLOURS = {pink: '#E9A0B6', green: '#1F7A5C', blue: '#2A4E9B', dark: '#202124', red: '#C8462B', burgundy: '#7A1F3D', neutral: '#3A3F52'};
const HARD_COLOURS = ['#777777', '#808080', '#E07B39', '#FFFFFF', '#000000', 'not a colour'];

describe('card surface', () => {
  const blend = (base, alpha) => {
    const n = parseInt(base.slice(1), 16);
    const c = s => Math.round(((n >> s) & 255) * (1 - alpha) + 255 * alpha);
    return `#${[16, 8, 0].map(s => c(s).toString(16).padStart(2, '0')).join('')}`;
  };
  it('keeps the text at 4.5:1 or more at both ends of the gradient and under the sheen', () => {
    for (const colour of [...Object.values(TEST_COLOURS), ...HARD_COLOURS]) {
      const {ink, start, end, sheenOpacity} = cardPalette(colour);
      for (const surface of [start, end, blend(start, sheenOpacity)]) {
        expect([colour, surface, contrastRatio(ink, surface) >= 4.5]).toEqual([colour, surface, true]);
      }
    }
  });

  it('keeps the signed colour and gives the test colours a real gradient', () => {
    for (const colour of Object.values(TEST_COLOURS)) {
      const {start, end} = cardPalette(colour);
      expect(start).toBe(colour.toUpperCase());
      expect(end).not.toBe(start);
    }
    expect(cardPalette(TEST_COLOURS.pink).ink).toBe('#141414');
    expect(cardPalette(TEST_COLOURS.green).ink).toBe('#FFFFFF');
  });
});
