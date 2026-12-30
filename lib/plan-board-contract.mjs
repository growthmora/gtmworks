import { contractPath, gateHeaders } from '../addons/plan-board/contract.mjs';
import { contractHash } from '../addons/plan-board/contract-hash.mjs';

// The Add-on an update left running (#3429): an update starts the new app before the Add-on its files pin, and when that
// Add-on does not start, the one before it keeps running beside a gate whose contract (addons/plan-board/contract.mjs) may
// differ. Every way to the Add-on asks it first which contract it was built with (contract.mjs contractPath, the hash in
// contract-hash.mjs) and passes nothing on to one built with another: a person's page and requests
// (lib/plan-board-gate.mjs), an Agent's tools (lib/plan-board-agent.mjs) and a message emailed in
// (lib/plan-board-email.mjs), each answered 503 `planBoardUpdating` instead, until the updater has started the pinned one
// (scripts/get.sh addons_behind). The answer is kept for five seconds, shared by the requests that ask at once; so is no
// answer, so an Add-on that hangs is not waited for twice on each request. An Add-on that does not answer is not judged:
// the request goes on and gets the 503 it gets today.
const lifetime=5_000;
/** @type {{origin:string,same:boolean|null,at:number}|{origin:string,pending:Promise<boolean|null>}|null} */
let kept=null;
/**
 * Whether the Add-on was built with this gtmworks's contract: true, false, or null when it did not answer.
 * @param {{origin:string,key:string}} addon @param {{now?:()=>number,fetching?:typeof fetch}} [how] `now`: a test's own; `fetching`: a test's own, or scripts/web.sh's with a shorter wait
 */
export async function sameContract(addon,{now=Date.now,fetching=fetch}={}) {
 const known=kept;
 if(known?.origin===addon.origin) {
  if('pending' in known) return known.pending;
  if(now()-known.at<lifetime) return known.same;
 }
 const pending=(async()=>{
  try {
   const answer=await fetching(new URL(contractPath,addon.origin),{headers:{[gateHeaders.key]:addon.key},redirect:'manual',signal:AbortSignal.timeout(5000)});
   // An Add-on from before #3429 has no such path: the missing page, so another contract.
   const text=answer.status===200?(await answer.text()).trim():(await answer.body?.cancel(),'');
   return text===contractHash;
  } catch { return null; }
 })();
 kept={origin:addon.origin,pending};
 const same=await pending;
 if(kept?.origin===addon.origin&&'pending' in kept&&kept.pending===pending) kept={origin:addon.origin,same,at:now()};
 return same;
}
/** The Add-on's kept answer about its contract forgotten: a test's fresh start. */
export const forgetContractAnswer=()=>{ kept=null; };
/** The answer to a request no Add-on of this contract can take: 503, with its reason, to be asked again. */
export const updatingRefusal=()=>Response.json({error:'planBoardUpdating'},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'10'}});
