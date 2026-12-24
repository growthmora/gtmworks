// Probe of #1260: what the pinned Engine's own file routes do when a person uploads a file, makes a folder or deletes one
// in an Agent's Library. It asks a throwaway Engine of `engine-stack/` (#823), started by run.sh with the Company's work
// folder mounted read-only at /opt/data/work as an install mounts it (#395), through the management listener as gtmworks
// reaches it, then runs gtmworks's own driver (lib/engine/files.mjs deleteAgentFile) against the same Engine. Every
// answer is checked against the record (docs/engine-probes/library-writes.md): a different one exits non-zero.
import {engine,main,must,manage,docker,makeProfile} from '../engine-stack/engine.mjs';
import {deleteAgentFile,listAgentFiles} from '../../../lib/engine/files.mjs';

const P=`ag-${'a'.repeat(32)}`;
const say=line=>console.log(line);
const expect=(label,got,status,detail='')=>{
 const ok=got.status===status&&got.text.includes(detail);
 say(`${ok?'OK ':'NO '} ${label}: ${got.status} ${got.text.replace(/\s+/g,' ').slice(0,160)}`);
 if(!ok) { say(`    expected ${status}${detail?` with ${JSON.stringify(detail)}`:''}`); process.exitCode=1; }
};
const check=(label,ok,why)=>{ say(`${ok?'OK ':'NO '} ${label}: ${why}`); if(!ok) process.exitCode=1; };
const upload=async(path,bytes,name='hello.txt')=>{
 const form=new FormData(); form.set('file',new Blob([bytes]),name); form.set('path',path); form.set('overwrite','false');
 const response=await fetch(`${engine.manage}/api/files/upload-stream`,{method:'POST',headers:{Authorization:`Bearer ${engine.key}`},body:form});
 return {status:response.status,text:await response.text()};
};
const remove=path=>manage('/api/files',{method:'DELETE',body:{path,recursive:false}});
const on=(...args)=>docker('exec','-u','10000',engine.container,'sh','-ec',args.join(' && '));
const exists=(path,flag='-e')=>{ try { docker('exec',engine.container,'test',flag,path); return true; } catch { return false; } };

