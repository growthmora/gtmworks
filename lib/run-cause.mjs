import { providerLimit } from './card-limit-stop.mjs';

// Why a Run failed (#4908), in one of gtmworks's own few causes, worked out on the server from the Engine's outcome and
// error. The error itself never leaves the server: it names a process, a path on the server, a provider's console and its
// account (#2984), so a cause nothing here knows is `unknown`, and the window points to the Worker log.
//
// The Engine's own words (hermes_cli/kanban_db_dispatch.py): `elapsed Ns > limit Ms` for a Run out of time, `pid N exited
// with code C`, `killed by signal`, `not alive` and `no heartbeat` for a worker that stopped, and `protocol violation` for an
// Agent that ended without finishing or handing the Task on. A worker that stopped carries its last output, a provider's
// refusal among it, so the provider's words are read before the worker's.
/** @typedef {'limit'|'signIn'|'time'|'gaveUp'|'worker'|'unknown'} RunCause */
const outOfTime=/^\s*elapsed\s+\d+\s*s\s*>\s*limit\b/i;
const refusedSignIn=/\b(?:HTTP(?:\/[\d.]+)?|status(?:[\s_-]?code)?|error(?:[\s_-]?code)?|code)\W{0,3}40[13]\b|\bunauthori[sz]ed\b|\bauthenticat(?:e|ion)\b|\b(?:invalid|incorrect|expired|revoked|missing)[\s_-]+(?:api[\s_-]?key|credentials?|token)\b|\b(?:api[\s_-]?key|credentials?|token)\b.{0,24}\b(?:invalid|expired|revoked|missing|refused|rejected)\b|\bnot\s+signed\s+in\b/i;
const endedUnfinished=/\bprotocol violation\b/i;
const workerStopped=/^\s*(?:pid\s+\d+\b|no heartbeat\b|orphaned\b)|\bkilled by signal\b/i;

/** The cause of a Run that failed. @param {{outcome:string|null,error:string|null}} run @returns {RunCause} */
export function runCause({outcome,error}) {
 const text=error??'';
 if(outcome==='timed_out'||outOfTime.test(text)) return 'time';
 if(providerLimit.test(text)) return 'limit';
 if(refusedSignIn.test(text)) return 'signIn';
 if(endedUnfinished.test(text)||outcome==='gave_up'&&!text.trim()) return 'gaveUp';
 if(workerStopped.test(text)) return 'worker';
 return 'unknown';
}
