import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { downloadAgentFile, libraryRoot, listAgentFiles, readAgentFile, workSegments } from '../lib/engine/files.mjs';
import { agentFileDownload, agentLibrary } from '../lib/agent-files.mjs';
import { libraryOrder } from '../lib/library-order.mjs';

// The Library of an Agent (#194, #395): one folder of the Agent's own folder in its Company's work folder, read through
// the Engine and never copied into gtmworks. A Contributor or a Viewer is refused on the server, a hidden
// Agent and another Company's Agent are not found, and no answer carries an Engine address or a path on its disk.
const company='10000000-0000-0000-0000-000000000001';
const otherCompany='10000000-0000-0000-0000-000000000002';
const agent='3a000000-0000-0000-0000-000000000021';
const otherAgent='3a000000-0000-0000-0000-000000000041';
const person='9a000000-0000-0000-0000-000000000001';
const profile=`ag-${agent.replaceAll('-','')}`;
const otherProfile=`ag-${otherAgent.replaceAll('-','')}`;
const home=`/opt/data/profiles/${profile}`;
// The Agent's own folder in the Company's work folder (#395): the Engine lists it on its read-only mount of the work
// volume, and reads a file's bytes in the work sandbox, where the same folder is /work/<profile> (the Engine driver (lib/engine/)).
const work=`/opt/data/work/${profile}`;
const sandbox=`/work/${profile}`;
// The folder the Engine writes a generated image into (#353; agent/provider_media.py, GENERATED_SUBDIR, cache_dir).
const images=`${home}/cache/generated/images`;
// The folder the Engine writes a generated video into (#1141; agent/video_gen_provider.py save_url_video).
const videos=`${home}/cache/generated/videos`;
const mtime=1763500000;
const clock=new Date(mtime*1000).toISOString();

const require=createRequire(import.meta.url);
const [permissions,service,attachments,appOrigin,libraryRules]=[await import('../lib/route-permissions.mjs'),await import('../lib/agent-files.mjs'),await import('../lib/attachments.mjs'),await import('../lib/app-origin.mjs'),await import('../lib/library-rules.mjs')];
// Execute a real route with only its I/O replaced; no server and no database (as first-run-diagnostics.test.mjs does).
function load(file,imports,globals={}) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 runInNewContext(outputText,{exports,require:name=>({'@/lib/library-rules.mjs':libraryRules,...imports})[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process,...globals});
 return exports;
}

// A fake Engine with one Agent's profile and its own folder in the Company's work folder, which the sandbox makes at the
// Agent's first command (sandbox/work-shell).
async function engine() {
 const fake=await engineServing(company);
 for(const name of [profile,otherProfile]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.files.set(work,[]);
 return {fake,at:{address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'}};
}
const downloaded=fake=>fake.settings.managementRequests.filter(request=>/^\/api\/(fs|files)\/download/.test(String(request.path)));

// The database as the signed-in person reaches it: their Role in the Company, and the Agents they see there.
function database({role='owner',agents=[{agent,name:'Lead',connection:'c',profile,main:true,own:true}],signedIn=person,companyRow={id:company}}={}) {
 const asked=[];
 const chain=(/** @type {string} */ table)=>{ const at={select:()=>at,eq:()=>at,is:()=>at,maybeSingle:async()=>({data:table==='members'&&role?{role}:table==='companies'?companyRow:null,error:null})}; return at; };
 const db={auth:{getUser:async()=>({data:{user:signedIn?{id:signedIn}:null}})},
  from:(/** @type {string} */ table)=>chain(table),
  rpc:async(/** @type {string} */ name,/** @type {any} */ given)=>{ asked.push(name);
   if(name==='company_app_agents') return {data:given.c===company?agents:[],error:null};
   return {data:null,error:{message:`unexpected ${name}`}}; }};
 return {db,asked};
}

test('an Agent\'s library is the folders and files in its own folder of the Company\'s work folder, read from the Engine with no path in the answer', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'brief.md',size:2048,mtime},{name:'shot.png',size:4096,mtime}]);
  const read=await listAgentFiles(at);
  assert.deepEqual(read,{state:'found',entries:[
   {name:'reports',isFolder:true,size:null,time:null},
   {name:'brief.md',isFolder:false,size:2048,time:clock},
   {name:'shot.png',isFolder:false,size:4096,time:clock},
  ]});
  // The folder's own path and the profile's home never leave the contract.
  assert.ok(!JSON.stringify(read).includes('/opt/'),'no Engine path in the answer');
  assert.ok(!JSON.stringify(read).includes(fake.address),'no Engine address in the answer');
  // It is the Agent's own folder of the work folder the Engine is asked about, never a folder of its profile's home.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(work)}`));

  // A folder inside it is asked about by its relative name.
  fake.settings.files.set(`${work}/reports`,[{name:'q3.csv',size:12,mtime}]);
  assert.deepEqual(await listAgentFiles(at,'reports'),{state:'found',entries:[{name:'q3.csv',isFolder:false,size:12,time:clock}]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(`${work}/reports`)}`));

  // A folder the Engine does not have is missing, and an Engine that cannot be read is not an empty folder.
  assert.deepEqual(await listAgentFiles(at,'gone'),{state:'missing',entries:null});
  fake.settings.filesUnreadable.add(work);
  assert.deepEqual(await listAgentFiles(at),{state:'unreachable',entries:null});
  assert.deepEqual(await listAgentFiles({...at,key:'another-key'}),{state:'refused',entries:null});
  assert.deepEqual(await listAgentFiles({...at,profile:'ag-nothing'}),{state:'missing',entries:null});
 } finally { await fake.close(); }
});

test('a file is looked at by its folder\'s listing alone: its size, too large, or not there, with no byte asked for', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'a.pdf',size:250000,mtime},{name:'big.zip',size:26*1024*1024,mtime}]);
  const look=async name=>{ const {state,size,body}=await downloadAgentFile(at,{name,look:true}); return [state,size,body?.byteLength]; };
  assert.deepEqual(await look('a.pdf'),['found',250000,0]);
  assert.deepEqual(await look('big.zip'),['tooLarge',undefined,undefined]);
  assert.deepEqual(await look('gone.pdf'),['missing',undefined,undefined]);
  assert.ok(!fake.settings.managementRequests.some(request=>/download|read-/.test(request.path)),'no file is read');
 } finally { await fake.close(); }
});

test('an Agent\'s work root is the empty folder it is before its first command, not a missing one', async () => {
 const {fake,at}=await engine();
 try {
  // The sandbox makes the Agent's folder at its first command: until then the Engine has none (404).
  fake.settings.files.delete(work);
  assert.deepEqual(await listAgentFiles(at),{state:'found',entries:[]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(work)}`),'the Engine was asked, and answered 404');
  // A folder inside it is not made for it: only the root itself is empty rather than missing.
  assert.deepEqual(await listAgentFiles(at,'reports'),{state:'missing',entries:null});
 } finally { await fake.close(); }
});

