import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { disorder, seedOf, kindOfPath, MOST } from './fake-hermes-disorder.mjs';

// #2756 (spec #2749): the disorderly fake Engine delays its answers and its chat socket's frames from a seed, and swaps
// frames of different reads, never the frames of one session. A test's own clock moves it here, so nothing waits.

/** A clock the test moves: timers run when it passes their time, in the order they are due. */
function clock() {
 let at=0; let timers=[];
 return {
  now:()=>at,
  timer:(run,ms)=>{ timers.push({due:at+Math.max(0,ms),run}); },
  /** Moves on until no timer is left, running each as its time comes. */
  runAll() { for(;;) { timers.sort((a,b)=>a.due-b.due); const next=timers.shift(); if(!next) return; at=Math.max(at,next.due); next.run(); } },
 };
}
/** A socket as `ws` gives one: frames sent are kept, a message is the page's call. */
function fakeSocket() {
 const ws=Object.assign(new EventEmitter(),{OPEN:1,readyState:1,sent:[],closed:false});
 ws.send=data=>{ ws.sent.push(JSON.parse(data)); };
 ws.close=()=>{ ws.closed=true; ws.readyState=3; };
 return ws;
}
const event=(session,type,n)=>JSON.stringify({jsonrpc:'2.0',method:'event',params:{type,session_id:session,payload:{n}}});
const call=(ws,id,method,params={})=>ws.emit('message',Buffer.from(JSON.stringify({jsonrpc:'2.0',id,method,params})));

/** Two sessions' frames sent in turn under a seed, as the page receives them. */
function played(seed) {
 const time=clock(); const mode=disorder(seed,time); const ws=mode.socket(fakeSocket());
 ws.send(JSON.stringify({jsonrpc:'2.0',method:'event',params:{type:'gateway.ready'}}));
 call(ws,1,'prompt.submit',{session_id:'a'});
 for(let n=0;n<6;n++) { ws.send(event('a','message.delta',n)); ws.send(event('b','tool.start',n)); }
 ws.send(JSON.stringify({jsonrpc:'2.0',id:1,result:{ok:true}}));
 ws.send(event('a','message.complete',6));
 time.runAll();
 return ws.sent;
}

test('the mode is off unless FAKE_ENGINE_DISORDER holds a seed', () => {
 assert.equal(seedOf(undefined),null);
 assert.equal(seedOf(''),null);
 assert.equal(seedOf('  '),null);
 assert.equal(disorder(null),null);
 assert.equal(typeof seedOf('20261211'),'number');
 assert.notEqual(seedOf('1'),seedOf('2'));
});

test('a seed gives the same delays every time, another seed others, and none past the most', () => {
 const draws=seed=>{ const mode=disorder(seedOf(seed)); return Array.from({length:40},(_,n)=>mode.delay(n%2?'event:message.delta':'answer:session.create')); };
 assert.deepEqual(draws('7'),draws('7'));
 assert.notDeepEqual(draws('7'),draws('8'));
 const all=draws('7');
 assert.ok(all.every(ms=>ms>=0&&ms<=MOST),String(all));
 assert.ok(all.some(ms=>ms===0)&&all.some(ms=>ms>0),'some frames go at once and some are held');
 // A draw depends on what is delayed and how many of it came before, never on what else came between.
 const alone=disorder(seedOf('7')); const mixed=disorder(seedOf('7'));
 const first=[alone.delay('x'),alone.delay('x')];
 mixed.delay('y'); const second=mixed.delay('x'); mixed.delay('z'); assert.deepEqual([second,mixed.delay('x')],first);
});

test('the frames of one session keep their order, and the frames of two sessions swap under some seed', () => {
 let swapped=null, late=null;
 for(let seed=1;seed<=50;seed++) {
  const sent=played(seed);
  assert.equal(sent[0].params.type,'gateway.ready','the socket\'s first frame goes at once');
  assert.equal(sent.length,15,'no frame is lost');
  const of=session=>sent.filter(frame=>frame.params?.session_id===session).map(frame=>frame.params.payload.n);
  assert.deepEqual(of('a'),[0,1,2,3,4,5,6],`seed ${seed}: session a in order`);
  assert.deepEqual(of('b'),[0,1,2,3,4,5],`seed ${seed}: session b in order`);
  // The send's answer is no frame of its Turn: it may land after the Turn's end (#1759).
  const answer=sent.findIndex(frame=>frame.id===1);
  const end=sent.findIndex(frame=>frame.params?.type==='message.complete');
  if(answer>end) late??=seed;
  const order=sent.filter(frame=>frame.params?.session_id).map(frame=>frame.params.session_id).join('');
  if(order!=='abababababab'+'a'&&swapped===null) swapped=seed;
 }
 assert.notEqual(swapped,null,'some seed reorders the two sessions');
 assert.notEqual(late,null,'some seed answers the send after its Turn ended');
 assert.deepEqual(played(swapped),played(swapped),'and the same seed replays the same order');
});

test('answers of two calls may pass each other, and a close waits for the frames before it', () => {
 let passed=false;
 for(let seed=1;seed<=50&&!passed;seed++) {
  const time=clock(); const ws=disorder(seed,time).socket(fakeSocket());
  call(ws,1,'session.list'); call(ws,2,'session.create');
  ws.send(JSON.stringify({jsonrpc:'2.0',id:1,result:{}})); ws.send(JSON.stringify({jsonrpc:'2.0',id:2,result:{}}));
  ws.close();
  assert.equal(ws.closed,ws.sent.length===2,'closed only once its frames went');
  time.runAll();
  assert.deepEqual(ws.sent.map(frame=>frame.id).sort(),[1,2]);
  assert.equal(ws.closed,true);
  passed=ws.sent[0].id===2;
 }
 assert.ok(passed,'some seed answers the second call first');
});

test('an HTTP answer, a streamed one too, goes out late by its delay with its chunks in order, and the same request draws the same delay whatever its ids', () => {
 assert.equal(kindOfPath('/api/profiles/ads-1f2e3d4c5b6a/sessions/20000000-0000-0000-0000-000000000001?limit=5'),'/api/profiles/ads-#/sessions/#');
 let held=null;
 for(let seed=1;seed<=20&&held===null;seed++) {
  const time=clock(); const mode=disorder(seed,time);
  const ended=[];
  const response={write:(...args)=>{ ended.push(['write',...args]); return true; },end:(...args)=>{ ended.push(['end',...args]); return response; }};
  mode.answer({method:'GET',url:'/api/apps'},response);
  // A streamed answer: its chunks and its end are held together, and keep their order.
  response.write('data: 1\n\n'); response.write('data: 2\n\n'); response.end();
  if(ended.length===0) { time.runAll(); assert.deepEqual(ended,[['write','data: 1\n\n'],['write','data: 2\n\n'],['end']]); held=time.now(); }
 }
 assert.ok(held!==null&&held>0&&held<=MOST,'some seed holds the answer, within the most');
});
