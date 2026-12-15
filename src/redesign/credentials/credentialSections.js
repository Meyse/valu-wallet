// The sections of the Credentials tab (approved by Max 2026-12-15): passes first, then credentials.
// An expired pass leaves the passes stack and goes into the one "Expired" row at the end of the
// Passes section. An expired credential stays in the credentials stack with its EXPIRED mark.
// items: the stored items in store order (useStoredCredentials), each {id, card, expired, verified}.
// Returns {passes, expiredPasses, credentials}: passes and credentials in store order (the tab
// stacks them newest in front); expiredPasses newest expiry first, a pass whose expiry does not
// read as a date last, and the newest stored first between equal dates.
const expiryTime = item => (item.card.expiryUnreadable || !item.card.expiryDate ? -Infinity : item.card.expiryDate.getTime());

export function credentialSections(items) {
  const passes = [];
  const expired = [];
  const credentials = [];
  (items || []).forEach(item => {
    if (item.card.kind !== 'pass') credentials.push(item);
    else if (item.expired) expired.push(item);
    else passes.push(item);
  });
  // Newest stored first, then a stable sort by the expiry date.
  const expiredPasses = expired.reverse().sort((a, b) => {
    const [ta, tb] = [expiryTime(a), expiryTime(b)];
    return ta === tb ? 0 : tb > ta ? 1 : -1;
  });
  return {passes, expiredPasses, credentials};
}
