import { appByKey, appKey } from './app-catalogue.mjs';
import { companyEngine, inReadScope } from './engine/handle.mjs';
import { routinePaths } from './engine-read-plans.mjs';

// What failed in a Company's Agents and needs a person, as its Engine says now (#4440): an App that lost its connection, a
// Routine whose last run failed, and a request from an outside system that an Agent took and did not finish. The Engine is
// asked once for all three (gtmworks-plugin/work_faults.py) and nothing of its answer is kept here.
//
// - An App is one fault however many Agents use it: it is down when any of them has lost it, and over when none has and
//   every Agent that could be asked has it.
// - A Routine's failure stands until its next good run, or until it is paused or deleted. A run a person stopped is no
//   failure, and one that is late, or that found nothing new, has none.
// - A request's stands until that request succeeds. It may never be sent again, so an Administrator can also mark it
//   handled, which the database remembers (handle_administrator_alert).
//
// One AI account that stops can break every Routine and request within minutes, and its own alert says so
// (lib/company-account-faults.mjs), so a failure of that account's raises nothing here: one that failed while the account is
// out, or before its last alert ended. An account's failure no account's alert tells of is told as any other.

/** @typedef {import('./company-account-faults.mjs').Faults} Faults */
/** @typedef {{app:Faults|null,routine:Faults|null,request:Faults|null}} WorkFaults */
/** @typedef {import('./engine/work-faults.mjs').ProfileFaults} ProfileFaults */

const root='default';
// The most open requests the plugin is asked after for one Agent (work_faults.py MOST); the newest are asked first.
const mostAsked=1000;
/** @param {string} words */
const short=words=>words.trim().slice(0,200);

/** Whether a failure is one an AI account's alert tells of (`told`), one of its own, or cannot be judged now, for what the
 * accounts are was not read. @param {import('./engine/work-faults.mjs').Why} why @param {any} work @param {Faults|null} accounts */
function whose({cause,providers,at},work,accounts) {
 if(cause!=='account') return 'own';
 const out=new Set([...(accounts?.faults??[]).map(fault=>fault.subject),...work.alerts.flatMap((/** @type {any} */ row)=>row.kind==='ai_account'?[row.subject]:[])]);
 if(providers.some(provider=>out.has(provider)||work.accounts_told?.[provider]&&(at??0)*1000<=Date.parse(work.accounts_told[provider]))) return 'told';
 // Accounts a person switched off, or that are gone from the Engine, raise no alert, so what failed on them is told.
 return !accounts||providers.some(provider=>accounts.unread?.includes(provider))?'unsure':'own';
}

/** The Company's failed work now; a kind is null when its Engine did not say. `accounts` is what stopped its AI accounts,
 * read just before. @param {any} work @param {Faults|null} accounts @returns {Promise<WorkFaults>} */
