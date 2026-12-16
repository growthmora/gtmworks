// The verdicts of a Plan board comment sent again after its answer was lost (#3522, parent #3498), judged from what a run
// recorded and nothing else: what each attempt was answered, and what the database holds after a fresh read. They are
// the checks of tests/plan-board-comment-retry.spec.ts on the lane's real database, run on fixed fixtures in
// tests/comment-retry-verdict.test.mjs (a passing control and a broken counterexample each), and the shape the install's
// pair proof records its lost acknowledgement in. A record with no attempt or no durable count is inconclusive, never a pass.
//
// The contract judged (addons/plan-board/store/comments.mjs `commentOnce`): a comment a person means to write carries one
// request key, a uuid its page makes, in its body as `request`, on every attempt. The store writes it once for that key,
// in its own transaction, and answers every later attempt with that comment and `entries` 0 (it changed nothing); it is
// the person's own key, for one card and one text; who may comment is asked before the key is read, on every attempt.

/** @typedef {'pass'|'fail'|'inconclusive'} Verdict */
/** @typedef {{verdict:Verdict,reason:string}} Judged */
/** What an attempt was answered: its HTTP status (or the error that cut it off, `lost`) and the comment its answer names. @typedef {{status:number|'lost',comment?:string|null}} Attempt */
/** What the database holds of the comments with one text on one card: comments, their `comment.added` history entries, and the notifications those told. @typedef {{comments:number,history:number,told:number}} Durable */

const pass=(/** @type {string} */ reason)=>({verdict:/** @type {Verdict} */('pass'),reason});
const fail=(/** @type {string} */ reason)=>({verdict:/** @type {Verdict} */('fail'),reason});
const unknown=(/** @type {string} */ reason)=>({verdict:/** @type {Verdict} */('inconclusive'),reason});
const counted=(/** @type {unknown} */ value)=>Number.isInteger(value)&&/** @type {number} */(value)>=0;
/** A count with its noun. @param {number} n @param {string} one @param {string} [many] */
const counting=(n,one,many=`${one}s`)=>`${n} ${n===1?one:many}`;

/**
 * One meant comment (or `meant` of them, each with its own key) whatever its attempts: the database holds exactly `meant`
 * comments, `meant` history entries and `meant × toldEach` notifications, and every answered attempt of one key names the
 * same comment. @param {{meant?:number,toldEach:number,attempts:Attempt[],durable:Durable|null}} record
 * @returns {Judged}
 */
export function exactlyOnce({meant=1,toldEach,attempts,durable}) {
 if(!attempts?.length) return unknown('no attempt was recorded');
 if(!durable||!counted(durable.comments)||!counted(durable.history)||!counted(durable.told)) return unknown('the durable counts were not read');
 const {comments,history,told}=durable;
 if(comments!==meant) return fail(`${counting(comments,'comment')} written for ${meant} meant (${counting(attempts.length,'attempt')})`);
 if(history!==meant) return fail(`${counting(history,'history entry','history entries')} for ${counting(meant,'comment')}`);
 if(told!==meant*toldEach) return fail(`${counting(told,'notification')} for ${counting(meant,'comment')}, ${meant*toldEach} meant`);
 const named=new Set(attempts.filter(attempt=>attempt.status===201).map(attempt=>attempt.comment));
 if(meant===1&&named.size>1) return fail(`the attempts were answered with ${named.size} different comments`);
 return pass(`${counting(attempts.length,'attempt')}: ${counting(comments,'comment')}, ${counting(history,'history entry','history entries')}, ${counting(told,'notification')}`);
}

/**
 * An attempt that must be refused (another Company, a board the person does not read, access removed since, a key sent
 * with other words or for another card) wrote nothing and read nothing: it was refused, its answer names no comment, and
 * the durable counts are what they were before it. @param {{attempt:Attempt&{body?:unknown},before:Durable|null,after:Durable|null}} record
 * @returns {Judged}
 */
export function refusedWithNothing({attempt,before,after}) {
 if(!attempt||!before||!after) return unknown('the attempt or the counts around it were not recorded');
 const parts=/** @type {const} */(['comments','history','told']);
 if(parts.some(part=>!Number.isInteger(before[part])||!Number.isInteger(after[part]))) return unknown('a count around the attempt was not recorded');
 if(typeof attempt.status!=='number'||attempt.status<400||attempt.status>=500) return fail(`the attempt was answered ${attempt.status}, not refused`);
 if(attempt.comment||/"id"\s*:/.test(JSON.stringify(attempt.body??null))) return fail('the refusal named a comment');
 for(const part of parts) if(before[part]!==after[part]) return fail(`the refused attempt changed ${part}: ${before[part]} → ${after[part]}`);
 return pass(`refused ${attempt.status}, nothing read or written`);
}
