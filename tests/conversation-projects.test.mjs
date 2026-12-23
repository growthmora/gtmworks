import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { forgetListeners } from '../lib/engine/transport.mjs';
import { changeProject, deleteProject, forgetTurns, generateIdea, makeProject, openTurns, readProjects, sendTurn, turnEvents } from '../lib/engine/turns.mjs';

// A folder of an Agent's work folder as one of the Engine's own projects (#1497), driven through the socket holder as
// gtmworks drives it, against the Hermes wire fake as section 7 of docs/engine-probes/conversation-socket.md recorded the
// pinned Engine. Each case acts as gtmworks does and reads what a person's sidebar reads; none names a socket method.

const PROFILE='chat';
const KEY='test-only-key';
let fake; let connection;
before(async()=>{
 fake=await fakeHermes();
 for(const profile of [PROFILE,'other']) fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 // The model its Conversations run on is offered by a switched-on provider (#2103).
 fake.settings.defaultCredentials['openai-codex']='test-only-codex-token';
 fake.settings.subscriptionModels['openai-codex']=['fake-model'];
 connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY,profile:PROFILE};
});
after(()=>{ forgetTurns(); return fake.close(); });
beforeEach(()=>{ forgetTurns(); forgetListeners(); fake.settings.chat.projects.clear(); });

async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}
const shown=read=>read.state==='found'?read.projects.map(project=>`${project.name} ${project.folder} ${project.color??'-'}${project.hidden?' hidden':''}${project.id===read.active?' active':''}`):read.state;

test('a folder of the Agent\'s work folder becomes the Engine\'s project, named after the folder and given the first free colour',async()=>{
 assert.deepEqual(shown(await readProjects(connection)),[]);
 const made=await makeProject(connection,{folder:'tidewater/spring-plan'});
 assert.equal(made.state,'made');
 const second=await makeProject(connection,{folder:'brand-voice'});
 assert.equal(second.state,'made');
 assert.deepEqual(shown(await readProjects(connection)),['spring-plan tidewater/spring-plan indigo','brand-voice brand-voice violet']);
 // The Engine holds it in the profile's own store, at the path the work sandbox gives the folder.
 assert.equal(fake.settings.chat.projects.get(PROFILE).list[0].primary_path,'/work/chat/tidewater/spring-plan');
 assert.deepEqual(shown(await readProjects({...connection,profile:'other'})),[]);
});

// Every page's sidebar reads every Agent's projects, and grouping an Agent's sessions goes through all of them: 450 of the
// 480 ms it waited for eleven Agents with no project (#4309).
test('an Agent\'s sessions are grouped only when it has a project shown',async()=>{
 const {projectsAsked}=fake.settings.chat;
 const asked=async()=>{ projectsAsked.length=0; const read=await readProjects(connection); return [projectsAsked.map(one=>one.method),read.state==='found'?read.projects.map(one=>one.hidden):read.state]; };
 assert.deepEqual(await asked(),[['projects.list'],[]]);
 const {project}=/** @type {any} */(await makeProject(connection,{folder:'launch'}));
 assert.deepEqual(await asked(),[['projects.list','projects.tree'],[false]]);
 await changeProject(connection,{id:project,hidden:true});
 assert.deepEqual(await asked(),[['projects.list'],[true]],'a hidden one groups none');
});

test('a folder that is already a project is not made again',async()=>{
 await makeProject(connection,{folder:'launch'});
 assert.deepEqual(await makeProject(connection,{folder:'launch'}),{state:'taken'});
});

test('a folder outside the Agent\'s own work folder is neither made nor read as a project',async()=>{
 for(const folder of ['../other/x','/etc','','.hidden','a/../../b']) assert.deepEqual(await makeProject(connection,{folder}),{state:'refused'},folder);
 assert.equal(fake.settings.chat.projects.get(PROFILE)?.list.length??0,0);
 // A project the Engine holds elsewhere (made by another of Hermes's apps) is not one gtmworks shows or opens.
 fake.settings.chat.projects.set(PROFILE,{list:[
  {id:'p_out',name:'home',primary_path:'/home/pn/notes',color:null,archived:false,folders:[]},
  {id:'p_other',name:'theirs',primary_path:'/work/other/x',color:null,archived:false,folders:[]}],active:null});
 assert.deepEqual(shown(await readProjects(connection)),[]);
 const conversation=randomUUID();
 assert.deepEqual(await openTurns(connection,{conversation,session:null,project:'p_out'}),{state:'noProject'});
});

