import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { fakeHermes } from './fake-hermes.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
import { wakeStreams, wakeStreamPath, wakeCloseCodes } from '../lib/wake-stream.mjs';

// #1506: the wake word on gtmworks's own web server, against the fake Engine's listener (wake.* on /api/ws)
// through the Engine contract. The person is the stream's `people` seam (in the app, the session cookie and the database):
// who they are when the socket opens, and whether the Conversation is still theirs at each periodic check.
const company='10000000-0000-0000-0000-000000000001', conversation='c1000000-0000-0000-0000-000000001506';
const until=async(what,ready,ms=5000)=>{
 const end=Date.now()+ms;
 for(;;) { const found=ready(); if(found) return found; if(Date.now()>end) throw new Error(`${what} within ${ms}ms`); await new Promise(resolve=>setTimeout(resolve,20)); }
};

async function streams({recheck=60000,listener=null}={}) {
 const fake=await fakeHermes();
 fake.settings.profiles.set('lead',{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}});
 const connection={address:fake.address,managementAddress:fake.managementAddress,profile:'lead',key:'test-only-key'};
 const may={now:/** @type {'ok'|'none'|'signedOut'} */('ok')};
 const people={
  admit:async(_request,query)=>({company:query.get('company'),conversation:query.get('conversation'),person:query.get('as')??'nour',agent:'lead'}),
  listener:async(_at,hears)=>listener?listener(hears):await hermesEngine(connection).wakeListener?.(hears)??null,
  access:async()=>may.now,
 };
 const handle=wakeStreams({people,recheck});
 const server=createServer();
 server.on('upgrade',(request,socket,head)=>{ void handle(request,socket,head,new URL(request.url??'/','http://gtmworks').searchParams); });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 const sockets=[];
 const open=(as='nour')=>{
  const ws=new WebSocket(`ws://127.0.0.1:${/** @type {any} */(server.address()).port}${wakeStreamPath}?company=${company}&conversation=${conversation}&as=${as}`);
  sockets.push(ws);
  const said=[]; let code=null;
  ws.on('message',(data,binary)=>{ if(!binary) said.push(JSON.parse(String(data))); });
  ws.on('close',closed=>{ code=closed; });
  return {ws,said,
   heard:(what,key,after=0)=>until(what,()=>said.slice(after).find(message=>key in message)),
   closed:()=>until('the socket closed',()=>code),
   pcm:bytes=>ws.send(Buffer.alloc(bytes,1),{binary:true}),
   send:message=>ws.send(JSON.stringify(message))};
 };
 const wake=fake.settings.wake;
 const fed=()=>wake.fed.reduce((sum,bytes)=>sum+bytes,0);
 return {fake,wake,fed,may,open,close:async()=>{ for(const ws of sockets) ws.terminate(); server.close(); await fake.close(); }};
}

test('the ear arms the Engine\'s listener, feeds it the page\'s microphone, says when it heard the phrase, and listens again after',async()=>{
 const s=await streams();
 try {
  const page=s.open();
  // The Engine's bundled phrase, "hey hermes", names the Engine, which no page shows (#286): no phrase reaches the page.
  assert.deepEqual(await page.heard('listening','listening'),{listening:''});
  // Armed as Desktop's click arms it: the gesture, client capture; the Engine owns it for this page's connection only.
  assert.equal(s.wake.starts,1); assert.ok(s.wake.owner);
  const calls=s.fake.settings.screenCalls.filter(call=>call.method==='wake.start');
  assert.deepEqual(calls.map(call=>[call.params.surface,call.params.client_capture,call.params.persist]),[['gui',true,true]]);
  assert.equal(s.wake.enabled,true);
  page.pcm(2560); page.pcm(2560); page.pcm(1280);
  await until('the Engine was fed what the page heard',()=>s.fed()===6400);
  assert.ok(Math.max(...s.wake.fed)<=10240,'no feed holds more than a third of a second');

  assert.ok(s.wake.hear());
  assert.deepEqual(await page.heard('heard','heard'),{heard:''});
  // While the voice conversation runs nothing more reaches the Engine.
  page.pcm(2560);
  page.send({resume:true});
  const at=page.said.length;
  assert.deepEqual(await page.heard('listening again','listening',at),{listening:''});
  assert.equal(s.fed(),6400);
  assert.equal(s.wake.paused,false);
  page.pcm(2560);
  await until('fed again once listening',()=>s.fed()===8960);

  // The page goes: the listener is let go.
  page.ws.close();
  await until('the Engine let the listener go',()=>s.wake.owner===null);
  assert.equal(s.wake.stops,1);
  // The Engine's switch, written on by the gesture, is written back off.
  assert.equal(s.wake.enabled,false);
 } finally { await s.close(); }
});

test('an Engine with no listener to give, and one whose listener another page holds, refuse and close',async()=>{
 const s=await streams();
 try {
  const first=s.open();
  await first.heard('first listens','listening');
  const second=s.open('mona');
  assert.deepEqual(await second.heard('refused','refused'),{refused:'owned'});
  assert.equal(await second.closed(),wakeCloseCodes.refused);
  // The first still holds it, and its switch stays on: a refused page stops nothing.
  assert.ok(s.wake.owner); assert.equal(s.wake.enabled,true); assert.equal(s.wake.stops,0);
  first.ws.close();
  await until('let go',()=>s.wake.owner===null);

  s.wake.available=false;
  const third=s.open();
  assert.deepEqual(await third.heard('refused','refused'),{refused:'unavailable'});
  assert.equal(await third.closed(),wakeCloseCodes.refused);
 } finally { await s.close(); }
});

