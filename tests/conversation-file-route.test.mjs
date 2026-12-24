import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { byteRange } from '../lib/byte-range.mjs';
import * as fileAnswers from '../lib/reply-file-answer.mjs';
import { isUuid } from '../lib/uuid.mjs';

// #2481: a Conversation's file route plays the video or sound an Agent made. It serves it inline with its own type, and
// answers a `Range` request with the bytes asked for (206, `Content-Range`), so a player begins and seeks without taking
// the whole file; with no Range it answers the whole file as before, and an image and any other file are served as ever.
const file='file.test.route';
const route='app/c/[slug]/files/conversation/[id]/[file]/route.ts';
const conversation='30000000-0000-0000-0000-000000000001';
const video=new Uint8Array(Array.from({length:100},(_,at)=>at));

function load(read) {
 const exports={};
 const {outputText}=ts.transpileModule(readFileSync(route,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:{id:'10000000-0000-0000-0000-000000000001'},error:null})};
 const db={auth:{getUser:async()=>({data:{user:{id:'p'}}})},from:()=>chain};
 const imports={'@/lib/supabase':{supabase:async()=>db},'@/lib/reply-file-answer.mjs':fileAnswers,'@/lib/uuid.mjs':{isUuid},
  '@/lib/route-permissions.mjs':{routePermission:async()=>'allowed'},'@/lib/conversation-messages':{fileKey:/^([ifc])(\d{1,15})-(\d{1,2})$/,readConversationFile:async()=>read}};
 runInNewContext(outputText,{exports,require:name=>imports[name],Response,Request,Headers,URL});
 return exports;
}
const ask=async(read,key,headers={})=>load(read).GET(new Request(`http://app.test/c/rs-learning/files/conversation/${conversation}/${key}`,{headers}),{params:Promise.resolve({slug:'rs-learning',id:conversation,file:key})});
const get=async(read,range,ifRange)=>ask(read,file,{...(range?{Range:range}:{}),...(ifRange?{'If-Range':ifRange}:{})});
const mp4={state:'found',name:'clip.mp4',type:'video/mp4',body:video};

test('a Range request for a video is answered with 206, Content-Range and only the bytes asked for',async()=>{
 const response=await get(mp4,'bytes=10-19');
 assert.equal(response.status,206);
 assert.equal(response.headers.get('content-range'),'bytes 10-19/100');
 assert.equal(response.headers.get('content-length'),'10');
 assert.equal(response.headers.get('accept-ranges'),'bytes');
 assert.equal(response.headers.get('content-type'),'video/mp4');
 assert.match(response.headers.get('content-disposition'),/^inline;/);
 assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[10,11,12,13,14,15,16,17,18,19]);
 const open=await get(mp4,'bytes=95-');
 assert.deepEqual([open.status,open.headers.get('content-range')],[206,'bytes 95-99/100']);
 const tail=await get(mp4,'bytes=-4');
 assert.deepEqual([tail.status,tail.headers.get('content-range'),[...new Uint8Array(await tail.arrayBuffer())]],[206,'bytes 96-99/100',[96,97,98,99]]);
 const past=await get(mp4,'bytes=90-500');
 assert.deepEqual([past.status,past.headers.get('content-range')],[206,'bytes 90-99/100'],'an end past the file is cut at its last byte');
});

test('a video asked for with no Range is answered whole, inline and ready to be asked for a Range',async()=>{
 const response=await get(mp4);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('accept-ranges'),'bytes');
 assert.equal(response.headers.get('content-length'),'100');
 assert.equal(response.headers.get('content-type'),'video/mp4');
 assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[...video]);
 assert.equal((await get({...mp4,name:'a.mp3',type:'audio/mpeg'},'bytes=0-1')).status,206,'a sound seeks the same way');
});

test('a Range that starts past the end is 416, and a malformed one is the whole file',async()=>{
 const past=await get(mp4,'bytes=100-120');
 assert.deepEqual([past.status,past.headers.get('content-range')],[416,'bytes */100']);
 assert.equal((await get(mp4,'bytes=20-10')).status,416);
 for(const header of ['bytes=0-1,5-6','items=0-1','bytes=-','bytes=a-b']) assert.equal((await get(mp4,header)).status,200,header);
 assert.deepEqual([byteRange(null,10),byteRange('bytes=0-0',0),byteRange('bytes=-0',10)],['whole','unsatisfiable','unsatisfiable']);
});

