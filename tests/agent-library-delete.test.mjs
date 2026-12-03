import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { deleteAgentFile, listAgentFiles } from '../lib/engine/files.mjs';
import { agentFileDelete } from '../lib/agent-files.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';

// #1260: a person who opens an Agent's Library deletes a file or an empty folder of its generated images or videos,
// through the Engine's own `DELETE /api/files` and never anything else on the Engine's disk. The work folder has no Engine
// route that writes it (docs/engine-probes/library-writes.md): its delete is gtmworks's plugin's (#1263,
// tests/agent-library-writes.test.mjs), and the Engine's own delete is never asked there. A path
// or a name that would leave the folder, and a link the folder holds to somewhere else, are never asked about. The
// database checks the Role first and logs one row with who and the path.
const company='10000000-0000-0000-0000-000000000001';
const agent='3a000000-0000-0000-0000-000000000021';
const person='9a000000-0000-0000-0000-000000000001';
const profile=`ag-${agent.replaceAll('-','')}`;
const home=`/opt/data/profiles/${profile}`;
const work=`/opt/data/work/${profile}`;
const images=`${home}/cache/generated/images`;
const videos=`${home}/cache/generated/videos`;
const mtime=1763500000;

const require=createRequire(import.meta.url);
const [permissions,service,appOrigin,rules]=[await import('../lib/route-permissions.mjs'),await import('../lib/agent-files.mjs'),await import('../lib/app-origin.mjs'),await import('../lib/library-rules.mjs')];
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process,console,JSON});
 return exports;
}

async function engine() {
 const fake=await engineServing(company);
 // gtmworks's plugin is loaded, as the install mounts it (#1056).
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[{name:'brief.md',size:4,mtime}]);
 fake.settings.fileBytes.set(`${work}/brief.md`,{body:'kept'});
 fake.settings.images.set(profile,[{name:'promo.png',size:3,mtime},{name:'drafts',isFolder:true},{name:'old',isFolder:true}]);
 fake.settings.files.set(`${images}/drafts`,[{name:'one.png',size:1,mtime}]);
 fake.settings.files.set(`${images}/old`,[]);
 fake.settings.videos.set(profile,[{name:'clip.mp4',size:5,mtime}]);
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {fake,at:{address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'}};
}
const names=async(at,folder,root)=>(await listAgentFiles(at,folder,root)).entries?.map(entry=>entry.name);

// The database as the signed-in person reaches it: their Role, the Agents they see, the check and the log.
function database({role='owner',agents=[{agent,name:'Lead',connection:'c',profile,main:true,own:true}],refuse=false,logFails=false}={}) {
 const asked=[]; const logged=[];
 const chain=(/** @type {string} */ table)=>{ const at={select:()=>at,eq:()=>at,is:()=>at,maybeSingle:async()=>({data:table==='members'&&role?{role}:table==='companies'?{id:company}:null,error:null})}; return at; };
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})},from:chain,
  rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name);
   if(name==='company_app_agents') return {data:given.c===company?agents:[],error:null};
   if(name==='check_library_change') return refuse?{data:null,error:{message:'agentLibraryNotAllowed',code:'42501'}}:{data:null,error:null};
   if(name==='log_library_change') { logged.push(given); return logFails?{data:null,error:{message:'down',code:'08006'}}:{data:null,error:null}; }
   return {data:null,error:{message:`unexpected ${name}`}}; }};
 return {db,asked,logged};
}

test('a file of the generated images or videos is deleted through the Engine, and the folder no longer lists it', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await deleteAgentFile(at,{name:'promo.png',root:'images'}),{state:'deleted'});
  assert.deepEqual(fake.settings.deleted,[{path:`${images}/promo.png`,recursive:false}],'the path the folder listed, never a folder whole');
  assert.ok(!(await names(at,'','images')).includes('promo.png'));
  assert.deepEqual(await deleteAgentFile(at,{name:'clip.mp4',root:'videos'}),{state:'deleted'});
  assert.deepEqual(await names(at,'','videos'),[]);
  assert.equal(fake.settings.deleted.at(-1)?.path,`${videos}/clip.mp4`);
  assert.deepEqual(await deleteAgentFile(at,{folder:'drafts',name:'one.png',root:'images'}),{state:'deleted'},'a file in a folder inside it');
  // A file gone since the folder was read is missing, and the Engine is not asked.
  const asked=fake.settings.deleted.length;
  assert.deepEqual(await deleteAgentFile(at,{name:'promo.png',root:'images'}),{state:'missing'});
  assert.equal(fake.settings.deleted.length,asked);
 } finally { await fake.close(); }
});

test('an empty folder is deleted, and a folder that still holds files is refused, never deleted whole', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await deleteAgentFile(at,{name:'old',root:'images'}),{state:'deleted'});
  assert.deepEqual(await deleteAgentFile(at,{name:'drafts',root:'images'}),{state:'notEmpty'});
  assert.deepEqual(await names(at,'drafts','images'),['one.png'],'its files are kept');
  assert.ok(fake.settings.deleted.every(asked=>asked.recursive===false));
 } finally { await fake.close(); }
});

