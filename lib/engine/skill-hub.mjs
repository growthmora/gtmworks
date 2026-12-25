import { isOlder } from './older-plugin.mjs';
import { essentialSkill, reviewSkill } from './skills.mjs';
import { manage, query, reachable, refusal, stepState } from './wire.mjs';

// The Engine's skills hub (#1259, docs/engine-probes/skills-hub.md): other people's Skills, found, read and installed by
// the Engine itself, on one profile. gtmworks keeps no list of them: an installed hub Skill is the Engine's, recorded in
// that profile's own hub lock file. Installed on an Agent's profile it is that Agent's; installed on the Company's shared
// space (`cs-<company id>`) it is in the folder every Agent of the Company reads, as a shared Skill is.
//
// The Engine's own hub routes (v0.23.0 hermes_cli/web_routers/skills.py): search, preview (the SKILL.md and its file
// list), scan (the install-time security scan, without installing), install and uninstall. An install, an uninstall and
// an update each start `hermes -p <profile> skills …` in the background and answer an action name; its end is read from
// the Engine's action status route (GET /api/actions/<name>/status). The Engine updates every hub Skill of a profile at
// once and says of none whether it has an update, so gtmworks's plugin does both for one Skill
// (gtmworks-plugin/hub.py: GET /hub-skills, POST /hub-updates). The outcome of every change is read back from the
// profile's own hub record, never taken from the action's exit code alone.
//
// The Engine names one action by its verb and the Skill alone, for every profile, so two changes of one Skill at once on
// two profiles would read each other's status: changes on one Engine are made one after another here.

// A hub identifier as the Engine's sources write them (`official/<category>/<skill>`, `skills-sh/<owner>/<repo>/<skill>`,
// a URL): no space and no control character.
export const hubIdentifier=/^[A-Za-z0-9@][\w@.:/~+-]{0,299}$/;
// A hub Skill's name as the Engine's hub lock file keys it.
export const hubSkillName=/^[a-z0-9][a-z0-9._-]{0,63}$/;
// A profile a hub Skill may be installed on: a Company's main Agent, an Agent, or a Company's shared space.
const hubProfile=/^(co|ag|cs)-[0-9a-f]{32}$/;
const pluginRoute=(connection,path)=>`/api/plugins/gtmworks${path}${query(connection.profile)}`;
// The hub's sources answer within the Engine's own 30 s; the read of the Engine's answer gets a little more.
const hubTime=40000;
// How long a change may run before it is unreachable, and how often its end is read.
const actionTime=180000, actionPoll=500;
const trustLevels=new Set(['builtin','trusted','community']);
const trust=value=>trustLevels.has(value)?value:'community';
const text=(value,most)=>typeof value==='string'?value.slice(0,most):'';
const tags=value=>Array.isArray(value)?value.filter(tag=>typeof tag==='string').slice(0,12).map(tag=>tag.slice(0,40)):[];
/** @param {any} row */
const listing=row=>({name:text(row?.name,64),description:text(row?.description,500),identifier:text(row?.identifier,300),
 source:text(row?.source,40),trust:trust(row?.trust_level),tags:tags(row?.tags)});

/** One hub Skill as a search lists it. @typedef {ReturnType<typeof listing>} HubListing */

// The hub searched from the profile: the Engine's search across its sources, and the Engine's own catalogue (the
// official optional Skills it ships, read from its own disk) matched here too, so they are found when the hub's online
// sources are not reachable. Each identifier once, the Engine's search first.
// The best matches of one search; `more` says the hub may hold others, which more exact words find.
const hubResults=30;
/** @param {any} connection @param {{query:string}} search */
export async function searchHub(connection,{query:asked}) {
 const none=state=>({state,skills:null,more:false});
 const words=typeof asked==='string'?asked.trim().slice(0,100):'';
 if(!hubProfile.test(connection.profile)||!words) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const at=query(connection.profile);
  // Each read stands alone: one that throws (a timeout, a closed connection) leaves the other's answer usable.
  const [found,catalogue]=await Promise.all([
   manage(connection,`/api/skills/hub/search${at}&q=${encodeURIComponent(words)}&limit=${hubResults}`,{timeout:hubTime}).catch(()=>null),
   manage(connection,`/api/skills/hub/official${at}`,{timeout:hubTime}).catch(()=>null)]);
  if(!found?.response.ok&&!catalogue?.response.ok) return none(found?refusal(found.response):catalogue?refusal(catalogue.response):'unreachable');
  const lower=words.toLowerCase();
  const own=catalogue?.response.ok&&Array.isArray(catalogue.result?.skills)?catalogue.result.skills.filter(row=>
   [row?.name,row?.description,...tags(row?.tags)].some(field=>typeof field==='string'&&field.toLowerCase().includes(lower))):[];
  const searched=found?.response.ok&&Array.isArray(found.result?.results)?found.result.results:[];
  const seen=new Set();
  const skills=[...searched,...own].map(listing).filter(row=>row.name&&hubIdentifier.test(row.identifier)&&!seen.has(row.identifier)&&seen.add(row.identifier));
  return {state:'found',skills:skills.slice(0,hubResults),more:skills.length>hubResults||searched.length>=hubResults};
 } catch { return none('unreachable'); }
}

