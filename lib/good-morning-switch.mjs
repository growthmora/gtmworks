import { companyEngine } from './engine/handle.mjs';
import { openAgentTeamChat } from './team-chat-open.mjs';

// Good morning is a Routine of the main Agent with "send the result to the team chat" on (#1030, spec #1017, ADR 0037).
// Its own machinery is gone; the job itself is the Engine's and stays as it is, on the profile it is on, with its time.
// The first start after the update turns that switch on, once, for each Company's existing Good morning job, so the
// morning message does not go missing: the main Agent's team chat is made if it is missing, the job's own delivery
// setting is set to it (the Routine switch of #1029), and the database records that the Company's switch is done
// (good_morning_switches, one row for each Company there was at the update). A Company with no such job is recorded too.
// A Company recorded is never asked again, so a switch a person turns off afterwards stays off, and a new Company has no
// row: gtmworks makes no job for it.

// The line the release before this one wrote at the head of the job's prompt, and the only way to tell the job apart
// from another Routine named "Good morning". Read here alone, at this one start.
const morningMarker='[gtmworks: good morning]';
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
const page=1000;

// Of several marked jobs (a move the old machinery could not finish), the one that is on, else the first in the
// Engine's order: the one the release before read as the message.
/** @param {{prompt:string,on:boolean}[]} routines */
const morningOf=routines=>{ const all=routines.filter(routine=>typeof routine.prompt==='string'&&routine.prompt.startsWith(morningMarker)); return all.find(each=>each.on)??all[0]??null; };

// One pass over each Company still to switch. A Company whose Engine does not answer yet, whose job cannot be read or
// whose switch the Engine refused stays to switch, and is counted in `pending`, so the worker tries again a little later.
// States counted: `switched` (the switch turned on now), `kept` (it was on already), `none` (no Good morning job).
/** @param {any} db the worker's service client @returns {Promise<{switched:number,kept:number,none:number,pending:number}>} */
export async function switchGoodMornings(db) {
 const done={switched:0,kept:0,none:0,pending:0};
 // PostgREST answers 1,000 rows at most (supabase/config.toml max_rows): the whole list is read a page at a time, in its
 // fixed order, before any Company is recorded, so a page of Companies that cannot be switched yet never hides the ones
 // behind it, and a recorded one never shifts a page.
 const work=[];
 for(let from=0;;from+=page) {
  const {data,error}=await db.rpc('good_morning_switch_work').range(from,from+page-1);
  if(error) throw new Error(error.message);
  work.push(...(data||[]));
  if((data||[]).length<page) break;
 }
 for(const row of work) {
  try {
   const at=ownProfile.test(row.profile)?(await companyEngine(row.company_id))?.on(row.profile):null;
   if(!at) { done.pending++; continue; }
   const listed=await at.routines.read();
   if(listed.state!=='found') { done.pending++; continue; }
   const job=morningOf(listed.routines);
   let outcome=job?(job.toTeamChat?'kept':'switched'):'none';
   if(outcome==='switched') {
    const chat=await openAgentTeamChat(at,{company:row.company_id,name:row.name,speciality:typeof row.speciality==='string'?row.speciality.trim():''});
    const switched=chat.state==='found'?await at.routines.deliver({id:job.id,toTeamChat:true}):chat;
    if(switched.state!=='done') { done.pending++; console.error('Good morning not sent to the team chat:',row.company_id,switched.state); continue; }
   }
   const {error:unrecorded}=await db.rpc('record_good_morning_switch',{c:row.company_id});
   if(unrecorded) { done.pending++; console.error('Good morning switch not recorded:',row.company_id,unrecorded.message); continue; }
   done[outcome]++;
  } catch(failure) { done.pending++; console.error('Good morning switch:',row.company_id,failure?.message||'unknown error'); }
 }
 return done;
}
