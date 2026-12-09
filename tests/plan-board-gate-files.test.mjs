// The Plan board's gate answers a file an Add-on answer names (#1375) from the Company's folder; a copy whose source the
// worker has reclaimed after writing it is read as the file the answer asked for (#1655).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileInPath, sentFile } from '../lib/plan-board-gate.mjs';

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
