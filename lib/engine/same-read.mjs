import { sharedWork } from '../settings-part-kept.mjs';

// One read of the Engine for everyone who asks the same thing at the same moment. A change to a Task makes every open page
// of the Company read its boards again, so sixty people with a page open were sixty reads of each board, and a Company of
// 25 boards and 4,000 Tasks answered the last of them after 14 seconds, or not at all. The answer of the Engine is the same
// for all of them; what each person may see of it is worked out afterwards, by each.
//
// Nobody is handed an answer older than their question: whoever asks while a read is under way waits for the next one,
// which begins when that one ends, and everyone who asked meanwhile shares it. So a read asked after a change always holds
// the change, as when each asked for themselves (lib/board-stream.mjs counts on it).
//
// The answer is shared, so a reader never changes it. A read runs apart from the page that asked first: that page leaving
// does not end it for the others.
/** @type {Map<string,{ended:Promise<void>,next:Promise<any>|null}>} */
const running=new Map();

/** @template T @param {string} key what is read, and of which Engine @param {()=>Promise<T>} read @returns {Promise<T>} */
export function sameRead(key,read) {
 const under=running.get(key);
 if(under) return under.next??=under.ended.then(()=>sameRead(key,read));
 const answer=sharedWork(async()=>await read());
 running.set(key,{ended:answer.then(()=>{},()=>{}).then(()=>{ running.delete(key); }),next:null});
 return answer;
}
