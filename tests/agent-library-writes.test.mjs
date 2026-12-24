import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing } from './engine-records.mjs';
import { deleteAgentFile, downloadAgentFile, listAgentFiles, makeAgentFolder, uploadAgentFile } from '../lib/engine/files.mjs';
import { agentFileDelete, agentFileUpload, agentFolderMake } from '../lib/agent-files.mjs';
import { libraryUploadLimit } from '../lib/library-rules.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';

// #1263: a person who opens an Agent's Library uploads one or several files to its work folder, makes a folder there and
// deletes a file or an empty folder there, through gtmworks's plugin (gtmworks-plugin/library.py), which writes in the
// work sandbox through the profile's ssh workspace, never on the Engine's disk (docs/engine-probes/library-writes.md). A
// path or a name that would leave the Agent's folder is refused before the Engine is asked, and again by the plugin; a
// file over the upload limit is refused with the limit named before it is sent. The database checks the Role first and
// logs one row with who and the path.
const company='10000000-0000-0000-0000-000000000001';
const agent='3a000000-0000-0000-0000-000000000021';
const person='9a000000-0000-0000-0000-000000000001';
const profile=`ag-${agent.replaceAll('-','')}`;
const work=`/opt/data/work/${profile}`;
const mtime=1763500000;
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0,1,2,254,255]);

const require=createRequire(import.meta.url);
const [permissions,service,appOrigin,rules]=[await import('../lib/route-permissions.mjs'),await import('../lib/agent-files.mjs'),await import('../lib/app-origin.mjs'),await import('../lib/library-rules.mjs')];
function load(file,imports) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process,console,JSON,Uint8Array,Number});
 return exports;
}

async function engine({made=true}={}) {
 const fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 if(made) {
  fake.settings.files.set(work,[{name:'brief.md',size:4,mtime},{name:'drafts',isFolder:true},{name:'full',isFolder:true}]);
  fake.settings.fileBytes.set(`${work}/brief.md`,{body:'kept'});
  fake.settings.files.set(`${work}/drafts`,[]);
  fake.settings.files.set(`${work}/full`,[{name:'one.txt',size:1,mtime}]);
 }
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {fake,at:{address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'}};
}
const names=async(at,folder)=>(await listAgentFiles(at,folder)).entries?.map(entry=>entry.name);

function database({role='owner',agents=[{agent,name:'Lead',connection:'c',profile,main:true,own:true}],refuse=false}={}) {
 const asked=[]; const logged=[];
 const chain=(/** @type {string} */ table)=>{ const at={select:()=>at,eq:()=>at,is:()=>at,maybeSingle:async()=>({data:table==='members'&&role?{role}:table==='companies'?{id:company}:null,error:null})}; return at; };
 const db={auth:{getUser:async()=>({data:{user:{id:person}}})},from:chain,
  rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name);
   if(name==='company_app_agents') return {data:given.c===company?agents:[],error:null};
   if(name==='check_library_change') return refuse?{data:null,error:{message:'agentLibraryNotAllowed',code:'42501'}}:{data:null,error:null};
   if(name==='log_library_change') { logged.push(given); return {data:null,error:null}; }
   return {data:null,error:{message:`unexpected ${name}`}}; }};
 return {db,asked,logged};
}

test('an uploaded file is listed and downloads back the same; a new folder is listed and takes an upload', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await uploadAgentFile(at,{name:'shot.png',body:bytes}),{state:'uploaded'});
  const listed=(await listAgentFiles(at)).entries?.find(entry=>entry.name==='shot.png');
  assert.equal(listed?.size,bytes.length,'listed with its size');
  const back=await downloadAgentFile(at,{name:'shot.png'});
  assert.equal(back.state,'found'); assert.deepEqual([...(back.state==='found'?back.body:[])],[...bytes],'the same bytes');
  assert.deepEqual(await makeAgentFolder(at,{name:'brief'}),{state:'made'});
  assert.ok((await names(at)).includes('brief'));
  assert.deepEqual(await uploadAgentFile(at,{folder:'brief',name:'notes.txt',body:new TextEncoder().encode('مسودة')}),{state:'uploaded'});
  assert.deepEqual(await names(at,'brief'),['notes.txt']);
  assert.deepEqual(fake.settings.libraryWrites,[{act:'upload',target:profile,folder:'',name:'shot.png'},{act:'folder',target:profile,folder:'',name:'brief'},
   {act:'upload',target:profile,folder:'brief',name:'notes.txt'}],'each through the plugin, for this profile');
  assert.ok(!fake.settings.managementRequests.some(asked=>/^\/api\/files\/(upload|mkdir)/.test(new URL(asked.path,'http://x').pathname)),'never the Engine\'s own file routes');
 } finally { await fake.close(); }
});

