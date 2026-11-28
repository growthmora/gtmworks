import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAgentWorkFile } from '../lib/reply-files.mjs';
import { shownReply } from '../lib/media-tags.mjs';

// #708, ADR 0028: an Agent hands a file it made in its own work folder by a `MEDIA:` line in its reply. gtmworks reads
// the file from that folder only, where it lies, when its person opens it; a tag it cannot serve is named as a file that
// could not be attached, never shown as a path.
const profile='ag-2441b28395d20b822aa2dde51994e662';
const work={
 [`report:market.pdf`]:{type:'application/pdf',body:new Uint8Array([37,80,68,70])},
 [`report:page-01.jpg`]:{type:'application/octet-stream',body:new Uint8Array([255,216,255])},
 [`:big.zip`]:'tooLarge',
};
function drivers() {
 const asked=[];
 const download=async(connection,{folder,name,root})=>{
  asked.push({profile:connection.profile,folder,name,root});
  const found=work[`${folder}:${name}`];
  if(!found) return {state:'missing'};
  if(typeof found==='string') return {state:found};
  return {state:'found',name,type:found.type,size:found.body.byteLength,body:found.body};
 };
 return {asked,download};
}
// The Agent's handle as a file route holds it: its files capability reads the stand-in work folder above.
const read=(path,d)=>readAgentWorkFile({profile,files:{download:file=>d.download({profile},file)}},path);

test('a file in the Agent\'s own work folder is read there, a raster image served as one by its name',async()=>{
 const d=drivers();
 const pdf=await read(`/work/${profile}/report/market.pdf`,d);
 const jpg=await read(`/work/${profile}/report/page-01.jpg`,d);
 assert.deepEqual([pdf.state,pdf.state==='found'&&pdf.type,jpg.state==='found'&&jpg.type],['found','application/octet-stream','image/jpeg']);
 assert.deepEqual(d.asked.map(({profile:p,folder,name,root})=>[p,folder,name,root]),[[profile,'report','market.pdf','work'],[profile,'report','page-01.jpg','work']]);
});

test('a tag outside the Agent\'s own work folder reads nothing, and no other folder is ever asked for',async()=>{
 const d=drivers();
 for(const path of ['/opt/data/auth.json',`/work/${profile}/../ag-other/secret.pdf`,'/work/ag-00000000000000000000000000000000/report/market.pdf',`/work/${profile}/.hermes/x.pdf`])
  assert.deepEqual(await read(path,d),{state:'missing'},path);
 assert.deepEqual(d.asked,[]);
});

test('a missing file and one over the size served are told apart from a delivered one, and a relative path is the Agent\'s own',async()=>{
 const d=drivers();
 assert.equal((await read('report/market.pdf',d)).state,'found');
 assert.deepEqual(await read('big.zip',d),{state:'tooLarge'});
 assert.deepEqual(await read('gone.pdf',d),{state:'missing'});
});

test('a reply shown later never shows a tag: what is left of one is named as a file that could not be attached',()=>{
 assert.deepEqual(shownReply(`See:\nMEDIA:/work/${profile}/report/report-page-01.jpg\nthanks`),{body:'See:\nthanks',missed:['report-page-01.jpg']});
 assert.deepEqual(shownReply('No files here: a MEDIA team.'),{body:'No files here: a MEDIA team.',missed:[]});
 assert.deepEqual(shownReply('Plan for Social MEDIA: tips, posts and ads.'),{body:'Plan for Social MEDIA: tips, posts and ads.',missed:[]},'words after the tag\'s name in a sentence are no file');
});

test('a file name with several dots is read whole, and a path with backslashes is named by its last part alone',()=>{
 assert.deepEqual(shownReply(`Here: MEDIA:/work/${profile}/report.v2.pdf.\nAnd MEDIA:C:\\private\\report.pdf`),{body:'Here:.\nAnd',missed:['report.v2.pdf','report.pdf']});
});

test('a start the previous release sent without the file note is retried with that body, which Hermes replays',async()=>{
 const { hermesEngine }=await import('../lib/engine/contract.mjs');
 const bodies=[]; const real=globalThis.fetch;
 // Hermes holds the key for the body the previous release sent: no instructions at all (api_server_runs.py, 409).
 globalThis.fetch=async(_url,request)=>{
  const body=JSON.parse(request.body); bodies.push(body);
  return body.instructions?new Response(JSON.stringify({error:{code:'idempotency_key_conflict'}}),{status:409}):new Response(JSON.stringify({run_id:'run_earlier'}),{status:202});
 };
 try {
  const engine=hermesEngine({address:'http://hermes:8642',key:'test-only-key',profile});
  const start={conversation:'c',input:'Plan',idempotencyKey:'c:k'};
  assert.equal(await engine.start({...start,retry:true}),'run_earlier');
  assert.equal(bodies.length,2);
  assert.match(bodies[0].instructions,/MEDIA:\/work\//);
  assert.deepEqual(bodies[1],{input:'Plan'});
  bodies.length=0;
  assert.equal(await engine.start(start),null,'a first start whose key is taken is refused, as before');
  assert.equal(bodies.length,1);
 } finally { globalThis.fetch=real; }
});
