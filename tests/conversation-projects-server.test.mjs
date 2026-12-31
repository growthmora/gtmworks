import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';
import { forgetTurns, openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { actOnProject, generateIdea, projectFolders, readIdea, sidebarProjects, writeIdea } from '../lib/conversation-projects.mjs';

// The gate and the acts of a person's projects (#1497), as the route reaches them: the person writes Conversations in the
// Company and the Agent is one they see; then each act is the Engine's
// own, on the Agent's profile, and the idea is IDEA.md in the project's folder of the work sandbox. Driven through the
// Hermes wire fake and a database that answers as the person's own session does.
const company='10000000-0000-0000-0000-000000000001';
const agent='3a000000-0000-0000-0000-000000000021';
const hidden='3a000000-0000-0000-0000-000000000099';
const profile=`ag-${agent.replaceAll('-','')}`;
const work=`/opt/data/work/${profile}`;

const fake=await engineServing(company);
fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
after(()=>{ forgetTurns(); return fake.close(); });
beforeEach(()=>{
 fake.settings.chat.projects.clear();
 fake.settings.files.set(work,[{name:'tidewater',isFolder:true},{name:'brief.md',size:4,mtime:1763500000}]);
 fake.settings.files.set(`${work}/tidewater`,[{name:'launch',isFolder:true},{name:'spring-plan',isFolder:true}]);
 fake.settings.files.set(`${work}/tidewater/launch`,[{name:'reels.md',size:3,mtime:1763500000}]);
 fake.settings.files.set(`${work}/tidewater/spring-plan`,[]);
 fake.settings.sandboxDown=false;
});

/** The person's own session: a writer (unless `writer` is false), who sees `agent` alone, and whose own Conversations are
 * `rows`, answered as PostgREST does: by id, at most 1,000 rows a read (supabase/config.toml, max_rows), after the id
 * `gt` names; `failing` a read after some id fails. `deleting`: a row deleted once the first page is read. */
function database({writer=true,owner=false,rows=/** @type {any[]} */([]),failing=false,deleting=/** @type {string|null} */(null)}={}) {
 let kept=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const chain=(/** @type {string} */ table)=>{
  let after='', most=Infinity;
  const at={select:()=>at,eq:()=>at,order:()=>at,
   gt:(/** @type {string} */ column,/** @type {string} */ id)=>{ assert.equal(column,'id'); after=id; return at; },
   limit:(/** @type {number} */ count)=>{ most=count; return at; },
   maybeSingle:async()=>({data:null,error:null}),
   then:(/** @type {any} */ done)=>{
    if(table!=='conversations') return done({data:[],error:null});
    if(after&&failing) return done({data:null,error:{message:'down'}});
    const page=kept.filter(row=>row.id>after).slice(0,Math.min(most,1000));
    if(!after&&deleting) kept=kept.filter(row=>row.id!==deleting);
    return done({data:page,error:null});
   }};
  return at;
 };
 return {from:chain,rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{
  if(name==='conversation_can_write') return {data:writer,error:null};
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_app_agents') return {data:given.c===company?[{agent,name:'Mira',profile}]:[],error:null};
  if(name==='company_engine_target') return {data:[{profile:`co-${company.replaceAll('-','')}`,profiles:[profile]}],error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
}
const names=(/** @type {any} */ read)=>read.agents.flatMap((/** @type {any} */ one)=>one.projects.map((/** @type {any} */ project)=>`${project.name} ${project.folder} ${project.color}${project.hidden?' hidden':''}${project.active?' active':''} [${project.conversations.join(',')}]`));

test('a folder of the Agent\'s work folder opened as a project is in the sidebar, with only the person\'s own Conversations in it',async()=>{
 const db=database();
 const picked=await projectFolders(db,{company,agent,folder:'tidewater'});
 assert.deepEqual(picked,{folders:[{name:'launch',project:null},{name:'spring-plan',project:null}]});
 const made=/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}));
 assert.equal(made.done,true);
 // The folder is now a project: the picker says which, and it is not made again.
 assert.deepEqual(await projectFolders(db,{company,agent,folder:'tidewater'}),{folders:[{name:'launch',project:'launch'},{name:'spring-plan',project:null}]});
 assert.deepEqual(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}),{error:'projectFolderTaken',status:409});
 // Two Conversations in it, one the person's own: only theirs is told.
 const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile};
 const mine=randomUUID(); const theirs=randomUUID();
 const sessions=[];
 for(const conversation of [mine,theirs]) {
  const opened=/** @type {any} */(await openTurns(connection,{conversation,session:null,project:made.project}));
  sessions.push(opened.session);
  await sendTurn({conversation,text:'REPLY ok'});
  for(const ends=Date.now()+5000;!turnEvents(conversation,0).some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 }
 const read=await sidebarProjects(database({rows:[{id:mine,agent_id:agent,hermes_session_id:sessions[0],created_at:'2026-12-01T09:00:00Z',last_message_at:'2026-12-14T09:00:00Z'}]}),{company});
 assert.deepEqual(names(read),[`launch tidewater/launch indigo [${mine}]`]);
 // Its last activity is its newest Conversation's, of all the person's, not only those the sidebar lists (#3426).
 assert.equal(/** @type {any} */(read).agents[0].projects[0].at,'2026-12-14T09:00:00Z');
});

