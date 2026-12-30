import { agentName, manage, query, reachable, refusal, stepState } from './wire.mjs';

// A Company's shared space (ADR 0016), `cs-<company id>`: a profile made with no bundled Skills and never given a Run
// API key, so the Engine refuses every Run on it (v0.23.0 gateway/platforms/api_server.py 1413-1434). Its own Skills
// folder, as the Engine lists the profile's home, is the folder every Agent profile of the Company reads. A space
// already there under the reserved name is the same space.
export const spaceName=/^cs-[0-9a-f]{32}$/;
/** @param {any} connection @param {{name:string}} space */
export async function provideSharedSpace(connection,{name}) {
 const none=state=>({state,folder:null});
 if(!spaceName.test(name)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const made=await manage(connection,'/api/profiles',{method:'POST',body:{name,no_skills:true}});
  const exists=made.response.status===400&&typeof made.result?.detail==='string'&&made.result.detail.includes('already exists');
  if(!exists&&(!made.response.ok||made.result?.ok!==true||made.result.name!==name)) return none(stepState(made));
  const listed=await manage(connection,'/api/profiles');
  if(!listed.response.ok) return none(stepState(listed));
  const home=Array.isArray(listed.result?.profiles)?listed.result.profiles.find(found=>found?.name===name)?.path:undefined;
  if(typeof home!=='string'||!home.startsWith('/')||!home.endsWith(`/${name}`)) return none('failed');
  return {state:'provided',folder:`${home}/skills`};
 } catch { return none('unreachable'); }
}
// The space's Skill as the Engine keeps it: found with its text, absent when the space has none by that name, missing
// when the Engine no longer has the space.
/** @param {any} connection @param {{space:string,name:string}} skill */
export async function readSharedSkill(connection,{space,name}) {
 if(!spaceName.test(space)||!agentName.test(name)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const read=await manage(connection,`/api/skills/content${query(space)}&name=${encodeURIComponent(name)}`);
  if(read.response.ok&&typeof read.result?.content==='string') return {state:'found',content:read.result.content};
  if(read.response.status===404) return {state:typeof read.result?.detail==='string'&&read.result.detail.includes('does not exist')?'missing':'absent'};
  return {state:stepState(read)};
 } catch { return {state:'unreachable'}; }
}
// One of a profile's own Skills' text (#181), as the Engine serves that profile's SKILL.md (v0.23.0
// hermes_cli/web_routers/skills.py 436-455): found with its text, absent when the profile has none by that name, and
// refused, unreachable or failed as every read is. Only a Company's or an Agent's own profile is asked.
/** @param {any} connection @param {{name:string}} skill */
export async function readOwnSkill(connection,{name}) {
 if(!ownProfile.test(connection.profile)||!agentName.test(name)) return {state:'failed',content:null};
 if(!reachable(connection)) return {state:'unreachable',content:null};
 try {
  const read=await manage(connection,`/api/skills/content${query(connection.profile)}&name=${encodeURIComponent(name)}`);
  if(read.response.ok&&typeof read.result?.content==='string') return {state:'found',content:read.result.content};
  if(read.response.status===404) return {state:'absent',content:null};
  return {state:stepState(read),content:null};
 } catch { return {state:'unreachable',content:null}; }
}
// The Engine's own sentence when it refuses a SKILL.md over its size (#1925: v0.23.0 tools/skill_manager_tool.py
// MAX_SKILL_CONTENT_CHARS, _validate_content_size, through hermes_cli/web_routers/skills.py update_skill_content):
// "SKILL.md content is N characters (limit: 100,000). Consider splitting into a smaller SKILL.md with supporting files
// in references/ or templates." This path keeps no copy of the limit, only the shape of the sentence, so the screen can
// say why the write was refused.
const overSize=/^SKILL\.md content is [\d,]+ characters \(limit: [\d,]+\)/;
// The space's Skill, written through the space's own profile (v0.23.0 hermes_cli/web_routers/skills.py 436-483): made
// when the space has none, else rewritten whole, then read back. The same text is never written again. A space the
// Engine no longer has is missing.
// With onlyNew, a Skill the space already has is left as it is (unchanged). With update, a Skill the space already has
// takes the text update makes of the content read just before the write, so a save that landed since the caller read the
// Skill is in it, never an older body (#2060).
// shortcut: the Engine has no compare-and-swap, so a save landing between that read and the write is still unseen; upgrade
// when its skill route takes a version.
/** @param {any} connection @param {{space:string,name:string,content:string,onlyNew?:boolean,update?:(content:string)=>string}} skill */
export async function writeSharedSkill(connection,{space,name,content,onlyNew=false,update=null}) {
 if(!spaceName.test(space)||!agentName.test(name)||typeof content!=='string'||(update!==null&&typeof update!=='function')) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const read=()=>manage(connection,`/api/skills/content${query(space)}&name=${encodeURIComponent(name)}`);
 try {
  const before=await read();
  if(before.response.ok&&onlyNew) return {state:'unchanged'};
  if(before.response.status===404&&typeof before.result?.detail==='string'&&before.result.detail.includes('does not exist')) return {state:'missing'};
  if(!before.response.ok&&before.response.status!==404) return {state:stepState(before)};
  const held=before.response.ok&&typeof before.result?.content==='string'?before.result.content:null;
  const text=update&&held!==null?update(held):content;
  if(held!==null&&held===text) return {state:'unchanged'};
  const written=before.response.ok?await manage(connection,`/api/skills/content${query(space)}`,{method:'PUT',body:{name,content:text}})
   :await manage(connection,`/api/skills${query(space)}`,{method:'POST',body:{name,content:text}});
  const detail=written.response.status===400&&typeof written.result?.detail==='string'?written.result.detail:null;
  // #1925: a text the Engine refuses for its size is its own state, not a failure that gives no reason.
  if(detail&&overSize.test(detail)) return {state:'tooLong'};
  // Another worker made it first: the read-back decides.
  const raced=detail?.includes('already exists')===true;
  if(!raced&&(!written.response.ok||written.result?.success!==true)) return {state:stepState(written)};
  const after=await read();
  return {state:after.response.ok&&after.result?.content===text?'written':'failed'};
 } catch { return {state:'unreachable'}; }
}
// How far a profile's Skill locks got (#2983), as the Engine itself keeps them in the profile's own lock record
// (skills/.usage.json), read through gtmworks's plugin (gtmworks-plugin/skill_locks.py): for each Skill whose record says,
// whether it is locked. A Skill left out was never locked there; one recorded unlocked had its lock taken off, by a person
// in the Engine's dashboard (ADR 0040). The Engine's own Skills list says only locked or not. A Company's or an Agent's
// profile, or a Company's shared space, is asked; one the Engine does not have is missing.
const lockTarget=/^(co|ag|cs)-[0-9a-f]{32}$/;
// The names gtmworks reserves for its locked shared Skills, held equal to lib/shared-skills.mjs sharedSkillNames and
// gtmworks-plugin/reserved.py RESERVED by tests/plugin-reserved-skills.test.mjs.
export const reservedSkillNames=['company-knowledge','business-lines','task-drafts'];
/** @param {any} connection @param {{target:string}} asked
 *  @returns {Promise<{state:'found',locks:Record<string,boolean>}|{state:string,locks:null}>} */
