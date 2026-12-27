import { providerLimit, resetWait } from './card-limit-stop.mjs';
import { noProvider, refusalOf } from './engine/model-failure.mjs';

// Why a Run failed (#4908), in one of gtmworks's own few causes, worked out on the server from the Engine's outcome and
// error. The error itself never leaves the server: it names a process, a path on the server, a provider's console and its
// account (#2984), so a cause nothing here knows is `unknown`, and the window points to the Worker log.
//
// The Engine's own words (hermes_cli/kanban_db_dispatch.py): `elapsed Ns > limit Ms` for a Run out of time, `pid N exited
// with code C`, `killed by signal`, `not alive` and `no heartbeat` for a worker that stopped, and `protocol violation` for an
// Agent that ended without finishing or handing the Task on. A worker that stopped carries its last output, a provider's
// refusal among it, so the provider's words are read before the worker's.
//
// The same causes are read of a Routine's last run, whose error is the provider's answer alone (`RuntimeError: HTTP 402: …`), and
// of a Task the Engine holds back because the provider did not take it, from its worker's last words (#5382). The provider's
// words are never the Engine's own for such a try (`exited rate-limited (quota wall)`), which it writes for an account with no
// credit, a usage limit and a provider that did not answer alike: with nothing else said, the cause is `provider`.
// What each says was measured on the pinned Engine: docs/engine-probes/stopped-work.md.
/** @typedef {'limit'|'credit'|'signIn'|'model'|'noModel'} ModelCause */
/** @typedef {ModelCause|'provider'|'time'|'gaveUp'|'worker'|'unknown'} RunCause */
const outOfTime=/^\s*elapsed\s+\d+\s*s\s*>\s*limit\b/i;
const status=(/** @type {string} */ code)=>`\\b(?:HTTP(?:\\/[\\d.]+)?|status(?:[\\s_-]?code)?|error(?:[\\s_-]?code)?|code)\\W{0,3}${code}\\b`;
const outOfCredit=new RegExp(`${status('402')}|\\binsufficient[\\s_-]+(?:credits?|balance|funds)\\b|\\bcredit balance is too low\\b|\\bpayment[\\s_-]+required\\b|\\bout of (?:credits?|funds)\\b`,'i');
// An account past what it paid for, unless the provider names when it starts again: that is a limit.
const pastQuota=/\binsufficient_quota\b|\bexceeded your current quota\b/i;
// A model is named in quotes there, so an Agent's own words of some model are none of it.
const noSuchModel=new RegExp(`\\bmodel_not_found\\b|${status('404')}.{0,40}\\bmodel\\b.{0,120}\\b(?:does not exist|not found)\\b|\\bmodel\\s+["'\`“][^"'\`”]{1,120}["'\`”]\\s+(?:does not exist|(?:is not|isn['’]t) (?:available|supported)|not found)\\b|\\bis not a valid model\\b`,'i');
const refusedSignIn=new RegExp(`${status('40[13]')}|\\bunauthori[sz]ed\\b|\\bauthenticat(?:e|ion)\\b|\\b(?:invalid|incorrect|expired|revoked|missing)[\\s_-]+(?:api[\\s_-]?key|credentials?|token)\\b|\\b(?:api[\\s_-]?key|credentials?|token)\\b.{0,24}\\b(?:invalid|expired|revoked|missing|refused|rejected)\\b|\\bnot\\s+signed\\s+in\\b`,'i');
const noModelSet=/\bhas no model provider set\b/i;
// The Engine's own words, which it writes whatever the provider said.
const heldBack=/exited rate-limited \(quota wall\)[^[]*/i;
const refusedForGood=/exited on a terminal provider error \(exit \d+\)[^[]*/i;
const endedUnfinished=/\bprotocol violation\b/i;
const workerStopped=/^\s*(?:pid\s+\d+\b|no heartbeat\b|orphaned\b)|\bkilled by signal\b/i;

/**
 * What the model provider refused, as its words or the Engine's words of them name it, or null when they name none.
 * @param {string} words @returns {ModelCause|null}
 */
export function modelCause(words) {
 if(noProvider(words)||noModelSet.test(words)) return 'noModel';
 if(outOfCredit.test(words)||pastQuota.test(words)&&resetWait(words)===null) return 'credit';
 if(providerLimit.test(words)) return 'limit';
 const told=refusalOf(words);
 if(told==='model'||noSuchModel.test(words)) return 'model';
 if(told==='key'||refusedSignIn.test(words)) return 'signIn';
 return told==='access'?'limit':told==='credit'?'credit':null;
}

/** The cause of a Run that failed, or that the Engine put back. @param {{outcome:string|null,error:string|null}} run @returns {RunCause} */
export function runCause({outcome,error}) {
 const text=error??'';
 if(outcome==='timed_out'||outOfTime.test(text)) return 'time';
 const provider=modelCause(text.replace(heldBack,' ').replace(refusedForGood,' '));
 if(provider) return provider;
 if(outcome==='rate_limited'||heldBack.test(text)||refusedForGood.test(text)) return 'provider';
 if(endedUnfinished.test(text)||outcome==='gave_up'&&!text.trim()) return 'gaveUp';
 if(workerStopped.test(text)) return 'worker';
 return 'unknown';
}