test('a project lists the person\'s Conversations past the first 1,000 rows, and a page that fails reads no projects (#3489)',async()=>{
 const db=database();
 const made=/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}));
 const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile};
 const late=`f${randomUUID().slice(1)}`;
 const opened=/** @type {any} */(await openTurns(connection,{conversation:late,session:null,project:made.project}));
 await sendTurn({conversation:late,text:'REPLY ok'});
 for(const ends=Date.now()+5000;!turnEvents(late,0).some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 // 1,000 older Conversations of the person's in no project, then the one in it, on the second page.
 // Its id sorts after theirs, so it is on the second page.
 const rows=[...Array.from({length:1000},(_,index)=>({id:`00000000-0000-4000-8000-${String(index).padStart(12,'0')}`,agent_id:agent,hermes_session_id:`other-${index}`,created_at:'2026-11-01T09:00:00Z',last_message_at:null})),
  {id:late,agent_id:agent,hermes_session_id:opened.session,created_at:'2026-12-02T09:00:00Z',last_message_at:'2026-12-15T08:00:00Z'}];
 const read=/** @type {any} */(await sidebarProjects(database({rows}),{company}));
 assert.deepEqual(read.agents[0].projects[0].conversations,[late]);
 assert.equal(read.agents[0].projects[0].at,'2026-12-15T08:00:00Z','its last activity is the second page\'s Conversation');
 // A page that fails answers no projects at all, never ones built from part of the rows.
 assert.deepEqual(await sidebarProjects(database({rows,failing:true}),{company}),{error:'projectUnavailable',status:503});
 // A Conversation deleted from the first page once it is read moves none past the second page's start.
 const moved=/** @type {any} */(await sidebarProjects(database({rows,deleting:rows[0].id}),{company}));
 assert.deepEqual(moved.agents[0].projects[0].conversations,[late]);
});

test('a folder outside the Company\'s Work sandbox, or one that is not there, cannot be opened',async()=>{
 const db=database();
 for(const folder of ['../other','/etc','.ssh','tidewater/../../x',''])
  assert.deepEqual(await actOnProject(db,{company,agent,act:'make',folder}),{error:'projectFolderRefused',status:400},folder);
 assert.deepEqual(await projectFolders(db,{company,agent,folder:'../..'}),{error:'projectInvalid',status:400});
 // The Engine checks no folder: one that is not there is refused before it is asked.
 assert.deepEqual(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/nowhere'}),{error:'projectFolderMissing',status:404});
 assert.equal(fake.settings.chat.projects.get(profile)?.list.length??0,0);
});

test('rename, colour, active, hide and delete act on the Engine\'s own project; deleting leaves the files',async()=>{
 const db=database();
 const {project:id}=/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}));
 assert.deepEqual(await actOnProject(db,{company,agent,act:'rename',id,name:'Tidewater launch'}),{done:true});
 assert.deepEqual(await actOnProject(db,{company,agent,act:'colour',id,color:'rose'}),{done:true});
 assert.deepEqual(await actOnProject(db,{company,agent,act:'active',id,on:true}),{done:true});
 assert.deepEqual(names(await sidebarProjects(db,{company})),['Tidewater launch tidewater/launch rose active []']);
 assert.deepEqual(await actOnProject(db,{company,agent,act:'hidden',id,on:true}),{done:true});
 assert.deepEqual(names(await sidebarProjects(db,{company})),['Tidewater launch tidewater/launch rose hidden active []']);
 assert.deepEqual(await actOnProject(db,{company,agent,act:'colour',id,color:'orange'}),{error:'projectInvalid',status:400});
 // The Engine holds it; gtmworks's answer is read back from there.
 assert.equal(fake.settings.chat.projects.get(profile).list[0].name,'Tidewater launch');
 assert.deepEqual(await actOnProject(db,{company,agent,act:'delete',id}),{done:true});
 assert.deepEqual(names(await sidebarProjects(db,{company})),[]);
 assert.deepEqual(fake.settings.files.get(`${work}/tidewater/launch`)?.map((/** @type {any} */ entry)=>entry.name),['reels.md'],'the files stay');
 // Undo puts it back, with its name and colour.
 assert.equal((/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch',name:'Tidewater launch',color:'rose'}))).done,true);
 assert.deepEqual(names(await sidebarProjects(db,{company})),['Tidewater launch tidewater/launch rose []']);
 assert.deepEqual(await actOnProject(db,{company,agent,act:'delete',id}),{error:'projectNotFound',status:404});
});

