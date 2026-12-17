// The Plan board's gate answers a file an Add-on answer names (#1375) from the Company's folder; a copy whose source the
// worker has reclaimed after writing it is read as the file the answer asked for (#1655).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileInPath, sentFile, sentPhoto } from '../lib/plan-board-gate.mjs';
import { readProfilePhoto } from '../lib/plan-board-files.mjs';

const company='10000000-0000-0000-0000-000000000001';
const source='0b0a0000-0000-4000-8000-00000000a001';
const copy='0b0a0000-0000-4000-8000-00000000a002';

test('a copy whose source was reclaimed between the answer and the read is served as the file the answer asked for (#1655)', async()=>{
 /** @type {string[]} */
 const read=[];
 /** @type {(at:string,id:string)=>Promise<{body:string}|null>} */
 const reading=async(at,id)=>{ assert.equal(at,company); read.push(id); return id===copy?{body:copy}:null; };
 // The source the answer named has gone once the worker wrote the copy: the file asked for is read instead.
 assert.deepEqual(await sentFile(company,source,copy,{reading}),{body:copy});
 assert.deepEqual(read,[source,copy]);
 // The named file is used when it is there, read once.
 read.length=0;
 assert.deepEqual(await sentFile(company,copy,copy,{reading}),{body:copy});
 assert.deepEqual(read,[copy]);
 // Nothing else is tried when no other file was asked for, or the same one is missing.
 read.length=0;
 assert.equal(await sentFile(company,source,null,{reading}),null);
 assert.equal(await sentFile(company,source,source,{reading}),null);
 assert.deepEqual(read,[source,source]);
});

test('the file a request asks for is read from the two paths that answer one, and no other (#1655)', ()=>{
 assert.equal(fileInPath(`/api/files/${copy}`),copy);
 assert.equal(fileInPath(`/files/${copy.toUpperCase()}`),copy);
 for(const path of ['/api/files','/files/','/api/files/x','/files/../api/files/'+copy,'/other/files/'+copy,`/api/files/${copy}/x`]) {
  assert.equal(fileInPath(path),null,path);
 }
});

test('a face\'s photo is read from the profile photos only for the person the path asks for, by a name of a photo\'s shape (#3514)', async()=>{
 const person='20000000-0000-4000-8000-000000000003', other='20000000-0000-4000-8000-000000000005';
 const name=`${person}/0123456789abcdef0123456789abcdef.png`;
 /** @type {string[]} */
 const read=[];
 const reading=async(/** @type {string} */ named)=>{ read.push(named); return {body:named}; };
 assert.deepEqual(await sentPhoto(name,`/api/people/${person}/photo`,{reading}),{body:name});
 assert.deepEqual(await sentPhoto(name,`/api/people/${person.toUpperCase()}/photo`,{reading}),{body:name});
 for(const [named,path] of [[name,`/api/people/${other}/photo`],[name,`/api/files/${copy}`],[`${person}/../${other}/0123456789abcdef0123456789abcdef.png`,`/api/people/${person}/photo`],
  [`${person}/0123456789abcdef0123456789abcdef.svg`,`/api/people/${person}/photo`],[`${company}/${copy}`,`/api/people/${person}/photo`]]) {
  assert.equal(await sentPhoto(named,path,{reading}),null,`${named} at ${path}`);
 }
 assert.deepEqual(read,[name,name],'nothing else is read');
 // The storage is asked for that name in the profile photos' bucket alone, with the server's key.
 /** @type {string[]} */
 const asked=[];
 const fetching=async(/** @type {string} */ url)=>{ asked.push(url); return new Response('photo'); };
 const storage={url:'http://storage.test',key:'server-key'};
 assert.ok(await readProfilePhoto(name,{storage,fetching:/** @type {any} */(fetching)}));
 assert.equal(await readProfilePhoto('../plan-board/x.png',{storage,fetching:/** @type {any} */(fetching)}),null);
 assert.deepEqual(asked,[`http://storage.test/storage/v1/object/authenticated/profile-photos/${name}`]);
});