test('a name already there is never written over, and an Agent with no folder yet has it made by its first upload', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await uploadAgentFile(at,{name:'brief.md',body:bytes}),{state:'exists'});
  assert.deepEqual(await makeAgentFolder(at,{name:'drafts'}),{state:'exists'});
  assert.equal(fake.settings.fileBytes.get(`${work}/brief.md`)?.body,'kept');
 } finally { await fake.close(); }
 const empty=await engine({made:false});
 try {
  assert.deepEqual(await names(empty.at),[],'an unmade folder reads empty');
  assert.deepEqual(await uploadAgentFile(empty.at,{name:'first.txt',body:bytes}),{state:'uploaded'});
  assert.deepEqual(await names(empty.at),['first.txt']);
 } finally { await empty.fake.close(); }
});

test('a deleted file is gone; a folder is deleted only when empty; a name gone is missing', async () => {
 const {fake,at}=await engine();
 try {
  assert.deepEqual(await deleteAgentFile(at,{name:'brief.md',root:'work'}),{state:'deleted'});
  assert.ok(!(await names(at)).includes('brief.md'));
  assert.equal(fake.settings.fileBytes.has(`${work}/brief.md`),false,'gone from the sandbox\'s disk');
  assert.deepEqual(await deleteAgentFile(at,{name:'brief.md',root:'work'}),{state:'missing'});
  assert.deepEqual(await deleteAgentFile(at,{name:'full',root:'work'}),{state:'notEmpty'});
  assert.deepEqual(await names(at,'full'),['one.txt'],'its files are kept');
  assert.deepEqual(await deleteAgentFile(at,{folder:'full',name:'one.txt',root:'work'}),{state:'deleted'});
  assert.deepEqual(await deleteAgentFile(at,{name:'full',root:'work'}),{state:'deleted'});
  assert.deepEqual(await names(at),['drafts']);
  assert.deepEqual(fake.settings.deleted,[],'the Engine\'s own delete is never asked in the work folder');
 } finally { await fake.close(); }
});

test('a file and a folder an Agent named with a colon are deleted, and the deletion is logged with their names (#4615)', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'Q1: launch',isFolder:true}]);
  fake.settings.files.set(`${work}/Q1: launch`,[{name:'Report 10:30.md',size:3,mtime}]);
  assert.deepEqual(await names(at),['Q1: launch']);
  assert.deepEqual(await names(at,'Q1: launch'),['Report 10:30.md'],'the folder is not empty, and says what it holds');
  const given=database();
  assert.deepEqual(await service.agentFileDelete(given.db,{company,agent,folder:'Q1: launch',name:'Report 10:30.md',root:'work'}),{state:'deleted'});
  assert.deepEqual(given.logged.map(row=>row.path),['Q1: launch/Report 10:30.md']);
  assert.deepEqual(await deleteAgentFile(at,{name:'Q1: launch',root:'work'}),{state:'deleted'});
  assert.deepEqual(await names(at),[]);
 } finally { await fake.close(); }
});

