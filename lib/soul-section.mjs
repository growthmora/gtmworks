import { companyEngine } from './engine/handle.mjs';
import { ownProfile } from './engine/skills.mjs';
import { inLanes, workerUpkeep } from './upkeep-schedule.mjs';

// The section gtmworks owns in each Agent profile's SOUL.md holds the money rule every Agent keeps (#711, ADR 0020), and
// nothing else since the rule record left (#929): the team's rules a section held are moved out of it as ordinary text
// of the Agent's instructions on the first pass, and never touched again (lib/engine/souls.mjs). The worker keeps the
// section on every profile of every Company on the bundled Engine: each Agent's and each Company's own, read from the
// database as the worker's elevated client (engineProfiles). Each row names its Company, and asks that Company's Engine
// (#380).
// The worker's mark of each profile whose section it kept (#772), by Company and profile, never a copy of the Engine's
// file. A marked profile is not asked of the Engine again until the slow pass for drift (every five minutes), which
// reads every profile once and puts back a section changed outside gtmworks. Kept in the worker's memory: a restart
// checks every profile on its first pass.
const sectionMemory={marks:new Set(),drift:0};
const driftEvery=300000; const writesAtOnce=4;

// The listing reads every Company on purpose: it is the worker's upkeep of every Engine, as the rules' list it replaced was,
// and each row is then served only by its own Company's Engine (companyEngine), never another's.
/** Every profile of every Company that gtmworks keeps on its Engine, each once, by Company. @param {any} db
 * @returns {Promise<{company:string,profile:string}[]>} */
export async function engineProfiles(db) {
 const [agents,companies]=await Promise.all([db.from('hermes_agents').select('company_id,profile'),db.from('company_profiles').select('company_id,profile')]);
 for(const read of [agents,companies]) if(read.error) throw new Error(read.error.message);
 const seen=new Set();
 return [...agents.data||[],...companies.data||[]].flatMap(({company_id:company,profile})=>{
  const key=`${company}:${profile}`;
  if(typeof company!=='string'||typeof profile!=='string'||!ownProfile.test(profile)||seen.has(key)) return [];
  seen.add(key); return [{company,profile}];
 });
}

// Each Company's Engine is reached through its handle; its health in the upkeep is kept by the Engine's address.
/** @param {any} db @param {{memory?:{marks:Set<string>,drift:number},health?:ReturnType<typeof import('./upkeep-schedule.mjs').upkeepSchedule>,now?:()=>number}} [options] */
export async function keepSoulSections(db,{memory=sectionMemory,health=workerUpkeep,now=Date.now}={}) {
 const done={written:0};
 const work=await engineProfiles(db);
 const drift=now()-memory.drift>=driftEvery; if(drift) memory.drift=now();
 const due=work.filter(({company,profile})=>drift||!memory.marks.has(`${company}:${profile}`));
 // A few at once, so one profile that times out never holds the others; an Engine that did not answer is left alone
 // until its wait is over (lib/upkeep-schedule.mjs), and its profiles are tried again then.
 await inLanes(due,writesAtOnce,async({company,profile})=>{
  const at=await companyEngine(company);
  const root=at?.on('default');
  if(!at||!root) return;
  const address=at.address;
  if(!health.ready(address)) return;
  const written=await root.souls.keepSection({profile});
  if(written.state==='written'||written.state==='unchanged') { memory.marks.add(`${company}:${profile}`); health.answered(address); }
  if(written.state==='written') done.written++;
  else if(written.state==='unreachable') health.failed(address);
  else if(written.state!=='unchanged'&&written.state!=='missing') {
   if(written.cause==='errorAnswer') health.failed(address);
   console.error('Agent soul section not written:',profile,written.cause??written.state);
  }
 });
 return done;
}