test('the work root never shows the profile\'s old workspace on the Engine\'s disk', async () => {
 const {fake,at}=await engine();
 try {
  // The folder in the profile's own home that the Library showed until now is never read: nothing could write to it.
  fake.settings.files.set(`${home}/workspace`,[{name:'old.md',size:2,mtime}]);
  fake.settings.files.set(work,[{name:'made.md',size:4,mtime}]);
  assert.deepEqual((await listAgentFiles(at)).entries?.map(entry=>entry.name),['made.md']);
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes(encodeURIComponent(`${home}/workspace`))),'the old workspace is never asked about');
 } finally { await fake.close(); }
});

test('another Agent\'s folder of the same work folder is that Agent\'s Library, not this one\'s', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'made.md',size:4,mtime}]);
  fake.settings.files.set(`/opt/data/work/${otherProfile}`,[{name:'theirs.md',size:1,mtime}]);
  assert.deepEqual((await listAgentFiles({...at,profile:otherProfile})).entries?.map(entry=>entry.name),['theirs.md']);
  assert.deepEqual((await listAgentFiles(at)).entries?.map(entry=>entry.name),['made.md']);
 } finally { await fake.close(); }
});

test('a work file\'s text is read in the sandbox, by the path the sandbox holds it at', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'made.md',size:4,mtime}]);
  fake.settings.fileBytes.set(`${work}/made.md`,{body:'Made',type:'text/markdown'});
  assert.deepEqual(await readAgentFile(at,{name:'made.md'}),{state:'found',name:'made.md',type:'text/markdown',byteSize:4,truncated:false,text:'Made'});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/fs/read-text?path=${encodeURIComponent(`${sandbox}/made.md`)}&profile=${profile}`));
 } finally { await fake.close(); }
});

test('a stopped work sandbox still lists the work folder, and its files read as unreachable, not missing', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'brief.md',size:4,mtime}]);
  fake.settings.sandboxDown=true;
  assert.deepEqual(await listAgentFiles(at),{state:'found',entries:[{name:'brief.md',isFolder:false,size:4,time:clock}]});
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'unreachable'});
  assert.deepEqual(await downloadAgentFile(at,{name:'brief.md'}),{state:'unreachable'});
 } finally { await fake.close(); }
});

test('a listed file the Engine refuses to read (403) is missing, in both roots; only a refused key (401) is refused', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'brief.md',size:4,mtime}]);
  fake.settings.images.set(profile,[{name:'promo.txt',size:4,mtime}]);
  fake.settings.filesRefused.add(`${sandbox}/brief.md`).add(`${images}/promo.txt`);
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.deepEqual(await downloadAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.deepEqual(await readAgentFile(at,{root:'images',name:'promo.txt'}),{state:'missing'});
  assert.deepEqual(await downloadAgentFile(at,{root:'images',name:'promo.txt'}),{state:'missing'});
  assert.deepEqual(await downloadAgentFile({...at,key:'another-key'},{name:'brief.md'}),{state:'refused'});
 } finally { await fake.close(); }
});

test('a file and a folder an Agent named with a colon are listed, opened and downloaded (#4615)', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'Q1: launch',isFolder:true}]);
  fake.settings.files.set(`${work}/Q1: launch`,[{name:'Report 10:30.md',size:3,mtime}]);
  fake.settings.fileBytes.set(`${work}/Q1: launch/Report 10:30.md`,{body:'ten'});
  const root=await agentLibrary(database().db,{company,agent});
  assert.deepEqual(root.entries?.map((/** @type {any} */ entry)=>[entry.name,entry.files]),[['Q1: launch',1]],'the folder says it holds a file, not that it is empty');
  assert.deepEqual((await listAgentFiles(at,'Q1: launch')).entries?.map(entry=>entry.name),['Report 10:30.md']);
  const file=await downloadAgentFile(at,{folder:'Q1: launch',name:'Report 10:30.md'});
  assert.equal(file.state,'found');
  assert.equal(new TextDecoder().decode(/** @type {any} */(file).body),'ten');
 } finally { await fake.close(); }
});

test('a name that could leave the work folder is refused in gtmworks before the Engine is asked', async () => {
 const {fake,at}=await engine();
 try {
  for(const bad of ['..','../..','a/../b','/etc/passwd','//opt/data','C:\\\\windows','a\\\\b','.hidden','a/.ssh','a//b','a/','a\u0000b',42,null,{},'x'.repeat(129),'a/b/c/d/e/f/g/h/i']) {
   assert.equal(workSegments(bad),null,`${String(bad)} is not a path inside the work folder`);
   assert.deepEqual(await listAgentFiles(at,/** @type {any} */(bad)),{state:'invalid',entries:null});
   assert.deepEqual(await downloadAgentFile(at,{folder:/** @type {any} */(bad),name:'brief.md'}),{state:'invalid'});
   assert.deepEqual(await downloadAgentFile(at,{name:/** @type {any} */(bad)}),{state:'invalid'});
  }
  assert.equal(fake.settings.managementRequests.length,0,'the Engine was never asked');
  assert.equal(downloaded(fake).length,0);
  assert.deepEqual(workSegments(''),[]);
  assert.deepEqual(workSegments('reports'),['reports']);
  assert.deepEqual(workSegments('reports/2026'),['reports','2026']);
 } finally { await fake.close(); }
});

test('a file that resolves outside the work folder, or a broken link, is not listed and cannot be downloaded', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'brief.md',size:2,mtime},{name:'passwd',size:9,mtime,resolves:'/etc/passwd'},{name:'elsewhere',size:9,mtime,resolves:`/opt/data/profiles/${otherProfile}/memories/MEMORY.md`},{name:'beside',size:9,mtime,resolves:`/opt/data/work/${otherProfile}/x`},{name:'dangling',broken:true}]);
  const read=await listAgentFiles(at);
  assert.deepEqual(read.entries.map(entry=>entry.name),['brief.md'],'only what is in this folder, and no broken link');
  assert.deepEqual(await downloadAgentFile(at,{name:'passwd'}),{state:'missing'});
  assert.deepEqual(await downloadAgentFile(at,{name:'elsewhere'}),{state:'missing'});
  assert.deepEqual(await downloadAgentFile(at,{name:'beside'}),{state:'missing'});
  assert.equal(downloaded(fake).length,0,'no bytes were asked for');
 } finally { await fake.close(); }
});

test('a folder that the Engine resolves outside the work folder is missing, for the list, the download and the preview', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'brief.md',size:2,mtime}]);
  fake.settings.fileBytes.set(`${work}/brief.md`,{body:'Sell it',type:'text/markdown'});
  // The work folder itself is a link out of the Agent's profile: what the Engine resolved is not what gtmworks asked for.
  fake.settings.resolved.set(work,`/etc`);
  assert.deepEqual(await listAgentFiles(at),{state:'missing',entries:null});
  assert.deepEqual(await downloadAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.deepEqual(await readAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.equal(downloaded(fake).length,0,'no bytes were asked for');
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/read-text')),'no text was asked for');
  // A folder inside it that is a link somewhere else is refused the same way, and its entries are never used.
  fake.settings.resolved.delete(work);
  fake.settings.files.set(`${work}/reports`,[{name:'q3.csv',size:12,mtime}]);
  fake.settings.resolved.set(`${work}/reports`,'/srv/reports');
  assert.deepEqual(await listAgentFiles(at,'reports'),{state:'missing',entries:null});
  assert.deepEqual(await downloadAgentFile(at,{folder:'reports',name:'q3.csv'}),{state:'missing'});
  assert.deepEqual(await readAgentFile(at,{folder:'reports',name:'q3.csv'}),{state:'missing'});
  assert.equal(downloaded(fake).length,0);
 } finally { await fake.close(); }
});

// #2481: the Company's shared space is a folder of the same work folder, `/work/cs-<company>`, which every Agent of the
// Company reads through its own profile's key: listed on the Engine's mount, its bytes read in the sandbox.
test('a file of the Company\'s shared folder is fetched on the shared space\'s own work root, through the Agent\'s own profile, and no other space is', async () => {
 const {fake,at}=await engine();
 try {
  const space=`cs-${company.replaceAll('-','')}`;
  const bytes=new Uint8Array([137,80,78,71]);
  fake.settings.files.set(`/opt/data/work/${space}`,[{name:'marketing',isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${space}/marketing`,[{name:'slide-1.png',size:bytes.length,mtime}]);
  fake.settings.fileBytes.set(`/opt/data/work/${space}/marketing/slide-1.png`,{body:bytes,type:'image/png'});
  const file=await downloadAgentFile(at,{folder:'marketing',name:'slide-1.png',space});
  assert.equal(file.state,'found');
  if(file.state!=='found') return;
  assert.deepEqual([file.name,file.type,[...file.body]],['slide-1.png','image/png',[...bytes]]);
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/fs/download?path=${encodeURIComponent(`/work/${space}/marketing/slide-1.png`)}&profile=${profile}`),'read in the sandbox, with the Agent\'s own profile');
  assert.deepEqual((await listAgentFiles(at,'marketing','work',space)).entries?.map(entry=>entry.name),['slide-1.png']);
  // The Agent's own folder does not hold it, and a name that is no shared space, or a space with a root other than work, is refused before the Engine is asked.
  assert.deepEqual(await downloadAgentFile(at,{folder:'marketing',name:'slide-1.png'}),{state:'missing'});
  const before=downloaded(fake).length;
  for(const bad of [profile,otherProfile,'cs-XYZ',`${space}/..`,'cs-00000000000000000000000000000000x',null,5]) {
   assert.deepEqual(await downloadAgentFile(at,{folder:'marketing',name:'slide-1.png',space:/** @type {any} */(bad)}),{state:'invalid'},String(bad));
   assert.deepEqual(await listAgentFiles(at,'marketing','work',bad),{state:'invalid',entries:null},String(bad));
  }
  assert.deepEqual(await downloadAgentFile(at,{folder:'marketing',name:'slide-1.png',root:'images',space}),{state:'invalid'});
  assert.equal(downloaded(fake).length,before,'nothing was asked for');
 } finally { await fake.close(); }
});

test('one file of the work folder is fetched through gtmworks, with its type and size, and never by a path the browser sent', async () => {
 const {fake,at}=await engine();
 try {
  const text='# Brief\n\nSell more.\n';
  fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'brief.md',size:Buffer.byteLength(text),mtime}]);
  fake.settings.fileBytes.set(`${work}/brief.md`,{body:text,type:'text/markdown'});
  const file=await downloadAgentFile(at,{name:'brief.md'});
  assert.equal(file.state,'found');
  if(file.state!=='found') return;
  assert.equal(file.name,'brief.md');
  assert.equal(file.type,'text/markdown');
  assert.equal(file.size,Buffer.byteLength(text));
  assert.equal(Buffer.from(file.body).toString(),text);
  // Its bytes are read in the work sandbox, by the profile's ssh workspace, and never through the Engine's own mount.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/fs/download?path=${encodeURIComponent(`${sandbox}/brief.md`)}&profile=${profile}`));
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/files/download')),'no work file is read on the Engine\'s disk');
  assert.deepEqual(await downloadAgentFile(at,{name:'reports'}),{state:'invalid'},'a folder is not a file');
  assert.deepEqual(await downloadAgentFile(at,{name:'nothing.md'}),{state:'missing'});
  // A file the Engine no longer has, in a folder that still lists it, is missing rather than a failure.
  fake.settings.files.set(work,[]);
  assert.deepEqual(await downloadAgentFile(at,{name:'brief.md'}),{state:'missing'});
  assert.equal(downloaded(fake).length,1,'only the one real download was asked for');
 } finally { await fake.close(); }
});