test('a path or a name that leaves the Agent\'s folder is refused for upload, new folder and delete before the Engine is asked', async () => {
 const {fake,at}=await engine();
 try {
  const before=fake.settings.managementRequests.length;
  const out=[{folder:'..',name:'x'},{folder:'../ag-other',name:'x'},{name:'../x'},{name:'..'},{name:'drafts/x'},{name:'/etc/hostname'},
   {folder:'/opt/data',name:'config.yaml'},{name:'.env'},{folder:'.ssh',name:'x'},{name:''},{name:'a\\b'},{name:'x\u0000y'},{name:'x'.repeat(129)},
   {folder:Array(9).fill('a').join('/'),name:'x'}];
  for(const place of out) {
   assert.deepEqual(await uploadAgentFile(at,{...place,body:bytes}),{state:'invalid'},`upload ${JSON.stringify(place)}`);
   assert.deepEqual(await makeAgentFolder(at,place),{state:'invalid'},`new folder ${JSON.stringify(place)}`);
   assert.deepEqual(await deleteAgentFile(at,{...place,root:'work'}),{state:'invalid'},`delete ${JSON.stringify(place)}`);
  }
  // A person never gives a new name a colon; a file already there may have one (#4615).
  assert.deepEqual(await uploadAgentFile(at,{name:'a:b',body:bytes}),{state:'invalid'});
  assert.deepEqual(await makeAgentFolder(at,{name:'a:b'}),{state:'invalid'});
  // A new folder the Library could not open (a ninth name) is refused too.
  assert.deepEqual(await makeAgentFolder(at,{folder:Array(8).fill('a').join('/'),name:'x'}),{state:'invalid'});
  // Nor one whose whole path is longer than the Library opens, though its parent and its name each pass (Codex, #1283).
  const long=Array(5).fill('a'.repeat(100)).join('/');
  assert.equal(long.length,504);
  assert.deepEqual(await makeAgentFolder(at,{folder:long,name:'b'.repeat(100)}),{state:'invalid'});
  assert.equal(fake.settings.managementRequests.length,before,'the Engine was never asked');
  assert.deepEqual(fake.settings.libraryWrites,[]);
  // The plugin refuses the same on its own (gtmworks-plugin/library.py), for a caller that skipped this guard.
  const asked=await fetch(`${fake.managementAddress}/api/plugins/gtmworks/library-files?profile=${profile}&target=${profile}&folder=..&name=x`,{method:'DELETE',headers:{Authorization:'Bearer test-only-key'}});
  assert.equal(asked.status,422);
 } finally { await fake.close(); }
});

test('a folder that is, or lies behind, a link is not the Agent\'s, and a link is never deleted', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'away',isFolder:true,resolves:'/opt/data/profiles/other/memories'},{name:'alias.md',size:3,mtime,resolves:'/opt/data/profiles/other/memories/MEMORY.md'}]);
  fake.settings.files.set('/opt/data/profiles/other/memories',[{name:'MEMORY.md',size:6,mtime}]);
  fake.settings.files.set(`${work}/away`,[{name:'MEMORY.md',size:6,mtime}]);
  assert.deepEqual(await uploadAgentFile(at,{folder:'away',name:'x.txt',body:bytes}),{state:'missing'});
  assert.deepEqual(await makeAgentFolder(at,{folder:'away',name:'x'}),{state:'missing'});
  assert.deepEqual(await deleteAgentFile(at,{folder:'away',name:'MEMORY.md',root:'work'}),{state:'missing'});
  assert.deepEqual(await deleteAgentFile(at,{name:'alias.md',root:'work'}),{state:'missing'});
  assert.deepEqual(fake.settings.files.get('/opt/data/profiles/other/memories')?.map(entry=>entry.name),['MEMORY.md'],'what the links point at is kept');
 } finally { await fake.close(); }
});

test('a file over the limit is refused with nothing sent, and a stopped sandbox is told apart', async () => {
 const {fake,at}=await engine();
 try {
  assert.equal(libraryUploadLimit,25*1024*1024,'the size a download is served back at');
  assert.match(readFileSync('lib/engine/gtmworks-plugin/library.py','utf8'),/^LIMIT = 25 \* 1024 \* 1024$/m,'the plugin holds the same limit');
  assert.deepEqual(await uploadAgentFile(at,{name:'big.bin',body:new Uint8Array(libraryUploadLimit+1)}),{state:'tooLarge'});
  assert.deepEqual(fake.settings.libraryWrites,[],'the Engine was never asked');
  fake.settings.sandboxDown=true;
  assert.deepEqual(await uploadAgentFile(at,{name:'x.txt',body:bytes}),{state:'sandboxStopped'});
  assert.deepEqual(await makeAgentFolder(at,{name:'x'}),{state:'sandboxStopped'});
  assert.deepEqual(await deleteAgentFile(at,{name:'brief.md',root:'work'}),{state:'sandboxStopped'});
  fake.settings.sandboxDown=false;
  fake.settings.libraryCut=true;
  assert.deepEqual(await uploadAgentFile(at,{name:'x.txt',body:bytes}),{state:'failed'},'a cut upload failed; it is not a stopped sandbox');
  fake.settings.libraryCut=false;
  assert.deepEqual(await uploadAgentFile({...at,key:'another-key'},{name:'x.txt',body:bytes}),{state:'refused'});
  assert.deepEqual(await uploadAgentFile({...at,address:'http://127.0.0.1:9',managementAddress:'http://127.0.0.1:9'},{name:'x.txt',body:bytes}),{state:'unreachable'});
 } finally { await fake.close(); }
});

