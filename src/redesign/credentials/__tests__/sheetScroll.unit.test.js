import {contentEndInView, revealDelta} from '../sheetScroll';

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

describe('revealDelta: the field in use and its status line, between the title bar and the button', () => {
  const view = {viewTop: 100, viewBottom: 300};
  it('does not move a field that shows', () => {
    expect(revealDelta({...view, top: 110, bottom: 280})).toBe(0);
  });
  it('scrolls until the status line shows with room under it', () => {
    expect(revealDelta({...view, top: 200, bottom: 320})).toBe(36);
  });
  it('keeps the label and the field when all of it does not fit', () => {
    expect(revealDelta({...view, top: 130, bottom: 400})).toBe(30);
  });
  it('brings back a field that is under the title bar', () => {
    expect(revealDelta({...view, top: 60, bottom: 160})).toBe(-40);
  });
});
