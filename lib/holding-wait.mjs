import { AsyncLocalStorage } from 'node:async_hooks';
import { begins, holds, settled } from './holding.mjs';

// A person's write as a takeover counts it (#4494, lib/holding.mjs): under way from its request to its answer, so the
// process that holds gives nothing while one may still act. A write that only waits for the Agent (a side question's
// answer, an Outside assistant's wait for a reply) says so with `onlyWaits`, and holds no takeover up for minutes: the
// process goes on following after it gave, so the answer still comes here.

/** @typedef {{end:()=>void,over:boolean,waiting:number}} Write */
/** @type {AsyncLocalStorage<Write>} */
const writes=/** @type {any} */(globalThis)[Symbol.for('gtmworks.writes')]??=new AsyncLocalStorage();

/** Runs `answer`, a request that writes, counted until `response` closes. @param {import('node:http').ServerResponse} response @param {()=>unknown} answer */
export function asWrite(response,answer) {
 // Its page left while it waited: nobody is told, and nothing is done.
 if(response.destroyed) return undefined;
 const write={end:begins(),over:false,waiting:0};
 response.once('close',()=>{ write.over=true; write.end(); });
 return writes.run(write,answer);
}
/** @template T @param {Promise<T>} answer @returns {Promise<T>} */
export async function onlyWaits(answer) {
 const write=writes.getStore();
 if(!write) return answer;
 // Two at once in one request: it acts again once neither waits.
 write.waiting++; write.end();
 try { return await answer; }
 finally { await settled(); if(!--write.waiting&&holds()&&!write.over) write.end=begins(); }
}
