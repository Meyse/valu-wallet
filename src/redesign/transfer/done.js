// What a finished send leaves for Home: the message and the transaction (DoneHost.js), or the history to open.
// In memory only.
let current = null;
const listeners = new Set();
export const subscribeDone = listener => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const getDone = () => current;
// {kind: 'sent', review, txid, label} or {kind: 'history', coinId}.
export const publishDone = next => {
  current = next;
  listeners.forEach(l => l());
};
