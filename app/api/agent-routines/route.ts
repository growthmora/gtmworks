import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeAgentRoutine, readAgentRoutines, readCompanyRoutineWeek, readRoutineLastResult, readRoutineRuns, readRoutineRun } from '@/lib/agent-routines.mjs';
import { setStartsAfter } from '@/lib/routine-after.mjs';
import { openTeamChat } from '@/lib/team-chat';
import { isUuid } from '@/lib/uuid.mjs';

// One change to one Routine (#31): made, rescheduled, paused, resumed, run now or deleted, on the Agent's own Engine
// profile. The request runs as the signed-in person: company_app_agents lists only the Agents they see, and the database
// checks the Role again (check_routine_change: an Owner or a Manager) before the Engine is asked; the change the Engine
// holds is one row of the Company log (log_routine_change). The team chat switch (#1029) is one more change, `deliver`,
// which makes the Agent's team chat first when it is turned on. A body that is not JSON, or not the shape asked for, is the
// caller's (400); anything else that throws is ours (500). Its text and name, its own model and its own Skills (#1258)
// are three more changes, `edit`, `model` and `skills`: a model or a Skill the Agent may not use is refused before the
// Engine is asked, and one the Engine answered without is not kept (409, with the Routine as it holds it). How it runs
// beyond its schedule (#3707) is one more, `options`; that it runs only when something is new in an App
// (#4204) is `look`, what to look at or null; what it starts after (#5426) is `after`, an Administrator's alone, its `sources` or null,
// answered with the Members to agree to first; and a Routine made from one of the Engine's blueprints is `blueprint`.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
function refused(state:string) {
 if(state==='missing') return reply({error:'routineNotFound'},404);
 if(state==='older') return reply({error:'agentsOlder'},409);
 if(state==='invalid') return reply({error:'routineInvalid'},400);
 if(state==='zoneUnknown') return reply({error:'routineZoneUnknown'},400);
 if(state==='notAllowed') return reply({error:'routineNotAllowed'},403);
 if(state==='busy') return reply({error:'routineBusy'},409);
 if(state==='refused') return reply({error:'routineRefused'},400);
 if(state==='modelNotOffered') return reply({error:'routineModelNotOffered'},400);
 if(state==='skillUnknown') return reply({error:'routineSkillUnknown'},400);
 if(state==='toolsetUnknown') return reply({error:'routineToolsetUnknown'},400);
 if(state==='targetUnknown') return reply({error:'routineTargetUnknown'},400);
 // An App the Agent does not have, a job with a script of its own, and an App that did not answer (#4204): nothing changed.
 if(state==='noApp') return reply({error:'routineLookNoApp'},409);
 if(state==='ownScript') return reply({error:'routineLookOwnScript'},409);
 // A page watched beside the look, and a value Odoo cannot compare the field with.
 if(state==='watchesPage') return reply({error:'routineLookWatchesPage'},409);
 // One that starts after other Agents' Routines (#5424): beside a page or a look, and at more than one time a day.
 if(state==='startsAfter') return reply({error:'routineStartsAfterOnly'},409);
 if(state==='startsAfterDaily') return reply({error:'routineStartsAfterDaily'},409);
 if(state==='badValue') return reply({error:'routineLookBadValue'},400);
 if(state==='unread') return reply({error:'routineLookUnread'},502);
 return reply({error:'routineFailed'},state==='unreachable'||state==='noEngine'?503:502);
}
// One Agent's Routines for its details (#205): any Member reads them for an Agent they are shown. With `routine`, that
// Routine's last result (#1029), read from the Engine now and kept nowhere; with `run` and the `routine` it names, one of
// its runs, by its session (#1825), its page's read while it runs.
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company'); const agent=request.nextUrl.searchParams.get('agent');
  // What every Agent's Routines the reader sees did in the last seven days (#3402), for Numbers' week: no Agent named.
  const week=request.nextUrl.searchParams.get('week')==='7';
  if(!isUuid(company)||(!week&&!isUuid(agent))) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/route.ts','GET',company,user.id)) return reply({error:'routineNotAllowed'},403);
  if(week) {
   const read=await readCompanyRoutineWeek(db,{company,since:Math.floor(Date.now()/1000)-7*86400});
   return read.state==='found'?reply({agents:read.agents,partial:read.partial,...(read.older?{older:true}:{})}):refused(read.state);
  }
  // One run of one of the Agent's Routines, by its session and the job it names (#1825): its page reads it again while
  // it runs. Asked before `routine` alone, which is the last result: a run's read carries both.
  const run=request.nextUrl.searchParams.get('run');
  if(run!==null) {
   const read=await readRoutineRun(db,{company,agent,session:run,routine:request.nextUrl.searchParams.get('routine')});
   return read.state==='found'?reply({run:read.run}):refused(read.state);
  }
  const routine=request.nextUrl.searchParams.get('routine');
  if(routine!==null) {
   // A Routine's earlier runs (#3996), asked with `runs=1`, and with `before` those that started before it.
   if(request.nextUrl.searchParams.get('runs')==='1') {
    const asked=request.nextUrl.searchParams.get('before'), before=asked===null?null:Number(asked);
    if(before!==null&&!(Number.isFinite(before)&&before>0)) return reply({error:'routineInvalid'},400);
    const runs=await readRoutineRuns(db,{company,agent,routine,before});
    return runs.state==='found'?reply({runs:runs.runs,next:runs.next}):refused(runs.state);
   }
   const last=await readRoutineLastResult(db,{company,agent,routine});
   return last.state==='found'?reply({result:last.result}):refused(last.state);
  }
  const read=await readAgentRoutines(db,{company,agent});
  return read.state==='found'?reply({routines:read.routines}):refused(read.state);
 } catch { return reply({error:'routineFailed'},500); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'routineNotAllowed'},403);
  const raw=await request.text(); if(raw.length>20000) return reply({error:'routineInvalid'},400);
  let body:Record<string,unknown>|null=null;
  try { const parsed=JSON.parse(raw); body=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null; } catch { body=null; }
  if(!body||typeof body.company!=='string') return reply({error:'routineInvalid'},400);
  if(!isUuid(body.company)) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/route.ts','POST',body.company,user.id)) return reply({error:'routineNotAllowed'},403);
  const company=body.company; const agent=body.agent;
  if(body.action==='after') {
   const set=await setStartsAfter(db,{company,agent,routine:body.routine,sources:body.sources,agreed:body.agreed});
   if('readers' in set) return reply({error:'routineAfterAsks',readers:set.readers},409);
   if('why' in set) return reply({error:`routineAfterRule.${set.why}`},409);
   return 'logged' in set?reply({logged:set.logged}):refused(set.state);
  }
  const changed=await changeAgentRoutine(db,{company,agent,action:body.action,routine:body.routine,name:body.name,prompt:body.prompt,was:body.was,schedule:body.schedule,timezone:body.timezone,
   toTeamChat:body.toTeamChat,model:body.model,skills:body.skills,options:body.options,look:body.look,blueprint:body.blueprint,values:body.values,openTeamChat:()=>typeof agent==='string'?openTeamChat(db,{company,agent}):Promise.resolve('missing')});
  if(changed.state==='notKept') return reply({error:'routineNotKept',routine:changed.routine},409);
  if(changed.state==='textChanged') return reply({error:'routineTextChanged',routine:changed.routine},409);
  // A blueprint's slot the Engine refused, in its own words (#3707), so the form can say which.
  if(changed.state==='refused'&&'reason' in changed&&typeof changed.reason==='string') return reply({error:'routineRefused',reason:changed.reason},400);
  return changed.state==='done'?reply({routine:changed.routine,logged:changed.logged,...(changed.zoneUnset?{zoneUnset:true}:{})}):refused(changed.state);
 } catch { return reply({error:'routineFailed'},500); }
}