test('the database is asked first, and each change leaves one log row with the path, never the file', async () => {
 const {fake}=await engine();
 try {
  const given=database();
  assert.deepEqual(await agentFolderMake(given.db,{company,agent,name:'brief'}),{state:'made'});
  assert.deepEqual(await agentFileUpload(given.db,{company,agent,folder:'brief',name:'notes.pdf',body:bytes}),{state:'uploaded'});
  assert.deepEqual(await agentFileDelete(given.db,{company,agent,folder:'brief',name:'notes.pdf',root:'work'}),{state:'deleted'});
  assert.deepEqual(given.logged,[{c:company,agent,act:'folder_made',root:'work',path:'brief'},{c:company,agent,act:'uploaded',root:'work',path:'brief/notes.pdf'},
   {c:company,agent,act:'deleted',root:'work',path:'brief/notes.pdf'}]);
  assert.deepEqual(given.asked.filter(name=>name!=='company_app_agents'),['check_library_change','log_library_change','check_library_change','log_library_change','check_library_change','log_library_change']);
  // A refused person changes nothing and logs nothing.
  const refused=database({refuse:true}); const writes=fake.settings.libraryWrites.length;
  assert.deepEqual(await agentFileUpload(refused.db,{company,agent,name:'x.txt',body:bytes}),{state:'notAllowed'});
  assert.deepEqual(await agentFolderMake(refused.db,{company,agent,name:'x'}),{state:'notAllowed'});
  assert.deepEqual(refused.logged,[]);
  assert.equal(fake.settings.libraryWrites.length,writes,'the Engine was never asked');
  // An Engine refusal logs nothing either.
  const exists=database();
  assert.deepEqual(await agentFileUpload(exists.db,{company,agent,name:'drafts',body:bytes}),{state:'exists'});
  assert.deepEqual(exists.logged,[]);
  // An upload or a new folder anywhere but the work folder, and a path out, are refused before anything is asked.
  for(const ask of [()=>agentFileUpload(database().db,{company,agent,folder:'..',name:'x',body:bytes}),()=>agentFolderMake(database().db,{company,agent,name:'../x'})]) assert.deepEqual(await ask(),{state:'invalid'});
  const none=database();
  assert.deepEqual(await agentFileUpload(none.db,{company,agent,name:'x',body:/** @type {any} */('not bytes')}),{state:'invalid'});
  assert.deepEqual(none.asked,[]);
  assert.deepEqual(await agentFileUpload(database({agents:[]}).db,{company,agent,name:'x.txt',body:bytes}),{state:'missing'},'a hidden Agent is not found');
 } finally { await fake.close(); }
});