test('an image and any other file are served as before, whatever Range is asked for',async()=>{
 const png=await get({state:'found',name:'a.png',type:'image/png',body:new Uint8Array([1,2,3])},'bytes=0-1');
 assert.deepEqual([png.status,png.headers.get('content-type'),png.headers.get('content-range'),png.headers.get('content-disposition')?.slice(0,6)],[200,'image/png',null,'inline']);
 const zip=await get({state:'found',name:'a.zip',type:'application/octet-stream',body:new Uint8Array([1,2,3])},'bytes=0-1');
 assert.deepEqual([zip.status,zip.headers.get('content-range'),zip.headers.get('content-disposition')?.slice(0,10)],[200,null,'attachment']);
 assert.equal((await get({state:'tooLarge'})).status,413);
 assert.equal((await get({state:'notNow'})).status,503);
 assert.equal((await get({state:'missing'})).status,404);
});

test('a Range is honoured only for the same bytes: a file replaced between two requests is answered whole (If-Range)',async()=>{
 const first=await get(mp4,'bytes=0-9');
 const tag=first.headers.get('etag');
 assert.match(tag,/^"[0-9a-f]{20}"$/);
 const same=await get(mp4,'bytes=10-19',tag);
 assert.deepEqual([same.status,same.headers.get('content-range')],[206,'bytes 10-19/100']);
 const replaced=await get({...mp4,body:new Uint8Array(100).fill(9)},'bytes=10-19',tag);
 assert.deepEqual([replaced.status,replaced.headers.get('content-range'),replaced.headers.get('content-length')],[200,null,'100']);
 assert.notEqual(replaced.headers.get('etag'),tag);
});

test('a person\'s image is kept privately as immutable; an Agent\'s file is kept privately for a bounded time and revalidated with its ETag',async()=>{
 const image={state:'found',name:'image-1.png',type:'image/png',body:new Uint8Array([1,2,3])};
 const person=await ask(image,'i12-0');
 assert.equal(person.headers.get('cache-control'),'private, max-age=31536000, immutable');
 assert.match(person.headers.get('etag'),/^"[0-9a-f]{20}"$/);
 assert.deepEqual([...new Uint8Array(await person.arrayBuffer())],[1,2,3]);
 const agent=await ask(image,'f12-0');
 assert.equal(agent.headers.get('cache-control'),'private, max-age=60');
 const tag=agent.headers.get('etag');
 assert.match(tag,/^"[0-9a-f]{20}"$/);
 const same=await ask(image,'f12-0',{'If-None-Match':tag});
 assert.deepEqual([same.status,same.headers.get('cache-control'),same.headers.get('etag')],[304,'private, max-age=60',tag]);
 assert.equal(await same.text(),'');
 const changed=await ask({...image,body:new Uint8Array([4,5,6])},'f12-0',{'If-None-Match':tag});
 assert.deepEqual([changed.status,changed.headers.get('cache-control')],[200,'private, max-age=60']);
 assert.notEqual(changed.headers.get('etag'),tag);
 const clip={...mp4,name:'clip.webm',type:'video/webm',body:new Uint8Array(10).fill(7)};
 const video=await ask(clip,'f12-1');
 assert.equal((await ask(clip,'f12-1',{'If-None-Match':video.headers.get('etag')})).status,304);
});

test('a HEAD answers whether the file can be handed over and its size, with none of its bytes',async()=>{
 const look=async read=>load(read).HEAD(new Request(`http://app.test/c/rs-learning/files/conversation/${conversation}/f9-0`,{method:'HEAD'}),{params:Promise.resolve({slug:'rs-learning',id:conversation,file:'f9-0'})});
 const there=await look({state:'found',name:'a.pdf',type:'application/pdf',size:250000,body:new Uint8Array(0)});
 assert.deepEqual([there.status,there.headers.get('x-file-size'),await there.text()],[200,'250000','']);
 assert.deepEqual([(await look({state:'found',size:null})).headers.get('x-file-size')],[null],'a size the folder does not say is not made up');
 assert.deepEqual(await Promise.all(['missing','tooLarge','notNow'].map(async state=>(await look({state})).status)),[404,413,503]);
});
