import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { forgetTurns } from '../lib/engine/turns.mjs';
import { actOnProject, sidebarProjects } from '../lib/conversation-projects.mjs';
import { forgetProjectMarks, heldProjectMarks, refreshProjectMarks } from '../lib/project-marks.mjs';

// A project another Member makes or changes shows in this person's sidebar without a reload (#1692): behind the sidebar's
// poll, at most once per 15 seconds per Company, the web server asks each Agent's profile for its `projects.list` alone
// and holds a mark of it in memory; the poll's answer carries the marks of the Agents the reader sees, and the sidebar
// reads the projects again (list and tree) only when a mark differs from the one of what it drew. Nothing is stored.
const company='10000000-0000-0000-0000-000000000001';
const lead='3a000000-0000-0000-0000-000000000021';
const twin='3a000000-0000-0000-0000-000000000022';
const ads='3a000000-0000-0000-0000-000000000031';
const hex=(/** @type {string} */ id)=>id.replaceAll('-','');
const leadProfile=`ag-${hex(lead)}`, adsProfile=`ag-${hex(ads)}`;
const work=(/** @type {string} */ profile)=>`/opt/data/work/${profile}`;

const fake=await engineServing(company);
for(const profile of [leadProfile,adsProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
after(()=>{ forgetTurns(); return fake.close(); });
beforeEach(()=>{
 forgetProjectMarks();
 fake.settings.chat.projects.clear();
 fake.settings.chat.projectsAsked.length=0; fake.settings.rosterReads.length=0; fake.settings.rosterGone=false;
 for(const profile of [leadProfile,adsProfile]) fake.settings.files.set(work(profile),[{name:'launch',isFolder:true},{name:'spring',isFolder:true}]);
 for(const profile of [leadProfile,adsProfile]) for(const folder of ['launch','spring']) fake.settings.files.set(`${work(profile)}/${folder}`,[]);
});

/** The web server's own database: the Company's Agents with a profile (two on the lead's), or a read of them that fails. */
function service({agentsFail=false}={}) {
 return {
  rpc:(/** @type {string} */ name)=>{
   if(name!=='routine_agents') throw new Error(`unexpected ${name}`);
   const filters=/** @type {[string,unknown][]} */([]);
   /** @type {any} */ const builder={eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>{ filters.push([column,value]); return builder; },
    range:async()=>agentsFail?{data:null,error:{message:'agents read refused'}}:({data:[{company_id:company,agent_id:lead,profile:leadProfile},{company_id:company,agent_id:twin,profile:leadProfile},
     {company_id:company,agent_id:ads,profile:adsProfile}].filter(row=>filters.every(([column,value])=>/** @type {any} */(row)[column]===value)),error:null})};
   return builder;
  },
 };
}
/** A Member's own session, who writes Conversations and sees the lead Agent. */
function member() {
 /** @type {any} */ const chain={select:()=>chain,eq:()=>chain,order:()=>chain,gt:()=>chain,limit:()=>chain,
  maybeSingle:async()=>({data:null,error:null}),then:(/** @type {any} */ done)=>done({data:[],error:null})};
 return {from:()=>chain,rpc:async(/** @type {string} */ name)=>{
  if(name==='conversation_can_write') return {data:true,error:null};
  if(name==='company_app_agents') return {data:[{agent:lead,name:'Mira',profile:leadProfile}],error:null};
  if(name==='company_engine_target') return {data:[{profile:`co-${hex(company)}`,profiles:[leadProfile,adsProfile]}],error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
}
// The plugin tells every profile's projects in one read (#4510).
const told=()=>fake.settings.rosterReads.filter(read=>read.what==='projects');
const asked=(/** @type {string} */ method)=>fake.settings.chat.projectsAsked.filter((/** @type {any} */ call)=>call.method===method).length;

test('nothing of the projects is asked of the Engine until a poll asks for a read',async()=>{
 await actOnProject(member(),{company,agent:lead,act:'make',folder:'launch'});
 fake.settings.chat.projectsAsked.length=0;
 await new Promise(resolve=>setTimeout(resolve,50));
 assert.deepEqual(heldProjectMarks(company,[lead,ads]),{},'no mark is held');
 assert.equal(fake.settings.chat.projectsAsked.length,0,'with no poll, the Engine is asked nothing');
});

test('a poll\'s read asks for every profile\'s projects at once, never projects.tree, and holds one mark per Agent',async()=>{
 await refreshProjectMarks(company,{db:service()});
 assert.deepEqual(told().map(read=>read.profiles),[[leadProfile,adsProfile]],'one read of them all: the twin shares the lead\'s');
 assert.equal(fake.settings.chat.projectsAsked.length,0,'and no Agent is asked by itself');
 const marks=heldProjectMarks(company,[lead,twin,ads]);
 assert.deepEqual(Object.keys(marks).sort(),[lead,twin,ads].sort());
 assert.equal(marks[lead],marks[twin],'two Agents on one profile share its projects');
 // Only the Agents the reader sees are told.
 assert.deepEqual(Object.keys(heldProjectMarks(company,[ads])),[ads]);
});

test('an Engine whose plugin does not tell them is asked for each profile\'s projects.list, with the same marks',async()=>{
 await actOnProject(member(),{company,agent:lead,act:'make',folder:'launch'});
 await refreshProjectMarks(company,{db:service()});
 const marks=heldProjectMarks(company,[lead,twin,ads]);
 forgetProjectMarks(); fake.settings.rosterGone=true; fake.settings.chat.projectsAsked.length=0;
 await refreshProjectMarks(company,{db:service()});
 assert.equal(asked('projects.list'),2,'one list per profile');
 assert.equal(asked('projects.tree'),0);
 assert.deepEqual(heldProjectMarks(company,[lead,twin,ads]),marks);
});

test('however many polls ask within 15 seconds, the Engine is asked once',async()=>{
 const now=Date.now();
 await Promise.all([refreshProjectMarks(company,{db:service(),now:()=>now}),refreshProjectMarks(company,{db:service(),now:()=>now})]);
 for(let poll=1;poll<6;poll++) await refreshProjectMarks(company,{db:service(),now:()=>now+poll*2_500});
 assert.equal(told().length,1,'many tabs polling: one read');
 await refreshProjectMarks(company,{db:service(),now:()=>now+15_000});
 assert.equal(told().length,2,'the next read 15 seconds after the last');
 assert.equal(fake.settings.chat.projectsAsked.length,0);
});

test('a project another Member makes, renames, colours, hides or deletes changes its Agent\'s mark, as the sidebar\'s own read does',async()=>{
 let now=Date.now();
 const step=async()=>{ now+=15_000; await refreshProjectMarks(company,{db:service(),now:()=>now}); return heldProjectMarks(company,[lead,ads]); };
 const drawn=async()=>{ const read=/** @type {any} */(await sidebarProjects(member(),{company})); return read.agents.find((/** @type {any} */ one)=>one.agent===lead).mark; };
 const first=await step();
 assert.equal(first[lead],await drawn(),'the poll\'s mark is the one of what the sidebar draws');
 const made=/** @type {any} */(await actOnProject(member(),{company,agent:lead,act:'make',folder:'launch'}));
 const seen=new Set([first[lead]]);
 const acts=[{act:'rename',id:made.project,name:'Spring launch'},{act:'colour',id:made.project,color:'violet'},{act:'hidden',id:made.project,on:true},
  {act:'hidden',id:made.project,on:false},{act:'active',id:made.project,on:true},{act:'delete',id:made.project}];
 let mark=(await step())[lead];
 assert.ok(!seen.has(mark),'made'); seen.add(mark);
 assert.equal(mark,await drawn());
 for(const act of acts) {
  await actOnProject(member(),/** @type {any} */({company,agent:lead,...act}));
  const next=await step();
  assert.notEqual(next[lead],mark,`${act.act} changes the mark`);
  assert.equal(next[lead],await drawn(),`${act.act}: the poll's mark is the drawn one's`);
  assert.equal(next[ads],first[ads],'another Agent\'s mark stays');
  mark=next[lead];
 }
 // Deleted again, the projects are as at first.
 assert.equal(mark,first[lead]);
});

test('the next read is 15 seconds after the last one began, however long that read took',async()=>{
 let clock=Date.now();
 const start=clock;
 // The clock moves a second while the read is on its way.
 await refreshProjectMarks(company,{db:service(),now:()=>(clock+=500)});
 assert.equal(told().length,1);
 clock=start+15_000+500-1;
 await refreshProjectMarks(company,{db:service(),now:()=>clock});
 assert.equal(told().length,1,'not before 15 seconds from the start');
 clock=start+15_000+500;
 await refreshProjectMarks(company,{db:service(),now:()=>clock});
 assert.equal(told().length,2,'15 seconds after the last read began, not after it ended');
});

test('a read of the Company\'s Agents that fails keeps every mark held',async()=>{
 let now=Date.now();
 await refreshProjectMarks(company,{db:service(),now:()=>now});
 const first=heldProjectMarks(company,[lead,ads],now);
 assert.equal(Object.keys(first).length,2);
 now+=15_000;
 await refreshProjectMarks(company,{db:service({agentsFail:true}),now:()=>now});
 assert.deepEqual(heldProjectMarks(company,[lead,ads],now),first);
});
