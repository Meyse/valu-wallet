// The sections of the Credentials tab (approved by Max 2026-12-15): passes first, then credentials.
// An expired pass leaves the passes stack and goes into the one "Expired" row at the end of the
// Passes section. An expired credential stays in the credentials stack with its EXPIRED mark.
// items: the stored items in store order, newest received first (credentialStore.listCredentials),
// each {id, card, expired, verified}. now: the time to check the expiry against (a card can expire
// after the store was read). Returns {passes, expiredPasses, credentials}: passes and credentials in
// store order (the tab stacks them with the newest in front); expiredPasses newest expiry first, a
// pass whose expiry does not read as a date last, and the newest received first between equal dates.
import {isExpired} from './credentialFormat';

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
