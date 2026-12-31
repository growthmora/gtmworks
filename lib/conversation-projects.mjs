import { createHash } from 'node:crypto';
import { companyEngine, seenAgents, workSegments } from './engine/handle.mjs';
import { isUuid } from './uuid.mjs';
import { copiesWithheld } from './library-attachments.mjs';
import { projectsMark } from './project-marks.mjs';

// A folder of an Agent's work folder as a project, projects in the sidebar, and a project's idea (#1497, spec #1460
// stories 84 and 85). A project is the Engine's own: kept in each Agent's profile and driven over the socket gtmworks
// holds (lib/engine/turns.mjs, section 7 of docs/engine-probes/conversation-socket.md), as Hermes Desktop's projects
// sidebar drives it. gtmworks stores none of it (ADR 0033): its name, colour, folder, hidden mark and the active one are
// read back from the Engine, and which Conversations are a project's is the Engine's own grouping of sessions by their
// working folder, of which a person is told only their own Conversations.
//
// Checked here before the Engine is asked: the person may write a Conversation in the Company (conversation_can_write:
// an active Member, not a Viewer, who has private Conversations), and the Agent is one they see
// (company_app_agents). A folder is named by a path relative to the Agent's own folder of the work folder and is built by
// the holder, never taken whole from a browser; the idea is the file IDEA.md in the project's own folder, read and
// written as the Library reads and writes a file of the work folder (lib/engine/files.mjs), never another file.

// The idea's file, in the project's folder: the Agent reads it as a file of its work folder.
const ideaFile='IDEA.md';
// The longest idea kept: a plain text field's Markdown, far under the Library's upload limit.
const ideaLimit=64*1024;
const projectId=/^[A-Za-z0-9_-]{1,64}$/;

/** @typedef {{error:string,status:number}} Refused */
/** @typedef {{id:string,name:string,folder:string,color:string|null,hidden:boolean,active:boolean,conversations:string[],at:string}} SidebarProject */

/** The person, the Company's Engine as they see it, and the Agents they see, once the gate passed. @param {any} db
 * @param {string} company @returns {Promise<{engine:NonNullable<Awaited<ReturnType<typeof companyEngine>>>,agents:NonNullable<Awaited<ReturnType<typeof seenAgents>>>}|Refused>} */
async function opened(db,company) {
 if(!isUuid(company)) return {error:'projectInvalid',status:400};
 const {data:writer,error}=await db.rpc('conversation_can_write',{c:company});
 if(error) return {error:'projectUnavailable',status:503};
 if(writer!==true) return {error:'projectNotAllowed',status:403};
 const [engine,agents]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
 if(!agents) return {error:'projectUnavailable',status:503};
 if(!engine) return {error:'projectEngineNotReached',status:502};
 return {engine,agents};
}

/** One Agent the person sees, on its Engine profile. @param {any} db @param {{company:string,agent:unknown}} at
 * @returns {Promise<{profile:any,name:string}|Refused>} */
async function agentOf(db,{company,agent}) {
 if(!isUuid(agent)) return {error:'projectInvalid',status:400};
 const open=await opened(db,company);
 if('error' in open) return open;
 const row=open.agents.find(one=>one.agent===agent&&typeof one.profile==='string');
 if(!row) return {error:'projectNotFound',status:404};
 const profile=open.engine.on(row.profile);
 if(!profile) return {error:'projectEngineNotReached',status:502};
 // The folder of the copies of what people sent in private Conversations is no folder of a project's for anyone but an
 // Administrator (lib/agent-files.mjs): `withheld` says so of a folder of the Agent's own.
 const withheld=(/** @type {unknown} */ folder)=>copiesWithheld(db,company,workSegments(folder)??[]);
 return {profile,withheld,name:String(row.name??'')};
}

/** One project of the Agent, as the Engine holds it now. @param {any} at the Agent (agentOf) @param {unknown} id
 * @returns {Promise<{id:string,name:string,folder:string}|Refused>} */
async function projectOf({profile,withheld},id) {
 if(typeof id!=='string'||!projectId.test(id)) return {error:'projectInvalid',status:400};
 const read=await profile.projects.read();
 if(read.state!=='found') return {error:'projectEngineNotReached',status:502};
 const found=read.projects.find((/** @type {any} */ project)=>project.id===id);
 if(!found) return {error:'projectNotFound',status:404};
 return await withheld(found.folder)?{error:'projectFolderMissing',status:404}:found;
}

