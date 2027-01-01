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

// This run of the app. A step that `resumes` writes its signed transaction down before it sends it: when an
// earlier run of the app, or an earlier session of the profile, reserved the step and wrote none, nothing
// went out (assertActive stops that session before a send), and the step is free again.
const RUN = `${Date.now()}-${Math.random()}`;
let reservations = 0;
// Reservations of a step that sends once, known not to have gone out while the file could not be told:
// `<id>|<value>`. They are free in this run of the app. After a restart the file counts, and it says "not known".
// (A step that `resumes` looks its kept transaction up instead.)
const neverWent = new Set();
const nameOf = step => `${step?.id}|${JSON.stringify(step?.value ?? null)}`;

const refusal = code => Object.assign(new Error(code), {code});

// saved: progressOf(hex), or null.
export function createRun({hex, owner, steps, link = null, saved = null, session = 0}) {
  // Transactions of a step that was let go after a part of it went out (a claim with more than one).
  const partly = [];
  const by = `${RUN}/${session}`;
  const answers = steps.map(() => null);
  // The ID of the first answer: the lookups run again between steps, and one ID answers the whole request.
  let answeredWith = null;
  // The key of a step: its place in the request and its type, whatever steps this look left out.
  const keyOf = pos => `${steps[pos].index}:${steps[pos].type.id}`;
  const neverSent = (pos, step) => steps[pos]?.type.resumes === true && step?.state === 'started' && step.value == null && step.by !== by;
  // Progress without the reservations that sent nothing, as if their release had been written: the steps before one
  // are done only as long as a transaction is there. No transaction left: no progress.
  const isEmpty = ([key, step]) => (step.state === 'started' && neverWent.has(nameOf(step))) || neverSent(steps.findIndex((_, pos) => keyOf(pos) === key), step);
  const cleaned = data => {
    const all = Object.entries(data?.steps ?? {});
    if (!all.some(isEmpty)) return data ?? null;
    const left = all.filter(entry => !isEmpty(entry));
    return left.some(([, step]) => step.state) ? {...data, steps: Object.fromEntries(left)} : null;
  };
  let progress = cleaned(saved);
  const keptAt = pos => {
    const step = progress?.steps?.[keyOf(pos)] ?? null;
    return neverSent(pos, step) ? null : step;
  };
  // A transaction was handed out, its result is not known, and the step kept what it needs to go on with
  // that same signed transaction (`resumes` in registry.js).
  const canResume = pos => steps[pos].type.resumes === true && keptAt(pos)?.state === 'started' && keptAt(pos).value != null;
  const unfinishedAt = pos => ({...PROBLEM.unfinished, ...steps[pos].type.unfinished?.(keptAt(pos).value)});

  const change = async (fn, options) => {
    const out = await changeProgress(hex, fn, owner, options);
    if (out.ok) progress = cleaned(out.data);
    return out;
  };

  const broadcaster = (pos, {identityKey, choice, assertActive, assertInTime}) => {
    let used = false;
    const key = keyOf(pos);
    return async fn => {
      if (used) throw new Error('A step broadcasts at most once.');
      used = true;
      if (keptAt(pos)?.state === 'sent') return keptAt(pos).value;
      let kept = canResume(pos) ? keptAt(pos).value : null;
      // Each reservation has its own name. Only its owner may write or free it: another sheet can have let
      // it go meanwhile and hold a newer transaction in its place.
      const id = kept ? keptAt(pos).id : `${by}/${(reservations += 1)}`;
      // Checked and reserved in one write, against what the file holds at that moment.
      let taken = null;
      const reserved = await change(({data: stored, answered}) => {
        // Only here, and only by a sheet whose session is still open: what an earlier session left empty goes. A sheet
        // of that earlier session must not take away what a newer one reserved.
        assertActive();
        const data = cleaned(stored);
        if (answered) throw refusal('ANSWERED');
        if (kept) {
          const own = data?.steps?.[key];
          if (own?.state !== 'started' || own.id !== id) throw refusal('OTHER');
          // As the file has it now: another sheet can have handed it over since this one read it.
          kept = own.value;
          return data;
        }
        taken = data?.steps?.[key]?.state && !neverSent(pos, data.steps[key]) ? data : null;
        if (taken) throw refusal('TAKEN');
        if (data?.identityKey && data.identityKey !== identityKey) throw refusal('OTHER_ID');
        const done = Object.fromEntries(answers.map((a, i) => (a ? [keyOf(i), {done: true, choice: a.choice, ...data?.steps?.[keyOf(i)]}] : null)).filter(Boolean));
        return {identityKey, steps: {...data?.steps, ...done, [key]: {choice, state: 'started', by, id}}};
      });
      if (!reserved.ok) {
        if (reserved.error?.code === 'SESSION_CHANGED') throw reserved.error;
        if (reserved.error?.code === 'ANSWERED') throw problemError(PROBLEM.answered);
        // Another look at this request went on meanwhile, maybe with another ID or choice: this review is
        // over, and the next one starts from what is kept.
        if (reserved.error?.code === 'OTHER') throw problemError(PROBLEM.stale);
        if (kept) throw problemError(unfinishedAt(pos));
        if (taken?.steps[key].state === 'started') throw problemError(steps[pos].type.resumes ? PROBLEM.stale : PROBLEM.notKnown);
        if (taken || reserved.error?.code === 'OTHER_ID') throw problemError(PROBLEM.stale);
        throw plain('Valu Wallet could not save this step, so it sent nothing. Try again.', 'NOT_SENT');
      }
      // What this sheet read or wrote last. When the file has anything else, another sheet went on with
      // this transaction: then this one neither writes over it nor frees the step.
      let last = JSON.stringify(kept ?? null);
      // What this sheet writes now: a release can come before the end of that write.
      let writing = null;
      const isMine = own => own?.id === id && own.state === 'started' && [last, writing].includes(JSON.stringify(own.value ?? null));
      // Resolves to false when the step is not this sheet's to free.
      const release = async () => {
        let mine = true;
        const free = ({data}) => {
          if (!data) return null;
          const {[key]: own, ...rest} = data.steps;
          mine = !own || isMine(own);
          if (!mine) return data;
          return Object.values(rest).some(s => s.state) ? {...data, steps: rest} : null;
        };
        const {ok} = (await change(free)).ok ? {ok: true} : await change(free);
        // A step that `resumes` keeps what it wrote: the next look finds out by itself.
        if (!ok && steps[pos].type.resumes !== true) {
          [last, writing].filter(v => v != null).forEach(v => neverWent.add(`${id}|${v}`));
          progress = cleaned(progress);
        }
        return mine;
      };
      try {
        // The wait for the file can take the request past its session or its expiry.
        assertActive();
        // A transaction that was handed out before goes on, also after the end of the request.
        if (!kept) assertInTime();
      } catch (e) {
        if (!kept) await release();
        throw e;
      }
      // Writes down what a later look needs to go on with this same transaction. It throws when it cannot.
      const keep = async next => {
        writing = JSON.stringify(next);
        const out = await change(({data}) => {
          const own = data?.steps?.[key];
          if (!isMine(own)) throw refusal('GONE');
          return {...data, steps: {...data.steps, [key]: {...own, state: 'started', value: next}}};
        });
        if (!out.ok) throw plain('Valu Wallet could not save this step. Try again.', 'NOT_SAVED');
        last = writing;
      };
      let value;
      try {
        value = await fn({kept, keep});
      } catch (e) {
        if (e?.code === 'NOT_SENT') {
          for (const t of e.went ?? []) if (!partly.some(o => o.txid === t.txid)) partly.push(t);
          if (!(await release())) throw problemError(PROBLEM.stale);
          throw Object.assign(e, {plain: true});
        }
        // It may have gone out: this step never makes another transaction.
        throw problemError(canResume(pos) ? unfinishedAt(pos) : PROBLEM.notKnown);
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
    // A transaction may have gone out, nobody knows, and there is no way to go on with it.
    isUnknown: () => {
      const open = steps.map((s, pos) => (canResume(pos) || !keptAt(pos) ? keyOf(pos) : null));
      return Object.entries(progress?.steps ?? {}).some(([key, s]) => s.state === 'started' && !open.includes(key));
    },
    // The problem page of the first step that goes on with a transaction it handed out before, or null.
    unfinished: () => {
      const pos = steps.findIndex((s, i) => canResume(i));
      return pos < 0 ? null : unfinishedAt(pos);
    },
    // The transactions of the steps that went out or may have: [{txid, systemId}]. A step never writes here what was
    // not handed over (`transactions` in registry.js).
    transactions: () => [...partly, ...steps.flatMap((s, pos) => (keptAt(pos)?.value != null ? s.type.transactions?.(keptAt(pos).value) ?? [] : []))].filter((t, i, all) => all.findIndex(o => o.txid === t.txid) === i),
    // Those of a step that went out in part and is reviewed again.
    partly: () => partly,
    // The ID that a sent transaction or an answer used, and the choice of a step that is done: they stay.
    identityKey: () => progress?.identityKey ?? answeredWith,
    choiceAt: pos => (keptAt(pos) ? keptAt(pos).choice ?? {} : null),
    // Done in this or an earlier look: answer() gets the kept result and sends nothing.
    wasDone: pos => keptAt(pos)?.done === true || keptAt(pos)?.state === 'sent',
    // It uses what it kept, not what the page looked up.
    usesKept: pos => keptAt(pos)?.done === true || keptAt(pos)?.state === 'sent' || canResume(pos),
    // Its transaction was handed out and its result is not known: it goes on before anything else.
    isOpen: pos => canResume(pos),
    answered: pos => answers[pos] != null,
    // The first step with no answer yet, or null.
    next: () => {
      const pos = answers.findIndex(a => a == null);
      return pos < 0 ? null : pos;
    },
    values: () => answers.map(a => a?.value ?? null),

    async answer(pos, {args, identityKey, sessionScope, assertActive, assertInTime = () => {}, resumed = false}) {
      const out = await steps[pos].type.answer({
        ...args,
        loaded: resumed ? null : args.loaded,
        sessionScope,
        assertActive,
        assertInTime,
        resumed,
        broadcast: broadcaster(pos, {identityKey, choice: args.choice, assertActive, assertInTime}),
      });
      const choice = out?.choice ?? args.choice;
      answers[pos] = {details: out?.details ?? [], value: out?.value ?? null, choice};
      if (steps[pos].type.needsId) answeredWith = answeredWith ?? identityKey ?? null;
      // With a transaction in the request, the steps done are kept too: a later look goes on after them.
      if (progress) {
        const key = keyOf(pos);
        await change(({data}) => (data ? {...data, steps: {...data.steps, [key]: {choice, ...data.steps[key], done: true}}} : null));
      }
      return answers[pos];
    },

    // 'post', 'redirect', 'none' (signed, no address), or 'nothing' (no step added a detail, so there is
    // no reply: an invoice, a claim, a backup; the old complete screen sends nothing then either).
    async deliver({request, identity, views = [], sessionScope, assertActive, deadline}) {
      if (answers.some(a => a == null)) throw new Error('A step of this request is not done.');
      const details = answers.flatMap(a => a.details);
      if (!details.length) return 'nothing';
      if (!identity) throw new Error('No ID to sign the answer with.');
      // What `release` gives back is asked again with every check of the delivery, up to the moment of the send.
      const guards = [];
      for (const [pos, {type}] of steps.entries()) {
        if (!type.release) continue;
        const guard = await type.release({view: views[pos] ?? {}, choice: answers[pos].choice, identity, assertActive});
        if (typeof guard === 'function') guards.push(guard);
      }
      const stillGood = () => {
        assertActive();
        guards.forEach(guard => guard());
      };
      if (link) return link.deliver({request, details, identity, sessionScope, assertActive: stillGood, deadline});
      const {ensureGenericResponseSigner} = require('../../utils/deeplink/genericResponse/ensureGenericResponseSigner');
      const response = new GenericResponse();
      if (request.isTestnet()) response.setIsTestnet();
      response.details = details;
      ensureGenericResponseSigner({response, systemID: identity.systemID, identityID: identity.iAddress});
      response.setFlags();
      return deliverReply({request, response, sessionScope, assertActive: stillGood, ...(deadline ? {deadline} : null)});
    },
  };
}
