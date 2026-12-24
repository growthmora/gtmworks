import { sessionIdLike } from '../sessions.mjs';
import { reachable } from '../wire.mjs';
import { workFolder } from '../../agent-toolsets.mjs';
import { lookChoices } from '../../agent-look-words.mjs';
import { toldOf } from '../roster.mjs';
import { call, callTime, linkOf, NotSent, ready, Refused } from './socket.mjs';

// An Agent's projects (#1497, #1753) and an idea asked of its side model, on the same socket.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// --- An Agent's projects (#1497) ----------------------------------------------------------------------------------------
// A project is the Engine's own (tui_gateway/methods_projects.py, hermes_cli/projects_db.py): one store for each profile,
// with one active pointer, driven over the same socket as Hermes Desktop's projects sidebar drives it (section 7 of
// docs/engine-probes/conversation-socket.md). gtmworks stores none of it. The Engine checks no folder, so the path is
// built here, inside the Agent's own folder of the Company's Work sandbox, from a relative path checked first; and a
// project the Engine holds anywhere else (made by another of Hermes's apps) is neither shown nor opened.

// The faces' eight colours (lib/agent-look.ts): no project is ever orange, which means "waiting on you".
const projectColours=/** @type {readonly string[]} */(lookChoices.colour);
// A folder of the work folder by a relative path of plain names, as the Library names one (lib/engine/files.mjs).
const plainName=/^(?!\.)[^/\\:\0]{1,128}$/;
/** @param {unknown} raw @returns {string|null} */
function relativeFolder(raw) {
 if(typeof raw!=='string'||!raw||raw.length>512) return null;
 const parts=raw.split('/');
 if(parts.length>8||parts.some(part=>!plainName.test(part)||part==='..')) return null;
 return parts.join('/');
}
// The Agent's own folder of the work folder, as the work sandbox names it.
const agentFolder=profile=>`${workFolder}/${profile}`;
/** A project the Engine holds, when its folder is inside the Agent's own work folder: its folder relative to that.
 * @param {string} profile @param {any} project @returns {{path:string,folder:string}|null} */
export function ownFolder(profile,project) {
 const path=typeof project?.primary_path==='string'?project.primary_path.replace(/\/+$/,''):'';
 const root=`${agentFolder(profile)}/`;
 if(!path.startsWith(root)) return null;
 const folder=relativeFolder(path.slice(root.length));
 return folder?{path,folder}:null;
}

/** @typedef {{id:string,name:string,folder:string,color:string|null,hidden:boolean,sessions:string[]}} Project */

// One call on the Engine's socket that belongs to no Conversation: refused answers are the Engine's codes, a socket that
// does not open is unreachable.
async function engineCall(connection,method,params,wait=callTime) {
 if(!reachable(connection)) throw new NotSent('unreachable');
 const link=linkOf(connection);
 if(!await ready(link)) throw new NotSent('unreachable');
 return await call(link,method,params,wait);
}

/** @typedef {Omit<Project,'sessions'>} Listed */

// The projects of a `projects.list` answer whose folder is inside the Agent's own work folder, and the active one of them.
/** @param {string} profile @param {any} list @returns {{projects:Listed[],active:string|null}} */
function listed(profile,list) {
 /** @type {Listed[]} */
 const projects=[];
 for(const project of Array.isArray(list?.projects)?list.projects:[]) {
  const own=ownFolder(profile,project);
  if(!own||typeof project.id!=='string'||!project.id) continue;
  projects.push({id:project.id,name:String(project.name??'').trim()||own.folder.split('/').at(-1),folder:own.folder,
   color:projectColours.includes(project.color)?project.color:null,hidden:project.archived===true||project.archived===1});
 }
 const active=typeof list?.active_id==='string'&&projects.some(project=>project.id===list.active_id)?list.active_id:null;
 return {projects,active};
}

/**
 * The Agent's projects as the Engine keeps them, each with the stored ids of the sessions in its folder (the Engine's own
 * grouping, `projects.tree`), and the one set active. A hidden project groups none. The grouping goes through every session
 * the Agent has, so it is asked for only when the Agent has a project shown: for eleven Agents of 300 to 900 sessions and no
 * project, it was 450 of the 480 ms each page's sidebar waited for its Projects.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{projects:Listed[],active:string|null}} [given] the projects alone, when they were read already (listProjectsOf)
 * @returns {Promise<{state:'found',projects:Project[],active:string|null}|{state:'unreachable'}>}
 */
export async function readProjects(connection,given) {
 try {
  const {projects,active}=given??listed(connection.profile,await engineCall(connection,'projects.list',{profile:connection.profile}));
  if(projects.every(project=>project.hidden)) return {state:'found',projects:projects.map(project=>({...project,sessions:[]})),active};
  // `sessionIds` holds every session of a project, whatever the previews (tui_gateway/project_tree.py).
  const tree=await engineCall(connection,'projects.tree',{profile:connection.profile,preview_limit:0});
  const grouped=new Map((Array.isArray(tree?.projects)?tree.projects:[]).map(node=>[String(node?.id??''),Array.isArray(node?.sessionIds)?node.sessionIds.filter(id=>typeof id==='string'&&sessionIdLike.test(id)):[]]));
  return {state:'found',projects:projects.map(project=>({...project,sessions:grouped.get(project.id)??[]})),active};
 } catch { return {state:'unreachable'}; }
}

/**
 * The Agent's projects without the sessions in each: one `projects.list` alone, the cheap read behind the sidebar's poll
 * that tells whether they changed (#1692).
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @returns {Promise<{state:'found',projects:Listed[],active:string|null}|{state:'unreachable'}>}
 */