test('the work folder is never deleted in through the Engine\'s own route, and no root named is no root', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await deleteAgentFile(at,{name:'brief.md'}),{state:'invalid'},'no root is no root');
  assert.deepEqual(await deleteAgentFile(at,{name:'brief.md',root:'work'}),{state:'deleted'},'the plugin deletes it (#1263)');
  assert.deepEqual(fake.settings.deleted,[],'the Engine\'s own delete was never asked');
  assert.deepEqual(fake.settings.libraryWrites.map(write=>write.act),['delete']);
  assert.deepEqual(await names(at),[]);
 } finally { await fake.close(); }
});

test('a path or a name that would leave the Library is refused before the Engine is asked', async () => {
 const {fake,at}=await engine();
 try {
  const before=fake.settings.managementRequests.length;
  for(const file of [
   {folder:'..',name:'MEMORY.md',root:'images'},
   {folder:'../../memories',name:'MEMORY.md',root:'images'},
   {name:'../promo.png',root:'images'},
   {name:'drafts/one.png',root:'images'},
   {name:'/etc/hostname',root:'images'},
   {folder:'/opt/data',name:'config.yaml',root:'images'},
   {name:'.env',root:'images'},
   {name:'',root:'images'},
   {name:'promo.png',root:'cache/generated/images'},
   {name:'promo.png',root:'../images'},
   {name:'a\\b.png',root:'videos'},
  ]) assert.deepEqual(await deleteAgentFile(at,file),{state:'invalid'},JSON.stringify(file));
  assert.equal(fake.settings.managementRequests.length,before,'the Engine was never asked');
 } finally { await fake.close(); }
});

test('a link the folder holds to a file elsewhere is never deleted: the Engine would delete what it points at', async () => {
 const {fake,at}=await engine();
 try {
  // The pinned Engine resolves a link before it deletes (library-writes.md): a link to the profile's memory would delete
  // the memory. Its listing names where it resolves, so the Library never lists it and never names it.
  fake.settings.files.set(`${home}/memories`,[{name:'MEMORY.md',size:6,mtime}]);
  fake.settings.images.set(profile,[{name:'promo.png',size:3,mtime,resolves:`${home}/memories/MEMORY.md`}]);
  assert.deepEqual(await deleteAgentFile(at,{name:'promo.png',root:'images'}),{state:'missing'});
  assert.deepEqual(fake.settings.deleted,[]);
  assert.deepEqual(fake.settings.files.get(`${home}/memories`)?.map(entry=>entry.name),['MEMORY.md']);
  // A link to another file of the same folder is not deleted either: the Engine would delete the file it points at
  // (Codex on #1265), so only an entry that resolves to itself is deleted.
  fake.settings.images.set(profile,[{name:'original.png',size:3,mtime},{name:'alias.png',size:3,mtime,resolves:`${images}/original.png`}]);
  assert.deepEqual(await deleteAgentFile(at,{name:'alias.png',root:'images'}),{state:'missing'});
  assert.deepEqual(fake.settings.deleted,[]);
  assert.deepEqual(await names(at,'','images'),['original.png','alias.png']);
  // A folder that is itself a link elsewhere is not this Library's folder at all.
  fake.settings.resolved.set(`${images}/drafts`,`${home}/memories`);
  fake.settings.images.set(profile,[{name:'drafts',isFolder:true}]);
  assert.deepEqual(await deleteAgentFile(at,{folder:'drafts',name:'MEMORY.md',root:'images'}),{state:'missing'});
  assert.deepEqual(fake.settings.deleted,[]);
 } finally { await fake.close(); }
});

test('an Engine that refuses the key or does not answer is told apart from a file that is gone', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await deleteAgentFile({...at,key:'another-key'},{name:'promo.png',root:'images'}),{state:'refused'});
  assert.deepEqual(await deleteAgentFile({...at,address:'http://127.0.0.1:9',managementAddress:'http://127.0.0.1:9'},{name:'promo.png',root:'images'}),{state:'unreachable'});
  assert.deepEqual(await deleteAgentFile({...at,profile:'ag-nothing'},{name:'promo.png',root:'images'}),{state:'missing'});
 } finally { await fake.close(); }
});