// One hub Skill before any install (#1259): what it says it is and its whole SKILL.md, the files it would bring, and the
// Engine's own install-time scan of it, with the policy the Engine applies at install (allow, ask or block). Absent when
// the hub has no Skill by that identifier.
/** @param {any} connection @param {{identifier:string}} skill */
export async function readHubSkill(connection,{identifier}) {
 const none=state=>({state,skill:null});
 if(!hubProfile.test(connection.profile)||typeof identifier!=='string'||!hubIdentifier.test(identifier)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const at=`${query(connection.profile)}&identifier=${encodeURIComponent(identifier)}`;
  const [preview,scan]=await Promise.all([manage(connection,`/api/skills/hub/preview${at}`,{timeout:hubTime}),manage(connection,`/api/skills/hub/scan${at}`,{timeout:hubTime})]);
  if(preview.response.status===404) return none('absent');
  if(!preview.response.ok||typeof preview.result?.skill_md!=='string') return none(stepState(preview));
  const p=preview.result, s=scan.response.ok?scan.result:null;
  const findings=Array.isArray(s?.findings)?s.findings.slice(0,50).map(found=>({severity:text(found?.severity,20),category:text(found?.category,40),
   file:text(found?.file,200),line:Number.isInteger(found?.line)?found.line:null,description:text(found?.description,300)})):[];
  return {state:'found',skill:{...listing(p),identifier,text:p.skill_md,files:Array.isArray(p.files)?p.files.filter(file=>typeof file==='string').slice(0,200):[],
   scan:s&&['safe','caution','dangerous'].includes(s.verdict)&&['allow','ask','block'].includes(s.policy)?{verdict:s.verdict,policy:s.policy,findings}:null}};
 } catch { return none('unreachable'); }
}

// The profile's hub Skills, as its own hub lock file records them (gtmworks-plugin/hub.py listed): each with whether it
// was changed where it is installed and, when `check`, whether the hub has an update (`update_available`), which reaches
// the hub's sources. Missing when the Engine does not have the profile.
/** @param {any} connection @param {{check?:boolean}} [options] */
export async function readHubInstalled(connection,{check=true}={}) {
 const none=state=>({state,skills:null});
 if(!hubProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`${pluginRoute(connection,'/hub-skills')}&target=${encodeURIComponent(connection.profile)}&check=${check}`,{timeout:check?hubTime:5000});
  if(read.response.status===404&&typeof read.result?.detail==='string'&&read.result.detail.includes('does not exist')) return none('missing');
  if(!read.response.ok||!Array.isArray(read.result?.skills)) return none(stepState(read));
  return {state:'found',skills:read.result.skills.filter(row=>typeof row?.name==='string'&&hubSkillName.test(row.name)).map(row=>({
   name:row.name,identifier:text(row.identifier,300),source:text(row.source,40),trust:trust(row.trust_level),
   update:row.status==='update_available',status:text(row.status,30),edited:row.edited===true}))};
 } catch { return none('unreachable'); }
}