export async function readSkillLocks(connection,{target}) {
 const none=state=>({state,locks:null});
 if(!lockTarget.test(target)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/plugins/gtmworks/skill-locks${query(connection.profile)}&target=${encodeURIComponent(target)}`);
  if(read.response.status===404&&typeof read.result?.detail==='string'&&read.result.detail.includes('does not exist')) return none('missing');
  const locks=read.result?.locks;
  if(!read.response.ok||!locks||typeof locks!=='object'||Array.isArray(locks)) return none(stepState(read));
  return {state:'found',locks:Object.fromEntries(Object.entries(locks).filter(([,locked])=>typeof locked==='boolean'))};
 } catch { return none('unreachable'); }
}
// #2983: a locked shared Skill the space holds is locked there unless its lock was ever recorded: one whose lock stopped
// part way (written to the space, its lock refused) is finished by a later start, and one a person unlocked in the Engine's
// dashboard stays unlocked. Locked when it is locked now, unchanged when the space's record already says locked or
// unlocked, missing when the Engine has no space or no such Skill there.
/** @param {any} connection @param {{space:string,skill:string}} skill */
export async function finishSpaceLock(connection,{space,skill}) {
 if(!spaceName.test(space)||!agentName.test(skill)) return {state:'failed'};
 const record=await readSkillLocks(connection,{target:space});
 if(record.state!=='found') return {state:record.state};
 if(skill in record.locks) return {state:'unchanged'};
 return lockSharedSkill(connection,{space,skill});
}
// #2983 (vault decision 0192): each of a profile's own Skills that holds one of the names gtmworks reserves for its shared Skills
// (lib/shared-skills.mjs sharedSkillNames) renamed to <name>-own, through gtmworks's plugin (gtmworks-plugin/reserved.py):
// its text kept, nothing written over, its lock taken off, so the shared Skill loads for that profile. Answers the Skills
// renamed, none when the profile holds none, and the reserved names a Skill of which the plugin could not move (it put that
// Skill back as it was, so the next start tries it again). For a Company's shared space the caller names only a Skill gtmworks did not
// write. A profile the Engine does not have is missing.
/** @param {any} connection @param {{target:string,names:string[]}} asked
 *  @returns {Promise<{state:'freed',renamed:{from:string,to:string}[],unfinished:string[]}|{state:string,renamed:null}>} */
export async function freeReservedNames(connection,{target,names}) {
 const none=state=>({state,renamed:null});
 if(!lockTarget.test(target)||!Array.isArray(names)||!names.length||!names.every(name=>agentName.test(name))) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const freed=await manage(connection,`/api/plugins/gtmworks/reserved-skills${query(connection.profile)}`,{method:'POST',body:{target,names}});
  if(freed.response.status===404&&typeof freed.result?.detail==='string'&&freed.result.detail.includes('does not exist')) return none('missing');
  const renamed=freed.result?.renamed, unfinished=freed.result?.unfinished;
  if(!freed.response.ok||freed.result?.ok!==true||!Array.isArray(renamed)||!Array.isArray(unfinished)) return none(stepState(freed));
  return {state:'freed',renamed:renamed.filter(row=>names.includes(row?.from)&&agentName.test(row?.to)).map(row=>({from:row.from,to:row.to})),unfinished:names.filter(name=>unfinished.includes(name))};
 } catch { return none('unreachable'); }
}
// #3126: the renames a profile's own record in the Engine keeps (gtmworks-plugin/reserved.py), read only: those done and
// not yet logged, and the reserved names of those an earlier start stopped part way. A Company's shared space is renamed
// only for a Skill gtmworks did not write, so the worker reads here a rename an earlier start made and did not log.
/** @param {any} connection @param {{target:string}} asked
 *  @returns {Promise<{state:'kept',renamed:{from:string,to:string}[],unfinished:string[]}|{state:string,renamed:null}>} */
export async function keptReservedNames(connection,{target}) {
 const none=state=>({state,renamed:null});
 if(!lockTarget.test(target)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const kept=await manage(connection,`/api/plugins/gtmworks/reserved-skills${query(connection.profile)}&target=${encodeURIComponent(target)}`);
  if(kept.response.status===404&&typeof kept.result?.detail==='string'&&kept.result.detail.includes('does not exist')) return none('missing');
  const renamed=kept.result?.renamed, unfinished=kept.result?.unfinished;
  if(!kept.response.ok||kept.result?.ok!==true||!Array.isArray(renamed)||!Array.isArray(unfinished)) return none(stepState(kept));
  return {state:'kept',renamed:renamed.filter(row=>reservedSkillNames.includes(row?.from)&&agentName.test(row?.to)).map(row=>({from:row.from,to:row.to})),unfinished:unfinished.filter(name=>reservedSkillNames.includes(name))};
 } catch { return none('unreachable'); }
}
// #3126: the renames whose Activity log line the worker wrote, taken off the profile's record in the Engine, so no later
// start answers them again. Until then each is answered at every start, so a lost answer still gets its one line.
/** @param {any} connection @param {{target:string,renamed:{from:string,to:string}[]}} logged
 *  @returns {Promise<{state:'logged'|'missing'|'refused'|'unreachable'|'failed'}>} */
export async function logReservedNames(connection,{target,renamed}) {
 if(!lockTarget.test(target)||!Array.isArray(renamed)||!renamed.length||!renamed.every(row=>reservedSkillNames.includes(row?.from)&&agentName.test(row?.to))) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  // The plugin takes at most loggedAtOnce renames a call; each part it takes is off the record, so a part that fails
  // leaves only its own renames to a later start.
  for(let at=0;at<renamed.length;at+=loggedAtOnce) {
   const part=renamed.slice(at,at+loggedAtOnce).map(({from,to})=>({from,to}));
   const logged=await manage(connection,`/api/plugins/gtmworks/reserved-skills/logged${query(connection.profile)}`,{method:'POST',body:{target,renamed:part}});
   if(logged.response.status===404&&typeof logged.result?.detail==='string'&&logged.result.detail.includes('does not exist')) return {state:'missing'};
   if(!logged.response.ok||logged.result?.ok!==true) return {state:stepState(logged)};
  }
  return {state:'logged'};
 } catch { return {state:'unreachable'}; }
}
// The most renames the plugin's /reserved-skills/logged takes in one call (dashboard/plugin_api.py Logged).
const loggedAtOnce=64;
// The Engine's own lock on the space's Skill (#1027): the shared space holds the Company knowledge Skill, and a Turn
// started on the space (the Engine's message tool may deliver to it) would carry the Engine's skill_manage, which refuses
// every change to a locked Skill (tools/skill_manager_guards.py _locked_guard). The lock is the same sidecar lock each
// Agent's profile holds from when it was made (provideProfile, #1057), joined by the Engine's own lock route; it is
// placed on the space where the Skill lives. A space the Engine does not have, or a Skill it does not list, is missing.
/** @param {any} connection @param {{space:string,skill:string}} skill */
export async function lockSharedSkill(connection,{space,skill}) {
 if(!spaceName.test(space)||!agentName.test(skill)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const locked=await manage(connection,`/api/skills/lock${query(space)}`,{method:'PUT',body:{name:skill,locked:true}});
  if(locked.response.status===404) return {state:'missing'};
  if(!locked.response.ok||locked.result?.ok!==true||locked.result.locked!==true) return {state:stepState(locked)};
  return {state:'locked'};
 } catch { return {state:'unreachable'}; }
}

// A Company's shared space made with its locked Skills (#1057, spec #1054; #1155): the space, each Skill empty when the
// space does not hold it (its text is written only by the people, or the screen, that edit it, but for gtmworks's head,
// lib/shared-skills.mjs #2060), and each locked on the space, so a Turn started there cannot rewrite it. Made once, with
// the Company's own profile, by the code that makes that profile, and once more by the first start after an update that
// adds a Skill (lib/profile-cleanup.mjs): a space already there under the reserved name is the same space, and a Skill it
// holds keeps its text. A Skill is read back only by the first start after a head gtmworks changed (#2060).
/** @param {any} connection @param {{name:string,skills:{name:string,content:string}[]}} space */
export async function provideCompanySpace(connection,{name,skills}) {
 const none=state=>({state,folder:null});
 if(!Array.isArray(skills)||!skills.length||skills.some(skill=>!agentName.test(skill?.name)||typeof skill.content!=='string')) return none('failed');
 const made=await provideSharedSpace(connection,{name});
 if(made.state!=='provided') return none(made.state);
 for(const skill of skills) {
  const written=await writeSharedSkill(connection,{space:name,name:skill.name,content:skill.content,onlyNew:true});
  if(written.state!=='written'&&written.state!=='unchanged') return none(['missing','tooLong'].includes(written.state)?'failed':written.state);
  const locked=await lockSharedSkill(connection,{space:name,skill:skill.name});
  if(locked.state!=='locked') return none(locked.state==='missing'?'failed':locked.state);
 }
 return {state:'provided',folder:made.folder};
}
// #1074: a profile the previous release made but had not yet pointed at the Company's shared Skills folder, shared once
// by the first start after the update (lib/profile-shares.mjs): the line that reads the folder is added beside the
// folders the profile already reads (a write deep-merges, so only `skills.external_dirs` is stated), and the profile's
// own lock on each of the Company's locked shared Skills is placed (#1155), as provideProfile writes both for a profile
// made now. A profile that already reads the folder is not written again. A profile the Engine does not have is
// missing; a Skill the profile cannot list to lock is failed.
/** @param {any} connection @param {{profile:string,folder:string,skills:string[]}} sharing */
export async function shareCompanyFolder(connection,{profile,folder,skills}) {
 if(!ownProfile.test(profile)||typeof folder!=='string'||!folder.startsWith('/')||!Array.isArray(skills)||!skills.length||!skills.every(skill=>agentName.test(skill))) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const at=query(profile);
 try {
  const saved=await manage(connection,`/api/config${at}&include_defaults=false`);
  if(saved.response.status===404) return {state:'missing'};
  if(!saved.response.ok||!saved.result||typeof saved.result!=='object') return {state:stepState(saved)};
  const read=saved.result.skills?.external_dirs;
  const folders=Array.isArray(read)?read.filter(one=>typeof one==='string'):[];
  if(!folders.includes(folder)) {
   const written=await manage(connection,`/api/config${at}`,{method:'PUT',body:{config:{skills:{external_dirs:[...folders,folder]}}}});
   if(!written.response.ok||written.result?.ok!==true) return {state:stepState(written)};
  }
  for(const skill of skills) {
   const locked=await manage(connection,`/api/skills/lock${at}`,{method:'PUT',body:{name:skill,locked:true}});
   if(locked.response.status===404) return {state:'failed'};
   if(!locked.response.ok||locked.result?.ok!==true||locked.result.locked!==true) return {state:stepState(locked)};
  }
  return {state:'shared'};
 } catch { return {state:'unreachable'}; }
}
// #1155: a locked shared Skill a profile made before it joined the space is locked on that profile, as a profile made
// since holds it from when it was made (lib/engine/agents.mjs provideProfile): the profile's own lock, read back, so its
// Agent's skill_manage refuses to change what every Agent reads (docs/engine-probes/locked-skills.md). A profile that holds
// it locked already is unchanged. A profile whose own lock record says it was unlocked (a person took the lock off in the
// Engine's dashboard, ADR 0040) is left unlocked: kept (#2983). One whose record never held its lock (a lock that failed
// at an earlier start) is locked now, so a later start finishes what an earlier one began. A profile that does not list
// it as the shared folder's (one whose shared-folder line an Administrator removed, or one holding a Skill of its own by
// that name) is left as it is: absent. A profile the Engine does not have is missing.
/** @param {any} connection @param {{profile:string,skill:string}} sharing */
export async function holdSharedSkill(connection,{profile,skill}) {
 if(!ownProfile.test(profile)||!agentName.test(skill)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const at=query(profile);
 try {
  const listed=await manage(connection,`/api/skills${at}`);
  if(listed.response.status===404) return {state:'missing'};
  if(!listed.response.ok||!Array.isArray(listed.result)) return {state:stepState(listed)};
  const found=listed.result.find(row=>row?.name===skill);
  if(!found||found.provenance!=='external') return {state:'absent'};
  if(found.locked===true) return {state:'unchanged'};
  const record=await readSkillLocks(connection,{target:profile});
  if(record.state!=='found') return {state:record.state};
  if(record.locks[skill]===false) return {state:'kept'};
  const locked=await manage(connection,`/api/skills/lock${at}`,{method:'PUT',body:{name:skill,locked:true}});
  return {state:locked.response.ok&&locked.result?.ok===true&&locked.result.locked===true?'locked':stepState(locked)};
 } catch { return {state:'unreachable'}; }
}
// #929: a shared Skill gtmworks no longer keeps (the team's lessons) is let go on a profile that holds it locked: the lock
// is taken off and read back, so the Agent's own skill_manage, and a person through it, may change or remove it like any
// other shared Skill. Its text, and whether the profile loads it, stay as they are. A profile that does not list it, or
// holds it unlocked, is unchanged; a profile the Engine does not have is missing.
/** @param {any} connection @param {{profile:string,skill:string}} sharing */
export async function releaseSharedSkill(connection,{profile,skill}) {
 if(!ownProfile.test(profile)||!agentName.test(skill)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const at=query(profile);
 try {
  const listed=await manage(connection,`/api/skills${at}`);
  if(listed.response.status===404) return {state:'missing'};
  if(!listed.response.ok||!Array.isArray(listed.result)) return {state:stepState(listed)};
  const found=listed.result.find(row=>row?.name===skill);
  if(!found||found.locked!==true) return {state:'unchanged'};
  const freed=await manage(connection,`/api/skills/lock${at}`,{method:'PUT',body:{name:skill,locked:false}});
  return {state:freed.response.ok&&freed.result?.ok===true&&freed.result.locked===false?'released':stepState(freed)};
 } catch { return {state:'unreachable'}; }
}

// An Agent's skills are its profile's own (#343, ADR 0011): listed as the Engine lists them, in its order, each with what
// the Engine says of it (v0.23.0 hermes_cli/web_routers/skills.py). The shared folder's skills are marked shared and
// kept off every page's own list (#180). The Engine's essential skill (#180: agent/skill_utils.py ESSENTIAL_SKILLS) is
// always on and carries the Engine's name, which no page may show, so it is left out here. Only a Company's or an
// Agent's profile is read.
export const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
export const essentialSkill='hermes-agent';
// The Skill the Engine loads into every Agent it starts to review a Card (hermes_cli/kanban_db_dispatch.py): on a profile
// where it is off, that worker dies before its model is asked (gateway/session_kanban.py _run_task_turns,
// `kanban_skills_unavailable`), so no work handed in is ever reviewed (#5018). It is read as `needed` and never switched off.
export const reviewSkill='sdlc-review';
/** @param {any} connection */
export async function readSkills(connection) {
 const none=state=>({state,skills:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const listed=await manage(connection,`/api/skills${query(connection.profile)}`);
  if(!listed.response.ok) return none(refusal(listed.response));
  if(!Array.isArray(listed.result)) return none('failed');
  return {state:'found',skills:listed.result.filter(row=>typeof row?.name==='string'&&row.name!==essentialSkill).map(row=>({
   name:row.name,description:typeof row.description==='string'?row.description:'',category:typeof row.category==='string'?row.category:null,
   locked:row.locked===true,provenance:typeof row.provenance==='string'?row.provenance:'agent',shared:row.provenance==='external',enabled:row.enabled!==false,...row.name===reviewSkill?{needed:/** @type {const} */(true)}:{}}))};
 } catch { return none('unreachable'); }
}

const learningCreators=new Set(['agent','learn']);
// What the Engine says an Agent learned on its own (#180): the skill nodes of its learning graph whose `createdBy` is
// "agent" (written by the background review) or "learn" (written while it worked: a Turn, a board worker, a Routine), as
// the Engine's own learning signal counts both (v0.23.0 web_routers/status.py 746, agent/learning_graph.py 218-245
// `_has_learning_signal`, tools/skill_usage.py `record_created`, #2537). A Skill a person wrote or installed carries
// neither value. It is the Engine's own claim, not proof. Names only: the page draws the mark, no version.
/** @param {any} connection */
export async function readLearningGraph(connection) {
 const none=state=>({state,learned:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const graph=await manage(connection,`/api/learning/graph${query(connection.profile)}`);
  if(!graph.response.ok) return none(refusal(graph.response));
  if(!Array.isArray(graph.result?.nodes)) return none('failed');
  return {state:'found',learned:graph.result.nodes.filter(node=>node?.kind==='skill'&&learningCreators.has(node.createdBy)&&typeof node.id==='string').map(node=>node.id)};
 } catch { return none('unreachable'); }
}
// What an Agent learned, and when (#3707, the Learning tab; docs/engine-probes/memory-learning.md M4): every node of its
// learning graph as one step, newest first. A Skill's time is its last use or its file's (agent/learning_graph.py 118),
// a note's its file's time plus its place (line 180), in epoch seconds; a step with no time comes last, in the graph's
// order. `by` is who the Engine says made a Skill: "agent" (its background review), "learn" (while it worked or taught by
// /learn), "user" or null. A note is `note` (MEMORY.md) or `person` (USER.md). The Engine's own words, kept nowhere.
const learningMakers=new Set(['agent','learn','user']);
const journeyLabel=value=>typeof value==='string'?value.slice(0,200):'';
/** @param {any} connection @returns {Promise<import('../engine.mjs').LearningJourney>} */
export async function readLearningJourney(connection) {
 const none=state=>({state,steps:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const graph=await manage(connection,`/api/learning/graph${query(connection.profile)}`);
  if(!graph.response.ok) return none(refusal(graph.response));
  if(!Array.isArray(graph.result?.nodes)) return none('failed');
  const steps=graph.result.nodes.filter(node=>typeof node?.id==='string'&&(node.kind==='skill'||node.kind==='memory')).map(node=>({
   id:node.id,kind:node.kind==='skill'?'skill':node.memorySource==='profile'?'person':'note',label:journeyLabel(node.label),
   at:typeof node.timestamp==='number'&&Number.isFinite(node.timestamp)&&node.timestamp>0?Math.round(node.timestamp*1000):null,
   by:node.kind==='skill'&&learningMakers.has(node.createdBy)?node.createdBy:null,pinned:node.pinned===true,
   used:typeof node.useCount==='number'&&Number.isFinite(node.useCount)?node.useCount:0}));
  const order=steps.map((step,index)=>({step,index})).sort((a,b)=>(b.step.at??-Infinity)-(a.step.at??-Infinity)||a.index-b.index);
  return {state:'found',steps:order.map(({step})=>step)};
 } catch { return none('unreachable'); }
}
// A SKILL.md written into the profile's own skills: made when it has none of that name, else rewritten whole, then read
// back. A skill of the shared folder is never written from here, and one the profile already has is rewritten only when
// `replace` says the person agreed to it, else answered taken (#4709). In this and the four changes below, an answer given
// before the Engine was asked to change anything carries unsent, so a failed or unreachable one is known to have
// changed nothing (#370: lib/agent-change-log.mjs keeps the held log record of any other).
// The Engine's own sentence when it refuses a SKILL.md's text (#1360): its checks of the text (the header, the
// description's length, its security scan, a name taken) answer success false and write nothing, or restore what a blocked
// write touched, and its route answers 400, or 404 for a rewrite of a Skill gone, with that sentence as the detail (v0.23.0
// hermes_cli/web_routers/skills.py create_skill 457-469, update_skill_content 472-483; tools/skill_manager_tool.py
// _create_skill, _edit_skill). gtmworks checks none of those rules itself: the person reads the Engine's words. A path in
// them names the profile's folder on the Engine, so it is cut to the Skill's own folder. null for any other answer.
/** @param {{response:Response,result:any}} answer @param {boolean} rewrite */
function refusedText({response,result},rewrite) {
 const detail=response.status===400||(rewrite&&response.status===404)?result?.detail:null;
 if(typeof detail!=='string'||!detail.trim()) return null;
 return detail.replace(/\/\S*?\/skills\//g,'skills/').trim().slice(0,1000);
}
/** @param {any} connection @param {{name:string,content:string,replace?:boolean}} skill */
export async function writeSkill(connection,{name,content,replace=false}) {
 if(!ownProfile.test(connection.profile)||!agentName.test(name)||typeof content!=='string') return {state:'failed',unsent:true};
 const listed=await readSkills(connection);
 if(listed.state!=='found') return {state:listed.state,unsent:true};
 const found=listed.skills.find(skill=>skill.name===name);
 if(found?.shared) return {state:'shared'};
 if(found&&!replace) return {state:'taken',unsent:true};
 const at=query(connection.profile);
 try {
  // A rewrite is scanned by the Engine before it lands, as a new Skill is, so it has the same time to answer.
  const written=found?await manage(connection,`/api/skills/content${at}`,{method:'PUT',body:{name,content},timeout:15000})
   :await manage(connection,`/api/skills${at}`,{method:'POST',body:{name,content}});
  const reason=refusedText(written,Boolean(found));
  if(reason) return {state:'rejected',reason};
  if(!written.response.ok||written.result?.success!==true) return {state:stepState(written)};
  // The Engine acknowledged the write: a read-back that fails or differs is still answered as failed, and says the
  // write itself was taken (acknowledged), so its held log record is finished (#370).
  const after=await manage(connection,`/api/skills/content${at}&name=${encodeURIComponent(name)}`).catch(()=>null);
  return after?.response.ok&&after.result?.content===content?{state:'written'}:{state:'failed',acknowledged:true};
 } catch { return {state:'unreachable'}; }
}

// One of the profile's own skills switched off or on for that profile alone (v0.23.0 web_routers/skills.py 418,
// PUT /api/skills/toggle: the profile's skills.disabled). A skill of the shared folder is never switched from here, and
// the Engine's essential skill is always on: it is refused here, before the Engine is asked (#180). The Skill reviews need
// may be switched on, never off (#5018).
/** @param {any} connection @param {{name:string,enabled:boolean}} skill */
export async function setSkillEnabled(connection,{name,enabled}) {
 if(!ownProfile.test(connection.profile)||!agentName.test(name)||typeof enabled!=='boolean') return {state:'failed',unsent:true};
 if(name===essentialSkill) return {state:'essential'};
 if(name===reviewSkill&&!enabled) return {state:'needed'};
 const listed=await readSkills(connection);
 if(listed.state!=='found') return {state:listed.state,unsent:true};
 const found=listed.skills.find(skill=>skill.name===name);
 if(!found) return {state:'failed',unsent:true};
 if(found.shared) return {state:'shared'};
 try {
  const toggled=await manage(connection,`/api/skills/toggle${query(connection.profile)}`,{method:'PUT',body:{name,enabled}});
  return {state:toggled.response.ok&&toggled.result?.ok===true&&toggled.result.enabled===enabled?'changed':stepState(toggled)};
 } catch { return {state:'unreachable'}; }
}
