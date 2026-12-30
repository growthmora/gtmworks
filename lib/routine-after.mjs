import { companyEngine, holdsStarts, seenAgents, sourceKey } from './engine/handle.mjs';
import { checkState, logChange, ownedBy } from './agent-routines.mjs';
import { newReaders } from './agent-seers.mjs';
import { callGate } from './call-gate.mjs';
import { profilesOf, routinePaths } from './engine-read-plans.mjs';
import { isUuid } from './uuid.mjs';

// What a Routine starts after, chosen in its settings (#5426, ADR 0099): other Agents' Routines, its own Agent's among them, whose
// results it is handed once they finished. The choice, its rules and all that comes of it are the Engine's (gtmworks's plugin
// there, after_choice.py). Here is what is about people: only an Administrator chooses, they agree by name to each Member
// who would read an Agent's words they are not shown, and the Activity log keeps who changed it.
const jobId=/^[0-9a-f]{6,64}$/;
/** @type {AfterChoices} */
const unread={agents:[],held:null};
const nameOf=(/** @type {import('./engine.mjs').Routine} */ routine)=>routine.name||routine.prompt.slice(0,80);

/**
 * @typedef {{agent:string,name:string,routines:{id:string,name:string}[]|null}} AgentToChoose `routines` null when they could not be read
 * @typedef {{agent:string|null,id:string,agentName:string,name:string,gone:boolean}} ChosenRoutine `agent` null for an Agent that is no more
 * @typedef {{agents:AgentToChoose[],held:ChosenRoutine[]|null}} AfterChoices `held`: what the Routine starts after now, null when it could not be read
 */
/** What an Administrator may choose from for one Routine, read from the Engine now and kept nowhere; null for anyone else, and when that
 * cannot be told; what could not be read is `held: null`. The Agent's own Routines are among them, without this one. One a webhook alone starts is left out: nothing may start
 * after it. @param {any} db @param {{company:string,agent:unknown,routine:unknown}} request @returns {Promise<AfterChoices|null>} */
export async function readAfterChoices(db,{company,agent,routine}) {
 if(!isUuid(company)||!isUuid(agent)||typeof routine!=='string'||!jobId.test(routine)) return null;
 const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
 if(error||owner!==true) return null;
 const [agents,engine]=await Promise.all([seenAgents(db,company),companyEngine(company)]);
 if(!agents||!engine) return unread;
 const owned=agents.filter(ownedBy);
 await engine.prefetch(routinePaths(profilesOf(owned.map(row=>row.profile))));
 const gate=callGate();
 const read=await Promise.all(owned.map(async row=>({row,listed:await gate(engine.on(row.profile))?.routines.read()??null})));
 const waits=read.find(({row})=>row.agent===agent)?.listed?.routines?.find((/** @type {import('./engine.mjs').Routine} */ one)=>one.id===routine);
 if(!waits) return unread;
 const starts=waits.startsAfter;
 return {agents:read.map(({row,listed})=>({agent:row.agent,name:row.name,routines:listed?.routines?listed.routines
   .filter((/** @type {import('./engine.mjs').Routine} */ one)=>one.schedule.kind!=='event'&&!(row.agent===agent&&one.id===routine))
   .map((/** @type {import('./engine.mjs').Routine} */ one)=>({id:one.id,name:nameOf(one)})):null})),
  held:!starts?[]:starts.state==='unread'?null:starts.sources.map(one=>{
   const row=owned.find(each=>each.profile===one.profile);
   return {agent:row?.agent??null,id:one.id??'',agentName:row?.name??one.agent??'',name:one.name??'',gone:!row||one.state==='gone'};
  })};
}

/** @param {unknown} value @returns {value is {agent:string|null,routine:string}[]} */
const isSources=value=>Array.isArray(value)&&value.length>0&&value.length<=200&&value.every(one=>!!one&&typeof one==='object'&&(one.agent===null||isUuid(one.agent))&&typeof one.routine==='string'&&jobId.test(one.routine));

/**
 * What a Routine starts after, set (`sources`) or taken off (null). `agreed` is the Members the Administrator was shown and agreed to: when
 * those who would newly read a source's words are others, nothing changes and the answer names them (`asks`). A choice that breaks a
 * rule of the plugin's changes nothing and answers which (`ruled`). An Agent is named by its id here, and one that is no more by null
 * with the Routine the choice already holds.
 * @param {any} db @param {{company:string,agent:unknown,routine:unknown,sources:unknown,agreed?:unknown}} request
 * @returns {Promise<{state:'done',logged:boolean}|{state:'asks',readers:import('./agent-seers.mjs').NewReader[]}|{state:'ruled',why:string}|{state:string}>}
 */
export async function setStartsAfter(db,{company,agent,routine,sources,agreed}) {
 if(!isUuid(company)||!isUuid(agent)||typeof routine!=='string'||!jobId.test(routine)||(sources!==null&&!isSources(sources))) return {state:'invalid'};
 const agents=await seenAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine'};
 const listed=await at.routines.read();
 if(listed.state!=='found') return {state:listed.state};
 const found=listed.routines.find((/** @type {import('./engine.mjs').Routine} */ one)=>one.id===routine);
 if(!found) return {state:'missing'};
 const row={c:company,agent,act:sources?'routine_after_set':'routine_after_removed',routine:(found.name||found.prompt).slice(0,200),schedule:null,stored:true};
 const allowed=await db.rpc('check_routine_change',row);
 if(allowed.error) return {state:checkState(allowed.error)};
 const starts=found.startsAfter??null;
 let chosen=null;
 if(sources) {
  // What it holds is not known, so neither is what this change would add.
  if(starts?.state==='unread') return {state:starts.older?'older':'unreachable'};
  const held=starts?.sources??[];
  chosen=sources.map(one=>{
   const its=one.agent===null?null:agents.find(each=>each.agent===one.agent&&ownedBy(each));
   const profile=its?.profile??(one.agent===null?held.find((/** @type {any} */ each)=>each.id===one.routine&&!agents.some(seen=>seen.profile===each.profile))?.profile:undefined);
   return profile?{profile,id:one.routine,agent:its?.agent??null}:null;
  });
  if(chosen.some(one=>!one)) return {state:'ruled',why:'gone'};
  chosen=/** @type {{profile:string,id:string,agent:string|null}[]} */(chosen).filter((one,index,all)=>all.findIndex(each=>sourceKey(each)===sourceKey(one))===index);
  if(holdsStarts(starts,chosen)) return {state:'done',logged:true};
  const had=new Set(held.map(sourceKey));
  const added=new Set(chosen.filter(one=>one.agent&&one.agent!==agent&&!had.has(sourceKey(one))).map(one=>one.agent));
  const readers=added.size?await newReaders(db,{company,agent:target,sources:agents.filter(each=>added.has(each.agent))}).catch(()=>null):[];
  if(!readers) return {state:'failed'};
  if(readers.length&&JSON.stringify(readers)!==JSON.stringify(agreed)) {
   // Whoever is asked to agree is asked about a choice that can be kept.
   const checked=await at.routines.startAfter({id:routine,sources:chosen,check:true});
   return checked.state==='checked'?{state:'asks',readers}:checked;
  }
 } else if(!starts) return {state:'done',logged:true};
 const answer=await at.routines.startAfter({id:routine,sources:chosen});
 if(answer.state!=='done') return answer;
 return {state:'done',logged:await logChange(db,{company,agent,row,routineId:routine})};
}
