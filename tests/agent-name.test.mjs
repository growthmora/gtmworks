import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { changeAgentName, cleanAgentName } from '../lib/agent-name.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #1569: an Agent renamed from its page in Settings. The name is checked before anything is written (trimmed, 1 to 64
// characters, nothing like a secret), the database checks the person and that no other Agent of the Company has it, the
// plugin's route writes the profile's name to show with its id kept, then the database renames the Agent and logs it.
// A database that fails after the Engine was written gives the Engine its old name back.
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,shared]=['3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021','3b000000-0000-0000-0000-000000000031'];
const writerProfile=`ag-${writer.replaceAll('-','')}`;
const rows=[
 {agent:lead,name:'Lead',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'FAQ Tuesday',connection:'f0000000-0000-0000-0000-000000000021',profile:writerProfile,main:false,own:true},
 {agent:shared,name:'Helper',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false},
];
// The database as the signed-in person and the server reach it (one fake for both): `refuse` names check_agent_setting's
// refusal, `taken` the names other Agents of the Company have, `renameFails` a rename_agent that fails before it commits,
// `renameLost` one that commits and whose answer is lost, `readFails` a read of the stored name that gets no answer;
// every call is kept, and `stored` is the name each Agent has in the database.
const person='20000000-0000-0000-0000-000000000002';
const rename=(db,request)=>changeAgentName(db,{person,...request},{store:db});
function sessions(fake,{refuse=null,taken=['lead','helper'],renameFails=false,renameLost=false,readFails=false}={}) {
 const calls=[];
 const stored=new Map(rows.map(row=>[row.agent,row.name]));
 const db={stored,from:table=>{
  const where={};
  const chain={select:()=>chain,eq:(column,value)=>{ where[column]=value; return chain; },
   maybeSingle:async()=>{ calls.push(['read',{table,...where}]); return readFails?{data:null,error:{message:'TypeError: fetch failed'}}:{data:stored.has(where.id)?{name:stored.get(where.id)}:null,error:null}; }};
  return chain;
 },rpc:async(name,args)=>{
  calls.push([name,args]);
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
  if(name==='company_app_agents') return {data:rows,error:null};
  if(name==='check_agent_setting') return {data:null,error:refuse?{message:refuse}:null};
  if(name==='check_agent_name') return {data:null,error:taken.includes(args.new_name.toLowerCase())?{message:'agentNameTaken'}:null};
  if(name==='rename_agent') {
   if(renameFails) return {data:null,error:{message:'boom'}};
   stored.set(args.agent,args.new_name);
   return renameLost?{data:null,error:{message:'TypeError: fetch failed'}}:{data:args.new_name,error:null};
  }
  return {data:null,error:{message:'unexpected'}};
 }};
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {db,calls};
}
const profileOn=(fake,name,meta={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},display_name:null,description:'',description_auto:true,bot_title:null,...meta});
const serving=async()=>{
 const fake=await engineServing(company);
 fake.settings.bundledPlugin=true;
 profileOn(fake,companyProfile(company));
 profileOn(fake,writerProfile,{display_name:'FAQ Tuesday'});
 return fake;
};

test('a name is trimmed, 1 to 64 characters, and nothing like a secret', () => {
 assert.deepEqual(cleanAgentName('  Docs Desk '),{state:'ok',name:'Docs Desk'});
 assert.deepEqual(cleanAgentName('x'.repeat(64)),{state:'ok',name:'x'.repeat(64)});
 assert.deepEqual(cleanAgentName('   '),{state:'empty'});
 assert.deepEqual(cleanAgentName(7),{state:'empty'});
 assert.deepEqual(cleanAgentName('x'.repeat(65)),{state:'tooLong'});
 assert.deepEqual(cleanAgentName(`sk-${'A'.repeat(30)}`),{state:'secret'});
});

