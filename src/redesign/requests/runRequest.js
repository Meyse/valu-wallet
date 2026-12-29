// Runs the steps of one request in order and makes one reply. No React.
//   answer(pos, args): a step's answer (its response details). It may broadcast a transaction, once
//     ever for this request: the run writes that down in the profile's encrypted store before the
//     broadcast and again after it (changeProgress), so a retry, a second look at the request or an app
//     restart gets the kept result and sends nothing again.
//   deliver(args): one response with the details of all steps, signed by one ID and sent once per call
//     (requests/delivery.js). A retry signs the same details again; it runs no step again.
import {GenericResponse} from 'verus-typescript-primitives';
import {changeProgress} from '../credentials/credentialRequests';
import {deliverReply} from './delivery';
import {PROBLEM, problemError} from './problems';

const plain = (message, code) => Object.assign(new Error(message), {code, plain: true});

const refusal = code => Object.assign(new Error(code), {code});

// saved: progressOf(hex), or null.
export function createRun({hex, owner, steps, link = null, saved = null}) {
  let progress = saved;
  const answers = steps.map(() => null);
  // The key of a step: its place in the request and its type, whatever steps this look left out.
  const keyOf = pos => `${steps[pos].index}:${steps[pos].type.id}`;
  const keptAt = pos => progress?.steps?.[keyOf(pos)] ?? null;

  const change = async (fn, options) => {
    const out = await changeProgress(hex, fn, owner, options);
    if (out.ok) progress = out.data;
    return out;
  };

  const broadcaster = (pos, {identityKey, choice, assertActive, assertInTime}) => {
    let used = false;
    const key = keyOf(pos);
    return async fn => {
      if (used) throw new Error('A step broadcasts at most once.');
      used = true;
      if (keptAt(pos)?.state === 'sent') return keptAt(pos).value;
      // Checked and reserved in one write, against what the file holds at that moment.
      let taken = null;
      const reserved = await change(({data, answered}) => {
        if (answered) throw refusal('ANSWERED');
        taken = data?.steps?.[key]?.state ? data : null;
        if (taken) throw refusal('TAKEN');
        if (data?.identityKey && data.identityKey !== identityKey) throw refusal('OTHER_ID');
        const done = Object.fromEntries(answers.map((a, i) => (a ? [keyOf(i), {done: true, choice: a.choice, ...data?.steps?.[keyOf(i)]}] : null)).filter(Boolean));
        return {identityKey, steps: {...data?.steps, ...done, [key]: {choice, state: 'started'}}};
      });
      if (!reserved.ok) {
        if (reserved.error?.code === 'ANSWERED') throw problemError(PROBLEM.answered);
        // Another look at this request went on meanwhile, maybe with another ID or choice: this review is
        // over, and the next one starts from what is kept.
        if (taken?.steps[key].state === 'started') throw problemError(PROBLEM.notKnown);
        if (taken || reserved.error?.code === 'OTHER_ID') throw problemError(PROBLEM.stale);
        throw plain('Valu Wallet could not save this step, so it sent nothing. Try again.', 'NOT_SENT');
      }
      const release = () =>
        change(({data}) => {
          if (!data) return null;
          const {[key]: own, ...rest} = data.steps;
          return Object.values(rest).some(s => s.state) ? {...data, steps: rest} : null;
        });
      try {
        // The wait for the file can take the request past its session or its expiry.
        assertActive();
        assertInTime();
      } catch (e) {
        await release();
        throw e;
      }
      let value;
      try {
        value = await fn();
      } catch (e) {
        if (e?.code === 'NOT_SENT') {
          await release();
          throw Object.assign(e, {plain: true});
        }
        // It may have gone out: this step never runs again.
        throw problemError(PROBLEM.notKnown);
      }
      value = value ?? null;
      const settle = data => ({...data, steps: {...data.steps, [key]: {choice, state: 'sent', value}}});
      const sent = settle(progress);
      progress = sent;
      await change(({data}) => settle(data ?? sent), {sent});
      return value;
    };
  };

  return {
    steps,
    // A transaction of this request went out.
    hasSent: () => Object.values(progress?.steps ?? {}).some(s => s.state === 'sent'),
    // A transaction may have gone out, and nobody knows.
    isUnknown: () => Object.values(progress?.steps ?? {}).some(s => s.state === 'started'),
    // The ID that a sent transaction used, and the choice of a step that is done: they stay.
    identityKey: () => progress?.identityKey ?? null,
    choiceAt: pos => (keptAt(pos) ? keptAt(pos).choice ?? {} : null),
    // Done in this or an earlier look: answer() gets the kept result and sends nothing.
    wasDone: pos => keptAt(pos)?.done === true || keptAt(pos)?.state === 'sent',
    answered: pos => answers[pos] != null,
    // The first step with no answer yet, or null.
    next: () => {
      const pos = answers.findIndex(a => a == null);
      return pos < 0 ? null : pos;
    },
    values: () => answers.map(a => a?.value ?? null),

    async answer(pos, {args, identityKey, sessionScope, assertActive, assertInTime = () => {}, resumed = false}) {
      const {choice} = args;
      const out = await steps[pos].type.answer({
        ...args,
        loaded: resumed ? null : args.loaded,
        sessionScope,
        assertActive,
        resumed,
        broadcast: broadcaster(pos, {identityKey, choice, assertActive, assertInTime}),
      });
      answers[pos] = {details: out?.details ?? [], value: out?.value ?? null, choice};
      // With a transaction in the request, the steps done are kept too: a later look goes on after them.
      if (progress) {
        const key = keyOf(pos);
        await change(({data}) => (data ? {...data, steps: {...data.steps, [key]: {choice, ...data.steps[key], done: true}}} : null));
      }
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