test('the generated images folder is the Library\'s second root, listed, downloaded and previewed from the Agent\'s own profile', async () => {
 const {fake,at}=await engine();
 try {
  const png=new Uint8Array([137,80,78,71,0,1,2,3]);
  fake.settings.images.set(profile,[{name:'promo.png',size:png.length,mtime}]);
  fake.settings.fileBytes.set(`${images}/promo.png`,{body:png,type:'image/png'});
  // The root is a name gtmworks chooses, never a path a browser sent: it builds `<profile home>/cache/generated/images`.
  assert.deepEqual(await listAgentFiles(at,'','images'),{state:'found',entries:[{name:'promo.png',isFolder:false,size:png.length,time:clock}]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(images)}`));
  assert.ok(!JSON.stringify(await listAgentFiles(at,'','images')).includes('/opt/'),'no Engine path in the answer');
  // One image is fetched through gtmworks, with its type and size, from the same guarded listing.
  const file=await downloadAgentFile(at,{root:'images',name:'promo.png'});
  assert.equal(file.state,'found');
  if(file.state!=='found') return;
  assert.equal(file.name,'promo.png');
  assert.equal(file.type,'image/png');
  assert.equal(file.size,png.length);
  assert.deepEqual([...file.body], [...png]);
  // A generated image is on the Engine's own disk, where no Agent writes: it is read there, never in the sandbox.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files/download?path=${encodeURIComponent(`${images}/promo.png`)}`));
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/')),'no generated image is asked of the sandbox');
  // A picture has no text to preview: its bytes are the Engine's and its answer carries none of them as text.
  assert.deepEqual(await readAgentFile(at,{root:'images',name:'promo.png'}),{state:'found',name:'promo.png',type:'image/png',byteSize:png.length,truncated:false,text:null});
  // The two roots are read apart: the work folder never carries the generated image.
  fake.settings.files.set(work,[{name:'brief.md',size:2,mtime}]);
  assert.deepEqual((await listAgentFiles(at)).entries?.map(entry=>entry.name),['brief.md']);
 } finally { await fake.close(); }
});