test('IDEA.md is written and read back, and "Generate idea" fills it, never over an idea saved meanwhile',async()=>{
 const db=database();
 const {project:id}=/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}));
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'',exists:false});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'# Launch\n\nReels first.\n'}),{saved:true});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'# Launch\n\nReels first.\n',exists:true});
 // Written again, the file is replaced whole.
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Second.\n'}),{saved:true});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'Second.\n',exists:true});
 const generated=/** @type {any} */(await generateIdea(db,{company,agent,id}));
 assert.equal(generated.text,'A spring plan for the cold brew.\n\n- One launch post a week\n');
 assert.match(fake.settings.chat.oneshotAsked.input,/reels\.md/,'told what the folder holds');
 assert.doesNotMatch(fake.settings.chat.oneshotAsked.input,/IDEA\.md/);
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:generated.text,exists:true});
 // An idea saved while the model writes (another panel, the Agent) is never replaced by the late answer.
 fake.settings.chat.beforeOneshot=async()=>{ assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Saved meanwhile.\n'}),{saved:true}); };
 assert.deepEqual(await generateIdea(db,{company,agent,id}),{error:'projectIdeaChanged',status:409});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'Saved meanwhile.\n',exists:true});
 // One landing after the model answered, as the file is placed, is kept too: the sandbox checks it in the same script.
 fake.settings.beforeLibraryUpload=async()=>{ fake.settings.fileBytes.set(`${work}/tidewater/launch/IDEA.md`,{body:Buffer.from('The Agent wrote this.\n')}); };
 assert.deepEqual(await generateIdea(db,{company,agent,id}),{error:'projectIdeaChanged',status:409});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'The Agent wrote this.\n',exists:true});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'x'.repeat(70000)}),{error:'projectIdeaTooLong',status:413});
 fake.settings.sandboxDown=true;
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'later'}),{error:'projectSandboxStopped',status:503});
});

test('an idea typed over an older one never replaces words saved meanwhile, and a save sent twice is one save',async()=>{
 const db=database(); const file=`${work}/tidewater/launch/IDEA.md`;
 const {project:id}=/** @type {any} */(await actOnProject(db,{company,agent,act:'make',folder:'tidewater/launch'}));
 // Two people open it while there is none: the second to save is told, and the first one's words stay.
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Mine.',was:null}),{saved:true});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Theirs.',was:null}),{error:'projectIdeaChanged',status:409});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'Mine.',exists:true});
 // The next save, over the one just kept; and that save sent again as its answer was lost.
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Mine, longer.',was:'Mine.'}),{saved:true});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Mine, longer.',was:'Mine.'}),{saved:true});
 // The Agent wrote it from its own side.
 fake.settings.fileBytes.set(file,{body:Buffer.from('The Agent wrote this.')});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Mine, longest.',was:'Mine, longer.'}),{error:'projectIdeaChanged',status:409});
 assert.deepEqual(await readIdea(db,{company,agent,id}),{text:'The Agent wrote this.',exists:true});
 // A file holding a byte that is no letter, which reading stands in for, is still the idea that was read.
 fake.settings.fileBytes.set(file,{body:Buffer.from([0x43,0x61,0x66,0xe9])});
 const read=/** @type {any} */(await readIdea(db,{company,agent,id}));
 assert.equal(read.text,'Caf\ufffd');
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'Edited here.',was:read.text}),{saved:true});
 assert.deepEqual(await writeIdea(db,{company,agent,id,text:'x',was:7}),{error:'projectInvalid',status:400});
});

test('a Viewer and an Agent the person does not see get no project',async()=>{
 assert.deepEqual(await sidebarProjects(database({writer:false}),{company}),{error:'projectNotAllowed',status:403});
 assert.deepEqual(await actOnProject(database({writer:false}),{company,agent,act:'make',folder:'tidewater/launch'}),{error:'projectNotAllowed',status:403});
 assert.deepEqual(await actOnProject(database(),{company,agent:hidden,act:'make',folder:'tidewater/launch'}),{error:'projectNotFound',status:404});
 assert.deepEqual(await readIdea(database(),{company,agent:hidden,id:'p_1'}),{error:'projectNotFound',status:404});
});

test('the folder of the files people sent in private Conversations is a project\'s folder for an Administrator alone',async()=>{
 fake.settings.files.set(work,[{name:'attachments',isFolder:true},{name:'tidewater',isFolder:true}]);
 fake.settings.files.set(`${work}/attachments`,[{name:'IDEA.md',size:6,mtime:1763500000}]);
 const member=database(), administrator=database({owner:true});
 const gone={error:'projectFolderMissing',status:404};
 assert.deepEqual(await projectFolders(member,{company,agent,folder:''}),{folders:[{name:'tidewater',project:null}]});
 assert.deepEqual(await projectFolders(member,{company,agent,folder:'attachments'}),gone);
 assert.deepEqual(await actOnProject(member,{company,agent,act:'make',folder:'attachments'}),gone);
 assert.deepEqual(/** @type {any} */(await projectFolders(administrator,{company,agent,folder:''})).folders.map((/** @type {any} */ folder)=>folder.name),['attachments','tidewater']);
 const made=/** @type {any} */(await actOnProject(administrator,{company,agent,act:'make',folder:'attachments'}));
 assert.equal(made.done,true);
 assert.deepEqual(await readIdea(member,{company,agent,id:made.project}),gone);
 assert.deepEqual(await writeIdea(member,{company,agent,id:made.project,text:'mine'}),gone);
});