/** Changes on one Engine, one after another (the Engine's action names are not per profile). @type {Map<string,Promise<unknown>>} */
const queues=new Map();
/** @template T @param {any} connection @param {()=>Promise<T>} work @returns {Promise<T>} */
function inTurn(connection,work) {
 const key=String(connection.managementAddress||connection.address);
 const before=queues.get(key)||Promise.resolve();
 const mine=before.then(work,work);
 const tail=mine.then(()=>{},()=>{});
 queues.set(key,tail);
 tail.then(()=>{ if(queues.get(key)===tail) queues.delete(key); });
 return mine;
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// The end of one background action the Engine started: its exit code once it ran out, or null when it did not end in
// time or its status could not be read.
/** @param {any} connection @param {string} action */
async function actionEnd(connection,action) {
 const until=Date.now()+actionTime;
 for(;;) {
  const read=await manage(connection,`/api/actions/${encodeURIComponent(action)}/status?lines=1`).catch(()=>null);
  if(read?.response.ok&&read.result?.running===false&&Number.isInteger(read.result.exit_code)) return read.result.exit_code;
  if(Date.now()>until) return null;
  await sleep(actionPoll);
 }
}
// A change the Engine starts in the background, and its end: the action it answered, or the state of a start it refused.
/** @param {any} connection @param {string} path @param {object} body */
async function started(connection,path,body) {
 const start=await manage(connection,path,{method:'POST',body});
 if(!start.response.ok||start.result?.ok!==true||typeof start.result.name!=='string') return {state:start.response.status===404&&!isOlder(start.response)?'absent':stepState(start),exit:null};
 return {state:'started',exit:await actionEnd(connection,start.result.name)};
}
/** @param {any} connection */
const lockRead=connection=>readHubInstalled(connection,{check:false});

// A hub Skill installed on the profile by the Engine (`hermes skills install <identifier> --yes`): fetched, quarantined,
// scanned and installed where the Engine's policy allows it. Installed once the profile's hub record holds it, with the
// name it was installed under; exists when it held it already (nothing is sent); refused when the Engine ran the install
// and it is not there (the scan blocked it, or the hub could not give it).
/** @param {any} connection @param {{identifier:string}} skill */
export function installHubSkill(connection,{identifier}) {
 if(!hubProfile.test(connection.profile)||typeof identifier!=='string'||!hubIdentifier.test(identifier)) return Promise.resolve({state:'failed',name:null,unsent:true});
 if(!reachable(connection)) return Promise.resolve({state:'unreachable',name:null,unsent:true});
 return inTurn(connection,async()=>{
  try {
   const before=await lockRead(connection);
   if(before.state!=='found') return {state:before.state,name:null,unsent:true};
   const held=before.skills.find(row=>row.identifier===identifier);
   if(held) return {state:'exists',name:held.name,unsent:true};
   const run=await started(connection,`/api/skills/hub/install${query(connection.profile)}`,{identifier});
   if(run.state!=='started') return {state:run.state,name:null};
   const after=await lockRead(connection);
   const now=after.state==='found'?after.skills.find(row=>row.identifier===identifier):undefined;
   if(now) return {state:'installed',name:now.name};
   return {state:after.state!=='found'||run.exit===null?'unreachable':'refused',name:null};
  } catch { return {state:'unreachable',name:null}; }
 });
}

// One hub Skill of the profile updated to the hub's version (gtmworks-plugin/hub.py update): current when the hub has no
// newer one, edited when the Skill was changed where it is installed and the update is not forced (the Engine keeps a
// changed Skill as it is; forced, the update replaces it). Updated once the hub says it is up to date.
/** @param {any} connection @param {{name:string,force?:boolean}} skill */
export function updateHubSkill(connection,{name,force=false}) {
 if(!hubProfile.test(connection.profile)||typeof name!=='string'||!hubSkillName.test(name)||typeof force!=='boolean') return Promise.resolve({state:'failed',unsent:true});
 if(!reachable(connection)) return Promise.resolve({state:'unreachable',unsent:true});
 return inTurn(connection,async()=>{
  try {
   const before=await readHubInstalled(connection);
   if(before.state!=='found') return {state:before.state,unsent:true};
   const held=before.skills.find(row=>row.name===name);
   if(!held) return {state:'absent',unsent:true};
   if(!held.update) return {state:'current',unsent:true};
   if(held.edited&&!force) return {state:'edited',unsent:true};
   const run=await started(connection,pluginRoute(connection,'/hub-updates'),{target:connection.profile,name,force});
   if(run.state!=='started') return {state:run.state};
   const after=await readHubInstalled(connection);
   const now=after.state==='found'?after.skills.find(row=>row.name===name):undefined;
   // Up to date, or an action that ran clean while the hub cannot say now: either way it no longer waits for this update.
   if(now&&(now.status==='up_to_date'||run.exit===0&&!now.update)) return {state:'updated'};
   return {state:after.state!=='found'||run.exit===null?'unreachable':'failed'};
  } catch { return {state:'unreachable'}; }
 });
}

// One hub Skill taken off the profile by the Engine (`hermes skills uninstall <name> --yes`), which removes only a Skill
// its hub record holds. Removed once the record no longer holds it; absent when it held none by that name.
/** @param {any} connection @param {{name:string}} skill */
export function removeHubSkill(connection,{name}) {
 if(!hubProfile.test(connection.profile)||typeof name!=='string'||!hubSkillName.test(name)) return Promise.resolve({state:'failed',unsent:true});
 if(!reachable(connection)) return Promise.resolve({state:'unreachable',unsent:true});
 return inTurn(connection,async()=>{
  try {
   const before=await lockRead(connection);
   if(before.state!=='found') return {state:before.state,unsent:true};
   if(!before.skills.some(row=>row.name===name)) return {state:'absent',unsent:true};
   const run=await started(connection,`/api/skills/hub/uninstall${query(connection.profile)}`,{name});
   if(run.state!=='started') return {state:run.state};
   const after=await lockRead(connection);
   if(after.state==='found'&&!after.skills.some(row=>row.name===name)) return {state:'removed'};
   return {state:after.state!=='found'||run.exit===null?'unreachable':'failed'};
  } catch { return {state:'unreachable'}; }
 });
}

// The Skills the Engine ships, put back on an Agent's profile that lacks the one its reviews need (#5072). The Engine seeds
// them as a step of its own after it made the profile, and a seeding that failed leaves a profile whose every review fails.
// Its install route gives a Skill it ships from its own disk, never the hub (v1.1.0 tools/skills_sync_bundled_ops.py
// bundled_skill_for_install), and only by its bare name or as below: a name the Engine no longer ships then never reaches a
// stranger's Skill. Measured on the pinned Engine (docs/engine-probes/seeded-skills/probe.mjs).
const shipped=name=>`NousResearch/hermes-agent/skills/${name}`;
// Each install is a process of the Engine's.
const installsAtOnce=4;
/** The Skills a profile lists, by name with their provenance. @param {any} connection @param {string} profile @returns {Promise<{state:string,skills:Map<string,string>}>} */
async function skillsListed(connection,profile) {
 const listed=await manage(connection,`/api/skills${query(profile)}`,{timeout:15000});
 if(listed.response.status===404&&!isOlder(listed.response)) return {state:'missing',skills:new Map()};
 if(!listed.response.ok) return {state:refusal(listed.response),skills:new Map()};
 if(!Array.isArray(listed.result)) return {state:'failed',skills:new Map()};
 return {state:'found',skills:new Map(listed.result.filter(row=>typeof row?.name==='string').map(row=>[row.name,row.provenance]))};
}
/** Whether the profile lists the Skill the Engine's reviews need, on or off.
 * @param {any} connection @param {string} profile @returns {Promise<'held'|'lacking'|'missing'|'refused'|'unreachable'|'older'|'failed'>} */
export async function reviewSkillOn(connection,profile) {
 const {state,skills}=await skillsListed(connection,profile);
 return /** @type {any} */(state!=='found'?state:skills.has(reviewSkill)?'held':'lacking');
}
// A profile without even the essential Skill, which the Engine gives a profile that asked for none too, was never seeded: it
// is given every Skill the Engine's own first profile holds of those it ships. Any other lost the one Skill, and what else
// it lacks was taken off it. The essential one and then the review Skill come last, so a pass that stopped is taken up again.
/** @param {any} connection @returns {Promise<{state:'kept'|'restored'|'missing'|'refused'|'unreachable'|'older'|'failed'}>} */
export function restoreBuiltInSkills(connection) {
 if(!/^(co|ag)-[0-9a-f]{32}$/.test(connection.profile)) return Promise.resolve({state:'failed'});
 if(!reachable(connection)) return Promise.resolve({state:'unreachable'});
 return inTurn(connection,async()=>{
  const answered=state=>({state:/** @type {any} */(state)});
  try {
   const held=await skillsListed(connection,connection.profile);
   if(held.state!=='found') return answered(held.state);
   if(held.skills.has(reviewSkill)) return answered('kept');
   let stopped=''; let failed=[];
   const install=async(/** @type {string} */ name)=>{
    const run=await started(connection,`/api/skills/hub/install${query(connection.profile)}`,{identifier:shipped(name)});
    if(run.state!=='started'||run.exit===null) stopped=run.state==='absent'?'missing':run.state==='started'?'unreachable':run.state;
    else if(run.exit!==0) failed.push(name);
   };
   if(!held.skills.has(essentialSkill)) {
    const all=await skillsListed(connection,'default');
    if(all.state!=='found') return answered(all.state);
    const wanted=[...all.skills].filter(([name,from])=>from==='bundled'&&hubSkillName.test(name)&&!held.skills.has(name)&&name!==essentialSkill&&name!==reviewSkill).map(([name])=>name);
    const pass=()=>Promise.all(Array.from({length:installsAtOnce},async()=>{ for(let name;!stopped&&(name=wanted.shift());) await install(name); }));
    await pass();
    // One that failed is asked once more: no later pass takes it up, as it reads like one a person took off.
    wanted.push(...failed); failed=[];
    await pass();
    if(!stopped) await install(essentialSkill);
   }
   if(!stopped) await install(reviewSkill);
   if(failed.length) console.error('Built-in Skills not restored:',connection.profile,failed.join(', '));
   if(stopped) return answered(stopped);
   const now=await reviewSkillOn(connection,connection.profile);
   return answered(now==='held'?'restored':now==='lacking'?'failed':now);
  } catch { return answered('unreachable'); }
 });
}