test('a long text in the generated images folder is previewed from its first 512 KB, asked for as a range, with its whole size', async () => {
 const {fake,at}=await engine();
 try {
  const long='a'.repeat(600*1024);
  fake.settings.images.set(profile,[{name:'caption.txt',size:long.length,mtime}]);
  fake.settings.fileBytes.set(`${images}/caption.txt`,{body:long,type:'text/plain'});
  const read=await readAgentFile(at,{root:'images',name:'caption.txt'});
  assert.equal(read.state,'found');
  if(read.state!=='found') return;
  assert.equal(read.byteSize,long.length);
  assert.equal(read.truncated,true);
  assert.equal(read.text?.length,512*1024);
  assert.ok(fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/files/download')&&request.range===`bytes=0-${512*1024-1}`),'only the first 512 KB is asked for');
 } finally { await fake.close(); }
});

test('an empty file in the generated images folder previews as empty, and a character cut at 512 KB is left out', async () => {
 const {fake,at}=await engine();
 try {
  // A range on an empty file is refused (416): the preview is the empty file, not a read that failed.
  const arabic=`a${'ب'.repeat(300*1024)}`;
  fake.settings.images.set(profile,[{name:'empty.txt',size:0,mtime},{name:'arabic.txt',size:Buffer.byteLength(arabic),mtime}]);
  fake.settings.fileBytes.set(`${images}/empty.txt`,{body:'',type:'text/plain'});
  fake.settings.fileBytes.set(`${images}/arabic.txt`,{body:arabic,type:'text/plain'});
  assert.deepEqual(await readAgentFile(at,{root:'images',name:'empty.txt'}),{state:'found',name:'empty.txt',type:'text/plain',byteSize:0,truncated:false,text:''});
  // Two bytes a letter after one ASCII byte: the first 512 KB end halfway through a letter.
  const read=await readAgentFile(at,{root:'images',name:'arabic.txt'});
  assert.equal(read.state,'found');
  if(read.state!=='found') return;
  assert.equal(read.truncated,true);
  assert.ok(!read.text?.includes('\uFFFD'),'no replacement character at the cut');
 } finally { await fake.close(); }
});

test('a file in the generated images folder reads as binary by the Engine\'s rule: a NUL, or more than 12% control bytes', async () => {
 const {fake,at}=await engine();
 try {
  const noisy=new Uint8Array(100).fill(97); for(let at=0;at<13;at++) noisy[at*7]=1;
  const plain=new Uint8Array(100).fill(97); for(let at=0;at<12;at++) plain[at*7]=1;
  fake.settings.images.set(profile,[{name:'noisy.txt',size:100,mtime},{name:'plain.txt',size:100,mtime}]);
  fake.settings.fileBytes.set(`${images}/noisy.txt`,{body:noisy,type:'text/plain'});
  fake.settings.fileBytes.set(`${images}/plain.txt`,{body:plain,type:'text/plain'});
  assert.equal((await readAgentFile(at,{root:'images',name:'noisy.txt'})).text,null);
  assert.equal(typeof (await readAgentFile(at,{root:'images',name:'plain.txt'})).text,'string');
 } finally { await fake.close(); }
});

test('a profile with no generated image has an empty generated images folder, not a missing one', async () => {
 const {fake,at}=await engine();
 try {
  // The Engine makes `<profile home>/cache/generated/images` when its first image lands, and `/api/files` answers a
  // profile with none 404; the Library still reads it as the empty folder it is.
  assert.equal(fake.settings.images.get(profile),undefined);
  assert.deepEqual(await listAgentFiles(at,'','images'),{state:'found',entries:[]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(images)}`),'the Engine was asked, and answered 404');
  // A folder inside it is not made for it: only the generated images root itself is empty rather than missing.
  assert.deepEqual(await listAgentFiles(at,'gone','images'),{state:'missing',entries:null});
 } finally { await fake.close(); }
});

test('an unknown Library root is refused before the Engine is asked, and a work folder named images stays in the work folder', async () => {
 const {fake,at}=await engine();
 try {
  for(const bad of ['workspace','/etc/passwd','Images','cache/generated/images','..','work/../images',42,null,{}]) {
   assert.equal(libraryRoot(bad),null,`${String(bad)} is not a Library root`);
   assert.deepEqual(await listAgentFiles(at,'',/** @type {any} */(bad)),{state:'invalid',entries:null});
   assert.deepEqual(await downloadAgentFile(at,{root:/** @type {any} */(bad),name:'promo.png'}),{state:'invalid'});
   assert.deepEqual(await readAgentFile(at,{root:/** @type {any} */(bad),name:'promo.png'}),{state:'invalid'});
  }
  assert.equal(fake.settings.managementRequests.length,0,'the Engine was never asked');
  assert.equal(libraryRoot(undefined),'work','the work folder is the Library the reader opens first');
  assert.equal(libraryRoot('work'),'work');
  assert.equal(libraryRoot('images'),'images');
  // The root is a parameter of its own, never a path segment: a work folder called `images` is read as that folder.
  fake.settings.files.set(work,[{name:'images',isFolder:true}]);
  fake.settings.files.set(`${work}/images`,[{name:'brief.md',size:2,mtime}]);
  assert.deepEqual((await listAgentFiles(at,'images')).entries?.map(entry=>entry.name),['brief.md']);
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(`${work}/images`)}`));
  assert.ok(!fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(images)}`),'the generated images folder was never asked about');
 } finally { await fake.close(); }
});

test('a generated images folder that is a link somewhere else is missing for the list, the download and the preview', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime}]);
  fake.settings.fileBytes.set(`${images}/promo.png`,{body:new Uint8Array(8),type:'image/png'});
  fake.settings.resolved.set(images,'/etc');
  assert.deepEqual(await listAgentFiles(at,'','images'),{state:'missing',entries:null});
  assert.deepEqual(await downloadAgentFile(at,{root:'images',name:'promo.png'}),{state:'missing'});
  assert.deepEqual(await readAgentFile(at,{root:'images',name:'promo.png'}),{state:'missing'});
  assert.equal(downloaded(fake).length,0,'no bytes were asked for');
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/read-text')),'no text was asked for');
  // A folder the Engine does not have is still empty rather than missing once the link is gone, and not before.
  fake.settings.resolved.delete(images);
  assert.deepEqual(await listAgentFiles(at,'','images'),{state:'found',entries:[{name:'promo.png',isFolder:false,size:8,time:clock}]});
 } finally { await fake.close(); }
});

test('the generated videos folder is the Library\'s third root, listed, downloaded and previewed from the Agent\'s own profile', async () => {
 const {fake,at}=await engine();
 try {
  // A profile with no generated video has the empty folder, as the images root does: the Engine makes it with the first.
  assert.deepEqual(await listAgentFiles(at,'','videos'),{state:'found',entries:[]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files?path=${encodeURIComponent(videos)}`),'the Engine was asked, and answered 404');
  assert.deepEqual(await listAgentFiles(at,'gone','videos'),{state:'missing',entries:null});
  const mp4=new Uint8Array([0,0,0,24,102,116,121,112]);
  fake.settings.videos.set(profile,[{name:'openrouter_20261201_015352_6f76a9be.mp4',size:mp4.length,mtime}]);
  fake.settings.fileBytes.set(`${videos}/openrouter_20261201_015352_6f76a9be.mp4`,{body:mp4,type:'video/mp4'});
  // The root is a name gtmworks chooses: it builds `<profile home>/cache/generated/videos` and answers no path.
  const listed=await listAgentFiles(at,'','videos');
  assert.deepEqual(listed,{state:'found',entries:[{name:'openrouter_20261201_015352_6f76a9be.mp4',isFolder:false,size:mp4.length,time:clock}]});
  assert.ok(!JSON.stringify(listed).includes('/opt/'),'no Engine path in the answer');
  const file=await downloadAgentFile(at,{root:'videos',name:'openrouter_20261201_015352_6f76a9be.mp4'});
  assert.equal(file.state,'found');
  if(file.state!=='found') return;
  assert.deepEqual([file.name,file.type,file.size,[...file.body]],['openrouter_20261201_015352_6f76a9be.mp4','video/mp4',mp4.length,[...mp4]]);
  // A generated video is on the Engine's own disk, where no Agent writes: it is read there, never in the sandbox.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/files/download?path=${encodeURIComponent(`${videos}/openrouter_20261201_015352_6f76a9be.mp4`)}`));
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).startsWith('/api/fs/')),'no generated video is asked of the sandbox');
  // Its first part is asked for as a range, as an image's is, and a video carries no text.
  assert.deepEqual(await readAgentFile(at,{root:'videos',name:'openrouter_20261201_015352_6f76a9be.mp4'}),{state:'found',name:'openrouter_20261201_015352_6f76a9be.mp4',type:'video/mp4',byteSize:mp4.length,truncated:false,text:null});
  // The roots are read apart: neither the images root nor the work folder carries the video.
  assert.deepEqual(await listAgentFiles(at,'','images'),{state:'found',entries:[]});
  assert.deepEqual(await listAgentFiles(at),{state:'found',entries:[]});
  assert.equal(libraryRoot('videos'),'videos');
  for(const bad of ['Videos','cache/generated/videos','work/../videos']) assert.equal(libraryRoot(bad),null,bad);
 } finally { await fake.close(); }
});