test('a phrase that does not name the Engine reaches the page as the Engine says it',async()=>{
 const s=await streams();
 try {
  s.wake.phrase='hey lead';
  const page=s.open();
  assert.deepEqual(await page.heard('listening','listening'),{listening:'hey lead'});
  assert.ok(s.wake.hear());
  assert.deepEqual(await page.heard('heard','heard'),{heard:'hey lead'});
 } finally { await s.close(); }
});

test('an Engine that refuses every feed tells the page its ear is deaf',async()=>{
 const s=await streams();
 try {
  const page=s.open();
  await page.heard('listening','listening');
  // The Engine lost the lease (its own restart of the detector): every feed answers not_owner.
  s.wake.owner=null;
  for(let n=0;n<6;n+=1) { page.pcm(2560); await new Promise(resolve=>setTimeout(resolve,20)); }
  assert.deepEqual(await page.heard('deaf','refused'),{refused:'deaf'});
  assert.equal(await page.closed(),wakeCloseCodes.refused);
 } finally { await s.close(); }
});

test('feeds the Engine never answers count as refused ones, and an answered feed starts the count again',async()=>{
 /** @type {(boolean|null)[]} */
 const answers=[null,null,true,null,null,null,null,null];
 let fed=0;
 const s=await streams({listener:async()=>({state:'open',listener:{
  start:async()=>({state:'listening',phrase:'hey hermes'}),
  // A timeout or an error answer is null.
  feed:async()=>answers[fed++]??null,
  resume:async()=>true,stop:async()=>{},close:()=>{},
 }})});
 try {
  const page=s.open();
  await page.heard('listening','listening');
  for(let n=0;n<8;n+=1) { page.pcm(2560); await until(`feed ${n+1}`,()=>fed>n||page.said.some(message=>message.refused)); }
  assert.deepEqual(await page.heard('deaf','refused'),{refused:'deaf'});
  // Two failures, one answered feed, then five failures in a row.
  assert.equal(fed,8);
  assert.equal(await page.closed(),wakeCloseCodes.refused);
 } finally { await s.close(); }
});

test('a person signed out, or whose Conversation is no longer theirs, is closed at the next check',async()=>{
 const s=await streams({recheck:50});
 try {
  const page=s.open();
  await page.heard('listening','listening');
  s.may.now='signedOut';
  assert.equal(await page.closed(),wakeCloseCodes.signedOut);
  await until('let go',()=>s.wake.owner===null);
  s.may.now='ok';
  const again=s.open();
  await again.heard('listening','listening');
  s.may.now='none';
  assert.equal(await again.closed(),wakeCloseCodes.notFound);
 } finally { await s.close(); }
});

test('one feed at a time, at most two seconds waiting, the oldest dropped first',async()=>{
 /** @type {{bytes:Uint8Array,done:(fed:boolean)=>void}[]} */
 const feeds=[];
 const s=await streams({listener:async()=>({state:'open',listener:{
  start:async()=>({state:'listening',phrase:'hey hermes'}),
  feed:bytes=>new Promise(done=>feeds.push({bytes,done})),
  resume:async()=>true,stop:async()=>{},close:()=>{},
 }})});
 try {
  const page=s.open();
  await page.heard('listening','listening');
  // The first feed is held by the Engine; meanwhile three seconds arrive, each sample marked by its second.
  page.pcm(2560);
  await until('one feed in flight',()=>feeds.length===1);
  for(let second=1;second<=3;second+=1) page.ws.send(Buffer.alloc(32000,second),{binary:true});
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(feeds.length,1,'no second feed while the first is in flight');
  feeds[0].done(true);
  await until('the next feed',()=>feeds.length===2);
  // What waited was cut to the last two seconds: the first of the three is gone.
  assert.equal(feeds[1].bytes.length,10240);
  assert.equal(feeds[1].bytes[0],2);
 } finally { await s.close(); }
});

test('a bad frame while the Engine is still being reached closes that socket and leaves the server serving',async()=>{
 let reach=()=>{};
 let slow=true;
 const s=await streams({listener:async()=>{
  if(slow) await new Promise(resolve=>{ reach=resolve; });
  return {state:'open',listener:{start:async()=>({state:'listening',phrase:'hey hermes'}),feed:async()=>true,resume:async()=>true,stop:async()=>{},close:()=>{}}};
 }});
 const uncaught=[]; const caught=error=>uncaught.push(error);
 process.on('uncaughtException',caught);
 try {
  const page=s.open();
  await until('open',()=>page.ws.readyState===page.ws.OPEN);
  // A frame with a reserved opcode (0x3), masked as a browser's: the server's receiver errors on it.
  /** @type {any} */(page.ws)._socket.write(Buffer.from([0x83,0x80,0,0,0,0]));
  await page.closed();
  slow=false; reach();
  const again=s.open();
  await again.heard('listening','listening');
  assert.deepEqual(uncaught,[]);
 } finally { process.off('uncaughtException',caught); await s.close(); }
});