test('rename, colour, active and hide act on the Engine\'s own project; delete removes it and nothing of the folder',async()=>{
 const {project}=/** @type {any} */(await makeProject(connection,{folder:'launch'}));
 assert.equal((await changeProject(connection,{id:project,name:'Tidewater launch'})).state,'changed');
 assert.equal((await changeProject(connection,{id:project,color:'rose'})).state,'changed');
 assert.equal((await changeProject(connection,{id:project,active:true})).state,'changed');
 assert.deepEqual(shown(await readProjects(connection)),['Tidewater launch launch rose active']);
 assert.equal((await changeProject(connection,{id:project,hidden:true})).state,'changed');
 assert.deepEqual(shown(await readProjects(connection)),['Tidewater launch launch rose hidden active']);
 assert.equal((await changeProject(connection,{id:project,hidden:false,active:false})).state,'changed');
 assert.deepEqual(shown(await readProjects(connection)),['Tidewater launch launch rose']);
 // A colour that is not one of the faces' eight is refused before the Engine is asked.
 assert.equal((await changeProject(connection,{id:project,color:'orange'})).state,'refused');
 assert.equal((await deleteProject(connection,{id:project})).state,'deleted');
 assert.deepEqual(shown(await readProjects(connection)),[]);
 assert.equal((await deleteProject(connection,{id:project})).state,'missing');
 assert.equal((await changeProject(connection,{id:project,name:'x'})).state,'missing');
});

test('a Conversation started in a project works in its folder, and the project lists it',async()=>{
 const {project}=/** @type {any} */(await makeProject(connection,{folder:'tidewater/launch'}));
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:null,project});
 assert.equal(opened.state,'open');
 const stored=/** @type {any} */(opened).session;
 assert.equal(fake.settings.sessions.get(stored).cwd,'/work/chat/tidewater/launch');
 await sendTurn({conversation,text:'REPLY in the folder'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'),'the Turn to end');
 const read=/** @type {any} */(await readProjects(connection));
 assert.deepEqual(read.projects[0].sessions,[stored]);
 // One started in no project keeps the Agent's own start.
 const plain=randomUUID();
 const other=/** @type {any} */(await openTurns(connection,{conversation:plain,session:null}));
 assert.equal(fake.settings.sessions.get(other.session).cwd,'~');
 // A project deleted since is not opened.
 await deleteProject(connection,{id:project});
 assert.deepEqual(await openTurns(connection,{conversation:randomUUID(),session:null,project}),{state:'noProject'});
});

test('"Generate idea" asks the Agent\'s own model once, with the project\'s name and what its folder holds',async()=>{
 const generated=await generateIdea(connection,{name:'Tidewater launch',files:['brief.md','reels']});
 assert.deepEqual(generated,{state:'written',text:'A spring plan for the cold brew.\n\n- One launch post a week'});
 const asked=fake.settings.chat.oneshotAsked;
 assert.equal(asked.profile,PROFILE);
 assert.match(asked.input,/Tidewater launch/);
 assert.match(asked.input,/brief\.md/);
 fake.settings.chat.oneshot='';
 assert.deepEqual(await generateIdea(connection,{name:'x',files:[]}),{state:'empty'});
 fake.settings.chat.oneshot='A spring plan for the cold brew.\n\n- One launch post a week';
});

test('an Engine that does not answer reads as unreachable, never as no projects',async()=>{
 const away={...connection,managementAddress:'http://127.0.0.1:9',address:'http://127.0.0.1:9'};
 assert.deepEqual(await readProjects(away),{state:'unreachable'});
 assert.deepEqual(await makeProject(away,{folder:'x'}),{state:'unreachable'});
});