test('the videos root refuses a link, a name that resolves elsewhere, a `..` and an over-size file exactly as the images root does', async () => {
 const {fake,at}=await engine();
 try {
  const big=new Uint8Array(25*1024*1024+1);
  for(const [root,folder,store] of /** @type {const} */([['images',images,fake.settings.images],['videos',videos,fake.settings.videos]])) {
   store.set(profile,[{name:'clip.mp4',size:4,mtime},{name:'big.mp4',size:big.length,mtime},
    {name:'memory.mp4',size:9,mtime,resolves:`/opt/data/profiles/${otherProfile}/memories/MEMORY.md`},{name:'dangling.mp4',broken:true}]);
   fake.settings.fileBytes.set(`${folder}/clip.mp4`,{body:new Uint8Array([1,2,3,4])});
   fake.settings.fileBytes.set(`${folder}/big.mp4`,{body:big});
   // A link out of the folder and a broken link are neither listed nor read; an over-size file is listed by its name.
   assert.deepEqual((await listAgentFiles(at,'',root)).entries?.map(entry=>entry.name),['clip.mp4','big.mp4'],root);
   const before=downloaded(fake).length;
   for(const name of ['memory.mp4','dangling.mp4']) {
    assert.deepEqual(await downloadAgentFile(at,{root,name}),{state:'missing'},`${root} ${name}`);
    assert.deepEqual(await readAgentFile(at,{root,name}),{state:'missing'},`${root} ${name}`);
   }
   // A path with `..`, or a folder or name that could leave the root, is refused before the Engine is asked.
   for(const file of [{name:'../images/clip.mp4'},{name:'..'},{folder:'..',name:'clip.mp4'},{name:`${otherProfile}/clip.mp4`}])
    assert.deepEqual(await downloadAgentFile(at,{root,...file}),{state:'invalid'},`${root} ${JSON.stringify(file)}`);
   assert.equal(downloaded(fake).length,before,'no bytes were asked for');
   // An over-size file is listed and not served.
   assert.deepEqual(await downloadAgentFile(at,{root,name:'big.mp4'}),{state:'tooLarge'},root);
   assert.equal((await downloadAgentFile(at,{root,name:'clip.mp4'})).state,'found',root);
   // A root folder the Engine resolved somewhere else is not this Agent's: missing for the list, the download and the preview.
   fake.settings.resolved.set(folder,'/etc');
   assert.deepEqual(await listAgentFiles(at,'',root),{state:'missing',entries:null},root);
   const asked=downloaded(fake).length;
   assert.deepEqual(await downloadAgentFile(at,{root,name:'clip.mp4'}),{state:'missing'},root);
   assert.deepEqual(await readAgentFile(at,{root,name:'clip.mp4'}),{state:'missing'},root);
   assert.equal(downloaded(fake).length,asked,'no bytes were asked for through a linked folder');
   fake.settings.resolved.delete(folder);
  }
 } finally { await fake.close(); }
});