await main(async()=>{
 say(`engine ${engine.image}`);
 await makeProfile(P);
 const home=(await must('profiles',manage('/api/profiles'))).profiles.find(one=>one.name===P).path;
 const work=`/opt/data/work/${P}`; const images=`${home}/cache/generated/images`;
 say(`profile ${P}: home ${home}; its work folder ${work} (read-only, as scripts/engine-template.yml mounts it)`);

 say('\n== 1. The work folder, through the Engine\'s own file routes ==');
 expect('list it',await manage(`/api/files?path=${encodeURIComponent(work)}`),200,'"seed.txt"');
 expect('upload a file (multipart, upload-stream)',await upload(`${work}/hello.txt`,'hello'),500);
 expect('upload a file (data URL, upload)',await manage('/api/files/upload',{method:'POST',body:{path:`${work}/hello.txt`,data_url:'data:text/plain;base64,aGVsbG8=',overwrite:false}}),500,'Read-only file system');
 expect('make a folder (mkdir)',await manage('/api/files/mkdir',{method:'POST',body:{path:`${work}/made`}}),500,'Read-only file system');
 expect('delete a file',await remove(`${work}/seed.txt`),500,'Read-only file system');
 expect('delete a folder',await remove(`${work}/brief`),409,'Read-only file system');
 say('\n== 2. The work folder, through the profile\'s ssh workspace (no sandbox in this stack) ==');
 expect('write a text file (write-text)',await manage(`/api/fs/write-text?profile=${P}`,{method:'POST',body:{path:`/work/${P}/hello.txt`,content:'hello'}}),403,'outside the managed read boundary');
 expect('list it (fs/list)',await manage(`/api/fs/list?path=${encodeURIComponent(`/work/${P}`)}&profile=${P}`),403,'outside the managed read boundary');

 say('\n== 3. The generated images folder, on the Engine\'s own disk ==');
 on(`mkdir -p ${images}/empty ${images}/full ${home}/memories`,`echo x > ${images}/full/a.png`,`echo pic > ${images}/one.png`,`echo pic > ${images}/two.png`,
  `echo secret > ${home}/memories/MEMORY.md`,`ln -sf ${home}/memories/MEMORY.md ${images}/inside-link.png`);
 expect('list it',await manage(`/api/files?path=${encodeURIComponent(images)}`),200,'"one.png"');
 expect('delete a file',await remove(`${images}/one.png`),200,`"path":"${images}/one.png"`);
 check('the file is gone from the Engine\'s disk',!exists(`${images}/one.png`),'test -e fails');
 expect('delete it again',await remove(`${images}/one.png`),404,'Path not found');
 expect('delete an empty folder',await remove(`${images}/empty`),200);
 expect('delete a folder that holds a file',await remove(`${images}/full`),409,'Directory not empty');
 expect('delete with `..`',await remove(`${images}/../../../memories/MEMORY.md`),400,"Path cannot contain '..'");
 expect('delete a path out of /opt/data',await remove('/etc/hostname'),403,'Path outside managed files root');
 expect('delete a link in the folder to a file elsewhere under /opt/data',await remove(`${images}/inside-link.png`),200,`"path":"${home}/memories/MEMORY.md"`);
 check('that deleted what the link points at, not the link',!exists(`${home}/memories/MEMORY.md`)&&exists(`${images}/inside-link.png`,'-L'),'MEMORY.md is gone and the link is kept');
 expect('make a folder there (mkdir)',await manage('/api/files/mkdir',{method:'POST',body:{path:`${images}/made`}}),200);
 expect('upload there (upload-stream)',await upload(`${images}/up.txt`,'hello'),200,'"size":5');
 expect('upload with `..`',await upload(`${images}/../up.txt`,'hello'),400,"Path cannot contain '..'");
 expect('upload over 100 MiB',await upload(`${images}/big.bin`,new Uint8Array(100*1024*1024+1)),413,'File is too large');
 check('nothing of the refused upload is kept',!exists(`${images}/big.bin`),'test -e fails');

 say('\n== 4. gtmworks\'s driver (lib/engine/files.mjs deleteAgentFile) on the same Engine ==');
 const at={address:engine.run,managementAddress:engine.manage,key:engine.key,profile:P};
 on(`echo secret > ${home}/memories/MEMORY.md`,`echo pic > ${images}/promo.png`);
 const deleted=await deleteAgentFile(at,{name:'two.png',root:'images'});
 check('a file of the images folder',deleted.state==='deleted'&&!exists(`${images}/two.png`),JSON.stringify(deleted));
 const linked=await deleteAgentFile(at,{name:'inside-link.png',root:'images'});
 check('a link to the memory is not listed, so never deleted',linked.state==='missing'&&exists(`${home}/memories/MEMORY.md`),JSON.stringify(linked));
 on(`echo first > ${images}/original.png`,`ln -sf ${images}/original.png ${images}/alias.png`);
 const alias=await deleteAgentFile(at,{name:'alias.png',root:'images'});
 check('a link to another file of the same folder is never deleted',alias.state==='missing'&&exists(`${images}/original.png`)&&exists(`${images}/alias.png`,'-L'),JSON.stringify(alias));
 const full=await deleteAgentFile(at,{name:'full',root:'images'});
 check('a folder that holds a file',full.state==='notEmpty'&&exists(`${images}/full/a.png`),JSON.stringify(full));
 // The work folder's delete is gtmworks's plugin's (#1263, plugin.sh): with no root named the driver asks nothing.
 const kept=await deleteAgentFile(at,{name:'seed.txt'});
 check('no root named is refused before the Engine is asked',kept.state==='invalid'&&(await listAgentFiles(at)).entries?.some(entry=>entry.name==='seed.txt'),JSON.stringify(kept));
 for(const file of [{name:'../../memories/MEMORY.md',root:'images'},{folder:'..',name:'MEMORY.md',root:'images'},{name:'/etc/hostname',root:'images'}]) {
  const refused=await deleteAgentFile(at,file);
  check(`a path out: ${JSON.stringify(file)}`,refused.state==='invalid'&&exists(`${home}/memories/MEMORY.md`),JSON.stringify(refused));
 }
 on(`ln -sf /etc/hostname ${images}/outside-link.png`);
 expect('list the folder once it holds a link out of /opt/data',await manage(`/api/files?path=${encodeURIComponent(images)}`),403,'Path outside managed files root');
 const unread=await deleteAgentFile(at,{name:'promo.png',root:'images'});
 check('then the driver deletes nothing in it',unread.state==='refused'&&exists(`${images}/promo.png`),JSON.stringify(unread));
});