// The person's own Conversations in the Company by their stored session, every one of them: read with their session,
// which reads only theirs, a page of 1,000 at a time (the API's own cap per read, supabase/config.toml max_rows), as
// (#3489). Each page starts after the last id read, not at an offset: a Conversation deleted meanwhile from a page already
// read never moves another one past the next page's start. Null when a page could not be read, so no project is built
// from part of them.
const rowPage=1000;
/** @param {any} db @param {string} company @param {string} [person] @returns {Promise<any[]|null>} */
async function personRows(db,company,person) {
 const rows=[];
 for(let after=null;;) {
  let read=db.from('conversations').select('id,agent_id,hermes_session_id,created_at,last_message_at').eq('company_id',company);
  if(person) read=read.eq('person_id',person);
  if(after) read=read.gt('id',after);
  const {data,error}=await read.order('id',{ascending:true}).limit(rowPage);
  if(error) return null;
  rows.push(...(data??[]));
  if(!data||data.length<rowPage) return rows;
  after=data[data.length-1].id;
 }
}

/**
 * The person's sidebar of projects: for each Agent they see, its projects as the Engine keeps them, each with the
 * person's own Conversations in it. An Agent whose Engine did not answer is `unreachable`, and the page keeps what it shows of it.
 * @param {any} db the person's own session @param {{company:string,person?:string}} asked
 * @returns {Promise<{agents:{agent:string,name:string,mark?:string,unreachable?:true,projects:SidebarProject[]}[]}|Refused>}
 */
export async function sidebarProjects(db,{company,person}) {
 const open=await opened(db,company);
 if('error' in open) return open;
 const rows=await personRows(db,company,person);
 if(!rows) return {error:'projectUnavailable',status:503};
 // Each with its last activity (its last message, or its start), so a project is sorted by the newest of all the
 // person's Conversations in it, not only those the sidebar lists (#3426).
 const activity=(/** @type {any} */ row)=>[row.last_message_at,row.created_at].find(at=>typeof at==='string'&&Number.isFinite(Date.parse(at)))??'';
 const mine=new Map(rows.filter((/** @type {any} */ row)=>typeof row.hermes_session_id==='string').map((/** @type {any} */ row)=>[`${row.agent_id} ${row.hermes_session_id}`,{id:row.id,at:activity(row)}]));
 const newest=(/** @type {string[]} */ times)=>times.reduce((last,at)=>Date.parse(at)>(Date.parse(last)||-Infinity)?at:last,'');
 // Every Agent's projects in one read of the Engine; the sessions in them are asked for only where there are some (#4510).
 const shown=open.agents.filter(row=>typeof row.profile==='string'&&open.engine.on(row.profile));
 const told=await open.engine.projects(shown.map(row=>row.profile));
 const agents=await Promise.all(open.agents.filter(row=>typeof row.profile==='string').map(async row=>{
  const profile=open.engine.on(row.profile);
  const read=profile?await profile.projects.read(told.get(row.profile)):{state:'unreachable'};
  if(read.state!=='found') return {agent:row.agent,name:String(row.name??''),unreachable:/** @type {const} */(true),projects:[]};
  // The mark of what was read (#1692): the sidebar's poll carries the Engine's mark now, and the page reads again when the two differ.
  return {agent:row.agent,name:String(row.name??''),mark:projectsMark(read),projects:read.projects.map((/** @type {any} */ project)=>({id:project.id,name:project.name,folder:project.folder,
   color:project.color,hidden:project.hidden,active:project.id===read.active,
   ...(rows=>({conversations:rows.map(one=>one.id),at:newest(rows.map(one=>one.at))}))(project.sessions.flatMap((/** @type {string} */ session)=>{ const one=mine.get(`${row.agent} ${session}`); return one?[one]:[]; }))}))};
 }));
 return {agents};
}

/**
 * The folders of one folder of the Agent's own work folder, for the picker: each with the project it already is. `folder` is relative to the Agent's own folder ('' is that folder itself).
 * @param {any} db @param {{company:string,agent:unknown,folder:unknown}} asked
 * @returns {Promise<{folders:{name:string,project:string|null}[]}|Refused>}
 */
export async function projectFolders(db,{company,agent,folder}) {
 const at=await agentOf(db,{company,agent});
 if('error' in at) return at;
 if(await at.withheld(folder)) return {error:'projectFolderMissing',status:404};
 const [listed,read]=await Promise.all([at.profile.files.list(folder??'','work'),at.profile.projects.read()]);
 if(listed.state==='invalid') return {error:'projectInvalid',status:400};
 if(listed.state==='missing') return {error:'projectFolderMissing',status:404};
 if(listed.state!=='found') return {error:'projectEngineNotReached',status:502};
 const base=typeof folder==='string'&&folder?`${folder}/`:'';
 const taken=new Map(read.state==='found'?read.projects.map((/** @type {any} */ project)=>[project.folder,project.name]):[]);
 // At the Agent's own folder the copies' folder is left out of the picker too.
 const hidden=!base&&listed.entries.some((/** @type {any} */ entry)=>entry.name==='attachments')&&await at.withheld('attachments');
 const folders=listed.entries.filter((/** @type {any} */ entry)=>entry.isFolder===true&&!(hidden&&entry.name==='attachments')).map((/** @type {any} */ entry)=>({name:String(entry.name),
  project:taken.get(`${base}${entry.name}`)??null}));
 return {folders};
}