test('the generated videos root is opened by an Owner and a Manager through the list and download routes, and by no one else', async () => {
 const {fake}=await engine();
 try {
  fake.settings.videos.set(profile,[{name:'promo.mp4',size:3,mtime}]);
  fake.settings.fileBytes.set(`${videos}/promo.mp4`,{body:new Uint8Array([7,8,9])});
  process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
  const {NextRequest}=require('next/server');
  const drivers={agentLibrary:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentLibrary(db,{...request}),
   agentFileDownload:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentFileDownload(db,{...request})};
  const list=(/** @type {any} */ db)=>load('app/api/agent-files/route.ts',{'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/agent-files.mjs':drivers,'@/lib/app-origin.mjs':appOrigin}).GET;
  const download=(/** @type {any} */ db)=>load('app/c/[slug]/agent-files/[agent]/route.ts',{'@/lib/supabase':{supabase:async()=>db},'@/lib/route-permissions.mjs':permissions,'@/lib/agent-files.mjs':drivers,'@/lib/attachments.mjs':attachments}).GET;
  const listed=(/** @type {any} */ db,/** @type {Record<string,string>} */ query)=>list(db)(new NextRequest(`http://app.test/api/agent-files?${new URLSearchParams(query)}`));
  const fetched=(/** @type {any} */ db,/** @type {Record<string,string>} */ query)=>download(db)(new NextRequest(`http://app.test/c/pq-learning/agent-files/${agent}?${new URLSearchParams(query)}`),{params:Promise.resolve({slug:'pq-learning',agent})});
  for(const role of ['owner','manager']) {
   const response=await listed(database({role}).db,{company,agent,root:'videos'});
   assert.equal(response.status,200,role);
   const body=await response.json();
   assert.deepEqual(body,{folder:'',entries:[{name:'promo.mp4',isFolder:false,size:3,time:clock,files:null,latest:null}]});
   assert.ok(!JSON.stringify(body).includes('/opt/'),'no path in the videos answer');
   const file=await fetched(database({role}).db,{name:'promo.mp4',root:'videos'});
   assert.equal(file.status,200,role);
   // A video is no raster image: it is handed on as an attachment, never drawn as a page.
   assert.equal(file.headers.get('content-disposition'),"attachment; filename*=UTF-8''promo.mp4");
   assert.equal(file.headers.get('content-type'),'application/octet-stream');
   assert.deepEqual([...new Uint8Array(await file.arrayBuffer())],[7,8,9]);
  }
  const before=downloaded(fake).length;
  for(const role of ['contributor','viewer']) assert.equal((await listed(database({role}).db,{company,agent,root:'videos'})).status,403,role);
  assert.equal((await fetched(database({role:'viewer'}).db,{name:'promo.mp4',root:'videos'})).status,403);
  // A person of another Company finds nothing, and another Company's Agent of the same id is not this one.
  assert.equal((await fetched(database({role:null}).db,{name:'promo.mp4',root:'videos'})).status,404);
  const elsewhere=database({companyRow:{id:otherCompany},agents:[{agent,name:'Elsewhere',connection:'c',profile:otherProfile,main:true,own:true}]});
  assert.equal((await fetched(elsewhere.db,{name:'promo.mp4',root:'videos'})).status,404);
  assert.equal((await listed(database({agents:[]}).db,{company,agent,root:'videos'})).status,404);
  assert.equal(downloaded(fake).length,before,'no bytes were asked for anyone refused');
  // The over-size answer is the download route's own, as for any root.
  fake.settings.videos.set(profile,[{name:'long.mp4',size:25*1024*1024+1,mtime}]);
  fake.settings.fileBytes.set(`${videos}/long.mp4`,{body:new Uint8Array(25*1024*1024+1)});
  assert.equal((await fetched(database().db,{name:'long.mp4',root:'videos'})).status,413);
  assert.equal((await listed(database().db,{company,agent,root:'cache/generated/videos'})).status,400,'a path is never a root');
 } finally { await fake.close(); }
});

test('the list route answers an Owner and a Manager, refuses a Contributor and a Viewer, and does not find a hidden Agent or another Company\'s', async () => {
 const {fake}=await engine();
 try {
  fake.settings.files.set(work,[{name:'brief.md',size:2,mtime}]);
  process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
  const {NextRequest}=require('next/server');
  // The service reaches the Engine as the app reaches the bundled one, with the fake's management listener where
  // port 9119 sits in an install.
  const drivers={agentLibrary:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentLibrary(db,{...request}),
   agentFileDownload:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentFileDownload(db,{...request})};
  const route=(/** @type {any} */ db)=>load('app/api/agent-files/route.ts',{
   '@/lib/supabase':{supabase:async()=>db},
   '@/lib/route-permissions.mjs':permissions,
   '@/lib/agent-files.mjs':drivers,
   '@/lib/app-origin.mjs':appOrigin,
  }).GET;
  const ask=(/** @type {ReturnType<typeof route>} */ GET,/** @type {Record<string,string>} */ query)=>GET(new NextRequest(`http://app.test/api/agent-files?${new URLSearchParams(query)}`));
  for(const role of ['owner','manager']) {
   const response=await ask(route(database({role}).db),{company,agent});
   assert.equal(response.status,200,role);
   const body=await response.json();
   assert.deepEqual(body,{folder:'',entries:[{name:'brief.md',isFolder:false,size:2,time:clock,files:null,latest:null}]});
   assert.ok(!JSON.stringify(body).includes(fake.address)&&!JSON.stringify(body).includes('/opt/'),'no address and no path');
   assert.equal(response.headers.get('cache-control'),'no-store');
  }
  for(const role of ['contributor','viewer']) {
   const given=database({role});
   const response=await ask(route(given.db),{company,agent});
   assert.equal(response.status,403,role);
   assert.deepEqual(given.asked,[],'a Role that may not open the Library never reaches the Agent list');
  }
  // A hidden Agent is not in the list the database answers, and another Company's Agent is not either.
  for(const hidden of [{agents:[]},{agents:[{agent:otherAgent,name:'Helper',connection:'c',profile:otherProfile,main:false,own:true}]}]) {
   assert.equal((await ask(route(database(hidden).db),{company,agent})).status,404);
   assert.equal((await ask(route(database({...hidden,companyRow:{id:otherCompany}}).db),{company:otherCompany,agent})).status,404);
  }
  // A signed-out reader, a bad folder name and a missing parameter are refused before any Engine call.
  assert.equal((await ask(route(database({signedIn:null}).db),{company,agent})).status,401);
  // The generated images folder (#353) is asked for by its own root, and it lists like any other folder.
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime}]);
  const generated=await ask(route(database().db),{company,agent,root:'images'});
  assert.equal(generated.status,200);
  assert.deepEqual(await generated.json(),{folder:'',entries:[{name:'promo.png',isFolder:false,size:8,time:clock,files:null,latest:null}]});
  assert.ok(!JSON.stringify(await (await ask(route(database().db),{company,agent,root:'images'})).json()).includes('/opt/'),'no path in the images answer');
  const before=fake.settings.managementRequests.length;
  assert.equal((await ask(route(database().db),{company,agent,folder:'../secret'})).status,400);
  assert.equal((await ask(route(database().db),{company,agent,root:'elsewhere'})).status,400,'a root that is not one of the Library\'s');
  assert.equal((await ask(route(database().db),{company,agent,root:'cache/generated/images'})).status,400,'a path is never a root');
  assert.equal((await ask(route(database().db),{agent})).status,400);
  assert.equal(fake.settings.managementRequests.length,before,'the Engine was never asked');
 } finally { await fake.close(); }
});

