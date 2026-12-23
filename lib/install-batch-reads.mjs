// The install proof's comparison of the plugin's batch route with the Engine's own read routes
// (scripts/check-install-main-agent.mjs, #2478): each answer of a batch is the one its route gives alone.
//
// The Engine's own answer can move between two reads with no fault of the batch's (#4147): Hermes v0.23.0 answers a model
// list it has not kept yet with its built-in one (hermes_cli/models.py fetch_openrouter_models, cache_only) and fetches
// the live one in a thread of its own for a later read (cached_provider_model_ids, non_blocking). Nothing says when that
// thread ends, so a batch is read between two reads of each route alone: where those two are the same, the batch's must be
// that answer, and is never asked again; only a path whose own answer moved between them is asked again, all three reads,
// for a bounded number of rounds.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

/**
 * @typedef {{status: number, body: unknown}} Answer the body is compared on a 2xx answer alone
 * @param {{paths: string[], alone: (path: string) => Promise<Answer>, batch: (paths: string[]) => Promise<(Answer & {path: string})[]>,
 *  rounds?: number, wait?: () => Promise<unknown>}} reads
 * @returns {Promise<(Answer & {path: string})[]>} the batch's answers that were compared, in the order of `paths`
 */
export async function answeredAsAlone({paths,alone,batch,rounds=30,wait=()=>new Promise(resolve=>setTimeout(resolve,1000))}) {
 const ok=answer=>answer.status>=200&&answer.status<300;
 const sameAnswer=(one,other)=>one.status===other.status&&(!ok(one)||isDeepStrictEqual(one.body,other.body));
 const readAlone=async asked=>{ const answers=[]; for(const path of asked) answers.push(await alone(path)); return answers; };
 const compared=new Map();
 let left=paths;
 for(let round=1;;round++) {
  const before=await readAlone(left);
  const together=await batch(left);
  assert.deepEqual(together.map(one=>one.path),left,'one answer for each path, in the order asked');
  const after=await readAlone(left);
  const moved=[];
  for(const [at,path] of left.entries()) {
   if(!sameAnswer(before[at],after[at])) { moved.push(path); continue; }
   assert.equal(together[at].status,after[at].status,`${path}: the same status as alone`);
   if(ok(after[at])) assert.deepEqual(together[at].body,after[at].body,`${path}: the same body as alone`);
   compared.set(path,together[at]);
  }
  if(!moved.length) return paths.map(path=>compared.get(path));
  assert.ok(round<rounds,`the Engine's own answer never held still in ${rounds} rounds: ${moved.join(', ')}`);
  left=moved;
  await wait();
 }
}
