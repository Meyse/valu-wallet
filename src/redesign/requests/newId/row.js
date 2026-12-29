// The Home row of an ID that a requester makes for the user, in the form of the row "Making your Valu ID"
// (credentials/valuIdRow.js, home/IdentityRow.js). Pure words. It never says "Valu ID": that is Valu's
// own free ID, with its own row.
import {ROW_CLOSE} from '../../credentials/rowClose';
import {startedText, TAKING_LONGER_MS, VALU_ID_ROW} from '../../credentials/valuIdRow';

// From this long after the order the row of an ID on its way can be closed (it comes back at its end).
export const CLOSE_AFTER_MS = 24 * 60 * 60 * 1000;

// record: store.js. open: the request it came from can still be answered. answered: it was answered.
// Returns {state, title, line, fqn, close, opens: 'request' | 'sheet', sheet: {title, body, button}} or null.
export function newIdRowFor(record, {now = Date.now(), open = false, answered = false} = {}) {
  if (!record || record.hidden) return null;
  const {fqn, requester} = record;
  switch (record.status) {
    case 'asked':
    case 'pending': {
      const late = now - record.at >= TAKING_LONGER_MS;
      const close = now - record.at >= CLOSE_AFTER_MS ? {close: ROW_CLOSE.DISMISS} : null;
      const from = `${startedText(record.at, now)}${requester} makes it.`;
      return late
        ? {state: VALU_ID_ROW.TAKING_LONGER, title: 'Your ID is taking longer', line: fqn, fqn, opens: 'sheet', ...close, sheet: {title: 'Taking longer than usual', body: `${from} Valu Wallet keeps checking. You can close the app.`, button: null}}
        : {state: VALU_ID_ROW.REGISTERING, title: 'Making your ID', line: fqn, fqn, opens: 'sheet', sheet: {title: 'Making your ID', body: `${from} It usually takes about 5 minutes. You can close the app.`, button: null}};
    }
    case 'ready':
      if (answered && !record.only) return null;
      return open && !record.only
        ? {state: VALU_ID_ROW.READY, title: 'Your ID is ready', line: `Sign in to ${requester} as ${fqn}`, fqn, opens: 'request', close: ROW_CLOSE.DISMISS}
        : {
            state: VALU_ID_ROW.READY,
            title: 'Your ID is ready',
            line: fqn,
            fqn,
            opens: 'sheet',
            close: ROW_CLOSE.DISMISS,
            sheet: {
              title: 'Your ID is ready',
              body: record.only ? 'You can use it in this profile now.' : record.hex ? `You can use it in this profile now. The sign-in request has ended. Ask ${requester} for a new one.` : `You can use it in this profile now. To sign in to ${requester}, open the link again.`,
              button: {label: 'Done', action: 'done'},
            },
          };
    case 'failed': {
      const row = (title, line, body, button) => ({state: VALU_ID_ROW.FAILED, title, line, fqn, opens: 'sheet', close: ROW_CLOSE.DISMISS, sheet: {title, body, button}});
      const done = {label: 'Done', action: 'done'};
      if (record.reason === 'shared') {
        return row('Your ID is not only yours', 'Valu Wallet did not add it.', `${requester} made this ID, but somebody else can use it too. Valu Wallet did not add it to this profile.`, done);
      }
      if (record.reason !== 'refused') {
        return row('Your ID is not there', `${requester} did not confirm it.`, `${requester} gave no clear answer, and the network does not have this ID. Valu Wallet keeps checking. Ask ${requester} what happened.`, done);
      }
      return open
        ? row('Your ID was not made', 'Open to try again.', `${requester} did not make this ID. You can ask again.`, {label: 'Try again', action: 'request'})
        : row('Your ID was not made', 'Something went wrong.', `${requester} did not make this ID. ${record.hex ? `Ask ${requester} for a new request.` : 'Open the link again to ask once more.'}`, done);
    }
    default:
      return null;
  }
}