test('the download route serves the bytes as an attachment to an Owner and a Manager, and refuses everyone else', async () => {
 const {fake}=await engine();
 try {
  fake.settings.files.set(work,[{name:'brief.md',size:7,mtime},{name:'shot.png',size:3,mtime}]);
  fake.settings.fileBytes.set(`${work}/brief.md`,{body:'Sell it',type:'text/markdown'});
  process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
  const {NextRequest}=require('next/server');
  const drivers={agentFileDownload:(/** @type {any} */ db,/** @type {any} */ request)=>service.agentFileDownload(db,{...request})};
  const route=(/** @type {any} */ db)=>load('app/c/[slug]/agent-files/[agent]/route.ts',{
   '@/lib/supabase':{supabase:async()=>db},
   '@/lib/route-permissions.mjs':permissions,
   '@/lib/agent-files.mjs':drivers,
   '@/lib/attachments.mjs':attachments,
  }).GET;
  const ask=(/** @type {ReturnType<typeof route>} */ GET,/** @type {Record<string,string>} */ query,/** @type {string} */ named=agent)=>{
   const params=Promise.resolve({slug:'pq-learning',agent:named});
   return GET(new NextRequest(`http://app.test/c/pq-learning/agent-files/${named}?${new URLSearchParams(query)}`),{params});
  };
  for(const role of ['owner','manager']) {
   const response=await ask(route(database({role}).db),{name:'brief.md'});
   assert.equal(response.status,200,role);
   assert.equal(await response.text(),'Sell it');
   assert.equal(response.headers.get('content-disposition'),"attachment; filename*=UTF-8''brief.md");
   assert.equal(response.headers.get('content-type'),'application/octet-stream');
   assert.equal(response.headers.get('x-content-type-options'),'nosniff');
   assert.equal(response.headers.get('cache-control'),'private, no-store');
   const headers=JSON.stringify([...response.headers]);
   assert.ok(!headers.includes(fake.address)&&!headers.includes('/opt/'),'no address and no path');
  }
  // A Viewer is refused, a person outside the Company finds nothing, and a hidden Agent is not found.
  assert.equal((await ask(route(database({role:'viewer'}).db),{name:'brief.md'})).status,403);
  assert.equal((await ask(route(database({role:null}).db),{name:'brief.md'})).status,404);
  assert.equal((await ask(route(database({agents:[]}).db),{name:'brief.md'})).status,404);
  // A generated image downloads through the same route, inline as a raster is, and only by its own root (#353).
  fake.settings.images.set(profile,[{name:'promo.png',size:3,mtime}]);
  fake.settings.fileBytes.set(`${images}/promo.png`,{body:new Uint8Array([1,2,3]),type:'image/png'});
  const shot=await ask(route(database().db),{name:'promo.png',root:'images'});
  assert.equal(shot.status,200);
  assert.equal(shot.headers.get('content-type'),'image/png');
  assert.equal(shot.headers.get('content-disposition'),"inline; filename*=UTF-8''promo.png");
  assert.deepEqual([...new Uint8Array(await shot.arrayBuffer())],[1,2,3]);
  // A root that is neither work nor images is refused, and no bytes are asked for.
  const imagesBefore=downloaded(fake).length;
  assert.equal((await ask(route(database().db),{name:'promo.png',root:'elsewhere'})).status,400);
  assert.equal(downloaded(fake).length,imagesBefore);
  // Another Company's Agent is not found: its Company answers for its own Agents only.
  const elsewhere=database({companyRow:{id:otherCompany},agents:[{agent,name:'Elsewhere',connection:'c',profile:otherProfile,main:true,own:true}]});
  assert.equal((await ask(route(elsewhere.db),{name:'brief.md'})).status,404);
  // A name that could leave the folder is not a file, and the Engine is never asked for bytes.
  const before=downloaded(fake).length;
  assert.equal((await ask(route(database().db),{name:'../../etc/passwd'})).status,404);
  assert.equal(downloaded(fake).length,before);
  // A stopped work sandbox is a service that is down, not a file that is gone.
  fake.settings.sandboxDown=true;
  assert.equal((await ask(route(database().db),{name:'brief.md'})).status,503);
 } finally { await fake.close(); }
});

test('the Library service reads one Agent\'s folder for the Company that sees it, and never another Agent\'s profile', async () => {
 const {fake,at}=await engine();
 try {
  fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'brief.md',size:1,mtime}]);
  fake.settings.files.set(`${work}/reports`,[{name:'q3.csv',size:12,mtime},{name:'q4.csv',size:13,mtime:mtime+86400}]);
  // A folder's row carries how many files it holds and the day of the newest of them; a file's row carries neither.
  assert.deepEqual(await agentLibrary(database().db,{company,agent}),{state:'found',entries:[
   {name:'reports',isFolder:true,size:null,time:null,files:2,latest:new Date((mtime+86400)*1000).toISOString()},
   {name:'brief.md',isFolder:false,size:1,time:clock,files:null,latest:null},
  ]});
  // A folder that cannot be read keeps no count, which is not the same as Empty.
  fake.settings.filesUnreadable.add(`${work}/reports`);
  assert.deepEqual((await agentLibrary(database().db,{company,agent})).entries?.find(entry=>entry.name==='reports'),{name:'reports',isFolder:true,size:null,time:null,files:null,latest:null});
  fake.settings.filesUnreadable.delete(`${work}/reports`);
  // Every list is newest first (#1609): a file written after the folder's newest file sorts above the folder, and the
  // folder by its newest file above an older file.
  fake.settings.files.set(work,[{name:'reports',isFolder:true},{name:'brief.md',size:1,mtime},{name:'newer.md',size:2,mtime:mtime+172800}]);
  assert.deepEqual((await agentLibrary(database().db,{company,agent})).entries?.map(entry=>entry.name),['newer.md','reports','brief.md']);
  assert.deepEqual(await agentLibrary(database({agents:[]}).db,{company,agent}),{state:'missing',entries:null});
  assert.deepEqual(await agentLibrary(database({agents:[]}).db,{company:otherCompany,agent}),{state:'missing',entries:null});
  assert.deepEqual(await withNoEngine(company,()=>agentLibrary(database().db,{company,agent})),{state:'missing',entries:null},'no Engine on a hosted install');
  const file=await agentFileDownload(database().db,{company,agent,name:'brief.md'});
  assert.equal(file.state,'found');
  assert.deepEqual(await agentFileDownload(database({agents:[]}).db,{company,agent,name:'brief.md'}),{state:'missing'});
  // The generated images folder (#353) is the Library's second root, read for the Company that sees the Agent and only
  // there: it lists its images, and one of them downloads.
  fake.settings.images.set(profile,[{name:'promo.png',size:8,mtime}]);
  assert.deepEqual(await agentLibrary(database().db,{company,agent,root:'images'}),{state:'found',entries:[{name:'promo.png',isFolder:false,size:8,time:clock,files:null,latest:null}]});
  const before=fake.settings.managementRequests.length;
  assert.deepEqual(await agentLibrary(database().db,{company,agent,root:'elsewhere'}),{state:'invalid',entries:null});
  assert.deepEqual(await agentFileDownload(database().db,{company,agent,root:'elsewhere',name:'promo.png'}),{state:'invalid'});
  assert.equal(fake.settings.managementRequests.length,before,'a root that is not one of the Library\'s never reaches the Engine');
 } finally { await fake.close(); }
});

