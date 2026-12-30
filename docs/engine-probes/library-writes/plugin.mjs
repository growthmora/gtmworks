// Probe of #1263: what gtmworks's plugin's three Library routes (gtmworks-plugin/library.py, dashboard/plugin_api.py)
// answer on the pinned Engine with a Work sandbox, started by plugin.sh as an install starts both: the work folder
// read-only in the Engine at /opt/data/work and the sandbox's own /work. It asks the management listener as gtmworks does,
// reads the sandbox's disk and the Engine's for where each change landed, then runs gtmworks's own driver
// (lib/engine/files.mjs uploadAgentFile, makeAgentFolder, deleteAgentFile) against the same Engine. Every answer is
// checked against the record (docs/engine-probes/library-writes.md, section 3): a different one exits non-zero.
import {engine,main,must,manage,docker,makeProfile} from '../engine-stack/engine.mjs';
import {deleteAgentFile,downloadAgentFile,listAgentFiles,makeAgentFolder,uploadAgentFile} from '../../../lib/engine/files.mjs';

const P=`ag-${'a'.repeat(32)}`; const other=`ag-${'b'.repeat(32)}`;
const sandbox=process.env.SANDBOX_CONTAINER;
const LIMIT=25*1024*1024;
const say=line=>console.log(line);
const expect=(label,got,status,detail='')=>{
 const ok=got.status===status&&got.text.includes(detail);
 say(`${ok?'OK ':'NO '} ${label}: ${got.status} ${got.text.replace(/\s+/g,' ').slice(0,160)}`);
 if(!ok) { say(`    expected ${status}${detail?` with ${JSON.stringify(detail)}`:''}`); process.exitCode=1; }
};
const check=(label,ok,why)=>{ say(`${ok?'OK ':'NO '} ${label}: ${why}`); if(!ok) process.exitCode=1; };
const route=(path,query={})=>`/api/plugins/gtmworks/${path}?${new URLSearchParams({profile:P,target:P,...query})}`;
const upload=async(query,bytes,headers={})=>{
 const response=await fetch(`${engine.manage}${route('library-files',query)}`,{method:'POST',headers:{Authorization:`Bearer ${engine.key}`,'Content-Type':'application/octet-stream',...headers},body:bytes});
 return {status:response.status,text:await response.text()};
};
const folder=body=>manage(`/api/plugins/gtmworks/library-folders?profile=${P}`,{method:'POST',body:{target:P,...body}});
const remove=query=>manage(route('library-files',query),{method:'DELETE'});
const inSandbox=(...args)=>docker('exec',sandbox,'sh','-ec',args.join(' && '));
const sandboxHas=(path,flag='-e')=>{ try { docker('exec',sandbox,'test',flag,path); return true; } catch { return false; } };
const engineHas=path=>{ try { docker('exec',engine.container,'test','-e',path); return true; } catch { return false; } };
const sandboxBytes=path=>docker('exec',sandbox,'base64','-w0',path).trim();