test('the routes upload and make a folder for an Owner and a Manager, refuse everyone else, and refuse a file over the limit before it is read', async () => {
 const {fake}=await engine();
 try {
  assert.deepEqual([routePermissions['app/api/agent-files/route.ts'].PUT,routePermissions['app/api/agent-files/route.ts'].POST,routePermissions['app/api/agent-files/route.ts'].DELETE],
   ['manager','manager','manager'],'the route table: the Role that opens the Library');
  const {NextRequest}=require('next/server');
  const route=(/** @type {any} */ db)=>load('app/api/agent-files/route.ts',{'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,
   '@/lib/agent-files.mjs':service,'@/lib/app-origin.mjs':appOrigin,'@/lib/library-rules.mjs':rules});
  const put=(/** @type {any} */ db,/** @type {Record<string,string>} */ query,body=bytes,headers={'content-type':'application/octet-stream'})=>route(db).PUT(new NextRequest(`http://app.test/api/agent-files?${new URLSearchParams(query)}`,{method:'PUT',headers:{'content-length':String(body.byteLength),...headers},body}));
  const post=(/** @type {any} */ db,/** @type {any} */ body,headers={'content-type':'application/json'})=>route(db).POST(new NextRequest('http://app.test/api/agent-files',{method:'POST',headers,body:JSON.stringify(body)}));
  for(const role of ['owner','manager']) {
   const given=database({role});
   const up=await put(given.db,{company,agent,name:`${role}.png`});
   assert.equal(up.status,200,role); assert.deepEqual(await up.json(),{uploaded:true});
   const made=await post(given.db,{company,agent,name:`${role}-folder`});
   assert.equal(made.status,200,role); assert.deepEqual(await made.json(),{made:true});
   assert.deepEqual(given.logged.map(row=>row.act),['uploaded','folder_made']);
  }
  const writes=fake.settings.libraryWrites.length;
  for(const role of ['contributor','viewer']) {
   const given=database({role});
   assert.equal((await put(given.db,{company,agent,name:'x.png'})).status,403,role);
   assert.equal((await post(given.db,{company,agent,name:'x'})).status,403,role);
   assert.deepEqual(given.asked,[],'refused before the Agents are read');
  }
  // From this site only, and with a body type a form cannot send.
  assert.equal((await put(database().db,{company,agent,name:'x.png'},bytes,{'content-type':'image/png'})).status,403);
  assert.equal((await put(database().db,{company,agent,name:'x.png'},bytes,{'content-type':'application/octet-stream',origin:'https://elsewhere.test'})).status,403);
  assert.equal((await post(database().db,{company,agent,name:'x'},{'content-type':'text/plain'})).status,403);
  // A file over the limit is refused by its length, with the limit named, before a byte of it is read.
  const huge=new ReadableStream({pull() { throw new Error('the body was read'); }});
  const over=await route(database().db).PUT(new NextRequest(`http://app.test/api/agent-files?${new URLSearchParams({company,agent,name:'big.bin'})}`,
   {method:'PUT',headers:{'content-type':'application/octet-stream','content-length':String(libraryUploadLimit+1)},body:huge,duplex:'half'}));
  assert.equal(over.status,413); assert.deepEqual(await over.json(),{error:'agentLibraryTooLarge',limit:libraryUploadLimit});
  // A path out, and an upload or a new folder anywhere but the work folder.
  for(const query of [{company,agent,folder:'..',name:'x'},{company,agent,name:'../x'},{company,agent,name:'.env'},{company:'x',agent,name:'x'},{company,agent}])
   assert.equal((await put(database().db,query)).status,400,JSON.stringify(query));
  for(const body of [{company,agent,name:'../x'},{company,agent,folder:'../..',name:'x'},{company,agent,root:'images',name:'x'},{company,agent}])
   assert.equal((await post(database().db,body)).status,400,JSON.stringify(body));
  assert.equal(fake.settings.libraryWrites.length,writes,'none reached the plugin');
  assert.deepEqual(await (await put(database().db,{company,agent,name:'brief.md'})).json(),{error:'agentLibraryExists'});
  assert.equal((await post(database().db,{company,agent,name:'drafts'})).status,409);
  fake.settings.sandboxDown=true;
  assert.equal((await put(database().db,{company,agent,name:'later.png'})).status,503);
  assert.deepEqual(await (await post(database().db,{company,agent,name:'later'})).json(),{error:'agentLibrarySandboxStopped'});
 } finally { await fake.close(); }
});