test('a Manager\'s rename writes the profile\'s name to show, keeps its id, then renames the Agent in the database', async () => {
 const fake=await serving();
 try {
  const {db,calls}=sessions(fake);
  assert.deepEqual(await rename(db,{company,agent:writer,name:' Docs Desk '}),{state:'written',name:'Docs Desk'});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Docs Desk');
  assert.deepEqual(fake.settings.agentRenames,[{profile:writerProfile,name:'Docs Desk'}],'one write, on the Agent\'s own profile');
  assert.ok(fake.settings.profiles.has(writerProfile),'the profile keeps its id');
  assert.deepEqual(calls.filter(([name])=>['check_agent_setting','check_agent_name','rename_agent'].includes(name)).map(([name,args])=>[name,args.new_name??null]),
   [['check_agent_setting',null],['check_agent_name','Docs Desk'],['rename_agent','Docs Desk']]);
  // The main Agent's profile is its own too, and showed no name before.
  assert.deepEqual(await rename(db,{company,agent:lead,name:'Chief'}),{state:'written',name:'Chief'});
  assert.equal(fake.settings.profiles.get(companyProfile(company)).display_name,'Chief');
 } finally { await fake.close(); }
});

test('an empty, long, secret-like or taken name, a person below Manager and a shared profile are refused before the Engine is written', async () => {
 const fake=await serving();
 try {
  const {db,calls}=sessions(fake);
  for(const [name,state] of [['  ','empty'],['x'.repeat(65),'tooLong'],[`password: hunter2hunter2`,'secret'],['lead','taken'],['HELPER','taken']])
   assert.deepEqual(await rename(db,{company,agent:writer,name}),{state,name:null},name);
  assert.deepEqual(await rename(db,{company,agent:shared,name:'Other'}),{state:'notOwn',name:null});
  const refused=sessions(fake,{refuse:'agentSettingNotAllowed'});
  assert.deepEqual(await rename(refused.db,{company,agent:writer,name:'Docs Desk'}),{state:'notAllowed',name:null});
  assert.deepEqual(await rename(db,{company,agent:'writer',name:'Docs Desk'}),{state:'invalid',name:null});
  assert.deepEqual(fake.settings.agentRenames,[],'the Engine was never asked');
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'FAQ Tuesday');
  assert.ok(!calls.concat(refused.calls).some(([name])=>name==='rename_agent'),'the database renamed nothing');
 } finally { await fake.close(); }
});

test('a name another Company\'s profile shows on a shared Engine is free: the database alone says what this Company has', async () => {
 const fake=await serving();
 try {
  profileOn(fake,`ag-${'e'.repeat(32)}`,{display_name:'Docs Desk'});
  const {db}=sessions(fake);
  assert.deepEqual(await rename(db,{company,agent:writer,name:'docs desk'}),{state:'written',name:'docs desk'});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'docs desk');
 } finally { await fake.close(); }
});

test('a database that fails after the Engine was written gives the Engine its old name back; an Engine that fails is that state', async () => {
 const fake=await serving();
 try {
  const failing=sessions(fake,{renameFails:true});
  assert.deepEqual(await rename(failing.db,{company,agent:writer,name:'Docs Desk'}),{state:'failed',name:null});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'FAQ Tuesday');
  assert.deepEqual(fake.settings.agentRenames,[{profile:writerProfile,name:'Docs Desk'},{profile:writerProfile,name:'FAQ Tuesday'}]);
  fake.settings.agentRenameFail=true;
  const {db,calls}=sessions(fake);
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'failed',name:null});
  assert.ok(!calls.some(([name])=>name==='rename_agent'));
 } finally { await fake.close(); }
});

test('two renames of one Company at once run one after the other, so the Engine and the database end on the same name', async () => {
 const fake=await serving();
 try {
  const {db,calls}=sessions(fake);
  // The database answers a rename late, as a slow PostgREST call would; the second save must not write the Engine meanwhile.
  let kept='FAQ Tuesday';
  const slow={rpc:async(name,args)=>{
   if(name!=='rename_agent') return db.rpc(name,args);
   calls.push([name,args]); await new Promise(resolve=>setTimeout(resolve,50)); kept=args.new_name; return {data:args.new_name,error:null};
  }};
  const both=await Promise.all([rename(slow,{company,agent:writer,name:'Docs Desk'}),rename(slow,{company,agent:writer,name:'Desk Two'})]);
  assert.deepEqual(both,[{state:'written',name:'Docs Desk'},{state:'written',name:'Desk Two'}]);
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,kept,'the Engine and the database say one name');
  assert.equal(kept,'Desk Two');
  const order=calls.filter(([name])=>name==='check_agent_name'||name==='rename_agent').map(([name,args])=>`${name}:${args.new_name}`);
  assert.deepEqual(order,['check_agent_name:Docs Desk','rename_agent:Docs Desk','check_agent_name:Desk Two','rename_agent:Desk Two']);
 } finally { await fake.close(); }
});