test('the database is asked first, and a deletion leaves one log row with the folder and the path, never the file', async () => {
 const {fake}=await engine();
 try {
  const given=database();
  assert.deepEqual(await agentFileDelete(given.db,{company,agent,folder:'drafts',name:'one.png',root:'images'}),{state:'deleted'});
  assert.deepEqual(given.asked,['company_app_agents','check_library_change','log_library_change']);
  assert.deepEqual(given.logged,[{c:company,agent,act:'deleted',root:'images',path:'drafts/one.png'}]);
  // A person the database refuses changes nothing and logs nothing.
  const refused=database({refuse:true});
  assert.deepEqual(await agentFileDelete(refused.db,{company,agent,name:'promo.png',root:'images'}),{state:'notAllowed'});
  assert.deepEqual(refused.logged,[]);
  assert.ok(fake.settings.deleted.every(asked=>asked.path!==`${images}/promo.png`),'the Engine was never asked');
  // A refusal by the Engine logs nothing either.
  fake.settings.files.set(`${images}/drafts`,[{name:'two.png',size:1,mtime}]);
  const full=database();
  assert.deepEqual(await agentFileDelete(full.db,{company,agent,name:'drafts',root:'images'}),{state:'notEmpty'});
  assert.deepEqual(full.logged,[]);
  // A deletion the Engine made is deleted whatever the log says.
  const down=database({logFails:true});
  const errors=[]; const error=console.error; console.error=line=>errors.push(String(line));
  try { assert.deepEqual(await agentFileDelete(down.db,{company,agent,name:'promo.png',root:'images'}),{state:'deleted'}); } finally { console.error=error; }
  assert.equal(errors.length,1); assert.ok(!errors[0].includes('promo.png'),'the server log names no path');
  // No root, and a path out of the Library, are refused before the database or the Engine is asked.
  for(const request of [{name:'brief.md'},{name:'../x',root:'images'},{folder:'..',name:'x',root:'videos'},{name:'promo.png',root:'elsewhere'}]) {
   const none=database();
   assert.deepEqual(await agentFileDelete(none.db,{company,agent,...request}),{state:'invalid'},JSON.stringify(request));
   assert.deepEqual(none.asked,[]);
  }
  // A hidden Agent is not found.
  assert.deepEqual(await agentFileDelete(database({agents:[]}).db,{company,agent,name:'clip.mp4',root:'videos'}),{state:'missing'});
 } finally { await fake.close(); }
});

test('the route deletes for an Owner and a Manager, refuses everyone else, and refuses a path out', async () => {
 const {fake}=await engine();
 try {
  assert.equal(routePermissions['app/api/agent-files/route.ts'].DELETE,'manager','the route table: the Role that opens the Library');
  const {NextRequest}=require('next/server');
  const route=(/** @type {any} */ db)=>load('app/api/agent-files/route.ts',{'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,
   '@/lib/agent-files.mjs':service,'@/lib/app-origin.mjs':appOrigin,'@/lib/library-rules.mjs':rules}).DELETE;
  const ask=(/** @type {any} */ db,/** @type {any} */ body,headers={'content-type':'application/json'})=>route(db)(new NextRequest('http://app.test/api/agent-files',{method:'DELETE',headers,body:JSON.stringify(body)}));
  for(const [role,name] of [['owner','promo.png'],['manager','clip.mp4']]) {
   const given=database({role});
   const response=await ask(given.db,{company,agent,root:name==='clip.mp4'?'videos':'images',name});
   assert.equal(response.status,200,role);
   assert.deepEqual(await response.json(),{deleted:true});
   assert.equal(given.logged.length,1);
  }
  const before=fake.settings.deleted.length;
  for(const role of ['contributor','viewer']) {
   const given=database({role});
   assert.equal((await ask(given.db,{company,agent,root:'images',name:'old'})).status,403,role);
   assert.deepEqual(given.asked,[],'refused before the Agents are read');
  }
  assert.equal((await ask(database().db,{company,agent,root:'images',name:'old'},{'content-type':'text/plain'})).status,403,'JSON only');
  assert.equal((await ask(database().db,{company,agent,root:'images',name:'old'},{'content-type':'application/json',origin:'https://elsewhere.test'})).status,403,'from this site only');
  for(const body of [{company,agent,root:'cache',name:'brief.md'},{company,agent,name:'old'},{company,agent,root:'images',name:'../../memories/MEMORY.md'},
   {company,agent,root:'images',folder:'../..',name:'MEMORY.md'},{company,agent,root:'images',name:'/etc/hostname'},{company,agent,root:'images'},{company:'x',agent,root:'images',name:'old'}])
   assert.equal((await ask(database().db,body)).status,400,JSON.stringify(body));
  assert.equal(fake.settings.deleted.length,before,'the Engine was never asked');
  assert.equal((await ask(database().db,{company,agent,root:'images',name:'drafts'})).status,409);
  assert.deepEqual(await (await ask(database().db,{company,agent,root:'images',name:'drafts'})).json(),{error:'agentLibraryNotEmpty'});
  assert.equal((await ask(database().db,{company,agent,root:'images',name:'gone.png'})).status,404);
  assert.equal((await ask(database({agents:[]}).db,{company,agent,root:'images',name:'old'})).status,404,'a hidden Agent is not found');
  assert.equal((await ask(database().db,{company,agent,root:'images',name:'old'})).status,200);
 } finally { await fake.close(); }
});