export async function listProjects(connection) {
 try {
  return {state:'found',...listed(connection.profile,await engineCall(connection,'projects.list',{profile:connection.profile}))};
 } catch { return {state:'unreachable'}; }
}

/**
 * The projects of many Agents, without the sessions in each, in one read of gtmworks's plugin (#4510): a page's sidebar and
 * its poll asked `projects.list` once for each Agent. A profile it does not tell is not in it, and is read by itself.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string[]} profiles
 * @returns {Promise<Map<string,{projects:Listed[],active:string|null}>>}
 */
export async function listProjectsOf(connection,profiles) {
 const told=reachable(connection)?await toldOf(connection,'projects',profiles).catch(()=>null):null;
 return new Map(Object.entries(told??{}).map(([profile,list])=>[profile,listed(profile,list)]));
}

/**
 * A folder of the Agent's own work folder made one of its projects, named after the folder unless named, with the first
 * of the eight colours no other project of the Agent has. `refused` is a folder that is not a plain one inside it,
 * `taken` one that is already a project.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{folder:string,name?:string,color?:string}} made
 * @returns {Promise<{state:'made',project:string}|{state:'refused'|'taken'|'unreachable'}>}
 */
export async function makeProject(connection,{folder,name,color:asked}) {
 const relative=relativeFolder(folder);
 if(!relative||asked!==undefined&&!projectColours.includes(asked)) return {state:'refused'};
 try {
  const list=await engineCall(connection,'projects.list',{profile:connection.profile});
  const used=new Set((Array.isArray(list?.projects)?list.projects:[]).map(project=>project?.color));
  const color=asked??projectColours.find(each=>!used.has(each))??projectColours[0];
  const path=`${agentFolder(connection.profile)}/${relative}`;
  const answer=await engineCall(connection,'projects.create',{profile:connection.profile,name:(name??'').trim()||relative.split('/').at(-1),folders:[path],primary_path:path,color});
  const id=answer?.project?.id;
  return typeof id==='string'&&id?{state:'made',project:id}:{state:'unreachable'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5063?'taken':'unreachable'};
 }
}

/**
 * One of the Agent's projects renamed, recoloured, set active or not, hidden or shown, each with the Engine's own method.
 * An empty name keeps the old one; a colour not among the eight is refused.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{id:string,name?:string,color?:string,active?:boolean,hidden?:boolean}} change
 * @returns {Promise<{state:'changed'|'missing'|'refused'|'unreachable'}>}
 */
export async function changeProject(connection,{id,name,color,active,hidden}) {
 if(typeof id!=='string'||!id) return {state:'missing'};
 if(color!==undefined&&!projectColours.includes(color)) return {state:'refused'};
 const profile=connection.profile;
 try {
  const found=await engineCall(connection,'projects.get',{profile,id});
  if(!ownFolder(profile,found?.project)) return {state:'missing'};
  const patch={...(typeof name==='string'&&name.trim()?{name:name.trim().slice(0,120)}:{}),...(color!==undefined?{color}:{})};
  if(Object.keys(patch).length) await engineCall(connection,'projects.update',{profile,id,...patch});
  if(hidden!==undefined) await engineCall(connection,'projects.archive',{profile,id,...(hidden?{}:{restore:true})});
  if(active!==undefined) await engineCall(connection,'projects.set_active',{profile,...(active?{id}:{})});
  return {state:'changed'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5062?'missing':'unreachable'};
 }
}

/**
 * One of the Agent's projects deleted from the Engine's store: its folder, its files and its Conversations stay.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {{id:string}} gone
 * @returns {Promise<{state:'deleted'|'missing'|'unreachable'}>}
 */
export async function deleteProject(connection,{id}) {
 if(typeof id!=='string'||!id) return {state:'missing'};
 try {
  const found=await engineCall(connection,'projects.get',{profile:connection.profile,id});
  if(!ownFolder(connection.profile,found?.project)) return {state:'missing'};
  await engineCall(connection,'projects.delete',{profile:connection.profile,id});
  return {state:'deleted'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5062?'missing':'unreachable'};
 }
}

// A side model's whole answer, not one call's quick reply: the Engine answers `llm.oneshot` only once the model is done.
const ideaTime=120000;
/**
 * An idea for a project (IDEA.md's body), asked once of the Agent's own side model as Hermes Desktop's "Generate idea"
 * asks it (`llm.oneshot`, apps/desktop/src/store/projects.ts generateProjectIdea), told the project's name and the names
 * of what its folder holds. Nothing is written: the person's page writes it to the folder.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{name:string,files:string[]}} asked
 * @returns {Promise<{state:'written',text:string}|{state:'empty'|'unreachable'}>}
 */
export async function generateIdea(connection,{name,files}) {
 const listed=files.slice(0,60).map(file=>`- ${String(file).slice(0,128)}`).join('\n');
 try {
  const answer=await engineCall(connection,'llm.oneshot',{profile:connection.profile,temperature:1,
   instructions:'You write a project\'s idea as a short IDEA.md body: a one-line summary of what the project is for, then 3 to 5 bullet goals. Use the language of the project\'s name. No preamble, no code fences, under 120 words.',
   input:`Project name: ${String(name).slice(0,120)}${listed?`\nWhat its folder holds:\n${listed}`:''}`},ideaTime);
  const text=typeof answer?.text==='string'?answer.text.trim():'';
  return text?{state:'written',text:text.slice(0,20000)}:{state:'empty'};
 } catch { return {state:'unreachable'}; }
}
