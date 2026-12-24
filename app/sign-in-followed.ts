import { toast } from './toast';
// A sign-in goes on at its vendor, and in the Engine, whatever becomes of one ask about it: a phone back from the vendor's
// tab, a moment with no network, the pages switching to a new release. So an ask that got no answer of the sign-in's own is
// asked again, and only when none came for this long is it told as a failure.
const lostFor=2*60*1000;
/** Whether an ask was lost rather than answered: it did not get through (no status), or the server or the Engine failed it. */
export const lostAsk=(status?:number)=>status===undefined||status>=500;
/** For one sign-in being followed: told of each ask, whether it was lost and is to be made again. */
export function askedAgain() {
 let since:number|null=null;
 return (lost:boolean)=>{ if(!lost) { since=null; return false; } since??=Date.now(); return Date.now()-since<lostFor; };
}
/** Cancels a sign-in whose page or press is gone, the request outliving the page. `said`, the line that it was cancelled, is
 * told only once the server answers that it was (#4791): one that connected first, or that the Engine did not cancel, is not. */
export function cancelLeft(sign:{company:string,agent:string,app:string},said?:string) {
 void (async()=>{ try {
  const answer=await fetch('/api/company-apps',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({...sign,action:'cancel'})});
  if(said&&answer.ok&&(await answer.json()).status==='cancelled') toast(said,{icon:'x'});
 } catch { /* No answer says nothing of the sign-in. */ } })();
}