test('the Library lists 65 entries newest first: a file by its time, a folder by the newest file it holds, no time last A to Z', () => {
 const now=Date.parse('2026-12-05T11:07:00.000Z');
 const ago=minutes=>new Date(now-minutes*60_000).toISOString();
 // 61 files an hour old and older, one Arabic file written a minute ago, a folder whose newest file is half an hour old,
 // a folder with no file and a file with no time: 65 entries, as the round that asked for this order counted (#1609).
 const entries=[
  ...Array.from({length:61},(_,n)=>({name:`excel-${String(n).padStart(2,'0')}.csv`,isFolder:false,size:1,time:ago(60+n),files:null,latest:null})),
  {name:'خطة_بوستات_كورس_Excel_أسبوعين.csv',isFolder:false,size:1,time:ago(1),files:null,latest:null},
  {name:'plans',isFolder:true,size:null,time:null,files:2,latest:ago(30)},
  {name:'no-date',isFolder:true,size:null,time:null,files:0,latest:null},
  {name:'undated.txt',isFolder:false,size:0,time:null,files:null,latest:null},
 ];
 assert.equal(entries.length,65);
 const ordered=libraryOrder(entries);
 assert.equal(ordered[0].name,'خطة_بوستات_كورس_Excel_أسبوعين.csv','the file written a minute ago is first, whatever its name');
 assert.deepEqual(ordered.slice(1,3).map(entry=>entry.name),['plans','excel-00.csv'],'a folder takes its place by its newest file, above older files');
 assert.deepEqual(ordered.slice(-2).map(entry=>entry.name),['no-date','undated.txt'],'entries without a time go last, A to Z');
 assert.equal(entries[0].name,'excel-00.csv','the list read is not reordered in place');
 assert.equal(libraryOrder([]).length,0);
});

// #2984: the whole work folder is read only for a file a worker handed in outside every Agent's own folder. Whatever the
// caller asks, a first folder the Engine names as a profile (an Agent's, the main Agent's, `default`) or a shared space's
// is refused here, before any byte is asked for, so no Agent reads another's own files this way.
test('a read of the whole work folder refuses every profile\'s and every space\'s own folder, and reads the rest', async () => {
 const {fake,at}=await engine();
 try {
  const space=`cs-${company.replaceAll('-','')}`;
  fake.settings.files.set('/opt/data/work',[{name:'t_f1c88fed',isFolder:true},{name:otherProfile,isFolder:true},{name:'default',isFolder:true},{name:space,isFolder:true}]);
  fake.settings.files.set('/opt/data/work/t_f1c88fed',[{name:'headlines.txt',size:5,mtime}]);
  fake.settings.fileBytes.set('/opt/data/work/t_f1c88fed/headlines.txt',{body:'three',type:'text/plain'});
  for(const folder of [otherProfile,'default',space]) {
   fake.settings.files.set(`/opt/data/work/${folder}`,[{name:'secret.txt',size:6,mtime}]);
   fake.settings.fileBytes.set(`/opt/data/work/${folder}/secret.txt`,{body:'secret',type:'text/plain'});
   assert.deepEqual(await downloadAgentFile(at,{folder,name:'secret.txt',whole:true}),{state:'missing'},folder);
  }
  assert.deepEqual(downloaded(fake),[]);
  const read=await downloadAgentFile(at,{folder:'t_f1c88fed',name:'headlines.txt',whole:true});
  assert.equal(read.state,'found');
  assert.equal(new TextDecoder().decode(read.body),'three');
  // A whole read is the work root's alone, and never a space's.
  assert.deepEqual(await downloadAgentFile(at,{folder:'t_f1c88fed',name:'headlines.txt',whole:true,root:'images'}),{state:'invalid'});
  assert.deepEqual(await downloadAgentFile(at,{folder:'t_f1c88fed',name:'headlines.txt',whole:true,space}),{state:'invalid'});
 } finally { await fake.close(); }
});

test('the work folder\'s attachments, the copies of what was sent in private Conversations, are in the Library of an Administrator alone',async()=>{
 const {fake}=await engine();
 try {
  fake.settings.files.set(work,[{name:'attachments',isFolder:true},{name:'brief.md',size:4,mtime}]);
  fake.settings.files.set(`${work}/attachments`,[{name:'salaries.csv',size:4,mtime}]);
  fake.settings.fileBytes.set(`${sandbox}/attachments/salaries.csv`,{body:'a,b\n',type:'text/csv'});
  const reader=(/** @type {boolean} */ owner)=>{ const {db}=database(); const rpc=db.rpc;
   db.rpc=async(name,given)=>name==='is_company_owner'?{data:owner,error:null}:name==='check_library_change'?{data:null,error:null}:rpc(name,given);
   return db; };
  const file={company,agent,folder:'attachments',name:'salaries.csv'};
  const names=async(/** @type {any} */ db)=>(await service.agentLibrary(db,{company,agent})).entries?.map(entry=>entry.name).sort();
  process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
   const manager=reader(false);
   assert.deepEqual(await names(manager),['brief.md']);
   for(const read of [service.agentLibrary(manager,file),service.agentFileDownload(manager,file),service.agentFilePreview(manager,file),
    service.agentFileDelete(manager,{...file,root:'work'}),service.agentFileDelete(manager,{company,agent,name:'attachments',root:'work'}),
    service.agentFileUpload(manager,{...file,body:new Uint8Array(1)}),service.agentFolderMake(manager,file)]) assert.equal((await read).state,'missing');
   assert.equal(fake.settings.libraryWrites.length,0);
   assert.deepEqual(await names(reader(true)),['attachments','brief.md']);
   assert.equal((await service.agentFileDownload(reader(true),file)).state,'found');
 } finally { await fake.close(); }
});
