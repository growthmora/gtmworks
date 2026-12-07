import { createHash } from 'node:crypto';
import { companyEngine } from './engine/handle.mjs';
import { companyAgents, serviceDb } from './company-engine.mjs';

// Whether an Agent's projects changed, for the sidebar's poll (#1692). A project is the Agent's (#1497): every Member who
// writes to it shares it, so one Member's change must reach the others' sidebars without a reload. The poll never waits on
// the Engine (app/api/sidebar): it asks for a read behind its answer, as the Routines are read (lib/routine-runs.mjs), at
// most once per 15 seconds per Company, one at a time, and only while someone polls; the read is one `projects.list` per
// Engine profile, never `projects.tree`. What is held is a mark of each Agent's projects (their id, name, folder, colour,
// hidden mark, and the active one), in the server's memory alone: the projects are the Engine's (ADR 0033), and the mark
// is no copy of them. The sidebar's own read of the projects (lib/conversation-projects.mjs sidebarProjects) carries the
// same mark of what it read, so the page reads the projects again only when the poll's mark differs from the drawn one.
// A Company that stops polling is dropped once its marks are two minutes old. The map is on the process's global, so a
// server render and a route handler share one answer however Next.js splits them.
const freshFor=15000;
const staleFor=120000;
const keyOf=(/** @type {string} */ company)=>String(company).toLowerCase();
const store=Symbol.for('gtmworks.project-marks');
/** @typedef {{readAt:number,reading?:boolean,agents:Record<string,{mark:string,at:number}>}} Held */
/** @type {Map<string,Held>} */
const held=/** @type {any} */(globalThis)[store]??(/** @type {any} */(globalThis)[store]=new Map());

/**
 * The mark of an Agent's projects as `projects.list` tells them: the same projects give the same mark, and any project
 * made, renamed, recoloured, hidden or shown, set active, moved or deleted gives another.
 * @param {{projects:{id:string,name:string,folder:string,color:string|null,hidden:boolean}[],active:string|null}} read
 * @returns {string}
 */
export function projectsMark({projects,active}) {
 const told=[...projects].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(({id,name,folder,color,hidden})=>[id,name,folder,color,hidden]);
 return createHash('sha256').update(JSON.stringify({projects:told,active})).digest('base64url').slice(0,16);
}

function prune(/** @type {number} */ now) {
 for(const [company,entry] of held) {
  if(entry.reading||now-entry.readAt<staleFor) continue;
  held.delete(company);
 }
}

/**
 * The marks the web server last read for a Company, of the Agents named (the ones the reader sees). Never asks the Engine.
 * @param {string} company @param {string[]} agents @returns {Record<string,string>}
 */
export function heldProjectMarks(company,agents,now=Date.now()) {
 prune(now);
 const found=held.get(keyOf(company));
 /** @type {Record<string,string>} */
 const marks={};
 if(found) for(const agent of agents) { const one=found.agents[agent]; if(one&&now-one.at<staleFor) marks[agent]=one.mark; }
 return marks;
}

/**
 * Reads each Agent's projects of a Company behind the sidebar's poll and holds their marks: one read at a time and one
 * attempt per 15 seconds, whether it answered or failed. A Company whose Conversations do not run on the Engine's socket
 * has no projects to show, and the Engine is asked nothing. A profile the Engine did not answer for keeps its last mark.
 * @param {string} company @param {{db?:any,now?:()=>number}} [options] @returns {Promise<void>}
 */
export async function refreshProjectMarks(company,{db=serviceDb(),now=Date.now}={}) {
 company=keyOf(company);
 const start=now();
 prune(start);
 const found=held.get(company);
 if(found?.reading||(found&&start-found.readAt<freshFor)) return;
 const agents={...(found?.agents??{})};
 held.set(company,{readAt:found?.readAt??0,agents,reading:true});
 try {
  if(!db) return;
  // Only a Company whose Conversations run on the Engine's socket has projects to show; a read of that flag that failed
  // keeps every mark, as any failed read does.
  const {data:flag,error}=await db.from('companies').select('conversation_socket').eq('id',company).maybeSingle();
  if(error) throw new Error(error.message);
  if(flag?.conversation_socket!==true) { for(const agent of Object.keys(agents)) delete agents[agent]; return; }
  const engine=await companyEngine(company);
  if(!engine) return;
  /** @type {Map<string,string[]>} */
  const onProfile=new Map();
  for(const row of await companyAgents(db,company)) onProfile.set(row.profile,[...(onProfile.get(row.profile)??[]),row.agent_id]);
  await Promise.all([...onProfile].map(async([profile,those])=>{
   const read=await engine.on(profile)?.projects.list();
   if(read?.state!=='found') return;
   const mark=projectsMark(read);
   for(const agent of those) agents[agent]={mark,at:now()};
  }));
 } catch {
  // A database or Engine that did not answer keeps every mark the last read held: the sidebar keeps what it draws, and
  // the next attempt is 15 seconds away.
 } finally {
  // The next attempt is 15 seconds after this one began, not after it ended: a slow read does not push the next one later.
  held.set(company,{readAt:start,agents});
 }
}

/** Forgets every held mark, so the next poll asks the Engine (tests). */
export function forgetProjectMarks() { held.clear(); }