/** @typedef {{act:'make',folder:unknown,name?:unknown,color?:unknown}|{act:'rename',id:unknown,name:unknown}|{act:'colour',id:unknown,color:unknown}|{act:'active'|'hidden',id:unknown,on:unknown}|{act:'delete',id:unknown}} ProjectAct */

/**
 * One act on one of the Agent's projects, each with the Engine's own method: a folder opened as a project (with a name
 * and a colour when it is a deleted one put back by Undo), renamed, recoloured, set active or not, hidden or shown, and
 * deleted, which leaves its folder, its files and its Conversations.
 * @param {any} db @param {{company:string,agent:unknown}&ProjectAct} act
 * @returns {Promise<{done:true,project?:string}|Refused>}
 */
export async function actOnProject(db,act) {
 const at=await agentOf(db,act);
 if('error' in at) return at;
 const projects=at.profile.projects;
 /** @param {{state:string}} answer */
 const said=answer=>answer.state==='missing'?{error:'projectNotFound',status:404}:answer.state==='refused'?{error:'projectInvalid',status:400}:{error:'projectEngineNotReached',status:502};
 switch(act.act) {
 case 'make': {
  if(typeof act.folder!=='string'||act.name!==undefined&&typeof act.name!=='string'||act.color!==undefined&&typeof act.color!=='string') return {error:'projectInvalid',status:400};
  // The Engine checks no folder (docs/engine-probes/conversation-socket.md, section 7): the folder must be there.
  if(await at.withheld(act.folder)) return {error:'projectFolderMissing',status:404};
  const there=await at.profile.files.list(act.folder,'work');
  if(there.state==='invalid') return {error:'projectFolderRefused',status:400};
  if(there.state==='missing') return {error:'projectFolderMissing',status:404};
  if(there.state!=='found') return {error:'projectEngineNotReached',status:502};
  const made=await projects.make({folder:act.folder,...(act.name?{name:act.name.slice(0,120)}:{}),...(act.color?{color:act.color}:{})});
  if(made.state==='refused') return {error:'projectFolderRefused',status:400};
  if(made.state==='taken') return {error:'projectFolderTaken',status:409};
  if(made.state!=='made') return said(made);
  return {done:true,project:made.project};
 }
 case 'rename':
  if(typeof act.id!=='string'||typeof act.name!=='string') return {error:'projectInvalid',status:400};
  return await done(projects.change({id:act.id,name:act.name}));
 case 'colour':
  if(typeof act.id!=='string'||typeof act.color!=='string') return {error:'projectInvalid',status:400};
  return await done(projects.change({id:act.id,color:act.color}));
 case 'active': case 'hidden':
  if(typeof act.id!=='string'||typeof act.on!=='boolean') return {error:'projectInvalid',status:400};
  return await done(projects.change({id:act.id,[act.act]:act.on}));
 case 'delete':
  if(typeof act.id!=='string') return {error:'projectInvalid',status:400};
  return await done(projects.delete({id:act.id}),'deleted');
 default:
  return {error:'projectInvalid',status:400};
 }
 /** @param {Promise<{state:string}>} asked @param {string} [ok] */
 async function done(asked,ok='changed') { const answer=await asked; return answer.state===ok?{done:true}:said(answer); }
}

/**
 * A project's idea: IDEA.md in its folder, read back as it is stored (empty when there is none yet).
 * @param {any} db @param {{company:string,agent:unknown,id:unknown}} asked
 * @returns {Promise<{text:string,exists:boolean}|Refused>}
 */
export async function readIdea(db,{company,agent,id}) {
 const at=await agentOf(db,{company,agent});
 if('error' in at) return at;
 const project=await projectOf(at,id);
 if('error' in project) return project;
 const read=await at.profile.files.read({folder:project.folder,name:ideaFile});
 if(read.state==='missing') return {text:'',exists:false};
 if(read.state==='sandboxStopped') return {error:'projectSandboxStopped',status:503};
 if(read.state!=='found') return {error:'projectEngineNotReached',status:502};
 if(read.text===null||read.truncated) return {error:'projectIdeaUnreadable',status:422};
 return {text:read.text,exists:true};
}

