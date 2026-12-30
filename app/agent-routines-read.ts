// An Agent's Routines as its page and its details read them (GET /api/agent-routines, #205). Two parts of one Activity tab
// need them as it is drawn (the list, and the line saying one failed), so a first read still out is shared (#4510). Nothing
// is kept once it has answered, and a read asked again after a change (`again`) is always its own, so it never answers with
// what the Engine held before the change. One never answered is a failed one at its limit, so no part shares it for good (#5031);
// the limit alone ends it, never one part's leaving, since another may still wait for it.
import type { Routine } from '@/lib/engine.mjs';
import { read as readRoute } from '@/lib/together.mjs';
import { withinLimit } from '@/lib/within-limit';

export type RoutinesRead=Routine[]|'missing'|'failed';
const out=new Map<string,Promise<RoutinesRead>>();
export function readRoutinesOf(company:string,agent:string,again=false):Promise<RoutinesRead> {
 const key=`${company}:${agent}`; const held=again?undefined:out.get(key);
 if(held) return held;
 const read=withinLimit(new AbortController().signal,signal=>readRoute(`/api/agent-routines?company=${encodeURIComponent(company)}&agent=${encodeURIComponent(agent)}`,{signal})
  // The body is read whatever the answer, so a refusal's request ends too and the page goes idle.
  .then(async response=>{ const body=await response.json().catch(()=>null); return response.ok&&Array.isArray(body?.routines)?body.routines as Routine[]:response.status===404?'missing' as const:'failed' as const; }))
  .catch(()=>'failed' as const);
 if(!again) { out.set(key,read); void read.then(()=>{ if(out.get(key)===read) out.delete(key); }); }
 return read;
}