test('an Engine answer lost after the write is asked again: the name it holds is kept in the database too', async () => {
 const fake=await serving();
 try {
  fake.settings.agentRenameAnswers=['lose'];
  const {db,calls}=sessions(fake);
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'written',name:'Docs Desk'});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Docs Desk');
  assert.ok(calls.some(([name,args])=>name==='rename_agent'&&args.new_name==='Docs Desk'));
 } finally { await fake.close(); }
});

test('an Engine that never answers gets its old name back; when that is not answered either, the save says the two may differ', async () => {
 const fake=await serving();
 try {
  fake.settings.agentRenameAnswers=['lose','fail'];
  const {db,calls}=sessions(fake);
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'unreachable',name:null});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'FAQ Tuesday','the Engine has its old name back');
  fake.settings.agentRenameAnswers=['lose','fail','fail','fail'];
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'unsettled',name:null});
  assert.ok(!calls.some(([name])=>name==='rename_agent'),'the database renamed nothing');
  // The next save writes both again.
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'written',name:'Docs Desk'});
 } finally { await fake.close(); }
});

test('a database refusal whose give-back the Engine does not answer is said as unsettled, not as the refusal', async () => {
 const fake=await serving();
 try {
  fake.settings.agentRenameAnswers=['ok','fail','fail'];
  const failing=sessions(fake,{renameFails:true});
  assert.deepEqual(await rename(failing.db,{company,agent:writer,name:'Docs Desk'}),{state:'unsettled',name:null});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Docs Desk');
  fake.settings.agentRenameAnswers=['ok','fail'];
  const again=sessions(fake,{renameFails:true});
  assert.deepEqual(await rename(again.db,{company,agent:writer,name:'Desk Two'}),{state:'failed',name:null},'a give-back answered on its second try');
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Docs Desk','the Engine shows the name it had');
 } finally { await fake.close(); }
});

test('a database rename whose answer is lost is read back: kept, it is the rename done; unread, the save is unsettled and the Engine keeps the new name', async () => {
 const fake=await serving();
 try {
  const lost=sessions(fake,{renameLost:true});
  assert.deepEqual(await rename(lost.db,{company,agent:writer,name:'Docs Desk'}),{state:'written',name:'Docs Desk'});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Docs Desk','the Engine is not given its old name back');
  assert.equal(lost.db.stored.get(writer),'Docs Desk');
  const unread=sessions(fake,{renameLost:true,readFails:true});
  assert.deepEqual(await rename(unread.db,{company,agent:writer,name:'Desk Two'}),{state:'unsettled',name:null});
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Desk Two','an unknown commit leaves the Engine as it is');
  // The database's own refusal is a refusal: nothing is read back, and the Engine has its name back.
  const taken=sessions(fake);
  const refusing={...taken.db,rpc:async(name,args)=>name==='rename_agent'?{data:null,error:{message:'agentNameTaken'}}:taken.db.rpc(name,args)};
  assert.deepEqual(await rename(refusing,{company,agent:writer,name:'Third'}),{state:'taken',name:null});
  assert.ok(!taken.calls.some(([name])=>name==='read'));
  assert.equal(fake.settings.profiles.get(writerProfile).display_name,'Desk Two');
 } finally { await fake.close(); }
});

test('the database rename is the server\'s, naming the person, and a request names one', async () => {
 const fake=await serving();
 try {
  const {db,calls}=sessions(fake);
  assert.deepEqual(await changeAgentName(db,{company,agent:writer,name:'Docs Desk'},{store:db}),{state:'invalid',name:null},'no person');
  assert.deepEqual(await changeAgentName(db,{company,agent:writer,name:'Docs Desk',person},{store:null}),{state:'failed',name:null},'no server key');
  assert.deepEqual(fake.settings.agentRenames,[]);
  assert.deepEqual(await rename(db,{company,agent:writer,name:'Docs Desk'}),{state:'written',name:'Docs Desk'});
  assert.deepEqual(calls.find(([name])=>name==='rename_agent')[1],{c:company,agent:writer,new_name:'Docs Desk',actor:person});
 } finally { await fake.close(); }
});