export async function companyWorkFaults(work,accounts) {
 /** @type {Map<string,any>} */
 const agents=new Map(); for(const agent of work.agents) if(!agents.has(agent.profile)) agents.set(agent.profile,agent);
 const open=(/** @type {string} */ kind)=>work.alerts.flatMap((/** @type {any} */ row)=>row.kind===kind?[/** @type {string} */(row.subject)]:[]);
 const [apps,routines,requests]=[open('app'),open('routine'),open('request')];
 const none=()=>({faults:/** @type {Faults['faults']} */([]),held:/** @type {string[]} */([])});
 if(!agents.size) return {app:none(),routine:none(),request:none()};
 return inReadScope(async()=>{
  const nothing={app:null,routine:null,request:null};
  const at=await companyEngine(work.company_id);
  const main=at?.on(root);
  if(!at||!main) return nothing;
  const mine=(/** @type {string[]} */ subjects,/** @type {any} */ agent)=>subjects.filter(subject=>subject.startsWith(`${agent.id}/`));
  const told=await main.work.faults(Object.fromEntries([...agents].map(([profile,agent])=>[profile,mine(requests,agent).slice(-mostAsked).map(subject=>subject.split('/')[2])])));
  if(!told) return nothing;
  const found={app:none(),routine:none(),request:none()};
  // With the Company's AI off no Agent works, so nothing new is told; what failed before is still failed.
  const add=(/** @type {'app'|'routine'|'request'} */ kind,/** @type {string[]} */ already,/** @type {any} */ fault)=>{ if(work.ai_on||already.includes(fault.subject)) found[kind].faults.push(fault); };
  // A failure of an account's keeps an alert it already has, which ends as any other does.
  const judge=(/** @type {'routine'|'request'} */ kind,/** @type {string[]} */ already,/** @type {any} */ why,/** @type {any} */ fault)=>{
   if(whose(why,work,accounts)==='own') add(kind,already,fault); else found[kind].held.push(fault.subject);
  };

  const states=/** @type {Map<string,string[]>} */(new Map());
  let unread=false;
  for(const profile of agents.keys()) {
   const rows=told[profile]?.apps;
   if(!rows) { unread=true; continue; }
   for(const {app,state} of rows) if(appKey.test(app)) states.set(app,[...states.get(app)??[],state]);
  }
  for(const app of new Set([...states.keys(),...apps])) {
   const of=states.get(app)??[];
   if(of.includes('down')) add('app',apps,{subject:app,reason:'disconnected',names:[appByKey(app)?.name??app]});
   else if(unread||of.includes('unknown')||of.length&&!of.includes('connected')) found.app.held.push(app);
  }

  // The Routines are read only for an Agent the Engine says has a failed one, or one that may be, or that has an alert.
  const read=[...agents].filter(([profile,agent])=>told[profile]?.served&&(told[profile].routines?.length||mine(routines,agent).length)).map(([profile])=>profile);
  if(read.length) await at.prefetch(routinePaths(read));
  await Promise.all([...agents].map(async([profile,agent])=>{
   const own=told[profile];
   const failed=own?.routines;
   if(!failed) { found.routine.held.push(...mine(routines,agent)); return; }
   // An Agent switched off runs no Routine: a person paused them all.
   if(!read.includes(profile)) return;
   const listed=await at.on(profile)?.routines.read({zones:false});
   if(listed?.state!=='found'||!listed.routines) { found.routine.held.push(...mine(routines,agent)); return; }
   for(const routine of listed.routines) {
    // One a person or the Agent paused is no fault; one the Engine paused by itself is, until it is resumed or removed.
    if(routine.state==='paused'&&!routine.stopped) continue;
    const subject=`${agent.id}/${routine.id}`; const gate=routine.look??routine.startsAfter;
    // A run stopped on request failed at nothing, and says nothing of the run before it: an alert it had stays.
    if(routine.lastStatus==='cancelled') { found.routine.held.push(subject); continue; }
    // What it looks at (#4204), or starts after (#5424), was not read, so how its last run went is not known: that ends no alert.
    if(routine.lastStatus!=='failed'&&routine.lastStatus!=='unsent') { if(gate?.state==='unread') found.routine.held.push(subject); continue; }
    // A look that found nothing new, or a fire that stayed asleep, came after the failed run, so the Engine's own word on the job is good and why
    // that run failed is not known: it is an account's when any account's alert covers it. One a person stopped failed at nothing.
    const row=failed.find(row=>row.id===routine.id);
    if(!row) { found.routine.held.push(subject); continue; }
    const why=!row.quiet?row:{stopped:gate?.state==='found'&&gate.ranAs==='cancelled',cause:/** @type {const} */('account'),at:routine.lastRunAt?Date.parse(routine.lastRunAt)/1000:null,
     providers:[...(accounts?.faults??[]).map(fault=>fault.subject),...open('ai_account'),...Object.keys(work.accounts_told??{})]};
    if(why.stopped) found.routine.held.push(subject);
    // The bell says which it was: the Engine paused it, its run finished and the result was not sent, or the run failed.
    else judge('routine',routines,why,{subject,reason:routine.stopped?'stopped':routine.lastStatus==='unsent'?'unsent':'failed',names:[short(routine.name)||routine.id,short(agent.name)]});
   }
  }));

  for(const [profile,agent] of agents) {
   const rows=told[profile]?.requests; const already=mine(requests,agent);
   if(!rows) { found.request.held.push(...already); continue; }
   for(const row of rows) {
    const subject=`${agent.id}/${row.webhook}/${row.id}`;
    if(row.state==='failed') judge('request',requests,row,{subject,reason:'failed',names:[row.webhook,short(agent.name)]});
   }
   // Being made again, or too old for the Engine to tell of: neither says it succeeded.
   found.request.held.push(...already.filter(subject=>rows.find(row=>subject===`${agent.id}/${row.webhook}/${row.id}`)?.state!=='done'));
  }
  return found;
 });
}