await main(async()=>{
 say(`engine ${engine.image}`);
 await makeProfile(P);
 const mine=`/work/${P}`;
 say(`profile ${P}: its folder ${mine} in the sandbox, /opt/data${mine} read-only in the Engine`);
 await must('the plugin answers',manage(`/api/plugins/gtmworks/owner-sessions?profile=${P}`));

 say('\n== 1. Upload ==');
 const bytes=new Uint8Array([137,80,78,71,13,10,26,10,0,1,2,254,255,10]);
 expect('a picture into the Agent\'s folder',await upload({name:'shot.png'},bytes),200,'"path":"shot.png","size":14');
 check('it is in the sandbox, byte for byte',sandboxBytes(`${mine}/shot.png`)===Buffer.from(bytes).toString('base64'),'base64 matches');
 expect('the Engine lists it on its read-only mount',await manage(`/api/files?path=${encodeURIComponent(`/opt/data${mine}`)}`),200,'"name":"shot.png"');
 const down=await fetch(`${engine.manage}/api/fs/download?path=${encodeURIComponent(`${mine}/shot.png`)}&profile=${P}`,{headers:{Authorization:`Bearer ${engine.key}`}});
 check('and downloads it back the same through the ssh workspace',Buffer.from(await down.arrayBuffer()).equals(Buffer.from(bytes)),`${down.status}`);
 check('nothing was written on the Engine\'s own disk',!engineHas('/opt/data/shot.png')&&!engineHas(`/opt/data/profiles/${P}/shot.png`),'test -e fails');
 expect('the same name again',await upload({name:'shot.png'},new Uint8Array([1])),409,'"code":"exists"');
 check('the first file is kept',sandboxBytes(`${mine}/shot.png`)===Buffer.from(bytes).toString('base64'),'base64 matches');
 expect('into a folder of it',await upload({folder:'brief',name:'notes.pdf'},new Uint8Array([37,80,68,70])),200,'"path":"brief/notes.pdf"');
 expect('into a folder it does not have',await upload({folder:'nowhere',name:'x.txt'},new Uint8Array([1])),404,'"code":"missing"');
 expect('one byte over the limit, named by its length',await upload({name:'big.bin'},new Uint8Array(LIMIT+1)),413,`"limit":${LIMIT}`);
 check('nothing of it is kept, not even a part',!inSandbox(`ls -A ${mine}`).includes('big.bin'),inSandbox(`ls -A ${mine} | tr '\\n' ' '`));
 expect('exactly the limit',await upload({name:'limit.bin'},new Uint8Array(LIMIT)),200,`"size":${LIMIT}`);
 inSandbox(`rm -f ${mine}/limit.bin`);

 say('\n== 2. New folder ==');
 expect('a folder',await folder({name:'launch'}),200,'"path":"launch"');
 check('it is in the sandbox',sandboxHas(`${mine}/launch`,'-d'),'test -d');
 expect('and it takes an upload',await upload({folder:'launch',name:'plan.txt'},new TextEncoder().encode('the plan')),200,'"path":"launch/plan.txt"');
 expect('a name already there',await folder({name:'brief'}),409,'"code":"exists"');
 expect('a ninth name, deeper than the Library opens',await folder({folder:'a/b/c/d/e/f/g/h',name:'i'}),422,'"code":"invalid"');

 say('\n== 3. Delete ==');
 expect('a file',await remove({folder:'launch',name:'plan.txt'}),200,'"kind":"file"');
 check('it is gone from the sandbox\'s disk',!sandboxHas(`${mine}/launch/plan.txt`),'test -e fails');
 expect('a folder that holds a file',await remove({name:'brief'}),409,'"code":"notEmpty"');
 check('and keeps it',sandboxHas(`${mine}/brief/notes.txt`),'test -e');
 expect('an empty folder',await remove({name:'launch'}),200,'"kind":"folder"');
 expect('a name it does not hold',await remove({name:'launch'}),404,'"code":"missing"');

 say('\n== 4. A path or a name that leaves the Agent\'s folder ==');
 for(const [label,query] of [['`..` as the folder',{folder:'..',name:'x'}],['another Agent\'s folder by `..`',{folder:`../${other}`,name:'secret.txt'}],
  ['`..` as the name',{name:'..'}],['a name with a slash',{name:'brief/notes.txt'}],['an absolute folder',{folder:'/etc',name:'hostname'}],['a hidden name',{name:'.ssh'}],['a colon',{name:'a:b'}]]) {
  expect(`upload, ${label}`,await upload(query,new Uint8Array([1])),422,'"code":"invalid"');
  expect(`new folder, ${label}`,await folder(query),422,'"code":"invalid"');
  // A name with a colon that an Agent gave is deleted (#4615), so one is looked for; this folder has none of it.
  if(label==='a colon') expect(`delete, ${label}`,await remove(query),404,'"code":"missing"');
  else expect(`delete, ${label}`,await remove(query),422,'"code":"invalid"');
 }
 expect('a target that is not a profile',await remove({target:'../ag',name:'x'}),422,'"code":"invalid"');
 // Links an Agent could plant in its own folder: one to another Agent's folder, one to a file of it, one out of /work.
 inSandbox(`ln -s /work/${other} ${mine}/away`,`ln -s /work/${other}/secret.txt ${mine}/alias.txt`,`ln -s /etc ${mine}/etc`);
 expect('upload into a folder that is a link to another Agent\'s',await upload({folder:'away',name:'x.txt'},new Uint8Array([1])),404,'"code":"missing"');
 expect('upload into a link out of /work',await upload({folder:'etc',name:'x.txt'},new Uint8Array([1])),404,'"code":"missing"');
 expect('new folder behind the link',await folder({folder:'away',name:'x'}),404,'"code":"missing"');
 expect('delete behind the link',await remove({folder:'away',name:'secret.txt'}),404,'"code":"missing"');
 expect('delete the link to a file',await remove({name:'alias.txt'}),404,'"code":"missing"');
 expect('upload over the link\'s name',await upload({name:'alias.txt'},new Uint8Array([1])),409,'"code":"exists"');
 check('what the links point at is kept',inSandbox(`cat /work/${other}/secret.txt`).trim()==='theirs'&&!sandboxHas(`/work/${other}/x.txt`)&&!sandboxHas(`/work/${other}/x`),'theirs');

 // A link out of /opt/data in the folder makes the Engine refuse to list it at all (section 1, question 5), so the Library
 // reads nothing of it until it goes: the Library's own read, not its writes.
 expect('the Engine\'s listing of a folder holding a link out of /opt/data',await manage(`/api/files?path=${encodeURIComponent(`/opt/data${mine}`)}`),403,'Path outside managed files root');
 inSandbox(`rm -f ${mine}/etc`);
 say('\n== 5. gtmworks\'s driver (lib/engine/files.mjs) on the same Engine ==');
 const at={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:P};
 const report=(label,got,want)=>check(label,got.state===want,JSON.stringify(got));
 report('upload',await uploadAgentFile(at,{name:'driver.txt',body:new TextEncoder().encode('from the driver')}),'uploaded');
 const back=await downloadAgentFile(at,{name:'driver.txt'});
 check('the Library lists it and downloads it back the same',(await listAgentFiles(at)).entries?.some(entry=>entry.name==='driver.txt')&&back.state==='found'&&Buffer.from(back.body).toString()==='from the driver',back.state);
 report('new folder',await makeAgentFolder(at,{name:'made'}),'made');
 report('upload into it',await uploadAgentFile(at,{folder:'made',name:'a.txt',body:new Uint8Array([97])}),'uploaded');
 report('delete a full folder',await deleteAgentFile(at,{name:'made',root:'work'}),'notEmpty');
 report('delete its file',await deleteAgentFile(at,{folder:'made',name:'a.txt',root:'work'}),'deleted');
 report('delete it',await deleteAgentFile(at,{name:'made',root:'work'}),'deleted');
 report('upload over the limit',await uploadAgentFile(at,{name:'big.bin',body:new Uint8Array(LIMIT+1)}),'tooLarge');
 report('a link to another Agent\'s folder',await uploadAgentFile(at,{folder:'away',name:'x.txt',body:new Uint8Array([1])}),'missing');
 report('`..` before the Engine is asked',await deleteAgentFile(at,{folder:'..',name:other,root:'work'}),'invalid');

 say('\n== 6. The sandbox stopped ==');
 docker('stop','-t','1',sandbox);
 expect('upload',await upload({name:'later.txt'},new Uint8Array([1])),503,'"code":"unavailable"');
 report('the driver',await makeAgentFolder(at,{name:'later'}),'sandboxStopped');
});
