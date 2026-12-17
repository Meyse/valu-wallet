// The sections of the Credentials tab (approved by Max 2026-12-15): passes first, then credentials.
// An expired pass leaves the passes stack and goes into the one "Expired" row at the end of the
// Passes section. Credentials are one list of rows (Max 2026-12-15); an expired one keeps its row
// with an EXPIRED pill.
// items: the stored items in store order, newest received first (credentialStore.listCredentials),
// each {id, card, expired, verified}. now: the time to check the expiry against (a card can expire
// after the store was read). Returns {passes, expiredPasses, credentials}: passes and credentials in
// store order (the tab shows them oldest first: the passes stack with the newest in front); expiredPasses newest expiry first, a
// pass whose expiry does not read as a date last, and the newest received first between equal dates.
import {isExpired, shortDate, shownName} from './credentialFormat';

const expiryTime = item => (item.card.expiryUnreadable || !item.card.expiryDate ? -Infinity : item.card.expiryDate.getTime());

export function credentialSections(items, now = new Date()) {
  const passes = [];
  const expired = [];
  const credentials = [];
  (items || []).forEach(stored => {
    const item = !stored.expired && isExpired(stored.card, now) ? {...stored, expired: true} : stored;
    if (item.card.kind !== 'pass') credentials.push(item);
    else if (item.expired) expired.push(item);
    else passes.push(item);
  });
  // A stable sort: equal dates keep the store order (newest received first).
  const expiredPasses = expired.sort((a, b) => {
    const [ta, tb] = [expiryTime(a), expiryTime(b)];
    return ta === tb ? 0 : tb > ta ? 1 : -1;
  });
  return {passes, expiredPasses, credentials};
}

// The texts of one row of the tab (credential or expired pass): line, the second line ("Expires Mar
// 2027", "Expired Mar 2026", "Expired" when the date does not read, null without an expiry date);
// mark, the pill (the word the card stamps: NOT VERIFIED before EXPIRED); label, the screen reader
// name. In the Expired group the row title already says it: hideExpired leaves the EXPIRED pill out.
export function rowStatus(item, {hideExpired = false} = {}) {
  const {card} = item;
  const date = card.expiryUnreadable ? null : shortDate(card.expiryDate);
  const line = item.expired ? (date ? `Expired ${date}` : 'Expired') : date ? `Expires ${date}` : null;
  const mark = !item.verified ? 'NOT VERIFIED' : item.expired && !hideExpired ? 'EXPIRED' : null;
  const label = [shownName(card), line, !item.verified ? 'not verified' : null].filter(Boolean).join(', ');
  return {line, mark, label};
}