/**
 * A project's idea written: IDEA.md in its folder replaced whole with the text the person wrote, as the Agent reads it,
 * only while it is still the idea they wrote over (`was`: its text, null for none), so two people, or a person and the
 * Agent, never replace each other's words unread. A page from before `was` replaces it as it did.
 * @param {any} db @param {{company:string,agent:unknown,id:unknown,text:unknown,was?:unknown}} written
 * @returns {Promise<{saved:true}|Refused>}
 */
export async function writeIdea(db,{company,agent,id,text,was}) {
 if(typeof text!=='string'||(was!==undefined&&was!==null&&typeof was!=='string')) return {error:'projectInvalid',status:400};
 const body=new TextEncoder().encode(text);
 if(body.byteLength>ideaLimit) return {error:'projectIdeaTooLong',status:413};
 const at=await agentOf(db,{company,agent});
 if('error' in at) return at;
 const project=await projectOf(at,id);
 if('error' in project) return project;
 const written=await saved(at.profile,project,body,was===undefined?undefined:shaOf(was));
 if(!('error' in written)||written.error!=='projectIdeaChanged') return written;
 // The file may hold this very text, from a save whose answer was lost, or the text written over in other bytes (one
 // that is no letter, which reading stands in for).
 const now=await ideaNow(at.profile,project);
 return now===text?{saved:true}:now!==undefined&&now===was?await saved(at.profile,project,body):written;
}

/** The Agents' plugin does not write a project's idea yet (#4491). */
const needsNewer={error:'agentsOlder',status:409};
/** @param {any} profile @param {{folder:string}} project @param {Uint8Array} body @param {string} [expect]
 * @returns {Promise<{saved:true}|Refused>} */
async function saved(profile,project,body,expect) {
 const written=await profile.files.upload({folder:project.folder,name:ideaFile,body,replace:true,...(expect?{expect}:{})});
 if(written.state==='uploaded') return {saved:true};
 if(written.state==='changed') return {error:'projectIdeaChanged',status:409};
 if(written.state==='older') return needsNewer;
 if(written.state==='sandboxStopped') return {error:'projectSandboxStopped',status:503};
 if(written.state==='missing') return {error:'projectFolderMissing',status:404};
 if(written.state==='exists') return {error:'projectIdeaRefused',status:409};
 return {error:'projectEngineNotReached',status:502};
}

/**
 * "Generate idea": the Agent's own model asked once for the project's idea, from its name and what its folder holds, as
 * Hermes Desktop asks it, and the answer written to IDEA.md, which the person then reads and edits.
 * @param {any} db @param {{company:string,agent:unknown,id:unknown}} asked
 * @returns {Promise<{text:string}|Refused>}
 */
export async function generateIdea(db,{company,agent,id}) {
 const at=await agentOf(db,{company,agent});
 if('error' in at) return at;
 const project=await projectOf(at,id);
 if('error' in project) return project;
 // Asked before the model is: an idea that could not be kept is not written.
 if(!await at.profile.plugin.knows('POST','/library-files')) return needsNewer;
 const [listed,before]=await Promise.all([at.profile.files.list(project.folder,'work'),ideaNow(at.profile,project)]);
 if(before===undefined) return {error:'projectEngineNotReached',status:502};
 const files=listed.state==='found'?listed.entries.map((/** @type {any} */ entry)=>`${entry.name}${entry.isFolder?'/':''}`).filter((/** @type {string} */ name)=>name!==ideaFile):[];
 const idea=await at.profile.projects.idea({name:project.name,files});
 if(idea.state==='empty') return {error:'projectIdeaEmpty',status:502};
 if(idea.state!=='written') return {error:'projectEngineNotReached',status:502};
 // The model takes seconds: an idea saved meanwhile (another panel, the Agent itself) is never replaced by this answer.
 // The sandbox replaces IDEA.md only while it is still the file read before the model was asked (the plugin's `expect`,
 // checked in the same script as the rename).
 const text=idea.text.endsWith('\n')?idea.text:`${idea.text}\n`;
 const written=await saved(at.profile,project,new TextEncoder().encode(text),shaOf(before));
 return 'error' in written?written:{text};
}

/** The file a write expects to replace: its text's SHA-256, or none. @param {string|null} text */
const shaOf=text=>text===null?'none':createHash('sha256').update(text,'utf8').digest('hex');

/** IDEA.md as it is now: its text, null when there is none, undefined when it cannot be read.
 * @param {any} profile @param {{folder:string}} project @returns {Promise<string|null|undefined>} */
async function ideaNow(profile,project) {
 const read=await profile.files.read({folder:project.folder,name:ideaFile});
 if(read.state==='missing') return null;
 return read.state==='found'&&!read.truncated&&typeof read.text==='string'?read.text:undefined;
}
