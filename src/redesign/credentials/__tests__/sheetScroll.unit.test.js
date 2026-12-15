import {contentEndInView} from '../sheetScroll';

// The Android button bar shows "content is under me" only while the end of the content is hidden.
describe('contentEndInView', () => {
  it('is true when the content is shorter than the sheet', () => {
    expect(contentEndInView({offset: 0, viewport: 600, content: 420})).toBe(true);
  });
  it('is false at the top of content that is longer than the sheet', () => {
    expect(contentEndInView({offset: 0, viewport: 600, content: 1100})).toBe(false);
  });
  it('is false one step before the end and true at the end', () => {
    expect(contentEndInView({offset: 480, viewport: 600, content: 1100})).toBe(false);
    expect(contentEndInView({offset: 500, viewport: 600, content: 1100})).toBe(true);
  });
  it('accepts a sub-pixel rest at the end', () => {
    expect(contentEndInView({offset: 499.4, viewport: 600, content: 1100})).toBe(true);
  });
});
