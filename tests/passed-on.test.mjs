import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { endPassedOn, passedFrames, passedLines } from '../lib/passed-on.mjs';
import { joinedSocket } from '../lib/joined-socket.mjs';

// What one web process passes on is ended between two whole pieces of it (#5906). Through two whole processes:
// tests/takeover.test.mjs.
const later=()=>new Promise(resolve=>setImmediate(resolve));
/** @param {(page:any)=>import('node:stream').Transform} of */
function passing(of) { const page=new PassThrough(), bytes=of(page); /** @type {Buffer[]} */ const got=[]; bytes.on('data',chunk=>got.push(chunk)); return {page,bytes,got:()=>Buffer.concat(got)}; }

test('a live read ends with its own last line: at once between two lines, and after the line it is in the middle of',async()=>{
 const idle=passing(passedLines), busy=passing(passedLines);
 idle.bytes.write('{"beat":1}\n'); busy.bytes.write('{"beat":1}\n{"del'); await later();
 assert.equal(endPassedOn(),2); await later();
 assert.equal(String(idle.got()),'{"beat":1}\n{"moved":true}\n'); assert.equal(String(busy.got()),'{"beat":1}\n{"del');
 busy.bytes.write('ta":"x"}\n{"next'); busy.bytes.write('":1}\n'); await later();
 assert.equal(String(busy.got()),'{"beat":1}\n{"delta":"x"}\n{"moved":true}\n');
 assert.equal(endPassedOn(),0,'each is ended once');
});

test('a page that left is ended no more, and one that takes nothing is cut after a second',async()=>{
 const left=passing(passedLines), asleep=passing(passedLines);
 left.page.destroy(); asleep.bytes.write('{"half'); await later();
 const cut=once(asleep.page,'close'); const awake=setTimeout(()=>{},5000); assert.equal(endPassedOn(),1); await cut; clearTimeout(awake);
});

test('one that ended by itself before its page took it all is given no second end',async()=>{
 const page=new PassThrough(), bytes=passedLines(/** @type {any} */(page)); bytes.write('{"a":1}\n'); bytes.end('{"end":"none"}\n'); await later();
 assert.equal(endPassedOn(),1); let text=''; for await(const part of bytes) text+=part;
 assert.equal(text,'{"a":1}\n{"end":"none"}\n'); page.destroy();
});

test('a socket closes with 1012 between two frames, of every size and wherever its bytes are cut',async()=>{
 const sizes=[0,5,125,126,4000,65535,65536,70000];
 const frame=(/** @type {number} */ size)=>{ const head=size<126?Buffer.from([0x82,size]):size<65536?Buffer.from([0x82,126,size>>8,size&0xff]):Buffer.concat([Buffer.from([0x82,127]),Buffer.alloc(8)]); if(size>=65536) head.writeBigUInt64BE(BigInt(size),2); return Buffer.concat([head,Buffer.alloc(size,0x88)]); };
 const close=Buffer.from([0x88,2,3,0xf4]);
 for(const size of sizes) for(const step of [1,3,1000]) {
  const one=passing(passedFrames), sent=frame(size), all=Buffer.concat([sent,sent]);
  // Told inside the first frame, after the first byte of its head.
  one.bytes.write(all.subarray(0,1)); await later(); endPassedOn();
  for(let at=1;at<sent.length;at+=step) one.bytes.write(all.subarray(at,Math.min(at+step,sent.length)));
  one.bytes.write(sent); await later(); await later();
  assert.ok(one.got().equals(Buffer.concat([sent,close])),`${size} by ${step}`); one.page.destroy();
 }
});

test('a browser\'s socket joined to another process reads the close as that process\'s own',async t=>{
 const sockets=new WebSocketServer({noServer:true}), far=createServer(), near=createServer(); t.after(()=>{ for(const one of [far,near]) { one.closeAllConnections(); one.close(); } });
 far.on('upgrade',(request,socket,head)=>sockets.handleUpgrade(request,socket,head,page=>page.send('hello')));
 far.listen(0,'127.0.0.1'); near.listen(0,'127.0.0.1'); await Promise.all([once(far,'listening'),once(near,'listening')]);
 const port=(/** @type {any} */ server)=>server.address().port;
 near.on('upgrade',(request,socket,head)=>void joinedSocket(new URL(`http://127.0.0.1:${port(far)}/`),/** @type {any} */(request.headers),socket,head,{holds:()=>false,frames:passedFrames(socket)}));
 const page=new WebSocket(`ws://127.0.0.1:${port(near)}/`); const [said]=await once(page,'message'); assert.equal(String(said),'hello');
 const closed=once(page,'close'); endPassedOn(); assert.equal((await closed)[0],1012);
 for(const ends=Date.now()+900;;) { const open=await new Promise(resolve=>near.getConnections((_error,count)=>resolve(count))); if(open===0) break; assert.ok(Date.now()<ends,'the connection is closed and not only said to be'); await later(); }
});