// The plugin's own module (gtmworks-plugin/library.py), run against a folder of this machine in place of the sandbox: the
// ssh command line is stood in for by `sh -c`, so the very scripts it sends the sandbox run here.
const python=String.raw`
import asyncio, os, sys
sys.path.insert(0, 'lib/engine/gtmworks-plugin')
import library as L
work = sys.argv[1]; T = 'ag-' + 'a' * 32; other = work + '/ag-' + 'b' * 32
cmd = ['sh', '-c']; said = []
async def chunks(*parts):
    for part in parts: yield part
async def attempt(label, call, error):
    try:
        await call(); said.append(label + ': done')
    except error:
        said.append(label + ': ' + error.__name__)
async def main():
    os.makedirs(other); open(other + '/MEMORY.md', 'w').write('theirs')
    said.append(str(await L.upload(T, '', 'a.txt', 5, chunks(b'he', b'llo'), command=cmd, work=work)))
    said.append(open(work + '/' + T + '/a.txt').read())
    await attempt('again', lambda: L.upload(T, '', 'a.txt', 5, chunks(b'other'), command=cmd, work=work), L.Exists)
    # A project's IDEA.md (#1497): the file replaced whole, in one rename.
    said.append(str(await L.upload(T, '', 'a.txt', 3, chunks(b'new'), command=cmd, work=work, replace=True)))
    said.append(open(work + '/' + T + '/a.txt').read())
    # With expect, only while the file is still the one read: its SHA-256, or none for no file.
    import hashlib
    await attempt('expect another', lambda: L.upload(T, '', 'a.txt', 3, chunks(b'old'), command=cmd, work=work, replace=True, expect=hashlib.sha256(b'gone').hexdigest()), L.Changed)
    said.append(open(work + '/' + T + '/a.txt').read())
    said.append(str(await L.upload(T, '', 'a.txt', 4, chunks(b'kept'), command=cmd, work=work, replace=True, expect=hashlib.sha256(b'new').hexdigest())))
    await attempt('expect none', lambda: L.upload(T, '', 'a.txt', 1, chunks(b'x'), command=cmd, work=work, replace=True, expect='none'), L.Changed)
    said.append(str(await L.upload(T, '', 'idea.md', 2, chunks(b'hi'), command=cmd, work=work, replace=True, expect='none')))
    await attempt('expect without replace', lambda: L.upload(T, '', 'e.txt', 1, chunks(b'x'), command=cmd, work=work, expect='none'), ValueError)
    # A save still streaming holds the file's lock: a generation that read the file before it waits, then finds it changed.
    async def slow():
        yield b'sa'
        await asyncio.sleep(0.5)
        yield b'ved'
    saving = asyncio.create_task(L.upload(T, '', 'idea.md', 5, slow(), command=cmd, work=work, replace=True))
    await asyncio.sleep(0.1)
    await attempt('generated meanwhile', lambda: L.upload(T, '', 'idea.md', 3, chunks(b'gen'), command=cmd, work=work, replace=True, expect=hashlib.sha256(b'hi').hexdigest()), L.Changed)
    said.append(str(await saving))
    said.append(open(work + '/' + T + '/idea.md').read())
    os.remove(work + '/' + T + '/idea.md')
    await attempt('cut', lambda: L.upload(T, '', 'b.txt', 5, chunks(b'hel'), command=cmd, work=work), L.Cut)
    await attempt('more', lambda: L.upload(T, '', 'c.txt', 3, chunks(b'hel', b'lo'), command=cmd, work=work), L.Cut)
    await attempt('over', lambda: L.upload(T, '', 'd.txt', L.LIMIT + 1, chunks(b'x'), command=['false'], work=work), L.TooLarge)
    said.append(str(await L.make(T, '', 'made', command=cmd, work=work)))
    said.append(str(await L.upload(T, 'made', 'x.bin', 3, chunks(bytes([0, 255, 10])), command=cmd, work=work)))
    await attempt('full', lambda: L.remove(T, '', 'made', command=cmd, work=work), L.NotEmpty)
    said.append(str(await L.remove(T, 'made', 'x.bin', command=cmd, work=work)))
    said.append(str(await L.remove(T, '', 'made', command=cmd, work=work)))
    os.symlink(other, work + '/' + T + '/away'); os.symlink(other + '/MEMORY.md', work + '/' + T + '/alias')
    await attempt('upload behind a link', lambda: L.upload(T, 'away', 'x', 1, chunks(b'x'), command=cmd, work=work), L.Missing)
    await attempt('folder behind a link', lambda: L.make(T, 'away', 'y', command=cmd, work=work), L.Missing)
    await attempt('delete behind a link', lambda: L.remove(T, 'away', 'MEMORY.md', command=cmd, work=work), L.Missing)
    await attempt('delete a link', lambda: L.remove(T, '', 'alias', command=cmd, work=work), L.Missing)
    await attempt('upload over a link', lambda: L.upload(T, '', 'alias', 1, chunks(b'x'), command=cmd, work=work), L.Exists)
    await attempt('replace a link', lambda: L.upload(T, '', 'alias', 1, chunks(b'x'), command=cmd, work=work, replace=True), L.Exists)
    # A folder of the upload's name made while its bytes stream (Codex, #1283): the link is never made inside it.
    async def racing():
        yield b'he'
        await asyncio.sleep(0.5)
        os.mkdir(work + '/' + T + '/race.txt')
        yield b'llo'
    await attempt('a folder made meanwhile', lambda: L.upload(T, '', 'race.txt', 5, racing(), command=cmd, work=work), L.Exists)
    said.append('in it: ' + ' '.join(os.listdir(work + '/' + T + '/race.txt')))
    await attempt('replace a folder', lambda: L.upload(T, '', 'race.txt', 1, chunks(b'x'), command=cmd, work=work, replace=True), L.Exists)
    # A name of many bytes that fits the disk: its hidden upload file is short whatever the name (Codex, #1283).
    wide = '\U0001F600' * 60 + '.txt'
    said.append('wide: ' + str((await L.upload(T, '', wide, 2, chunks(b'ok'), command=cmd, work=work))['size']))
    os.remove(work + '/' + T + '/' + wide)
    # A name an Agent gave with a colon is deleted; a new one is refused (#4615), with the others below.
    os.makedirs(work + '/' + T + '/Q1: launch'); open(work + '/' + T + '/Q1: launch/Report 10:30.md', 'w').close()
    said.append('colon: ' + ' '.join([(await L.remove(T, 'Q1: launch', 'Report 10:30.md', command=cmd, work=work))['kind'], (await L.remove(T, '', 'Q1: launch', command=cmd, work=work))['kind']]))
    refused = 0
    for folder, name in [('..', 'x'), ('', '..'), ('', '.env'), ('a/../..', 'x'), ('', 'a/b'), ('', 'x\\y'), ('/etc', 'x'), ('', '')]:
        for call in (lambda: L.upload(T, folder, name, 1, chunks(b'x'), command=['false'], work=work), lambda: L.make(T, folder, name, command=['false'], work=work), lambda: L.remove(T, folder, name, command=['false'], work=work)):
            try: await call()
            except ValueError: refused += 1
    for call in (lambda: L.upload(T, '', 'x:y', 1, chunks(b'x'), command=['false'], work=work), lambda: L.make(T, '', 'x:y', command=['false'], work=work)):
        try: await call()
        except ValueError: refused += 1
    said.append('refused ' + str(refused))
    await attempt('another target', lambda: L.make('../ag', '', 'x', command=['false'], work=work), ValueError)
    said.append(open(other + '/MEMORY.md').read())
    said.append(' '.join(sorted(os.listdir(work + '/' + T))))
asyncio.run(main())
print('\n'.join(said))
`;
test('the plugin writes, makes a folder and deletes only inside the Agent\'s folder, keeps nothing of a cut upload, and never goes through a link', () => {
 const work=mkdtempSync(join(tmpdir(),'library-plugin-'));
 try {
  const ran=spawnSync('python3',['-c',python,work],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  assert.deepEqual(ran.stdout.trim().split('\n'),[
   "{'path': 'a.txt', 'size': 5}",'hello','again: Exists',"{'path': 'a.txt', 'size': 3}",'new',
   'expect another: Changed','new',"{'path': 'a.txt', 'size': 4}",'expect none: Changed',"{'path': 'idea.md', 'size': 2}",'expect without replace: ValueError',
   'generated meanwhile: Changed',"{'path': 'idea.md', 'size': 5}",'saved','cut: Cut','more: Cut','over: TooLarge',
   "{'path': 'made'}","{'path': 'made/x.bin', 'size': 3}",'full: NotEmpty',"{'path': 'made/x.bin', 'kind': 'file'}","{'path': 'made', 'kind': 'folder'}",
   'upload behind a link: Missing','folder behind a link: Missing','delete behind a link: Missing','delete a link: Missing','upload over a link: Exists','replace a link: Exists',
   'a folder made meanwhile: Exists','in it: ','replace a folder: Exists','wide: 2','colon: file folder','refused 26','another target: ValueError','theirs','a.txt alias away race.txt']);
 } finally { rmSync(work,{recursive:true,force:true}); }
});
