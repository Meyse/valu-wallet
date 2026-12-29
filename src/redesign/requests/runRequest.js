// Runs the steps of one request in order and makes one reply. No React.
//   answer(pos, args): a step's answer (its response details). It may broadcast a transaction, once
//     ever for this request: the run writes that down in the profile's encrypted store before the
//     broadcast and again after it (saveProgress), so a retry, a second look at the request or an app
//     restart gets the kept result and sends nothing again.
//   deliver(args): one response with the details of all steps, signed by one ID and sent once per call
//     (requests/delivery.js). A retry signs the same details again; it runs no step again.
import {GenericResponse} from 'verus-typescript-primitives';
import {saveProgress} from '../credentials/credentialRequests';
import {deliverReply} from './delivery';
import {PROBLEM, problemError} from './problems';

const plain = (message, code) => Object.assign(new Error(message), {code, plain: true});

// saved: progressOf(hex), or null.
export function createRun({hex, owner, steps, link = null, saved = null}) {
  let progress = saved;
  const answers = steps.map(() => null);

  // The steps that need no question again: the kept ones and the ones answered now.
  const doneNow = extra => [...new Set([...(progress?.done || []), ...answers.map((a, i) => (a ? i : -1)).filter(i => i >= 0), ...extra])];
  const sentAt = pos => progress?.sent?.[pos] ?? null;
  const save = async next => {
    const ok = await saveProgress(hex, next, owner);
    if (ok) progress = next;
    return ok;
  };

  const broadcaster = (pos, {identityKey, choices, assertActive}) => {
    let used = false;
    return async fn => {
      if (used) throw new Error('A step broadcasts at most once.');
      used = true;
      const before = sentAt(pos);
      if (before?.state === 'sent') return before.value;
      if (before) throw problemError(PROBLEM.notKnown);
      const previous = progress;
      const next = {done: doneNow([]), identityKey, choices, sent: {...previous?.sent, [pos]: {state: 'started'}}};
      if (!(await save(next))) throw plain('Valu Wallet could not save this step, so it sent nothing. Try again.', 'NOT_SENT');
      const undo = () => save(previous);
      try {
        assertActive();
      } catch (e) {
        await undo();
        throw e;
      }
      let value;
      try {
        value = await fn();
      } catch (e) {
        if (e?.code === 'NOT_SENT') {
          await undo();
          throw Object.assign(e, {plain: true});
        }
        // It may have gone out: this step never runs again.
        throw problemError(PROBLEM.notKnown);
      }
      const sent = {...next, sent: {...next.sent, [pos]: {state: 'sent', value: value ?? null}}};
      progress = sent;
      await save(sent);
      return value ?? null;
    };
  };

  return {
    steps,
    // A transaction of this request went out.
    hasSent: () => Object.values(progress?.sent ?? {}).some(s => s.state === 'sent'),
    // A transaction may have gone out, and nobody knows.
    unknownAt: () => {
      const pos = steps.findIndex((s, i) => sentAt(i)?.state === 'started');
      return pos < 0 ? null : pos;
    },
    saved: () => progress,
    // Done in this or an earlier look: answer() gets the kept result and sends nothing.
    wasDone: pos => (progress?.done || []).includes(pos) || sentAt(pos)?.state === 'sent',
    answered: pos => answers[pos] != null,
    // The first step with no answer yet, or null.
    next: () => {
      const pos = answers.findIndex(a => a == null);
      return pos < 0 ? null : pos;
    },
    values: () => answers.map(a => a?.value ?? null),

    async answer(pos, {args, identityKey, choices, sessionScope, assertActive, resumed = false}) {
      const out = await steps[pos].type.answer({
        ...args,
        loaded: resumed ? null : args.loaded,
        sessionScope,
        assertActive,
        resumed,
        broadcast: broadcaster(pos, {identityKey, choices, assertActive}),
      });
      answers[pos] = {details: out?.details ?? [], value: out?.value ?? null};
      // With a transaction in the request, the steps done are kept too: a later look goes on after them.
      if (progress) await save({...progress, identityKey, choices, done: doneNow([pos])});
      return answers[pos];
    },

    // 'post', 'redirect', 'none' (signed, no address), or 'nothing' (no step added a detail, so there is
    // no reply: an invoice, a claim, a backup; the old complete screen sends nothing then either).
    async deliver({request, identity, sessionScope, assertActive, deadline}) {
      if (answers.some(a => a == null)) throw new Error('A step of this request is not done.');
      const details = answers.flatMap(a => a.details);
      if (!details.length) return 'nothing';
      if (!identity) throw new Error('No ID to sign the answer with.');
      if (link) return link.deliver({request, details, identity, sessionScope, assertActive, deadline});
      const {ensureGenericResponseSigner} = require('../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
      const response = new GenericResponse();
      if (request.isTestnet()) response.setIsTestnet();
      response.details = details;
      ensureGenericResponseSigner({response, systemID: identity.systemID, identityID: identity.iAddress});
      response.setFlags();
      return deliverReply({request, response, sessionScope, assertActive, ...(deadline ? {deadline} : null)});
    },
  };
}
